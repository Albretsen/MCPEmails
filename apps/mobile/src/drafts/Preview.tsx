import { DarkTheme, DefaultTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useState } from 'react';
import { typed, UnsavedProvider } from '../approval/unsaved';
import { UndoCard } from '../attention/DecisionToast';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { SystemTabs, Tab, TabPane } from '../navigation/TabBar';
import { TabHeader } from '../navigation/TabHeader';
import type { TabRoutes } from '../navigation/tabs';
import { ReviewHeader } from '../notifications/OpeningReview';
import { sampleSettings } from '../settings/presentation';
import { Page } from '../settings/Rows';
import { useReducedMotion } from '../ui/Motion';
import { undo } from '../ui/undo.ts';
import type { Ref } from './contract.ts';
import { DraftReview } from './DraftReview';
import { Drafts } from './Drafts';
import { createOutbox } from './outbox.ts';
import { DraftsStore } from './Provider';
import type { DraftScenario } from '../onboarding/entry';
import { sampleRequest } from './sample.ts';
import { createDrafts } from './store.ts';

type Routes = { Tabs: undefined; Draft: Ref };
const Stack = createNativeStackNavigator<Routes>();

/** The Drafts tab with sample data, for a development build without an account. */
export function DraftsPreview({ scenario, exit }: { scenario: DraftScenario; exit: () => void }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const [{ store, outbox, kept }] = useState(() => {
    const store = createDrafts(sampleRequest('sample', scenario), 'sample');
    const kept = typed.for('sample');
    return { store, kept, outbox: createOutbox(store, undo, { kept }) };
  });
  const pages = useNavigationContainerRef<Routes>();
  const [selecting, setSelecting] = useState(false);
  const data = sampleSettings();
  const header = (name: keyof TabRoutes) => <TabHeader data={data} title={t(name)} settings={exit} />;
  const theme = air.dark ? DarkTheme : DefaultTheme;
  const empty = (name: keyof TabRoutes) => <TabPane><Page>{header(name)}</Page></TabPane>;
  // Typed text is still there when the link is opened again, as after a lock.
  return <UnsavedProvider value={kept}><DraftsStore store={store} outbox={outbox} verifyDecisions={false} asked={() => {}} open={ref => pages.navigate('Draft', ref)}>
    <NavigationContainer ref={pages} initialState={{ routes: [{ name: 'Tabs', state: { index: 1, routes:
      [{ name: 'Attention' }, { name: 'Drafts' }, { name: 'Automations' }, { name: 'Activity' }] } }] }}
      theme={{ ...theme, colors: { ...theme.colors, background: air.page, card: air.page, primary: air.blue } }}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'default' }}>
        <Stack.Screen name="Tabs">
          {({ navigation }) => <SystemTabs data={data} reduced={reduced} hidden={selecting}>
            <Tab.Screen name="Attention">{() => empty('Attention')}</Tab.Screen>
            <Tab.Screen name="Drafts">
              {() => <TabPane toast={<UndoCard />}><Drafts header={header('Drafts')} canWrite={data.canWrite} mailboxes={2} selecting={setSelecting}
                reconnect={() => false} open={ref => navigation.navigate('Draft', ref)} /></TabPane>}
            </Tab.Screen>
            <Tab.Screen name="Automations">{() => empty('Automations')}</Tab.Screen>
            <Tab.Screen name="Activity">{() => empty('Activity')}</Tab.Screen>
          </SystemTabs>}
        </Stack.Screen>
        <Stack.Screen name="Draft" layout={({ navigation, children }) => <><ReviewHeader back={navigation.goBack} title={t('Draft')} />{children}</>}>
          {({ navigation, route }) => <DraftReview target={route.params} back={navigation.goBack} openAttention={navigation.goBack} reconnect={() => false} />}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  </DraftsStore></UnsavedProvider>;
}
