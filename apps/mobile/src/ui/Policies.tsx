import { t } from '../i18n/index.ts';
import { useRef, useState } from 'react';
import { Keyboard, Text } from 'react-native';
import { webOrigin } from '../auth/deployment.ts';
import { present } from '../onboarding/browser';
import { ErrorText, useAir } from './Air';
import { haptic } from './haptics';
import { useEvenLines } from './Words';

/** What a person agrees to by creating an account. On every page that can create one. */
export function Policies({ disabled, onOpen }: { disabled?: boolean; onOpen?: () => void }) {
  const air = useAir();
  const even = useEvenLines();
  const opening = useRef(false);
  const [failed, setFailed] = useState(false);

  async function read(path: '/terms' | '/privacy') {
    if (disabled || opening.current) return;
    opening.current = true;
    Keyboard.dismiss();
    onOpen?.();
    setFailed(false);
    try {
      await present(webOrigin + path, 'browser');
    } catch {
      haptic.error();
      setFailed(true);
    } finally {
      opening.current = false;
    }
  }

  return (
    <>
      <Text style={{ color: air.body, textAlign: 'center', fontSize: 15 }}>
        {even(t("By creating an account you agree to our {terms}. Our {privacy} explains how we handle your data."), 15).split(/(\{terms\}|\{privacy\})/).map(part => {
          if (part !== '{terms}' && part !== '{privacy}') return part;
          const terms = part === '{terms}';
          return <Text key={part} accessibilityRole="link" style={{ fontWeight: '600', color: air.blue }}
            onPress={() => read(terms ? '/terms' : '/privacy')}>{terms ? t('Terms') : t('Privacy policy')}</Text>;
        })}
      </Text>
      <ErrorText message={failed ? t("Couldn’t open your browser. Try again.") : null} />
    </>
  );
}
