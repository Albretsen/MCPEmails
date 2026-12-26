-- Staging only, like 20261214134313, which made this bucket private while
-- staging served logos through a route of its own. Staging now runs
-- production's code, which links to the public bucket (20260708000000), so an
-- uploaded logo would not show there. Everywhere else this changes nothing.
DO $logos$
BEGIN
  IF public._app_base_url() IS DISTINCT FROM 'https://staging.mcpemails.com' THEN
    RETURN;
  END IF;
  UPDATE storage.buckets SET public = true WHERE id = 'signature-assets';
  DROP POLICY IF EXISTS "Public read signature-assets" ON storage.objects;
  CREATE POLICY "Public read signature-assets" ON storage.objects
    FOR SELECT TO public USING (bucket_id = 'signature-assets');
END
$logos$;
