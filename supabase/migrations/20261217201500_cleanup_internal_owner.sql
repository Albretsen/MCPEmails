-- Only the service may verify rollout identity. An editable profile email
-- and an analytics match on a plus alias are insufficient for mail actions.
create function public.cleanup_internal_owner(p_workspace_id uuid, p_owner_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspaces w
    join auth.users a on a.id = w.owner_id
    join public.users u on u.id = a.id
    where w.id = p_workspace_id and w.owner_id = p_owner_id
      and w.deleted_at is null and w.subscription_cleanup_enabled
      and u.deleted_at is null and a.deleted_at is null
      and a.email_confirmed_at is not null
      and (a.banned_until is null or a.banned_until <= now())
      and lower(a.email) = lower(u.email)
      and (lower(a.email) = any(public.internal_account_emails())
        or lower(a.email) like '%@mcpemails.com' or lower(a.email) like '%@mcpemails.dev')
  )
$$;
revoke all on function public.cleanup_internal_owner(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cleanup_internal_owner(uuid, uuid) to service_role;
