import { testSignInEnabled } from './registration';

export const testMode = __DEV__ && process.env.EXPO_PUBLIC_STAGING_PROJECT_REF === 'eustaging'
  && process.env.EXPO_PUBLIC_SUPABASE_URL === 'https://staging.mcpemails.com'
  && testSignInEnabled(
    __DEV__, process.env.EXPO_PUBLIC_AUTH_ENV, process.env.EXPO_PUBLIC_TEST_SIGN_IN,
  );
