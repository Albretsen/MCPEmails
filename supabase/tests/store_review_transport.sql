begin;
select plan(1);
do $$
declare
  u uuid := gen_random_uuid();
  w uuid;
  i uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  other_w uuid;
begin
  insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
  select id,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',id::text || '@test.invalid',now(),now(),now(),'{"provider":"email"}','{}'
  from unnest(array[u,other]) id;
  select id into strict w from public.workspaces where owner_id=u;
  select id into strict other_w from public.workspaces where owner_id=other;
  insert into public.inboxes(id,workspace_id,owner_user_id,visibility,provider,email_address,status,
    smtp_host,smtp_security,smtp_port,smtp_tls,imap_password)
  values(i,w,u,'private','imap','apple@store-review.invalid','active',
    'sink.store-review.invalid','tls',465,true,'store-review-no-credential-v1');
  perform private.register_store_review_mailbox(u,w,i);
  perform private.register_store_review_mailbox(u,w,i);
  if has_function_privilege('authenticated','private.register_store_review_mailbox(uuid,uuid,uuid)','EXECUTE') then
    raise exception 'Unprivileged registration allowed';
  end if;
  begin
    update public.inboxes set smtp_host='smtp.example.org',imap_password='a-real-secret' where id=i;
    raise exception 'Credential replacement allowed';
  exception when raise_exception then if sqlerrm <> 'Review mailbox transport is isolated' then raise; end if; end;
  begin
    update public.inboxes set imap_host='imap.example.org',imap_port=993 where id=i;
    raise exception 'IMAP sync allowed';
  exception when raise_exception then if sqlerrm <> 'Review mailbox transport is isolated' then raise; end if; end;
  begin
    insert into public.oauth_states(workspace_id,user_id,provider,state,redirect_uri)
      values(w,u,'gmail',gen_random_uuid()::text,'https://example.invalid');
    raise exception 'OAuth start allowed';
  exception when raise_exception then if sqlerrm <> 'Review mailbox cannot authorize a provider' then raise; end if; end;
  begin
    insert into public.workspace_members(workspace_id,user_id,role) values(other_w,u,'member');
    raise exception 'Foreign membership allowed';
  exception when raise_exception then if sqlerrm <> 'Review membership is isolated' then raise; end if; end;
  begin
    insert into public.workspace_members(workspace_id,user_id,role) values(w,other,'member');
    raise exception 'Foreign invite accepted';
  exception when raise_exception then if sqlerrm <> 'Review membership is isolated' then raise; end if; end;
  -- Disconnect and delete remain possible, but neither releases the isolation.
  update public.inboxes set imap_password=null,status='revoked',deleted_at=now() where id=i;
  begin
    insert into public.inboxes(workspace_id,owner_user_id,visibility,provider,email_address,status)
      values(w,u,'private','gmail','user@example.org','active');
    raise exception 'Replacement mailbox allowed';
  exception when raise_exception then if sqlerrm <> 'Review mailbox transport is isolated' then raise; end if; end;
  delete from public.workspace_members where user_id=u;
  update public.workspaces set deleted_at=now() where id=w;
  -- A regular account can still add and update a mailbox.
  insert into public.inboxes(workspace_id,owner_user_id,visibility,provider,email_address,status)
    values(other_w,other,'private','imap','regular@example.org','active');
  update public.inboxes set smtp_host='smtp.example.org' where workspace_id=other_w;
end $$;
select pass('Isolated mailbox cannot reach a provider, cross workspaces or prevent account deletion');
select * from finish();
rollback;
