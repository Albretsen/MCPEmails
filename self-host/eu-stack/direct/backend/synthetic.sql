-- Only the generated fixture. Keep all other workspaces at their default.
UPDATE public.workspaces w SET web_client_enabled = true
WHERE w.id = '00000000-0000-0000-0000-000000000001' AND w.slug = 'eu-staging'
  AND EXISTS (SELECT FROM auth.users u WHERE u.id = w.owner_id AND u.email = 'eustaging@fixture.invalid');
