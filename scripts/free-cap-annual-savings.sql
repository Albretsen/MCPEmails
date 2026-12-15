-- Register once. Start from Admin > Growth > Experiments after the MCP
-- server is deployed. Re-running this file never resets a running test.
-- Conclude with control to revert. Both arms retain monthly checkout.
insert into public.experiments (key, name, description, status, variants)
values (
  'free_cap_annual_savings', 'Annual savings at the Free action cap',
  'On eligible Free MCP refusals, compare the trailing annual price with both Personal prices together and the savings. Measure seven-day paid annual starts per workspace and overall paid conversion.',
  'draft',
  '[{"id":"control","label":"Trailing annual price","weight":50},
    {"id":"savings","label":"Prices together with annual savings","weight":50}]'::jsonb
)
on conflict (key) do nothing;
