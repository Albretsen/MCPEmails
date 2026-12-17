-- Only in the disposable PGlite rehearsal.
begin;
do $$
declare
  r text;
  key_hash text := repeat('1',64);
  payload text := repeat('x',64);
begin
  foreach r in array array['anon','authenticated','service_role'] loop
    assert not has_schema_privilege(r,'mobile_browser_private','usage');
    assert not has_function_privilege(r,'mobile_browser_private.production_ready()','execute');
    assert not has_function_privilege(r,'mobile_push_private.production_ready()','execute');
    assert not has_table_privilege(r,'mobile_browser_private.grants','select');
    assert has_function_privilege(r,'public.mobile_browser_handoff(text,text)','execute') = (r='service_role');
  end loop;
  set local role service_role;
  assert public.mobile_browser_handoff(key_hash,payload)='ok';
  assert public.mobile_browser_handoff(key_hash,null)=payload;
  assert public.mobile_browser_handoff(key_hash,null) is null;
  assert public.mobile_browser_handoff(key_hash,payload)='ok';
  reset role;
  update mobile_browser_private.grants set deadline=now()-interval '1 second';
  assert public.mobile_browser_handoff(key_hash,null) is null;
  delete from vault.decrypted_secrets where name='mobile_production_handoff';
  assert public.mobile_browser_handoff(key_hash,payload) is null;
  assert mobile_push_private.production_ready();
end $$;

-- Simulate a worker outage with a live lease, then turn off dispatch.
do $$
declare
  sid uuid:=gen_random_uuid(); uid uuid:=gen_random_uuid(); ws uuid:=gen_random_uuid();
  inst uuid:=gen_random_uuid(); box uuid:=gen_random_uuid();
  job jsonb;
begin
  insert into auth.sessions(id,user_id) values(sid,uid);
  insert into public.workspace_members(user_id,workspace_id) values(uid,ws);
  perform public.mobile_push('register',jsonb_build_object('session',sid,'user',uid,'workspace',ws,
    'installation',inst,'fingerprint','digest','ciphertext','sealed','platform','android'));
  insert into public.send_approvals(id,workspace_id,inbox_id,revision,status)
    values(gen_random_uuid(),ws,box,1,'pending');
  job:=public.mobile_push('claim','{"platforms":["android"]}');
  assert public.mobile_push('verify',job)=to_jsonb('sealed'::text);
  delete from vault.decrypted_secrets where name='mobile_production_push';
  begin
    perform public.mobile_push('verify',job);
    raise exception 'token released after rollback';
  exception when insufficient_privilege then null; end;
  insert into public.send_approvals(id,workspace_id,inbox_id,revision,status)
    values(gen_random_uuid(),ws,box,1,'pending');
  assert (select count(*)=1 from mobile_push_private.outbox);
  update mobile_push_private.outbox set due=now()-interval '1 minute';
  assert (select count(*)=1 from mobile_push_private.outbox where lease is not null and due<=now());
  perform mobile_push_private.maintain();
  assert (select count(*)=1 from public.calls);
  update mobile_push_private.outbox set attempts=4;
  assert (select count(*)=1 from mobile_push_private.outbox where attempts>=4 and due<=now());
  perform mobile_push_private.maintain();
  assert not exists(select from mobile_push_private.outbox);
end $$;
rollback;
