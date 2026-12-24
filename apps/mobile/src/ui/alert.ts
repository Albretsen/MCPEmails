import { AppState } from 'react-native';
import { createAlerts } from './alerts.ts';

export const alerts = createAlerts();
AppState.addEventListener('change', state => alerts.left(state));

/**
 * Asks or tells something. Never the system's own alert: that one stays above
 * the app lock, where its buttons still work. This one is gone when the app is
 * left or its screen closes. That, Android's Back and a tap outside count as Cancel.
 */
export const showAlert = alerts.show;
