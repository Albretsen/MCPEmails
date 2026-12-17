-- One inbox and one attempt per owner per UTC day. Preserve the attempt
-- across opt-outs so toggling cannot bypass the inference budget.
create table public.inbox_reviews (
  user_id uuid primary key references auth.users on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  inbox_id uuid references public.inboxes on delete set null,
  attempted_at timestamptz,
  claim uuid,
  encrypted_review text,
  published_at timestamptz
);
alter table public.inbox_reviews enable row level security;
revoke all on public.inbox_reviews from public, anon, authenticated;
grant all on public.inbox_reviews to service_role;

-- Never trust the JWT email, cached role or a workspace flag alone.
create function public.review_owner(u uuid,w uuid,i uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users a
    join public.users profile on profile.id=a.id and profile.deleted_at is null
    join public.workspaces ws on ws.owner_id=a.id
    join public.workspace_members m on m.workspace_id=ws.id and m.user_id=a.id
    where a.id=u and ws.id=w and ws.deleted_at is null and ws.web_client_enabled
      and m.role='owner' and a.deleted_at is null and a.email_confirmed_at is not null
      and (a.banned_until is null or a.banned_until <= now())
      and public.growth_is_internal_email(a.email)
      -- Reporting also recognizes plus aliases. Require an exact entry or
      -- an owned domain for this unattended capability.
      and (lower(a.email) = any(public.internal_account_emails())
        or lower(a.email) like '%@mcpemails.com' or lower(a.email) like '%@mcpemails.dev')
      and lower(profile.email)=lower(a.email)
      and (i is null or exists (
        select 1 from public.inboxes b where b.id=i and b.workspace_id=w
        and b.deleted_at is null and b.parked_at is null and b.status='active'
        and public.inbox_access_level(b.id,u)='send'
      ))
  )
$$;

create function public.inbox_review_settings(u uuid,w uuid,change_setting boolean,target uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.inbox_reviews;
begin
  if not public.review_owner(u,w,target) then return null; end if;
  if change_setting then
    insert into public.inbox_reviews(user_id,workspace_id,inbox_id) values(u,w,target)
    on conflict(user_id) do update set workspace_id=w,inbox_id=target,claim=null,encrypted_review=null,published_at=null
      where inbox_reviews.workspace_id=w or inbox_reviews.inbox_id is null;
  end if;
  select * into r from public.inbox_reviews where user_id=u;
  if r.inbox_id is null then return jsonb_build_object('inbox_id',null); end if;
  if r.workspace_id <> w then return null; end if;
  return jsonb_build_object('inbox_id',r.inbox_id,'published_at',r.published_at,
    'encrypted',case when public.review_owner(u,w,r.inbox_id) and r.published_at>now()-interval '48 hours'
      then r.encrypted_review end);
end
$$;

create function public.claim_inbox_review()
returns jsonb language sql volatile security definer set search_path = '' as $$
  update public.inbox_reviews r set attempted_at=now(),claim=gen_random_uuid()
  where r.user_id=(
    select user_id from public.inbox_reviews
    where inbox_id is not null and (attempted_at is null or attempted_at < date_trunc('day',now(),'UTC'))
      and public.review_owner(user_id,workspace_id,inbox_id)
    order by attempted_at nulls first,user_id limit 1 for update skip locked
  )
  returning jsonb_build_object('u',user_id,'w',workspace_id,'i',inbox_id,'token',claim)
$$;

-- Opt-out invalidates an in-flight claim even if immediately re-enabled.
create function public.check_inbox_review(u uuid,w uuid,i uuid,token uuid,encrypted text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if i is null or not public.review_owner(u,w,i) then return false; end if;
  perform 1 from public.inbox_reviews where user_id=u and workspace_id=w and inbox_id=i
    and claim=token and attempted_at > now()-interval '3 minutes' for update;
  if not found then return false; end if;
  if encrypted is not null then
    update public.inbox_reviews set encrypted_review=encrypted,published_at=now(),claim=null where user_id=u;
  end if;
  return true;
end
$$;

create function public.dispatch_inbox_review()
returns void language plpgsql security definer set search_path = '' as $$
declare secret text; base text; headers jsonb;
begin
  update public.inbox_reviews set encrypted_review=null,claim=null,inbox_id=null,published_at=null
    where (inbox_id is null and encrypted_review is not null)
       or (inbox_id is not null and not public.review_owner(user_id,workspace_id,inbox_id));
  update public.inbox_reviews set encrypted_review=null,published_at=null
    where published_at < now()-interval '48 hours';
  if extract(hour from now() at time zone 'UTC') < 7 or not exists (
    select 1 from public.inbox_reviews where inbox_id is not null
      and (attempted_at is null or attempted_at < date_trunc('day',now(),'UTC'))
  ) then return; end if;
  base := public._functions_base_url();
  select decrypted_secret into secret from vault.decrypted_secrets where name='dispatch_secret';
  if nullif(secret,'') is null or base is null then return; end if;
  headers := jsonb_build_object('Content-Type','application/json','X-Dispatch-Secret',secret);
  if public._app_base_url()='https://staging.mcpemails.com' or exists (
    select 1 from vault.decrypted_secrets where name='mailbox_execution_region' and decrypted_secret='eu-central-1'
  ) then headers := headers || '{"x-region":"eu-central-1"}'::jsonb; end if;
  perform net.http_post(url:=base || '/client-api/inbox-review/dispatch',headers:=headers,
    body:='{}'::jsonb,timeout_milliseconds:=90000);
end
$$;

revoke execute on function public.review_owner(uuid,uuid,uuid),
  public.inbox_review_settings(uuid,uuid,boolean,uuid),public.claim_inbox_review(),
  public.check_inbox_review(uuid,uuid,uuid,uuid,text),public.dispatch_inbox_review()
  from public, anon, authenticated;
grant execute on function public.inbox_review_settings(uuid,uuid,boolean,uuid),
  public.claim_inbox_review(),public.check_inbox_review(uuid,uuid,uuid,uuid,text) to service_role;
select cron.schedule('internal-inbox-review','*/5 * * * *','select public.dispatch_inbox_review()');
