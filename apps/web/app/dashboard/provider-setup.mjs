// Forcing Microsoft consent can show unrelated grants previously given to
// this client. Let Microsoft ask for missing scopes after account selection.
export function authorizationOptions(provider, account) {
  if (provider === 'graph') return {prompt:'select_account'};
  return {prompt:'consent', access_type:'offline', ...(account ? {login_hint:account} : {})};
}

// Approval allows starting a new OAuth connection only. Workspace rollout,
// provider consent, key permissions and existing grants remain independent.
export function canAddProvider(provider, status) {
  return provider !== 'google' || status === 'approved';
}

export function setupProviders(enabled, status) {
  return {
    providers: enabled.filter(id => canAddProvider(id,status)),
    googleComingSoon: enabled.includes('google') && !canAddProvider('google',status)
      ? status || 'available' : false,
  };
}

export function eligible(ctx, product) {
  if (!ctx?.operator || !ctx.keys.length) return false;
  if (product === 'calendar') return ctx.rollout.calendar('google','');
  if (product === 'contacts') return ctx.rollout.contact('google');
  return false;
}

export async function accessStatus(ctx, product) {
  if (!eligible(ctx,product)) return 'unavailable';
  if (ctx.rollout.googleApproved === true) return 'approved';
  const {data,error}=await ctx.db.from('google_early_access').select('approved_at')
    .match({...ctx.owner,product}).maybeSingle();
  if (error) return 'unavailable';
  return data?.approved_at ? 'approved' : data ? 'pending' : 'available';
}

export async function canConnect(ctx, product, provider) {
  return provider !== 'google' || canAddProvider(provider,await accessStatus(ctx,product));
}

export async function applyForAccess(ctx, product) {
  if (!eligible(ctx,product)) return false;
  const {error}=await ctx.db.from('google_early_access').insert({...ctx.owner,product});
  // Retrying a request must never overwrite a decision.
  return !error || (error.code === '23505' && ['pending','approved'].includes(await accessStatus(ctx,product)));
}
