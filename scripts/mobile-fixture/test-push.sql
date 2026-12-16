-- Run ONLY on a disposable local database with stub tables.
\set ON_ERROR_STOP on
begin;
do $$
declare
  sid uuid:=gen_random_uuid(); uid uuid:=gen_random_uuid(); ws uuid:=gen_random_uuid();
  inst uuid:=gen_random_uuid(); aid uuid:=gen_random_uuid(); box uuid:=gen_random_uuid();
  device jsonb:=jsonb_build_object('session',sid,'user',uid,'workspace',ws,'installation',inst,
    'fingerprint','digest','ciphertext','sealed','platform','ios');
  job jsonb;
begin
  assert not has_function_privilege('authenticated','public.mobile_push(text,jsonb)','execute');
  assert not has_function_privilege('anon','public.mobile_push(text,jsonb)','execute');
  insert into auth.sessions(id,user_id) values(sid,uid);
  insert into public.workspace_members(user_id,workspace_id) values(uid,ws);
  set local role service_role;
  perform public.mobile_push('register',device);
  perform public.mobile_push('register',device);
  reset role;
  insert into public.send_approvals(id,workspace_id,inbox_id,revision,status,created_at)
    values(gen_random_uuid(),ws,box,1,'pending',now()-interval '12 minutes');
  assert not exists(select from mobile_push_private.outbox);
  insert into public.send_approvals(id,workspace_id,inbox_id,revision,status) values(aid,ws,box,1,'pending');
  job:=public.mobile_push('claim','{"platforms":["ios"]}');
  assert job->>'id'=aid::text;
  assert job->>'createdAt'=to_jsonb(now())#>>'{}';
  assert public.mobile_push('claim','{"platforms":["ios"]}') is null;
  assert public.mobile_push('verify',job)=to_jsonb('sealed'::text);
  update public.send_approvals set revision=2 where id=aid;
  assert public.mobile_push('verify',job) is null;
  delete from public.send_approvals where id=aid;
  assert not exists(select from mobile_push_private.outbox);
  insert into public.send_approvals(id,workspace_id,inbox_id,revision,status) values(aid,ws,box,1,'pending');
  perform public.mobile_push('register',device||'{"fingerprint":"new"}');
  assert not exists(select from mobile_push_private.outbox);
  assert (select count(*)=1 from mobile_push_private.device);
  delete from auth.sessions where id=sid;
  assert not exists(select from mobile_push_private.device);
end $$;
rollback;
