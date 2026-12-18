-- One atomic statement. The check exercises real constraints under a savepoint.
do $review$
declare
  plan jsonb := convert_from(decode('__PLAN__', 'base64'), 'UTF8')::jsonb;
  reviewer jsonb;
  item jsonb;
  u uuid;
  w uuid;
  box uuid;
  address text;
  history boolean;
  stamp timestamptz;
begin
  perform set_config('lock_timeout','3s',true);
  perform pg_advisory_xact_lock(hashtextextended('mcpe-store-review-v1',0));
  if jsonb_array_length(plan) <> 2 then raise exception 'REVIEW_GUARD_PAIR'; end if;
  begin
    for reviewer in select value from jsonb_array_elements(plan) loop
      u := (reviewer->>'user')::uuid;
      w := (reviewer->>'workspace')::uuid;
      box := (reviewer->>'inbox')::uuid;
      address := (reviewer->>'store') || '@store-review.invalid';
      perform 1 from auth.users a join public.users p on p.id=a.id
        join public.workspaces ws on ws.owner_id=p.id
        join public.workspace_members m on m.workspace_id=ws.id and m.user_id=p.id
        where a.id=u and ws.id=w and p.deleted_at is null and ws.deleted_at is null
          and a.email_confirmed_at is not null and a.deleted_at is null and a.banned_until is null
          and not coalesce(a.is_anonymous,false) and not coalesce(a.raw_app_meta_data ? 'fixture',false)
          and lower(a.email)=lower(p.email) and encode(sha256(convert_to(lower(a.email),'UTF8')),'hex')=reviewer->>'email'
          and m.role='owner' and ws.plan='free' and ws.stripe_customer_id is null
        for update of a,p,ws,m;
      if not found then raise exception 'REVIEW_GUARD_OWNER'; end if;
      if exists(select from public.workspace_members where (user_id=u or workspace_id=w) and (user_id<>u or workspace_id<>w))
        or exists(select from public.workspaces where owner_id=u and id<>w)
        or exists(select from public.user_billing b where user_id=u and (b.plan<>'free' or stripe_customer_id is not null or stripe_subscription_id is not null))
        or exists(select from public.workspace_invites where workspace_id=w)
        or exists(select from public.api_keys where workspace_id=w)
        or exists(select from public.inboxes where workspace_id=w and id<>box)
        then raise exception 'REVIEW_GUARD_ISOLATION'; end if;

      if not exists(select from public.inboxes where id=box) then
        if exists(select from public.send_approvals where workspace_id=w)
          or exists(select from public.scheduled_sends where workspace_id=w)
          then raise exception 'REVIEW_GUARD_HISTORY'; end if;
        insert into public.inboxes(id,workspace_id,owner_user_id,visibility,email_address,display_name,
          provider,service,status,send_review_mode,send_approval_required,signature_enabled,
          smtp_host,smtp_port,smtp_security,smtp_tls,imap_password)
        values(box,w,u,'private',address,'Workshop Studio','imap',null,'active','dashboard',true,false,
          'sink.store-review.invalid',465,'tls',true,'store-review-no-credential-v1');
      end if;
      perform 1 from public.inboxes where id=box and workspace_id=w and owner_user_id=u and visibility='private'
        and email_address=address and deleted_at is null and parked_at is null and status='active'
        and provider='imap' and service is null and imap_host is null and imap_port is null and imap_username is null
        and smtp_host='sink.store-review.invalid' and smtp_port=465 and smtp_security='tls' and smtp_tls
        and imap_password='store-review-no-credential-v1' and oauth_access_token is null and oauth_refresh_token is null
        for update;
      if not found then raise exception 'REVIEW_GUARD_MAILBOX'; end if;
      perform private.register_store_review_mailbox(u,w,box);

      for item in select value from jsonb_array_elements(reviewer->'rows') loop
        history := (item->>'slot')::int=2;
        -- Preserve all prior decisions. Replenish only consumed or expired slots.
        if exists(select from public.send_approvals where workspace_id=w and inbox_id=box
            and dedupe_key=item->>'tag' and (history or (status='pending' and expires_at>now()))) then continue; end if;
        -- Older than the production push trigger's five-minute cutoff. All email notices suppressed.
        stamp := now() - (10 + (item->>'slot')::int * 10) * interval '1 minute';
        insert into public.send_approvals(workspace_id,inbox_id,requested_by,operation,status,
          payload,payload_encrypted,summary,dedupe_key,created_at,expires_at,decided_by,decided_at,
          request_notice_at,reminder_notice_at,queued_notice_at,failed_notice_at)
        values(w,box,u,'email_send',case when history then 'rejected' else 'pending' end,
          item->'payload',true,item->'summary',item->>'tag',stamp,stamp+interval '14 days',
          case when history then u end,case when history then stamp+interval '2 minutes' end,
          stamp,stamp,stamp,stamp);
      end loop;
    end loop;
    if not __APPLY__ then raise sqlstate 'ZR058' using message='review check rollback'; end if;
  exception when sqlstate 'ZR058' then
    if sqlerrm <> 'review check rollback' then raise; end if;
  end;
end $review$;
