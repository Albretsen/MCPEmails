-- One read for the current member, restricted to the connection's inboxes.
-- Never include message contents or subjects. Only roster lookups need the
-- encrypted shortcuts, mail searches get counts and review boundaries.
create function public.agent_inbox_context(
  p_workspace uuid, p_user uuid, p_ids uuid[], p_selector text,
  p_catalog boolean, p_reminders boolean
) returns table (
  inbox_id uuid, reviewed_through timestamptz, finished_at timestamptz,
  started_at timestamptz, shortcut_count int, shortcuts jsonb,
  due int, waiting int
) language sql stable set search_path='' as $$
  select i.id, m.reviewed_through, m.finished_at, m.started_at,
    coalesce(jsonb_array_length(m.shortcuts),0),
    case when p_catalog then coalesce(m.shortcuts,'[]'::jsonb) else '[]'::jsonb end,
    r.due, r.waiting
  from public.inboxes i
  join public.workspaces w on w.id=i.workspace_id and w.deleted_at is null
  join public.workspace_members wm on wm.workspace_id=w.id and wm.user_id=p_user
  left join public.inbox_memory m on m.workspace_id=w.id and m.user_id=p_user and m.inbox_id=i.id
  left join lateral (
    select count(*) filter(where f.status='due')::int as due,
      count(*) filter(where f.status='pending')::int as waiting
    from public.reminders f
    where p_reminders and f.workspace_id=p_workspace and f.created_by=p_user
      and f.inbox_id=i.id and f.kind='follow_up' and f.status in ('pending','due')
  ) r on true
  where i.workspace_id=p_workspace and i.deleted_at is null and i.parked_at is null
    and i.status='active' and (p_ids is null or i.id=any(p_ids))
    and (p_selector is null or i.id::text=lower(p_selector) or lower(i.email_address)=lower(p_selector))
    and public.inbox_visible_to(i.id,p_user)
    and (m.reviewed_through is not null or m.started_at is not null
      or jsonb_array_length(m.shortcuts)>0 or r.due>0 or r.waiting>0)
$$;
revoke all on function public.agent_inbox_context(uuid,uuid,uuid[],text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.agent_inbox_context(uuid,uuid,uuid[],text,boolean,boolean) to service_role;
