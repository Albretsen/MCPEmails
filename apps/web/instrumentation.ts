// Standalone EU web server only. Each worker may claim distinct committed jobs.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.EU_DIRECT_STAGING === '1' &&
      process.env.APP_ENV === 'staging' && process.env.NEXT_PHASE !== 'phase-production-build') {
    const { startPushWorker } = await import('./src/lib/mobile/push');
    startPushWorker();
  }
}
