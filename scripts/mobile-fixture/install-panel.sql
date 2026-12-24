-- EU staging operator installation only, outside migrations. Supply operator_id through psql.
-- Reinstall atomically to replace the sole operator. No workspace or admin grant.
\set ON_ERROR_STOP on
begin;
set local lock_timeout='3s';
create schema if not exists mobile_fixture_private;
revoke all on schema mobile_fixture_private from public, anon, authenticated;
grant usage on schema mobile_fixture_private to service_role;
create table if not exists mobile_fixture_private.operator (
  singleton boolean primary key check(singleton),
  operator_id uuid not null
);
revoke all on mobile_fixture_private.operator from public, anon, authenticated, service_role;
insert into mobile_fixture_private.operator values(true, :'operator_id'::uuid)
on conflict(singleton) do update set operator_id=excluded.operator_id;

-- The service role has no direct read permission on Auth. Only return the
-- marked synthetic user id, and only for the active, linked panel operator.
create or replace function mobile_fixture_private.fixture_user(candidate uuid)
returns uuid language plpgsql security definer set search_path = pg_catalog as $fn$
declare fixture_id uuid;
begin
  if not exists (
    select from mobile_fixture_private.operator o
    join auth.users a on a.id=o.operator_id
    join auth.identities i on i.user_id=a.id and i.provider='google'
    where o.operator_id=candidate and a.email_confirmed_at is not null
      and a.deleted_at is null and (a.banned_until is null or a.banned_until<=now())
      and not a.is_anonymous and a.email<>'mobile@fixture.invalid'
  ) then raise exception 'Operator unavailable' using errcode='42501'; end if;
  -- Refuse a deployment with the signup notification pipeline configured.
  if exists(select from vault.secrets where name='system_notify_url')
    then raise exception 'Unexpected notification configuration'; end if;
  select id into strict fixture_id from auth.users
    where email='mobile@fixture.invalid' and deleted_at is null
      and raw_app_meta_data->>'fixture'='mobile-v1' for update;
  return fixture_id;
end $fn$;
revoke all on function mobile_fixture_private.fixture_user(uuid) from public, anon, authenticated;
grant execute on function mobile_fixture_private.fixture_user(uuid) to service_role;

-- Only a scheduled decision on one of the four known synthetic approvals
-- can create this record. Never give the dispatcher a pending row.
create or replace function mobile_fixture_private.simulate_schedule()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $fn$
begin
  if current_user='service_role' and new.payload_encrypted and new.payload='{}'::jsonb
    and new.api_key_id is null and new.dispatch_scheduled_send_id is null
    and new.operation='email_send' and new.requested_by=new.decided_by
    and new.decision_note='Staging simulation. No delivery.'
    and exists(select from public.inboxes i join public.users u on u.id=i.owner_user_id
      join public.workspaces w on w.owner_id=u.id and w.id=i.workspace_id
      where u.id=new.requested_by and u.email='mobile@fixture.invalid' and u.deleted_at is null
        and w.id=new.workspace_id and w.deleted_at is null and i.id=new.inbox_id
        and i.email_address ~ '^mobile-[1-4]@fixture[.]invalid$' and i.visibility='private'
        and i.smtp_host is null and i.imap_host is null and i.oauth_access_token is null
        and i.oauth_refresh_token is null and i.imap_password is null) then
    insert into public.scheduled_sends(id,workspace_id,inbox_id,payload,payload_encrypted,send_at,status,error_detail,created_by)
      values(new.id,new.workspace_id,new.inbox_id,'{}',true,new.send_at,'cancelled','mobile-fixture:scheduled',new.requested_by);
  end if;
  return new;
end $fn$;
revoke all on function mobile_fixture_private.simulate_schedule() from public,anon,authenticated;
drop trigger if exists mobile_fixture_schedule on public.send_approvals;
create trigger mobile_fixture_schedule after update of status on public.send_approvals
for each row when (old.status='pending' and new.status='approved' and new.send_at is not null
  and new.id in ('4d428c7b-d616-41b9-8480-778fb53d2791','4d428c7b-d616-41b9-8480-778fb53d2792',
                 '4d428c7b-d616-41b9-8480-778fb53d2793','4d428c7b-d616-41b9-8480-778fb53d2794'))
execute function mobile_fixture_private.simulate_schedule();

create or replace function public.mobile_fixture_panel(p_operator uuid,p_operation text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog, public set lock_timeout='3s' as $fn$
declare
  u uuid;
  w uuid;
  boxes constant uuid[] := array[
    'e0bfa97b-59e1-4dfa-9b8a-3a2923a17001','e0bfa97b-59e1-4dfa-9b8a-3a2923a17002',
    'e0bfa97b-59e1-4dfa-9b8a-3a2923a17003','e0bfa97b-59e1-4dfa-9b8a-3a2923a17004'
  ]::uuid[];
  activity constant uuid[] := array[
    '7ed2d976-b821-4ff5-90e8-5c6b88ad08a5','7ed2d976-b821-4ff5-90e8-5c6b88ad08a6',
    '7ed2d976-b821-4ff5-90e8-5c6b88ad08a7','7ed2d976-b821-4ff5-90e8-5c6b88ad08a8',
    '7ed2d976-b821-4ff5-90e8-5c6b88ad08a9','7ed2d976-b821-4ff5-90e8-5c6b88ad08aa',
    '7ed2d976-b821-4ff5-90e8-5c6b88ad08ab'
  ]::uuid[];
  selected uuid[];
  box_id uuid;
  prop text;
  zone_name text;
begin
  if current_user<>'service_role' then raise exception 'Unavailable' using errcode='42501'; end if;
  u:=mobile_fixture_private.fixture_user(p_operator);
  select id into strict w from public.workspaces where owner_id=u and deleted_at is null for update;
  perform 1 from public.users where id=u and email='mobile@fixture.invalid' and deleted_at is null for update;
  if not found then raise exception 'Missing profile'; end if;
  perform 1 from public.workspace_members where workspace_id=w or user_id=u for update;
  if (select count(*) from public.workspace_members where workspace_id=w or user_id=u)<>1
    or not exists(select from public.workspace_members where workspace_id=w and user_id=u and role='owner')
  then raise exception 'Shared workspace'; end if;
  perform 1 from public.inboxes where workspace_id=w or id=any(boxes) for update;
  if exists(select from public.inboxes where (workspace_id=w or id=any(boxes)) and
    (workspace_id<>w or not id=any(boxes) or owner_user_id is distinct from u
     or email_address<>('mobile-'||array_position(boxes,id)||'@fixture.invalid')
     or imap_password is not null or oauth_access_token is not null or oauth_refresh_token is not null
     or smtp_host is not null or imap_host is not null))
  then raise exception 'Unexpected mailbox'; end if;
  if exists(select from public.push_subscriptions where user_id=u)
  then raise exception 'Remove device subscriptions before using this fixture'; end if;
  if (select count(*) from public.inboxes where workspace_id=w and visibility='private' and id=any(boxes))<>4
    then raise exception 'Missing fixture inboxes'; end if;
  if exists(select from public.send_approvals where workspace_id=w and
    (requested_by is distinct from u or payload is distinct from '{}'::jsonb or payload_encrypted is not true
      or dispatch_scheduled_send_id is not null or api_key_id is not null or operation<>'email_send'
      or request_notice_at is null or reminder_notice_at is null or queued_notice_at is null or failed_notice_at is null))
    then raise exception 'Unexpected approval'; end if;
  if p_operation='access' then return '{"allowed":true}'::jsonb; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>4096
    then raise exception 'Invalid data'; end if;
  foreach prop in array array['name','workspace','label'] loop
    if p_data ? prop and (jsonb_typeof(p_data->prop)<>'string' or length(btrim(p_data->>prop)) not between 1 and 60
      or p_data->>prop ~ '[[:cntrl:]]') then raise exception 'Invalid label'; end if;
  end loop;
  if p_operation in ('mailbox','notifications') then
    select id into strict box_id from public.inboxes where workspace_id=w and owner_user_id=u
      and id=any(boxes) and id::text=p_data->>'inboxId' and deleted_at is null and parked_at is null;
  elsif p_operation is distinct from 'profile' and p_data<>'{}'::jsonb then raise exception 'Unexpected input';
  end if;
  selected:=case p_operation
    when 'failure' then activity[1:1]
    when 'schedule' then activity[2:2]
    when 'history' then activity[3:7]
    when 'arrival' then array['4d428c7b-d616-41b9-8480-778fb53d2794']::uuid[]
    when 'reset' then activity || array['4d428c7b-d616-41b9-8480-778fb53d2791','4d428c7b-d616-41b9-8480-778fb53d2792',
      '4d428c7b-d616-41b9-8480-778fb53d2793','4d428c7b-d616-41b9-8480-778fb53d2794']::uuid[] end;
  if selected is not null then
    delete from public.scheduled_sends where id=any(selected) and workspace_id=w and inbox_id=any(boxes)
      and payload_encrypted and payload='{}'::jsonb and created_by=u and handed_off_at is null and retry_after is null
      and ((status in ('error','cancelled') and sent_at is null) or (status='sent' and id=activity[3]));
    if exists(select from public.scheduled_sends where id=any(selected))
      then raise exception 'Unexpected scheduled send'; end if;
    delete from public.send_approvals where workspace_id=w and inbox_id=any(boxes)
      and (id=any(selected) or reforward_of=any(selected)) and dispatch_scheduled_send_id is null;
  end if;
  case p_operation
  when 'profile' then
    if not (p_data ?& array['name','workspace']) or p_data-array['name','workspace']<>'{}'::jsonb
      then raise exception 'Invalid profile'; end if;
    update public.users set display_name=btrim(p_data->>'name') where id=u;
    update public.workspaces set display_name=btrim(p_data->>'workspace') where id=w;
  when 'mailbox' then
    if not (p_data ?& array['label','status','policy']) or p_data-array['inboxId','label','status','policy']<>'{}'::jsonb
      or coalesce(p_data->>'status','') not in ('active','error')
      or coalesce(p_data->>'policy','') not in ('off','chat','inline','dashboard')
      or (p_data->>'policy'='chat' and not exists(select from public.workspaces where id=w and chat_send_confirm_enabled))
      then raise exception 'Invalid mailbox'; end if;
    update public.inboxes set display_name=btrim(p_data->>'label'),status=p_data->>'status',
      last_error=case when p_data->>'status'='error' then 'Connection expired. Reconnect to resume.' end,
      send_review_mode=p_data->>'policy',send_approval_required=p_data->>'policy' in ('dashboard','inline')
      where id=box_id and workspace_id=w and owner_user_id=u;
  when 'notifications' then
    if not (p_data ?& array['enabled','payloadMode','quietStart','quietEnd','quietTimezone'])
      or p_data-array['inboxId','enabled','payloadMode','quietStart','quietEnd','quietTimezone']<>'{}'::jsonb
      or jsonb_typeof(p_data->'enabled')<>'boolean' or coalesce(p_data->>'payloadMode','') not in ('private','rich')
      then raise exception 'Invalid preferences'; end if;
    zone_name:=p_data->>'quietTimezone';
    if zone_name is not null or p_data->>'quietStart' is not null or p_data->>'quietEnd' is not null then
      if zone_name is null or zone_name !~ '^[A-Za-z0-9_+/-]{1,64}$' or not exists(select from pg_timezone_names where name=zone_name)
        then raise exception 'Invalid zone'; end if;
      foreach prop in array array['quietStart','quietEnd'] loop
        if jsonb_typeof(p_data->prop)<>'number' or p_data->>prop !~ '^[0-9]{1,4}$'
          or (p_data->>prop)::int not between 0 and 1439 then raise exception 'Invalid minute'; end if;
      end loop;
    end if;
    insert into public.push_preferences(user_id,inbox_id,enabled,payload_mode,quiet_start,quiet_end,quiet_timezone)
      values(u,box_id,(p_data->>'enabled')::boolean,p_data->>'payloadMode',
        (p_data->>'quietStart')::int,(p_data->>'quietEnd')::int,zone_name)
      on conflict(user_id,inbox_id) do update set enabled=excluded.enabled,payload_mode=excluded.payload_mode,
      quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,quiet_timezone=excluded.quiet_timezone,updated_at=now();
  when 'snapshot' then null;
  when 'clear' then
    -- Never cancel, retry or modify queued work.
    delete from public.scheduled_sends where workspace_id=w and inbox_id=boxes[4]
     and id=activity[1] and status='error' and retry_after is null and created_by=u and payload_encrypted and payload='{}'
     and handed_off_at is null and sent_at is null;
    delete from public.send_approvals where workspace_id=w and inbox_id=any(boxes)
     and id in ('4d428c7b-d616-41b9-8480-778fb53d2791','4d428c7b-d616-41b9-8480-778fb53d2792',
     '4d428c7b-d616-41b9-8480-778fb53d2793','4d428c7b-d616-41b9-8480-778fb53d2794')
     and status='pending' and dispatch_scheduled_send_id is null;
    update public.inboxes set status='active',last_error=null
     where workspace_id=w and id=any(boxes) and owner_user_id=u and status='error';
  when 'arrival' then
    -- One extra card for foreground refresh tests. Never replace an actual dispatch.
    if not exists(select from public.inboxes where workspace_id=w and id=boxes[1]
      and owner_user_id=u and status='active' and parked_at is null and deleted_at is null)
    then raise exception 'Studio inbox unavailable'; end if;
    insert into public.send_approvals(id,workspace_id,inbox_id,operation,payload,payload_encrypted,summary,
     status,created_at,expires_at,request_notice_at,reminder_notice_at,queued_notice_at,failed_notice_at,requested_by)
    values('4d428c7b-d616-41b9-8480-778fb53d2794',w,boxes[1],'email_send','{}',true,
     '{"subject":"New artwork ready for review","to":["jo@fixture.invalid"],"body":"The blue and green proofs are ready. Which version should we print?","cc":[],"bcc":[],"sendAt":null}',
     'pending',now(),now()+interval '24 hours',now(),now(),now(),now(),u);
  when 'disconnect','restore' then
    update public.inboxes set status=case when p_operation='restore' then 'active' else 'error' end,
      last_error=case when p_operation='disconnect' then 'Connection expired. Reconnect to resume.' end
      where id=boxes[4] and workspace_id=w and owner_user_id=u and deleted_at is null and parked_at is null;
    if not found then raise exception 'Mailbox unavailable'; end if;
  when 'failure','schedule','history' then
    -- Pair the synthetic summary and delivery by ID. Terminal inserts never
    -- enqueue a request notice. Only the operator's selected examples change.
    insert into public.send_approvals(id,workspace_id,inbox_id,operation,payload,payload_encrypted,summary,
      status,created_at,expires_at,request_notice_at,reminder_notice_at,queued_notice_at,failed_notice_at,
      requested_by,decided_by,decided_at,decision_note,send_at)
    select activity[n],w,boxes[b],'email_send','{}',true,
      jsonb_build_object('subject',subject,'to',array[recipient||'@fixture.invalid'],'body',message,
        'cc','[]'::jsonb,'bcc','[]'::jsonb,'sendAt',now()+delivery),
      outcome,now()-age,now()-age+interval '24 hours',now(),now(),now(),now(),u,
      case when outcome<>'expired' then u end,case when outcome<>'expired' then now()-age+interval '3 minutes' end,
      'Staging simulation. No delivery.',now()+delivery
    from (values
      (1,4,'Framing estimate','jo','Can you confirm the quote for six frames?', 'approved',interval '3 hours',interval '-2 hours'),
      (2,2,'Workshop reminder','aya','Doors open at ten. Please bring your portfolio.', 'approved',interval '10 minutes',interval '2 hours'),
      (3,1,'Exhibition catalogue','sam','The final catalogue is ready for printing.', 'approved',interval '6 hours',interval '-5 hours'),
      (4,2,'Studio tour','luca','We can meet in the studio tomorrow.', 'approved',interval '9 hours',interval '-8 hours'),
      (5,1,'New gallery dates','aya','The gallery opens on Friday.', 'approved',interval '1 day',null),
      (6,2,'Budget revision','jo','Can we increase the framing budget?', 'rejected',interval '2 days',null),
      (7,1,'Print collection','sam','Will the prints be available today?', 'expired',interval '3 days',null)
    ) sample(n,b,subject,recipient,message,outcome,age,delivery)
    where activity[n]=any(selected);
    insert into public.scheduled_sends(id,workspace_id,inbox_id,payload,payload_encrypted,send_at,status,
      error_detail,created_by,created_at,updated_at,sent_at)
    select id,w,inbox_id,'{}',true,send_at,
      case id when activity[1] then 'error' when activity[3] then 'sent' else 'cancelled' end,
      case id when activity[1] then 'Temporary delivery failure' when activity[2] then 'mobile-fixture:scheduled' end,
      u,decided_at,case when id=activity[3] then send_at else decided_at end,case when id=activity[3] then send_at end
    from public.send_approvals where workspace_id=w and id=any(selected) and send_at is not null;
  when 'reset' then
    update public.workspaces set display_name='Northlight Studio', chat_send_confirm_enabled=true,
      onboarding_completed_at=now(), onboarding_welcome_shown_at=now(), approval_window_hours=24
    where id=w;
    update public.users set display_name='Mira Vale', signature_title='Studio director', unsubscribed_at=now()
    where id=u;
    insert into public.workspace_mail_settings(workspace_id,ai_instructions,signature_text,updated_by)
    values(w,'Keep project updates concise. Ask before promising a deadline.','Mira Vale · Northlight Studio',u)
    on conflict(workspace_id) do update set ai_instructions=excluded.ai_instructions,
     signature_text=excluded.signature_text,signature_html=null,updated_by=u;
    insert into public.inboxes(id,workspace_id,owner_user_id,visibility,email_address,display_name,
     provider,status,last_error,send_review_mode,send_approval_required,signature_text,signature_enabled)
    select boxes[n],w,u,'private','mobile-'||n||'@fixture.invalid',label,connector,state,
     case when state='error' then 'Connection expired. Reconnect to resume.' end,
     policy,policy in ('dashboard','inline'),'Mira Vale · '||label,true
    from (values (1,'Studio','gmail','active','dashboard'),
                 (2,'Projects','outlook','active','inline'),
                 (3,'Design desk','imap','active','chat'),
                 (4,'Archive','imap','error','off')) sample(n,label,connector,state,policy)
    on conflict(id) do update set display_name=excluded.display_name,status=excluded.status,
     last_error=excluded.last_error,send_review_mode=excluded.send_review_mode,
     send_approval_required=excluded.send_approval_required,parked_at=null,parked_reason=null,
     deleted_at=null,signature_text=excluded.signature_text,signature_enabled=true,
     signature_html=null,visibility='private',everyone_access=null,provider=excluded.provider
     where inboxes.workspace_id=w and inboxes.owner_user_id=u and inboxes.email_address=excluded.email_address;
    if (select count(*) from public.inboxes where workspace_id=w and id=any(boxes))<>4
    then raise exception 'Incomplete inboxes'; end if;

    insert into public.push_preferences(user_id,inbox_id,enabled,payload_mode,quiet_start,quiet_end,quiet_timezone)
    select u,boxes[n],n<>3,case when n=2 then 'rich' else 'private' end,
     case when n=1 then 1320 end,case when n=1 then 420 end,case when n=1 then 'Europe/Oslo' end
    from generate_series(1,4) n
    on conflict(user_id,inbox_id) do update set enabled=excluded.enabled,payload_mode=excluded.payload_mode,
     quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,quiet_timezone=excluded.quiet_timezone,updated_at=now();
    -- Summary only. No usable ciphertext, addresses, provider tokens or queued dispatch.
    insert into public.scheduled_sends(id,workspace_id,inbox_id,payload,payload_encrypted,send_at,status,error_detail,created_by)
    values('7ed2d976-b821-4ff5-90e8-5c6b88ad08a5',w,boxes[4],'{}',true,now()-interval '2 hours',
     'error','Mailbox disconnected before delivery',u);
    insert into public.send_approvals(id,workspace_id,inbox_id,operation,payload,payload_encrypted,summary,
     status,created_at,expires_at,request_notice_at,reminder_notice_at,queued_notice_at,failed_notice_at,requested_by)
    select ('4d428c7b-d616-41b9-8480-778fb53d279'||n)::uuid,w,boxes[b],'email_send','{}',true,
     jsonb_build_object('subject',subject,'to',array[recipient||'@fixture.invalid'],
       'body',message,'cc','[]'::jsonb,'bcc','[]'::jsonb,'sendAt',null),
     'pending',now()-age,now()+interval '24 hours'-age,now(),now(),now(),now(),u
    from (values (1,1,'Spring exhibition shortlist','luca','Could you pick two prints for the spring exhibition by Thursday?',interval '12 minutes'),
     (2,2,'Updated floor plan for the workshop','aya','We moved the tables closer to the windows. Will the new layout work for your workshop?',interval '2 hours'),
     (3,1,'Confirm Friday’s print deadline','sam','Please confirm you can deliver the proof by noon on Friday.',interval '21 hours')) sample(n,b,subject,recipient,message,age);
    if (select count(*) from public.inboxes where workspace_id=w and deleted_at is null and parked_at is null)<>4
     or (select count(*) from public.push_preferences where user_id=u and inbox_id=any(boxes))<>4
     or (select count(*) from public.send_approvals where workspace_id=w and status='pending'
          and request_notice_at is not null and reminder_notice_at is not null
          and dispatch_scheduled_send_id is null and expires_at>now()) not between 3 and 4
     or (select count(*) from public.scheduled_sends where workspace_id=w)<>1
     or not exists(select from public.scheduled_sends where workspace_id=w and inbox_id=boxes[4]
       and id='7ed2d976-b821-4ff5-90e8-5c6b88ad08a5' and status='error' and sent_at is null
       and handed_off_at is null and retry_after is null)
    then raise exception 'Unexpected fixture state'; end if;
  else raise exception 'Invalid operation';
  end case;
-- Return only the small projection the admin editor uses.
  return (
  select json_build_object(
    'name', p.display_name, 'workspace', t.display_name,
    'inboxes', (select json_agg(json_build_object(
      'inboxId', i.id, 'label', i.display_name, 'address', i.email_address,
      'policy', i.send_review_mode, 'status', i.status, 'provider', i.provider,
      'enabled', pref.enabled, 'payloadMode', pref.payload_mode,
      'quietStart', pref.quiet_start, 'quietEnd', pref.quiet_end, 'quietTimezone', pref.quiet_timezone
    ) order by i.email_address) from public.inboxes i
      join public.push_preferences pref on pref.inbox_id=i.id and pref.user_id=u
      where i.workspace_id=w and i.id=any(boxes) and i.owner_user_id=u),
    'pending', coalesce((select json_agg(a.summary->>'subject' order by a.created_at desc)
      from public.send_approvals a where a.workspace_id=w and a.inbox_id=any(boxes)
      and a.status='pending' and a.expires_at>now()), '[]'::json),
    'scheduled', (select count(*) from public.scheduled_sends s where s.workspace_id=w
      and s.inbox_id=any(boxes) and s.status='cancelled' and s.error_detail='mobile-fixture:scheduled'),
    'failed', (select count(*) from public.scheduled_sends s where s.workspace_id=w
      and s.inbox_id=any(boxes) and s.status='error' and s.sent_at is null)
  )::jsonb from public.users p join public.workspaces t on t.owner_id=p.id
    where p.id=u and p.email='mobile@fixture.invalid' and t.id=w
  );
end $fn$;
revoke all on function public.mobile_fixture_panel(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_fixture_panel(uuid,text,jsonb) to service_role;
set local role service_role;
select public.mobile_fixture_panel(:'operator_id'::uuid,'access','{}');
notify pgrst, 'reload schema';
commit;
