// UI only. API routes independently validate the deployment and region.
export function limitedStagingFeatures() {
  return process.env.NEXT_PUBLIC_APP_ENV === 'staging' &&
    (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://wwsstwvvkjfqmuuasecu.supabase.co' ||
     process.env.NEXT_PUBLIC_APP_URL !== 'https://staging.mcpemails.com');
}
