-- Hardening after review:
-- * agent_call locks the application it writes, scopes both updates to the
--   key's owner, and refuses an update that changes no field;
-- * creating keys is serialised per person, so the limit of 10 holds;
-- * the limits the app and the MCP server enforce are now also enforced by
--   the database, since agent_call can be called directly with a key.
--   NOT VALID: rows already stored are not checked, every new write is.

create or replace function public.check_api_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serialise key creation per person so two at once cannot pass the limit.
  perform pg_advisory_xact_lock(hashtext('api_tokens:' || new.user_id::text));
  if (select count(*) from public.api_tokens where user_id = new.user_id) >= 10 then
    raise exception 'too_many_tokens';
  end if;
  if new.expires_at is not null and new.expires_at <= now() then
    raise exception 'invalid_expiry';
  end if;
  if public.is_demo_user(new.user_id) then
    new.expires_at := least(coalesce(new.expires_at, 'infinity'), now() + interval '1 hour');
  end if;
  return new;
end;
$$;

create or replace function public.agent_call(p_token text, p_tool text, p_args jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tok public.api_tokens;
  uid uuid;
  app public.applications;
  r public.applications;
  app_id uuid;
  result jsonb;
  fields jsonb := coalesce(p_args -> 'fields', '{}');
  writes constant text[] := array['create_application', 'update_application', 'set_status'];
begin
  if p_token is null or p_token !~ '^hbm_[A-Za-z0-9_-]{20,80}$' then
    raise exception 'invalid_token';
  end if;

  select * into tok from public.api_tokens
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  for update;
  if not found then
    raise exception 'invalid_token';
  end if;
  if tok.expires_at is not null and tok.expires_at <= now() then
    raise exception 'expired_token';
  end if;
  if p_tool = any (writes) and tok.scope <> 'write' then
    raise exception 'read_only_token';
  end if;

  -- 60 calls a minute per key.
  if tok.window_started_at is null or tok.window_started_at < now() - interval '1 minute' then
    update public.api_tokens set window_started_at = now(), window_count = 1, last_used_at = now()
    where id = tok.id;
  elsif tok.window_count >= 60 then
    raise exception 'rate_limited';
  else
    update public.api_tokens set window_count = window_count + 1, last_used_at = now()
    where id = tok.id;
  end if;

  uid := tok.user_id;
  perform set_config('herbarium.actor', tok.name, true);

  if p_tool in ('get_application', 'update_application', 'set_status') then
    app_id := nullif(p_args ->> 'id', '')::uuid;
    -- Writes lock the row, so a concurrent edit by the person is never
    -- overwritten with values read before it.
    if p_tool = any (writes) then
      select * into app from public.applications where id = app_id and user_id = uid for update;
    else
      select * into app from public.applications where id = app_id and user_id = uid;
    end if;
    if not found then
      raise exception 'not_found';
    end if;
  end if;

  if p_tool = 'update_application' and not exists (
    select 1 from jsonb_object_keys(fields) k
    where k in ('company', 'role', 'type', 'status', 'channel', 'city', 'country', 'url', 'cv_id',
                'applied_on', 'follow_up_on', 'answered_on', 'start_on', 'duration_months',
                'contact_name', 'contact_email', 'notes', 'feedback')
  ) then
    raise exception 'empty_update';
  end if;

  if p_tool in ('create_application', 'update_application') and fields ? 'cv_id'
     and nullif(fields ->> 'cv_id', '') is not null
     and not exists (
       select 1 from public.cvs where id = (fields ->> 'cv_id')::uuid and user_id = uid
     ) then
    raise exception 'invalid_cv';
  end if;

  case p_tool
  when 'whoami' then
    result := jsonb_build_object(
      'agent', tok.name, 'scope', tok.scope, 'expires_at', tok.expires_at,
      'display_name', (select p.display_name from public.profiles p where p.id = uid)
    );

  when 'list_applications' then
    select coalesce(jsonb_agg(public.agent_application_json(a) order by a.number desc), '[]')
    into result
    from public.applications a where a.user_id = uid;

  when 'get_application' then
    result := public.agent_application_json(app) || jsonb_build_object(
      'history', (
        select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at, 'by', coalesce(e.actor, 'you')) order by e.at, e.id), '[]')
        from public.status_events e where e.application_id = app.id
      )
    );

  when 'list_cvs' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'label', c.label, 'language', c.language, 'notes', c.notes,
      'has_file', c.file_path is not null, 'archived', c.archived, 'created_at', c.created_at,
      'used_by', (select count(*) from public.applications a where a.cv_id = c.id)
    ) order by c.created_at desc), '[]')
    into result
    from public.cvs c where c.user_id = uid;

  when 'create_application' then
    r := jsonb_populate_record(null::public.applications, fields);
    insert into public.applications (
      user_id, company, role, type, status, channel, city, country, url, cv_id,
      applied_on, follow_up_on, answered_on, start_on, duration_months,
      contact_name, contact_email, notes, feedback
    ) values (
      uid, r.company, r.role, coalesce(r.type, 'other'), coalesce(r.status, 'applied'),
      coalesce(r.channel, 'other'), r.city, r.country, r.url, r.cv_id,
      r.applied_on, r.follow_up_on, r.answered_on, r.start_on, r.duration_months,
      r.contact_name, r.contact_email, r.notes, r.feedback
    ) returning * into app;
    insert into public.agent_activity (user_id, token_id, agent, action, application_id, summary)
    values (uid, tok.id, tok.name, p_tool, app.id, app.company || ' — ' || app.role);
    result := public.agent_application_json(app);

  when 'update_application' then
    r := jsonb_populate_record(app, fields);
    update public.applications set
      company = r.company, role = r.role, type = r.type, status = r.status, channel = r.channel,
      city = r.city, country = r.country, url = r.url, cv_id = r.cv_id,
      applied_on = r.applied_on, follow_up_on = r.follow_up_on, answered_on = r.answered_on,
      start_on = r.start_on, duration_months = r.duration_months,
      contact_name = r.contact_name, contact_email = r.contact_email,
      notes = r.notes, feedback = r.feedback
    where id = app.id and user_id = uid
    returning * into app;
    insert into public.agent_activity (user_id, token_id, agent, action, application_id, summary)
    values (uid, tok.id, tok.name, p_tool, app.id, (
      select string_agg(k, ', ' order by k) from jsonb_object_keys(fields) k
      where k in ('company', 'role', 'type', 'status', 'channel', 'city', 'country', 'url', 'cv_id',
                  'applied_on', 'follow_up_on', 'answered_on', 'start_on', 'duration_months',
                  'contact_name', 'contact_email', 'notes', 'feedback')
    ));
    result := public.agent_application_json(app);

  when 'set_status' then
    update public.applications set status = (p_args ->> 'status')::public.application_status
    where id = app.id and user_id = uid
    returning * into r;
    insert into public.agent_activity (user_id, token_id, agent, action, application_id, summary)
    values (uid, tok.id, tok.name, p_tool, app.id, app.status::text || ' → ' || r.status::text);
    result := public.agent_application_json(r);

  else
    raise exception 'unknown_tool';
  end case;

  return result;
end;
$$;

alter table public.applications
  add constraint applications_url_check check (url is null or (char_length(url) <= 500 and url ~* '^https?://')) not valid,
  add constraint applications_city_check check (char_length(city) <= 80) not valid,
  add constraint applications_country_check check (char_length(country) <= 80) not valid,
  add constraint applications_contact_name_check check (char_length(contact_name) <= 120) not valid,
  add constraint applications_contact_email_check check (char_length(contact_email) <= 200) not valid,
  add constraint applications_notes_check check (char_length(notes) <= 5000) not valid,
  add constraint applications_feedback_check check (char_length(feedback) <= 5000) not valid;
