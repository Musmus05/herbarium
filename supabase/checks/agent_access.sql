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
  res := public.agent_call(r, 'list_applications');
  assert jsonb_array_length(res) = (select n from expected), 'list count ' || jsonb_array_length(res);
  assert not exists (select 1 from jsonb_array_elements(res) e where e ->> 'company' = 'Stranger Inc'), 'leak in list';
  assert not (res -> 0 ? 'user_id'), 'user_id exposed';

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

  -- Bad values are refused by the database
  begin
    perform public.agent_call(w, 'set_status', jsonb_build_object('id', new_id, 'status', 'hired'));
    raise exception 'FAIL: bad status accepted';
  exception when invalid_text_representation then null;
  end;

  -- Someone else's application and CV are invisible
  reset role;
  select id into stranger from public.applications where company = 'Stranger Inc';
  set local role anon;
  begin
    perform public.agent_call(w, 'get_application', jsonb_build_object('id', stranger));
    raise exception 'FAIL: read a stranger application';
  exception when others then
    assert sqlerrm = 'not_found', 'stranger get: ' || sqlerrm;
  end;
  begin
    perform public.agent_call(w, 'set_status', jsonb_build_object('id', stranger, 'status', 'offer'));
    raise exception 'FAIL: moved a stranger application';
  exception when others then
    assert sqlerrm = 'not_found', 'stranger set: ' || sqlerrm;
  end;
  begin
    perform public.agent_call(w, 'update_application',
      jsonb_build_object('id', new_id, 'fields', '{"cv_id":"44444444-4444-4444-8444-444444444444"}'::jsonb));
    raise exception 'FAIL: foreign cv accepted';
  exception when others then
    assert sqlerrm = 'invalid_cv', 'cv: ' || sqlerrm;
  end;

  -- An edit must change something, and links must be web links
  begin
    perform public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', '{"user_id":"x"}'::jsonb));
    raise exception 'FAIL: empty update accepted';
  exception when others then
    assert sqlerrm = 'empty_update', 'empty: ' || sqlerrm;
  end;
  begin
    perform public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', '{"url":"javascript:alert(1)"}'::jsonb));
    raise exception 'FAIL: non-web link accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.agent_call(w, 'update_application', jsonb_build_object('id', new_id, 'fields', jsonb_build_object('notes', repeat('x', 5001))));
    raise exception 'FAIL: notes over 5000 accepted';
  exception when check_violation then null;
  end;

  -- No deletion tool
  begin
    perform public.agent_call(w, 'delete_application', jsonb_build_object('id', new_id));
    raise exception 'FAIL: delete tool exists';
  exception when others then
    assert sqlerrm = 'unknown_tool', 'delete: ' || sqlerrm;
  end;

  res := public.agent_call(r, 'list_cvs');
  assert jsonb_array_length(res) = 3, 'cvs: ' || res;
  raise notice 'agent_access: all checks passed';
end;
$$;

reset role;

-- Journal: three writes, signed by the key's name.
do $$
begin
  assert (select count(*) from public.agent_activity where agent = 'Claude') = 4,
    'journal count ' || (select count(*) from public.agent_activity);
  assert (select count(*) from public.status_events where actor = 'Claude') = 2, 'actor on status events';
  -- Changes made by the person keep a null actor. (Here every call shares one
  -- transaction, so clear the agent name agent_call set for it.)
  perform set_config('herbarium.actor', '', true);
  update public.applications set status = 'offer' where company = 'Agent Labs';
  assert (select actor from public.status_events where status = 'offer'
          and application_id = (select id from public.applications where company = 'Agent Labs')) is null,
    'human change got an actor';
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
