-- Daily rollups can outlive the raw activity log. Tie their lifetime to the
-- workspace for both support erasure and scheduled purges. Soft deletes keep
-- their summaries until the workspace is permanently removed.
ALTER TABLE public.growth_activity_daily
  ADD CONSTRAINT growth_activity_daily_workspace_id_fkey
  FOREIGN KEY (workspace_id) REFERENCES public.workspaces (id)
  ON DELETE CASCADE NOT VALID;

-- Earlier purges left summaries behind. Enforce new writes before cleanup.
DELETE FROM public.growth_activity_daily d
WHERE NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = d.workspace_id);

ALTER TABLE public.growth_activity_daily
  VALIDATE CONSTRAINT growth_activity_daily_workspace_id_fkey;
