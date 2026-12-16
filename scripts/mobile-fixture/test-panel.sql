-- Run on a disposable local database after installing the panel with operator_id.
-- Every change rolls back, including the simulated scheduling decision.
\set ON_ERROR_STOP on
begin;
set local role service_role;
select set_config('test.operator', :'operator_id', true) is not null;
do $$
declare
  op uuid:=current_setting('test.operator')::uuid;
  scenario text;
  result jsonb;
  request constant uuid:='4d428c7b-d616-41b9-8480-778fb53d2794';
  workspace uuid;
begin
  perform public.mobile_fixture_panel(op,'reset','{}');
  select workspace_id into strict workspace from public.send_approvals where id='4d428c7b-d616-41b9-8480-778fb53d2791';
  begin
    perform public.mobile_fixture_panel(gen_random_uuid(),'history','{}');
    raise exception 'unknown operator allowed';
  exception when insufficient_privilege then null; end;
  foreach scenario in array array['history','schedule','failure','disconnect','restore'] loop
    begin
      perform public.mobile_fixture_panel(op,scenario,'{"workspace":"injected"}');
      raise exception 'custom input accepted';
    exception when raise_exception then
      if sqlerrm<>'Unexpected input' then raise; end if;
    end;
    perform public.mobile_fixture_panel(op,scenario,'{}');
    result:=public.mobile_fixture_panel(op,scenario,'{}');
    if scenario='disconnect' then assert result#>>'{inboxes,3,status}'='error'; end if;
  end loop;
  assert result#>>'{inboxes,3,status}'='active';
  assert result->>'scheduled'='1' and result->>'failed'='1';
  assert jsonb_array_length(result->'pending')=3;
  assert (select count(*) from public.send_approvals where workspace_id=workspace)=10;
  assert (select count(*) from public.scheduled_sends where workspace_id=workspace)=4;
  perform public.mobile_fixture_panel(op,'arrival','{}');
  update public.send_approvals set status='approved',decided_by=requested_by,decided_at=now(),
    send_at=now()+interval '2 hours',decision_note='Staging simulation. No delivery.' where id=request;
  assert exists(select from public.scheduled_sends where id=request and status='cancelled'
    and error_detail='mobile-fixture:scheduled');
  assert not exists(select from public.scheduled_sends where workspace_id=workspace and
    (status not in ('cancelled','error','sent') or payload<>'{}' or payload_encrypted is not true
      or retry_after is not null or handed_off_at is not null));
  perform public.mobile_fixture_panel(op,'arrival','{}');
  assert not exists(select from public.scheduled_sends where id=request);
  result:=public.mobile_fixture_panel(op,'clear','{}');
  assert jsonb_array_length(result->'pending')=0 and result->>'failed'='0' and result->>'scheduled'='1';
  result:=public.mobile_fixture_panel(op,'reset','{}');
  assert jsonb_array_length(result->'pending')=3 and result->>'failed'='1' and result->>'scheduled'='0';
end $$;
rollback;
