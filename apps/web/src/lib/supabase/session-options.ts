// The new German database has a different Auth issuer and signing keys.
// Never treat an older hosted project's session or PKCE verifier as local.
export function sessionOptions() {
  return process.env.NEXT_PUBLIC_APP_ENV === 'staging' &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === 'https://staging.mcpemails.com'
    ? { cookieOptions: { name: 'sb-eustaging-auth-token' } }
    : {};
}
