-- Follow-ups from the code review:
-- * one business day everywhere: Europe/Paris (app_today), also used by the
--   app and the MCP server;
-- * answer dates: stamped on insert too, never before the date sent;
-- * a draft that goes out gets its date sent (and its follow-up) on the day
--   it leaves, not the day it was written down;
-- * agent_call: an expected error (not found, bad value...) is returned
--   instead of raised, so the call still counts toward the per-minute limit;
-- * lists are filtered and paged in the database, without long texts.

create or replace function public.app_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Paris')::date;
$$;

grant execute on function public.app_today() to anon, authenticated;

create or replace function public.touch_application()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  answered constant public.application_status[] := array['interview', 'offer', 'rejected']::public.application_status[];
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    -- A draft that goes out: date it today, and plan its follow-up.
    if old.status = 'to_apply' and new.status not in ('to_apply', 'withdrawn')
       and new.applied_on is null and old.applied_on is null then
      new.applied_on := public.app_today();
      if new.status in ('applied', 'followed_up') and new.follow_up_on is null then
        new.follow_up_on := new.applied_on + 10;
      end if;
    end if;
  end if;
  -- An answer closes the wait: stamp the date once if the user did not.
  if new.status = any (answered)
     and (tg_op = 'INSERT' or not (old.status = any (answered)))
     and new.answered_on is null then
    new.answered_on := greatest(public.app_today(), coalesce(new.applied_on, public.app_today()));
  end if;
  return new;
end;
$$;

drop trigger if exists applications_touch on public.applications;
create trigger applications_touch
before insert or update on public.applications
for each row execute function public.touch_application();

alter table public.applications
  add constraint applications_answered_after_applied
  check (answered_on is null or applied_on is null or answered_on >= applied_on) not valid;

create or replace function public.agent_application_summary(a public.applications)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'number', a.number, 'company', a.company, 'role', a.role, 'type', a.type,
    'status', a.status, 'city', a.city, 'country', a.country, 'applied_on', a.applied_on,
    'follow_up_on', a.follow_up_on,
    'cv', (select c.label from public.cvs c where c.id = a.cv_id)
  );
$$;

revoke all on function public.agent_application_summary(public.applications) from public, anon, authenticated;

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
  total int;
  fields jsonb := coalesce(p_args -> 'fields', '{}');
  writes constant text[] := array['create_application', 'update_application', 'set_status'];
  editable constant text[] := array['company', 'role', 'type', 'status', 'channel', 'city', 'country', 'url', 'cv_id',
    'applied_on', 'follow_up_on', 'answered_on', 'start_on', 'duration_months',
    'contact_name', 'contact_email', 'notes', 'feedback'];
  statuses public.application_status[];
  types public.internship_type[];
  search text;
  lim int;
  off int;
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

  -- From here, an error undoes the tool's writes but not the count above:
  -- it is returned as {"agent_error": code, "sqlstate": state}.
  begin
    if p_tool in ('get_application', 'update_application', 'set_status') then
      if p_tool = 'get_application' and nullif(p_args ->> 'id', '') is null then
        select * into app from public.applications
        where user_id = uid and number = nullif(p_args ->> 'number', '')::int;
      elsif p_tool = any (writes) then
        -- Writes lock the row, so a concurrent edit by the person is never
        -- overwritten with values read before it.
        select * into app from public.applications
        where id = nullif(p_args ->> 'id', '')::uuid and user_id = uid for update;
      else
        select * into app from public.applications
        where id = nullif(p_args ->> 'id', '')::uuid and user_id = uid;
      end if;
      if not found then
        raise exception 'not_found';
      end if;
    end if;

    if p_tool = 'update_application' and not exists (
      select 1 from jsonb_object_keys(fields) k where k = any (editable)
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
      statuses := (select array_agg(s::public.application_status) from jsonb_array_elements_text(coalesce(p_args -> 'status', '[]')) s);
      types := (select array_agg(t::public.internship_type) from jsonb_array_elements_text(coalesce(p_args -> 'type', '[]')) t);
      search := nullif(trim(p_args ->> 'search'), '');
      lim := least(greatest(coalesce((p_args ->> 'limit')::int, 50), 1), 200);
      off := greatest(coalesce((p_args ->> 'offset')::int, 0), 0);
      with matching as (
        select a.* from public.applications a
        where a.user_id = uid
          and (statuses is null or a.status = any (statuses))
          and (types is null or a.type = any (types))
          and (search is null or concat_ws(' ', a.company, a.role, a.city, a.country) ilike
               '%' || replace(replace(replace(search, '\', '\\'), '%', '\%'), '_', '\_') || '%')
      ), page as (
        select * from matching order by number desc limit lim offset off
      )
      select (select count(*) from matching),
             coalesce((select jsonb_agg(public.agent_application_summary(p) order by p.number desc) from page p), '[]')
      into total, result;
      result := jsonb_build_object(
        'total', total, 'offset', off, 'applications', result,
        'next_offset', case when off + lim < total then off + lim end
      );

    when 'list_follow_ups' then
      select coalesce(jsonb_agg(
        public.agent_application_summary(a) || jsonb_build_object('contact_email', a.contact_email)
        order by a.follow_up_on, a.number
      ), '[]')
      into result
      from public.applications a
      where a.user_id = uid and a.status in ('applied', 'followed_up')
        and a.follow_up_on <= public.app_today();
      result := jsonb_build_object('today', public.app_today(), 'due', result);

    when 'stats_rows' then
      select coalesce(jsonb_agg(jsonb_build_object(
        'status', a.status, 'type', a.type, 'applied_on', a.applied_on, 'answered_on', a.answered_on
      )), '[]')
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
        select string_agg(k, ', ' order by k) from jsonb_object_keys(fields) k where k = any (editable)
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
  exception when others then
    return jsonb_build_object('agent_error', sqlerrm, 'sqlstate', sqlstate);
  end;

  return result;
end;
$$;
