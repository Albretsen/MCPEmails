import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useState } from 'react';
import { useAttention } from '../attention/theme';
import { DecisionToast } from '../attention/DecisionToast';
import type { Activity } from '../attention/model';
import { t } from '../i18n/index.ts';
import { SystemTabs, Tab, TabPane } from '../navigation/TabBar';
import { TabHeader } from '../navigation/TabHeader';
import type { TabRoutes } from '../navigation/tabs';
import { ReviewHeader } from '../notifications/OpeningReview';
import { sampleSettings } from '../settings/presentation';
import { Page } from '../settings/Rows';
import { useReducedMotion } from '../ui/Motion';
import type { Ref } from './contract.ts';
import { DraftReview } from './DraftReview';
import { Drafts } from './Drafts';
import { DraftsStore } from './Provider';
import type { DraftScenario } from '../onboarding/entry';
import { sampleRequest } from './sample.ts';
import { createDrafts } from './store.ts';

const Stack = createNativeStackNavigator<{ Tabs: undefined; Draft: Ref }>();

/** The Drafts tab with sample data, for a development build without an account. */
export function DraftsPreview({ scenario, exit }: { scenario: DraftScenario; exit: () => void }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const [store] = useState(() => createDrafts(sampleRequest('sample', scenario), 'sample'));
  const [selecting, setSelecting] = useState(false);
  const [receipt, setReceipt] = useState<Activity>();
  const data = sampleSettings();
  const header = (name: keyof TabRoutes) => <TabHeader data={data} title={t(name)} settings={exit} />;
  const report = (outcome: string) => setReceipt({ id: 'draft', title: '', mailbox: '', time: '', outcome });
  const toast = receipt && <DecisionToast message={receipt.outcome} activity={receipt} dispatch={() => setReceipt(undefined)} />;
  const theme = air.dark ? DarkTheme : DefaultTheme;
  const empty = (name: keyof TabRoutes) => <TabPane><Page>{header(name)}</Page></TabPane>;
  return <DraftsStore store={store} verifyDecisions={false}>
    <NavigationContainer initialState={{ routes: [{ name: 'Tabs', state: { index: 1, routes:
      [{ name: 'Attention' }, { name: 'Drafts' }, { name: 'Automations' }, { name: 'Activity' }] } }] }}
      theme={{ ...theme, colors: { ...theme.colors, background: air.page, card: air.page, primary: air.blue } }}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'default' }}>
        <Stack.Screen name="Tabs">
          {({ navigation }) => <SystemTabs data={data} reduced={reduced} hidden={selecting}>
            <Tab.Screen name="Attention">{() => empty('Attention')}</Tab.Screen>
            <Tab.Screen name="Drafts">
              {() => <TabPane toast={toast}><Drafts header={header('Drafts')} canWrite={data.canWrite} selecting={setSelecting}
                reconnect={() => false} open={ref => navigation.navigate('Draft', ref)} /></TabPane>}
            </Tab.Screen>
            <Tab.Screen name="Automations">{() => empty('Automations')}</Tab.Screen>
            <Tab.Screen name="Activity">{() => empty('Activity')}</Tab.Screen>
          </SystemTabs>}
        </Stack.Screen>
        <Stack.Screen name="Draft" layout={({ navigation, children }) => <><ReviewHeader back={navigation.goBack} title={t('Draft')} />{children}</>}>
          {({ navigation, route }) => <DraftReview target={route.params} back={navigation.goBack} report={report}
            openAttention={navigation.goBack} reconnect={() => false} />}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  </DraftsStore>;
}
