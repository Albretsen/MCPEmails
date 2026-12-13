-- Personal review boundaries and encrypted, explicitly saved shortcuts.
-- No message content, search history or automatic execution.
create table public.inbox_memory (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  inbox_id uuid not null references public.inboxes(id) on delete cascade,
  reviewed_through timestamptz,
  finished_at timestamptz,
  started_at timestamptz,
  review_id uuid,
  shortcuts jsonb not null default '[]' check(jsonb_typeof(shortcuts)='array' and jsonb_array_length(shortcuts)<=30),
  primary key(workspace_id,user_id,inbox_id)
);
alter table public.inbox_memory enable row level security;
revoke all on public.inbox_memory from public, anon, authenticated;
grant select,insert,update,delete on public.inbox_memory to service_role;

create function public.personal_inbox_memory(p_workspace uuid,p_user uuid,p_inbox uuid,
  p_action text,p_id uuid default null,p_payload text default null)
returns jsonb language plpgsql set search_path='' as $$
declare
  m public.inbox_memory;
  stamp timestamptz;
  items jsonb;
begin
  if not exists (
    select 1 from public.workspace_members wm join public.inboxes i on i.workspace_id=wm.workspace_id
    join public.workspaces w on w.id=i.workspace_id
    where wm.workspace_id=p_workspace and wm.user_id=p_user and i.id=p_inbox
      and w.deleted_at is null and i.deleted_at is null and i.parked_at is null
      and i.status='active' and public.inbox_visible_to(p_inbox,p_user)
  ) then return jsonb_build_object('error','unavailable'); end if;
  if p_action='status' then
    select * into m from public.inbox_memory where workspace_id=p_workspace and user_id=p_user and inbox_id=p_inbox;
  else
    insert into public.inbox_memory(workspace_id,user_id,inbox_id)
      values(p_workspace,p_user,p_inbox) on conflict do nothing;
    select * into strict m from public.inbox_memory where workspace_id=p_workspace and user_id=p_user and inbox_id=p_inbox for update;
    stamp := clock_timestamp();
    case p_action
    when 'start' then
      if m.review_id is null then
        m.started_at := stamp;
        m.review_id := gen_random_uuid();
      end if;
    when 'finish','discard' then
      if p_id is null or m.review_id is distinct from p_id then return jsonb_build_object('error','stale_review'); end if;
      if p_action='finish' then
        m.reviewed_through := m.started_at;
        m.finished_at := stamp;
      end if;
      m.review_id := null;
      m.started_at := null;
    when 'save','remove','use' then
      if p_action='save' and (p_payload is null or length(p_payload) not between 1 and 8192) then
        return jsonb_build_object('error','invalid');
      end if;
      if p_action='save' and p_id is null then
        if jsonb_array_length(m.shortcuts)>=30 then return jsonb_build_object('error','full'); end if;
        m.shortcuts := m.shortcuts || jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'payload',p_payload,'created_at',stamp));
      else
        if p_id is null or not m.shortcuts @> jsonb_build_array(jsonb_build_object('id',p_id)) then
          return jsonb_build_object('error','missing');
        end if;
        select coalesce(jsonb_agg(case when item->>'id'<>p_id::text then item
          when p_action='use' then item || jsonb_build_object('last_used_at',stamp)
          else item || jsonb_build_object('payload',p_payload) end order by ord),'[]') into items
        from jsonb_array_elements(m.shortcuts) with ordinality as s(item,ord)
        where p_action<>'remove' or item->>'id'<>p_id::text;
        m.shortcuts := items;
      end if;
    else return jsonb_build_object('error','invalid');
    end case;
    update public.inbox_memory set reviewed_through=m.reviewed_through,finished_at=m.finished_at,
      started_at=m.started_at,review_id=m.review_id,shortcuts=m.shortcuts
      where workspace_id=p_workspace and user_id=p_user and inbox_id=p_inbox;
  end if;
  return jsonb_build_object('inbox_id',p_inbox,'reviewed_through',m.reviewed_through,'finished_at',m.finished_at,
    'review_id',m.review_id,'started_at',m.started_at,'shortcuts',coalesce(m.shortcuts,'[]'::jsonb));
end $$;
revoke all on function public.personal_inbox_memory(uuid,uuid,uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function public.personal_inbox_memory(uuid,uuid,uuid,text,uuid,text) to service_role;
