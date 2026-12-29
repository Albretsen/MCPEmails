import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import type { useAuth } from '../auth/useAuth';
import type { Routes } from '../settings/Dashboard';
import type { AppData } from '../settings/contract';
import { t } from '../i18n/index';
import { showAlert } from '../ui/alert';
import { acceptsWebSetup, webSetupLinks, webSetupPage, type WebSetup } from './webSetup';

type Auth = ReturnType<typeof useAuth>;

export function useWebSetup(auth: Auth, blocked: boolean) {
  const [links] = useState(() => webSetupLinks(Platform.OS));
  const link = useSyncExternalStore(links.subscribe, links.current);
  const eligible = acceptsWebSetup(auth, blocked);
  useEffect(() => {
    if (!eligible) { links.clear(); return; }
    let active = true;
    const subscription = Linking.addEventListener('url', ({ url }) => links.receive(url));
    void Linking.getInitialURL().then(url => {
      if (active) links.receive(url ?? null, true);
    }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, [eligible, links]);

  useEffect(() => {
    if (!link) return;
    const timer = setTimeout(link.take, Math.max(0, link.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [link]);

  return eligible ? link : undefined;
}

export function useWebSetupPage(link: WebSetup | undefined, auth: Auth, data: AppData | undefined,
  navigation: NavigationContainerRefWithCurrent<Routes>) {
  useEffect(() => {
    if (!link || !data || !navigation.isReady()) return;
    let current = true;
    void webSetupPage(link, auth, data, value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value))
      .then(page => {
        if (!current || !navigation.isReady() || !link.take() || !page) return;
        if (page === 'mismatch') {
          showAlert(t('Check your account'), t('Use the same MCPEmails account and workspace in your browser and the app.'));
          return;
        }
        const route = navigation.getCurrentRoute();
        if (page.name === 'Setup') {
          if (route?.name !== 'Setup' || route.params.step !== 'mailbox' || !route.params.revisit) {
            navigation.navigate('Setup', page.params);
          }
        } else if (route?.name !== 'Assistants' || route.params?.client !== page.params?.client) {
          navigation.navigate('Assistants', page.params);
        }
      }).catch(() => { if (current) link.take(); });
    return () => { current = false; };
  }, [link, auth, data, navigation]);
}
