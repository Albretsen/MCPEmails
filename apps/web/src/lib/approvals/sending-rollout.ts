// Server-only presentation flags. Exact workspace IDs for canaries, "all" for general rollout.
export function sendingRollout(workspaceId: string, env = process.env) {
  const enabled = (value?: string) => value === 'all' ||
    (!!workspaceId && !!value?.split(',').some(id => id.trim() === workspaceId));
  return {
    web: enabled(env.SENDING_RULE_WEB),
    ios: enabled(env.SENDING_RULE_IOS),
    android: enabled(env.SENDING_RULE_ANDROID),
  };
}

export function mobileRuleFlags({ ios, android }: ReturnType<typeof sendingRollout>) {
  return ios || android ? { sendingRuleV2: { ios, android } } : {};
}
