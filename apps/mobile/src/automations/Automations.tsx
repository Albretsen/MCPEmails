import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ReactElement } from 'react';
import { SkyScrollView } from '../attention/SkyScrollView';
import type { AutomationRoutes } from '../navigation/tabs';

// Placeholder. The list replaces this file, the tab around it stays the same.
export function Automations({ header }: {
  workspaceKey: string;
  canManage: boolean;
  navigation: NativeStackNavigationProp<AutomationRoutes, 'AutomationList'>;
  header: ReactElement; // Workspace, title and Settings, as on the other tabs.
}) {
  return <SkyScrollView testID="automations" page>{header}</SkyScrollView>;
}
