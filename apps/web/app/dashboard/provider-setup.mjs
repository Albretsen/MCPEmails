// New connections only. Existing grants keep their normal rollout checks.
export function canAddProvider(provider) {
  return provider !== 'google';
}

export function setupProviders(enabled) {
  return {
    providers: enabled.filter(canAddProvider),
    googleComingSoon: enabled.includes('google') && !canAddProvider('google'),
  };
}
