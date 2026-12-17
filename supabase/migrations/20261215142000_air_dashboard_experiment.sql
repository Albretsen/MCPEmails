-- Safe to apply ahead of the release. Leave the current homepage pilot untouched.
insert into public.experiments (key,name,description,status,variants,retention_goal,retention_window_days)
values ('air_dashboard_v1','Air · Dashboard','Independent dashboard test. One fixed arm per workspace, including all members.',
  'draft','[{"id":"control","label":"Original","weight":50},{"id":"air","label":"Air","weight":50}]'::jsonb,
  'mailbox_activity',7)
on conflict (key) do nothing;
