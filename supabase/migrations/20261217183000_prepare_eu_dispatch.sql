-- Inert for production until the operator sets the Vault routing switch.
-- Keep staging pinned independently of the production rollout and rollback.
DO $patch$
DECLARE
  fn regprocedure;
  src text;
  original constant text := $old$CASE WHEN public._app_base_url() = 'https://staging.mcpemails.com'$old$;
  replacement constant text := $new$CASE WHEN public._app_base_url() = 'https://staging.mcpemails.com'
                      OR (public._app_base_url() = 'https://mcpemails.com' AND EXISTS (
                        SELECT 1 FROM vault.decrypted_secrets
                        WHERE name = 'mailbox_execution_region' AND decrypted_secret = 'eu-central-1'
                      ))$new$;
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
    IF position(original IN src) = 0 OR position('"x-region":"eu-central-1"' IN src) = 0
       OR position('mailbox_execution_region' IN src) > 0
       OR length(src) - length(replace(src, original, '')) <> length(original) THEN
      RAISE EXCEPTION 'Unexpected Edge Function dispatch in %', fn;
    END IF;
    EXECUTE replace(src, original, replacement);
  END LOOP;
END
$patch$;
