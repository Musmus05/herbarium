-- Agent access (v2): personal API keys, one entry point for agents, and a
-- journal of what each agent changed.
--
-- Agents never get a Supabase session. They send a personal key to the MCP
-- route, which calls public.agent_call() with the publishable key. The
-- function checks the key, acts only on that key's owner's rows, and writes
-- the journal. The service_role key is never needed on the server.

-- Keys --------------------------------------------------------------------

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  -- sha256 of the full key, hex. The key itself is shown once and never stored.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- First characters of the key, so the user can tell keys apart.
  prefix text not null check (char_length(prefix) between 4 and 16),
  scope text not null default 'read' check (scope in ('read', 'write')),
  expires_at timestamptz,
  last_used_at timestamptz,
  window_started_at timestamptz,
  window_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index api_tokens_user_idx on public.api_tokens (user_id, created_at desc);

alter table public.api_tokens enable row level security;

create policy "own tokens" on public.api_tokens
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Users create and delete their keys; usage columns are written by
-- agent_call only, and the hash is never read back.
revoke all on public.api_tokens from anon, authenticated;
grant select (id, user_id, name, prefix, scope, expires_at, last_used_at, created_at)
  on public.api_tokens to authenticated;
grant insert (name, token_hash, prefix, scope, expires_at) on public.api_tokens to authenticated;
grant delete on public.api_tokens to authenticated;

-- At most 10 keys per person; demo keys live one hour at most because the
-- demo password is public.
create or replace function public.check_api_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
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

create trigger api_tokens_check
before insert on public.api_tokens
for each row execute function public.check_api_token();

-- Journal -----------------------------------------------------------------

create table public.agent_activity (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  token_id uuid references public.api_tokens (id) on delete set null,
  -- Snapshot of the key's name, kept after the key is deleted.
  agent text not null,
  action text not null,
  application_id uuid references public.applications (id) on delete set null,
  summary text not null,
  at timestamptz not null default now()
);

create index agent_activity_user_idx on public.agent_activity (user_id, at desc);
create index agent_activity_app_idx on public.agent_activity (application_id, at desc);

alter table public.agent_activity enable row level security;

create policy "read own agent activity" on public.agent_activity
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.agent_activity from anon, authenticated;
grant select on public.agent_activity to authenticated;

-- Status history now says who moved the card: null is the person, otherwise
-- the name of the agent's key.
alter table public.status_events add column actor text;

create or replace function public.log_status_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.status_events (application_id, user_id, status, actor)
    values (new.id, new.user_id, new.status, nullif(current_setting('herbarium.actor', true), ''));
  end if;
  return new;
end;
$$;

-- Entry point -------------------------------------------------------------

create or replace function public.agent_application_json(a public.applications)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(a) - 'user_id'
    || jsonb_build_object('cv_label', (select c.label from public.cvs c where c.id = a.cv_id));
$$;

revoke all on function public.agent_application_json(public.applications) from public, anon, authenticated;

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
    select * into app from public.applications where id = app_id and user_id = uid;
    if not found then
      raise exception 'not_found';
    end if;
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
    where id = app.id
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
    where id = app.id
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

revoke all on function public.agent_call(text, text, jsonb) from public;
grant execute on function public.agent_call(text, text, jsonb) to anon, authenticated;

-- Demo: keys and journal are wiped with the rest every hour.
create or replace function public.reset_demo_agents()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.agent_activity where user_id = '11111111-1111-4111-8111-111111111111';
  delete from public.api_tokens where user_id = '11111111-1111-4111-8111-111111111111';
$$;

revoke all on function public.reset_demo_agents() from public, anon, authenticated;

select cron.schedule('reset-demo', '0 * * * *', 'select public.reset_demo(); select public.reset_demo_agents();');
