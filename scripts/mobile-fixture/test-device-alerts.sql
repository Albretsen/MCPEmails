-- In-memory rehearsal only. Exercise the real registration RPC, including
-- removal of pending work when a provider replaces a token.
begin;
do $$
declare
  sid uuid:=gen_random_uuid(); uid uuid:=gen_random_uuid(); ws uuid:=gen_random_uuid();
  other_ws uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); other_sid uuid:=gen_random_uuid();
  inst uuid:=gen_random_uuid(); box uuid:=gen_random_uuid(); os text;
  d jsonb; hours jsonb:='{"start":1320,"end":420,"zone":"UTC"}';
begin
  insert into auth.sessions(id,user_id) values(sid,uid),(other_sid,other_user);
  insert into public.workspace_members values(uid,ws),(uid,other_ws),(other_user,ws);
  insert into public.inboxes values(box);
  foreach os in array array['ios','android'] loop
    d:=jsonb_build_object('session',sid,'user',uid,'workspace',ws,'installation',inst,
      'fingerprint','digest','ciphertext','sealed','platform',os,'mailbox',box);
    perform public.mobile_push('register',d);
    assert public.mobile_device_alert(d||hours||'{"action":"set"}')=hours;
    assert public.mobile_device_alert(d||'{"action":"test"}')='"sealed"'::jsonb;
    perform public.mobile_push('register',d);
    assert public.mobile_device_alert(d||'{"action":"get"}')=hours;
    insert into public.send_approvals(id,workspace_id,inbox_id,revision,status) values(gen_random_uuid(),ws,box,1,'pending');
    assert exists(select from mobile_push_private.outbox where installation=inst);
    d:=d||'{"fingerprint":"rotated","ciphertext":"new"}';
    perform public.mobile_push('register',d);
    assert not exists(select from mobile_push_private.outbox where installation=inst);
    assert public.mobile_device_alert(d||'{"action":"get"}')=hours, 'schedule lost on rotation';
    assert public.mobile_device_alert(d||'{"action":"test"}') is null, 'rotation reset test throttle';
    assert public.mobile_device_alert(d||'{"action":"set","zone":null}')='{}'::jsonb;
    perform public.mobile_push('register',d||'{"fingerprint":"third"}');
    assert public.mobile_device_alert(d||'{"action":"get"}')='{}'::jsonb;
    perform public.mobile_device_alert(d||hours||'{"action":"set"}');
    perform public.mobile_push('register',d||jsonb_build_object('workspace',other_ws));
    assert not exists(select from mobile_push_private.quiet);
    perform public.mobile_push('register',d);
    perform public.mobile_device_alert(d||hours||'{"action":"set"}');
    perform public.mobile_push('register',d||jsonb_build_object('user',other_user,'session',other_sid));
    assert not exists(select from mobile_push_private.quiet);
    perform public.mobile_push('register',d);
    perform public.mobile_device_alert(d||hours||'{"action":"set"}');
    perform public.mobile_push('remove',d);
    assert not exists(select from mobile_push_private.quiet);
    assert not exists(select from mobile_push_private.device);
  end loop;
end $$;
rollback;
