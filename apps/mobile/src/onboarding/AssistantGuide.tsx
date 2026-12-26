import { t } from '../i18n/index.ts';
import { production } from '../auth/deployment.ts';
import { SetupSky } from './SetupSky';
import { SymbolView } from '../ui/Symbol';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { panel, useAttention } from '../attention/theme';
import { Action, ErrorText, rounded } from '../ui/Air';
import { BrandMark } from '../ui/Brand';
import { haptic } from '../ui/haptics';
import { TextButton } from '../ui/TextButton';
import { Touch } from '../ui/Touch';
import { Sentence, Words } from '../ui/Words';
import { SetupMark } from './SetupMark';
import { commands, stagingServer } from './assistantLinks';
import { desktopInstructions, displayName, instructions, chatGPTExisting } from './instructions';
import type { Assistant } from './model';
import { useShare } from './useShare';

/** Only in the preview without an account. A signed-in person gets AssistantPicker, which knows what is connected. */
export function AssistantGuide({ assistant, next }: { assistant: Assistant; next: () => void }) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const [details, setDetails] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const { share, failed } = useShare();
  const guide = instructions[assistant];
  const name = displayName(assistant);
  const direct = assistant === 'Claude' || assistant === 'ChatGPT' || assistant === 'Muse';
  const directory = assistant === 'ChatGPT' && production;
  const value = guide.command ?? stagingServer;
  const caption = assistant === 'Muse' ? t('Setup prompt') : !guide.command ? t('Server URL') :
    guide.platform === 'Terminal' ? t('Terminal command') : t('Configuration');
  async function send(message: string, full = false) {
    const result = await share(message);
    if (full && result === 'shared') setAttempted(true);
    if (result === 'failed') setDetails(true);
  }
  const shareAll = () => void send(desktopInstructions(assistant), true);
  return (
    <View style={{ flex: 1, backgroundColor: air.page }}>
      <SetupSky />
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={[s.column, { paddingHorizontal: Math.max(22, inset.left, inset.right), paddingBottom: inset.bottom + 14 }]}>
          <View style={s.hero} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[s.tile, { backgroundColor: air.paper }]}>
              <BrandMark size={46} />
            </View>
            <SymbolView name={{ ios: 'link', android: 'link' }} size={23} tintColor={air.blue} />
            <View style={[s.tile, { backgroundColor: air.paper }]}><SetupMark name={assistant} large /></View>
          </View>
          <View style={s.heading}>
            <Words beside={44} page={520} accessibilityRole="header" style={[s.title, { color: air.ink }]}>
              {assistant === 'Other' || assistant === 'API / curl' ? t('Connect an assistant') : t('Connect {name}', { name })}
            </Words>
            <Sentence style={[s.summary, { color: air.body }]}>{guide.intro}</Sentence>
            <Text style={[s.note, { color: air.muted }]}>{t('Preview only · No account changes')}</Text>
          </View>
          <View style={[panel, { backgroundColor: air.paper }]}>
            <View style={s.body}>
              {assistant === 'Claude' ?
                <>
                  <Text style={[s.instruction, { color: air.body }]}>{guide.steps[1]}</Text>
                  <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]}</Text>
                </>
                : directory ? <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]} {guide.steps[1]}</Text>
                : assistant === 'ChatGPT' ? <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]} {chatGPTExisting}</Text>
                : assistant === 'Muse' ? null :
                <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]}</Text>}
              {!directory && (assistant === 'Muse' || assistant === 'ChatGPT' || guide.platform === 'Terminal') &&
                <Text selectable style={[s.code, { color: air.ink }]}>{value}</Text>}
            </View>
            <Touch testID="setup-manual" accessibilityRole="button" accessibilityState={{ expanded: details }}
              style={[s.toggle, { borderColor: air.line }]} onPress={() => { haptic.select(); setDetails(old => !old); }}>
              <Text style={[s.bold, s.flex, { color: air.ink }]}>{details ? t('Hide setup details') : t('Setup details')}</Text>
              <SymbolView name={details ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }}
                size={16} tintColor={air.muted} />
            </Touch>
            {details && <View style={s.body} testID={assistant === 'Claude' ? 'setup-claude-preview' : 'setup-details'}>
              {guide.steps.map((step, i) => <View style={s.row} key={step}>
                <Text style={[s.bold, { color: air.blue }]}>{i + 1}</Text>
                <Text selectable style={[s.flex, s.instruction, { color: air.body }]}>{step}</Text>
              </View>)}
              {!directory && <View style={[s.codePanel, { backgroundColor: air.page }]}>
                <Text style={[s.caption, { color: air.muted }]}>{caption}</Text>
                <Text selectable style={[s.code, { color: air.ink }]}>{value}</Text>
                {assistant === 'Codex' && <Text selectable style={[s.code, { color: air.ink }]}>{commands.Codex}{'\n'}codex mcp login mcpemails</Text>}
                <TextButton label={t('Copy or share')} testID="setup-copy" onPress={() => void send(value)} />
              </View>}
              {(direct || attempted) && <TextButton label={t('Share desktop instructions')} testID="setup-share" onPress={shareAll} />}
            </View>}
          </View>
          <ErrorText message={failed && t('Hold the instructions to copy them.')} />
          <View style={s.footer}>
            {attempted ? <Action testID="setup-next" label={t('Continue')} onPress={next} /> : <>
              {direct ? <Action testID="setup-open-assistant" label={t('Preview setup')} onPress={() => { setAttempted(true); setDetails(true); }} />
                : <Action testID="setup-share" label={t('Share setup instructions')} onPress={shareAll} />}
              <TextButton label={t('Skip for now')} testID="setup-next" onPress={next} />
            </>}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  scroll: { flexGrow: 1, alignItems: 'center' },
  column: { flexGrow: 1, width: '100%', maxWidth: 520, paddingTop: 28, gap: 22 },
  hero: { flexDirection: 'row', gap: 16, alignItems: 'center', justifyContent: 'center' },
  tile: { ...rounded, width: 76, height: 76, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#164882', shadowOpacity: .1, shadowOffset: { width: 0, height: 5 }, shadowRadius: 12, elevation: 2 },
  heading: { gap: 8, alignItems: 'center' },
  title: { fontSize: 30, fontWeight: '700', letterSpacing: -.9, textAlign: 'center' },
  summary: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  body: { padding: 18, gap: 12 },
  instruction: { fontSize: 16, lineHeight: 23 },
  row: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  bold: { fontWeight: '600', fontSize: 16, lineHeight: 23 },
  caption: { fontWeight: '600', fontSize: 14 },
  codePanel: { ...rounded, gap: 8, padding: 12, borderRadius: 14 },
  code: { fontSize: 14, lineHeight: 21, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  toggle: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, minHeight: 54, gap: 12, borderTopWidth: StyleSheet.hairlineWidth },
  footer: { marginTop: 'auto', gap: 4 },
  note: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
