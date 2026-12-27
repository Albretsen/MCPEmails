-- Register without enrolling. Start after deploying the interactive MCP server.
-- Pause by returning to draft, or conclude with control to end the treatment.
-- OWED: 2027-01-10 Check split, verified exposures, ten-day subscription conversion,
-- checkout starts, immediate retries and annual-savings balance. Wait for mature
-- cohorts before deciding. Use first-cap-experience-readout.sql, not signup stats.
insert into public.experiments (key, name, description, status, variants)
values (
  'first_cap_experience', 'First Free allowance experience',
  'First recorded Free 150-action refusal on eligible non-directory MCP clients. Compare ten-day subscription checkouts per assigned workspace. Keep prices, annual savings assignments and allowance unchanged.',
  'draft',
  '[{"id":"control","label":"Current refusal","weight":50},
    {"id":"resume","label":"Task outcome, UTC reset and how to resume","weight":50}]'::jsonb
)
on conflict (key) do nothing;
