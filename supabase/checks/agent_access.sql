-- Checks public.agent_call as the anonymous role, the way the MCP route calls it.
-- Run: psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/checks/agent_access.sql
-- Everything runs in a transaction that is rolled back.

begin;

-- Two people: the demo account (from the migrations) and a stranger.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '33333333-3333-4333-8333-333333333333',
        'authenticated', 'authenticated', 'stranger@herbarium.test', '', now(), now());
insert into public.applications (user_id, company, role)
values ('33333333-3333-4333-8333-333333333333', 'Stranger Inc', 'Secret internship');
insert into public.cvs (id, user_id, label)
values ('44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333', 'Stranger CV');

insert into public.api_tokens (user_id, name, token_hash, prefix, scope) values
  ('11111111-1111-4111-8111-111111111111', 'Claude',
   encode(extensions.digest('hbm_writewritewritewritewrite', 'sha256'), 'hex'), 'hbm_writ', 'write'),
  ('11111111-1111-4111-8111-111111111111', 'Reader',
   encode(extensions.digest('hbm_readreadreadreadreadread', 'sha256'), 'hex'), 'hbm_read', 'read');

create temp table expected as
  select count(*)::int as n, max(number) as last from public.applications
  where user_id = '11111111-1111-4111-8111-111111111111';
grant select on expected to anon;

set local role anon;

do $$
declare
  w constant text := 'hbm_writewritewritewritewrite';
  r constant text := 'hbm_readreadreadreadreadread';
  res jsonb;
  new_id uuid;
  stranger uuid;
  msg text;
begin
  -- Anonymous callers cannot read the tables directly.
  begin
    perform 1 from public.api_tokens;
    raise exception 'FAIL: anon read api_tokens';
  exception when insufficient_privilege then null;
  end;

  -- whoami / list
  res := public.agent_call(w, 'whoami');
  assert res ->> 'agent' = 'Claude' and res ->> 'scope' = 'write', 'whoami: ' || res;
  res := public.agent_call(r, 'list_applications', '{"limit":200}');
  assert (res ->> 'total')::int = (select n from expected), 'list total ' || res;
  assert jsonb_array_length(res -> 'applications') = (select n from expected), 'list count ' || res;
  assert not exists (select 1 from jsonb_array_elements(res -> 'applications') e where e ->> 'company' = 'Stranger Inc'), 'leak in list';
  assert not (res -> 'applications' -> 0 ? 'user_id') and not (res -> 'applications' -> 0 ? 'notes'), 'list exposes too much';
  -- Paging and filters run in the database.
  res := public.agent_call(r, 'list_applications', '{"limit":5}');
  assert jsonb_array_length(res -> 'applications') = 5 and (res ->> 'next_offset')::int = 5, 'page: ' || res;
  res := public.agent_call(r, 'list_applications', '{"limit":5,"offset":5}');
  assert (res -> 'applications' -> 0 ->> 'number')::int = (select last - 5 from expected), 'offset: ' || res;
  res := public.agent_call(r, 'list_applications', '{"status":["offer"]}');
  assert not exists (select 1 from jsonb_array_elements(res -> 'applications') e where e ->> 'status' <> 'offer'), 'status filter: ' || res;
  res := public.agent_call(r, 'list_applications', '{"search":"100%_"}');
  assert (res ->> 'total')::int = 0, 'search wildcards: ' || res;
  res := public.agent_call(r, 'list_follow_ups');
  assert res ? 'today' and jsonb_typeof(res -> 'due') = 'array', 'follow ups: ' || res;
  res := public.agent_call(r, 'stats_rows');
  assert jsonb_array_length(res) = (select n from expected) and not (res -> 0 ? 'notes'), 'stats rows: ' || res;

  -- Bad keys
  begin
    perform public.agent_call('hbm_nopenopenopenopenopenope', 'whoami');
    raise exception 'FAIL: unknown key accepted';
  exception when others then
    assert sqlerrm = 'invalid_token', 'unknown key: ' || sqlerrm;
  end;
  begin
    perform public.agent_call('not a key', 'whoami');
    raise exception 'FAIL: malformed key accepted';
  exception when others then
    assert sqlerrm = 'invalid_token', 'malformed key: ' || sqlerrm;
  end;

  -- Read-only key cannot write
  begin
    perform public.agent_call(r, 'create_application', '{"fields":{"company":"X","role":"Y"}}');
    raise exception 'FAIL: read-only key wrote';
  exception when others then
    assert sqlerrm = 'read_only_token', 'read only: ' || sqlerrm;
  end;

  -- Create
  res := public.agent_call(w, 'create_application',
    '{"fields":{"company":"Agent Labs","role":"MCP intern","type":"research","user_id":"33333333-3333-4333-8333-333333333333","number":999}}');
  new_id := (res ->> 'id')::uuid;
  assert res ->> 'status' = 'applied' and (res ->> 'number')::int = (select last + 1 from expected), 'create: ' || res;

  -- Update only the given fields; null clears
  res := public.agent_call(w, 'update_application',
    jsonb_build_object('id', new_id, 'fields', '{"notes":"Called by an agent","city":"Lyon"}'::jsonb));
  assert res ->> 'notes' = 'Called by an agent' and res ->> 'role' = 'MCP intern' and res ->> 'city' = 'Lyon', 'update: ' || res;
  res := public.agent_call(w, 'update_application',
    jsonb_build_object('id', new_id, 'fields', '{"city":null}'::jsonb));
  assert res ->> 'city' is null and res ->> 'notes' = 'Called by an agent', 'clear: ' || res;

  -- Status, with the agent's name in the history
  res := public.agent_call(w, 'set_status', jsonb_build_object('id', new_id, 'status', 'interview'));
  assert res ->> 'status' = 'interview' and res ->> 'answered_on' is not null, 'status: ' || res;
  res := public.agent_call(r, 'get_application', jsonb_build_object('id', new_id));
  assert res -> 'history' -> -1 ->> 'by' = 'Claude', 'history actor: ' || res;
  res := public.agent_call(r, 'get_application', jsonb_build_object('number', (select last + 1 from expected)));
  assert (res ->> 'id')::uuid = new_id, 'by number: ' || res;

  -- Bad values are refused by the database
  res := public.agent_call(w, 'set_status', jsonb_build_object('id', new_id, 'status', 'hired'));
  assert res ->> 'sqlstate' = '22P02', 'bad status accepted: ' || res;

  -- Someone else's application and CV are invisible
  reset role;
  select id into stranger from public.applications where company = 'Stranger Inc';
  set local role anon;
  res := public.agent_call(w, 'get_application', jsonb_build_object('id', stranger));
  assert res ->> 'agent_error' = 'not_found', 'read a stranger application: ' || res;
  res := public.agent_call(w, 'set_status', jsonb_build_object('id', stranger, 'status', 'offer'));
  assert res ->> 'agent_error' = 'not_found', 'moved a stranger application: ' || res;
  res := public.agent_call(w, 'update_application',
      jsonb_build_object('id', new_id, 'fields', '{"cv_id":"44444444-4444-4444-8444-444444444444"}'::jsonb));
  assert res ->> 'agent_error' = 'invalid_cv', 'foreign cv accepted: ' || res;

  -- An edit must change something, and links must be web links
  res := public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', '{"user_id":"x"}'::jsonb));
  assert res ->> 'agent_error' = 'empty_update', 'empty update accepted: ' || res;
  res := public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', '{"url":"javascript:alert(1)"}'::jsonb));
  assert res ->> 'sqlstate' = '23514', 'non-web link accepted: ' || res;
  res := public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', jsonb_build_object('notes', repeat('x', 5001))));
  assert res ->> 'sqlstate' = '23514', 'notes over 5000 accepted: ' || res;

  -- No deletion tool
  res := public.agent_call(w, 'delete_application', jsonb_build_object('id', new_id));
  assert res ->> 'agent_error' = 'unknown_tool', 'delete tool exists: ' || res;

  -- An answer cannot come before the date sent.
  res := public.agent_call(w, 'update_application',
    jsonb_build_object('id', new_id, 'fields', '{"applied_on":"2026-12-10","answered_on":"2026-12-01"}'::jsonb));
  assert res ->> 'sqlstate' = '23514', 'answer before sent: ' || res;

  -- A draft that goes out is dated that day, with its follow-up.
  res := public.agent_call(w, 'create_application', '{"fields":{"company":"Draft Co","role":"Later","status":"to_apply"}}');
  assert res ->> 'applied_on' is null, 'draft dated: ' || res;
  res := public.agent_call(w, 'set_status', jsonb_build_object('id', res ->> 'id', 'status', 'applied'));
  assert (res ->> 'applied_on')::date = public.app_today()
     and (res ->> 'follow_up_on')::date = public.app_today() + 10, 'draft sent: ' || res;

  -- Created as answered: the answer is dated too.
  res := public.agent_call(w, 'create_application', '{"fields":{"company":"Quick No","role":"Intern","status":"rejected"}}');
  assert (res ->> 'answered_on')::date = public.app_today(), 'answered on insert: ' || res;

  -- Several types: kept once each, in order; type is the first.
  res := public.agent_call(w, 'create_application',
    '{"fields":{"company":"Kyoto Lab","role":"Research abroad","types":["research","abroad","research"]}}');
  assert res -> 'types' = '["abroad", "research"]'::jsonb and res ->> 'type' = 'abroad', 'types: ' || res;
  new_id := (res ->> 'id')::uuid;
  res := public.agent_call(r, 'list_applications', '{"type":["research"],"limit":200}');
  assert exists (select 1 from jsonb_array_elements(res -> 'applications') e where (e ->> 'id')::uuid = new_id), 'types filter: ' || res;
  -- An older client sending type alone replaces the list.
  res := public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', '{"type":"startup"}'::jsonb));
  assert res -> 'types' = '["startup"]'::jsonb and res ->> 'type' = 'startup', 'legacy type: ' || res;
  res := public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', '{"types":[]}'::jsonb));
  assert res -> 'types' = '["other"]'::jsonb, 'empty types: ' || res;

  res := public.agent_call(r, 'list_cvs');
  assert jsonb_array_length(res) = 3, 'cvs: ' || res;
  raise notice 'agent_access: all checks passed';
end;
$$;

reset role;

-- Journal: three writes, signed by the key's name.
do $$
begin
  assert (select count(*) from public.agent_activity where agent = 'Claude') = 10,
    'journal count ' || (select count(*) from public.agent_activity);
  assert (select count(*) from public.status_events where actor = 'Claude') = 6, 'actor on status events';
  -- Changes made by the person keep a null actor. (Here every call shares one
  -- transaction, so clear the agent name agent_call set for it.)
  perform set_config('herbarium.actor', '', true);
  update public.applications set status = 'offer' where company = 'Agent Labs';
  assert (select actor from public.status_events where status = 'offer'
          and application_id = (select id from public.applications where company = 'Agent Labs')) is null,
    'human change got an actor';
end;
$$;

-- Failed calls count toward the limit too.
update public.api_tokens set window_started_at = now(), window_count = 0 where name = 'Reader';
set local role anon;
do $$
declare res jsonb;
begin
  res := public.agent_call('hbm_readreadreadreadreadread', 'get_application', '{"id":"00000000-0000-4000-8000-000000000000"}');
  assert res ->> 'agent_error' = 'not_found', 'missing: ' || res;
end;
$$;
reset role;
do $$
begin
  assert (select window_count from public.api_tokens where name = 'Reader') = 1, 'failed call not counted';
end;
$$;

-- Rate limit: the 61st call within a minute is refused.
update public.api_tokens set window_started_at = now(), window_count = 60 where name = 'Reader';
set local role anon;
do $$
begin
  perform public.agent_call('hbm_readreadreadreadreadread', 'whoami');
  raise exception 'FAIL: rate limit not applied';
exception when others then
  assert sqlerrm = 'rate_limited', 'rate: ' || sqlerrm;
end;
$$;
reset role;

-- Expired keys are refused; demo keys are capped at one hour.
update public.api_tokens set window_count = 0, expires_at = now() - interval '1 second' where name = 'Reader';
set local role anon;
do $$
begin
  perform public.agent_call('hbm_readreadreadreadreadread', 'whoami');
  raise exception 'FAIL: expired key accepted';
exception when others then
  assert sqlerrm = 'expired_token', 'expired: ' || sqlerrm;
end;
$$;
reset role;

do $$
begin
  assert (select expires_at <= now() + interval '1 hour' from public.api_tokens where name = 'Claude'),
    'demo key not capped';
end;
$$;

rollback;
