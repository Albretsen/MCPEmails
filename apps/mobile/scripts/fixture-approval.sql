-- Runs after the staging tool's owner, workspace, inbox and subscription locks.
-- Only inert rows can change. Reset can reuse an ID, so match creation time too.
select * into strict item from public.send_approvals
 where workspace_id=w and requested_by=u and inbox_id=any(boxes)
   and inbox_id=(change->>'mailboxId')::uuid and id=(change->>'id')::uuid
   and revision=(change->>'revision')::int and created_at=(change->>'createdAt')::timestamptz
   and status='pending' and expires_at>clock_timestamp()
   and operation='email_send' and payload_encrypted and payload='{}'::jsonb
   and api_key_id is null and dispatch_scheduled_send_id is null
   and request_notice_at is not null and reminder_notice_at is not null
   and queued_notice_at is not null and failed_notice_at is not null
 for update;
if not exists(select from public.inboxes where id=item.inbox_id and workspace_id=w
  and owner_user_id=u and visibility='private' and deleted_at is null and parked_at is null
  and (status='active' or change->>'action'='reject'))
then raise exception 'Mailbox unavailable'; end if;

if change->>'action'='edit' then
  if jsonb_typeof(draft) is distinct from 'object'
    or jsonb_typeof(draft->'to') is distinct from 'array' or jsonb_array_length(draft->'to')=0
    or jsonb_typeof(draft->'cc') is distinct from 'array' or jsonb_typeof(draft->'bcc') is distinct from 'array'
    or exists(select from jsonb_array_elements_text((draft->'to') || (draft->'cc') || (draft->'bcc')) addr
              where addr is null or addr !~* '^[a-z0-9._+%-]+@fixture[.]invalid$')
    or (draft->>'sendAt')::timestamptz<=clock_timestamp()
  then raise exception 'Invalid test draft'; end if;
  -- The existing revision trigger increments once on actual changes.
  update public.send_approvals set summary=summary || draft, send_at=(draft->>'sendAt')::timestamptz
    where id=item.id and workspace_id=w and status='pending' and revision=item.revision;
elsif change->>'action' in ('approve','reject') and draft is null then
  if change->>'action'='approve' and item.send_at<=clock_timestamp()
  then raise exception 'Schedule elapsed'; end if;
  update public.send_approvals
    set status=case change->>'action' when 'approve' then 'approved' else 'rejected' end,
        decided_at=clock_timestamp(),decided_by=u,decision_note='Staging simulation. No delivery.'
    where id=item.id and workspace_id=w and status='pending' and revision=item.revision;
else raise exception 'Invalid action';
end if;
if not found then raise exception 'Approval unavailable'; end if;
