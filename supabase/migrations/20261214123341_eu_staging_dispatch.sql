-- Pin the nine Edge Function callers, including every fan-out iteration.
-- Do not touch web dispatchers, schedules, keys, queue predicates or grants.
-- Resolve the same Vault deployment marker as our web dispatchers at run
-- time so a replay before the Vault is seeded also picks up staging.
DO $patch$
DECLARE
  fn regprocedure;
  src text;
  original constant text := 'headers[[:space:]]*:=[[:space:]]*jsonb_build_object\(';
  replacement constant text := $headers$headers := (CASE WHEN public._app_base_url() = 'https://staging.mcpemails.com'
                      THEN '{"x-region":"eu-central-1"}'::jsonb ELSE '{}'::jsonb END)
               || jsonb_build_object($headers$;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.dispatch_inbox_watch()'::regprocedure,
    'public.dispatch_morning_briefs()'::regprocedure,
    'public.dispatch_reminders()'::regprocedure,
    'public.dispatch_scheduled_sends()'::regprocedure,
    'public.dispatch_subscription_followup()'::regprocedure,
    'public.dispatch_triage_rules()'::regprocedure,
    'public.invoke_outlook_token_refresh()'::regprocedure,
    'public.invoke_synthetic_monitor(text,boolean)'::regprocedure,
    'public.emit_system_event(text,jsonb)'::regprocedure
  ] LOOP
    src := pg_get_functiondef(fn);
    IF regexp_count(src, original) <> 1 OR regexp_count(src, 'net\.http_post\(') <> 1 THEN
      RAISE EXCEPTION 'Unexpected Edge Function dispatch in %', fn;
    END IF;
    EXECUTE regexp_replace(src, original, replacement);
  END LOOP;
END
$patch$;
