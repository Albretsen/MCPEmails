-- The agent can inspect counts for one authorized mailbox. It never learns
-- anything about other mailboxes, delivery destinations, senders or amounts.
create index invoice_inbox_status on public.invoice_documents(workspace_id,inbox_id,status);
create function public.invoice_status(p_workspace uuid,p_inbox uuid,p_user uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'ready',count(*) filter(where d.status='ready'),
    'review',count(*) filter(where d.status='review'),
    'sent',count(*) filter(where d.status='sent'),
    'skipped',count(*) filter(where d.status='skipped'),
    'duplicate',count(*) filter(where d.status='duplicate'),
    'failed',count(*) filter(where d.status='failed'),
    'sending',count(*) filter(where d.status='sending')
  )
  from public.invoice_documents d
  where d.workspace_id=p_workspace and d.inbox_id=p_inbox
  having exists(
    select 1 from public.workspace_members m
    join public.inboxes i on i.workspace_id=m.workspace_id
    where m.workspace_id=p_workspace and m.user_id=p_user and m.role in ('owner','admin')
      and i.id=p_inbox and i.deleted_at is null and i.parked_at is null and i.status='active'
      and public.inbox_visible_to(p_inbox,p_user)
  )
$$;
revoke all on function public.invoice_status(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.invoice_status(uuid,uuid,uuid) to service_role;

-- Boolean only. No grant to alter approval settings or view rule contents.
create function public.invoice_auto_allowed(p_workspace uuid,p_inbox uuid,p_user uuid,p_revision uuid default null)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.workspace_members m
    join public.inboxes i on i.workspace_id=m.workspace_id
    where m.workspace_id=p_workspace and m.user_id=p_user and m.role in ('owner','admin')
      and i.id=p_inbox and i.deleted_at is null and i.parked_at is null and i.status='active'
      and public.inbox_send_allowed(p_inbox,p_user)
      and (p_revision is null or (
        public.invoice_plan(p_workspace) in ('personal','pro','business') and
        exists(select from public.invoice_collectors c where c.workspace_id=p_workspace
               and c.user_id=p_user and c.revision=p_revision and c.enabled)
      ))
      and not i.send_approval_required and i.send_review_mode='off'
      and not exists(select from public.no_approval_workspace_state s
          where s.workspace_id=p_workspace and s.paused_at is not null)
  )
$$;
revoke all on function public.invoice_auto_allowed(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.invoice_auto_allowed(uuid,uuid,uuid,uuid) to service_role;
