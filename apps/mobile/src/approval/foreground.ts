import { AppState, Platform, TurboModuleRegistry, type TurboModule } from 'react-native';
import { checkForeground } from './verification';

// RN's iOS AppState.getCurrentAppState reads UIApplication.applicationState
// on the main queue. AppState.currentState caches the last JS event and can
// still report inactive after a successful LocalAuthentication challenge.
interface NativeState extends TurboModule {
  getCurrentAppState(success: (state: { app_state: string }) => void, error: () => void): void;
}

function readIOSState() {
  return new Promise<string>(resolve => {
    const finish = (state: string) => {
      clearTimeout(timeout);
      resolve(state);
    };
    const timeout = setTimeout(() => finish('unknown'), 1500);
    TurboModuleRegistry.getEnforcing<NativeState>('AppState').getCurrentAppState(
      state => finish(state.app_state), () => finish('unknown'));
  });
}

export function decisionForeground(current: () => boolean) {
  return checkForeground(current, () => AppState.currentState ?? 'unknown', Platform.OS === 'ios' ? readIOSState : undefined);
}
