// Construct new headers from trusted values. Never relay caller routing controls.
export function mailEdgeHeaders(key: string, environment = process.env.APP_ENV): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${key}`,
    ...(environment === 'staging' ? { 'x-region': 'eu-central-1' } : {}),
  };
}
