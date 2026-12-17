import { testSignInEnabled } from './registration';

export const testMode = testSignInEnabled(
  __DEV__, process.env.EXPO_PUBLIC_AUTH_ENV, process.env.EXPO_PUBLIC_TEST_SIGN_IN,
);
