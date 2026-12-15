-- Register once. Start only after mcp-server deployment. Conclude with
-- control to restore the original response. Keep pricing assignments intact.
insert into public.experiments (key, name, description, status, variants)
values (
  'chatgpt_cap_clarity', 'ChatGPT first Free cap refusal',
  'First recorded 150-action refusal from a ChatGPT request. Compare seven-day first positive Stripe payments per eligible workspace. Watch checkout starts, repeat refusals within ten minutes and recovery after reset. Check pricing experiment balance.',
  'draft',
  '[{"id":"control","label":"Current directory response","weight":50},
    {"id":"short","label":"Short refusal with UTC reset","weight":50}]'::jsonb
)
on conflict (key) do nothing;
