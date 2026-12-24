import { t } from '../i18n/index.ts';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { SymbolView } from '../ui/Symbol';
import { useEffect, useRef } from 'react';
import { Image, useWindowDimensions, StyleSheet, Text, View } from 'react-native';
import { showAlert } from '../ui/alert';
import { writePreviewCopy } from '../approval/previewCopy';
import { previewFile } from '../approval/localFiles';
import { feedback, panel, useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import { Touch, space } from '../ui/Touch';
import { SetupMark } from '../onboarding/SetupMark';
import { invoicePdf, scenarios, type Scenario } from './scenarios';

const symbols = {
  summary: { ios: 'tray', android: 'inbox' },
  invoice: { ios: 'doc.text', android: 'description' },
  followup: { ios: 'clock', android: 'schedule' },
  reply: { ios: 'arrowshape.turn.up.left', android: 'reply' },
} as const;

function Wisps({ dark }: { dark: boolean }) {
  const src = dark ? require('../ui/wisp-night.png') : require('../ui/wisp-day.png');
  return (
    <View pointerEvents="none" style={styles.sky}>
      <Image accessible={false} source={src} style={[styles.wisp, { left: -117, transform: [{ scaleX: -1 }] }]} />
      <Image accessible={false} source={src} style={[styles.wisp, { right: -110, top: -16 }]} />
    </View>
  );
}

export function Choices({ choose }: { choose: (scenario: Scenario) => void }) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width < 370 || fontScale > 1.15;
  return <>
    {!narrow && <Wisps dark={air.dark} />}
    <View style={styles.intro}>
      <Text accessibilityRole="header" style={[styles.title, { color: air.ink }]}>{t("What would you like your AI to do?")}</Text>
      <Text style={[styles.explanation, { color: air.body }]}>{t("Pick a sample. No inbox needed.")}</Text>
    </View>
    <View style={styles.options}>
      {scenarios.map(item => (
        <Touch key={item.id} testID={'demo-' + item.id} accessibilityRole="button"
          onPress={() => { feedback(); choose(item); }}
          style={[panel, styles.row, { backgroundColor: air.paper }]}>
          <SymbolView name={symbols[item.id]} size={24} tintColor={air.blue} weight="regular" />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.label, { color: air.ink }]}>{t(item.title)}</Text>
            <Text style={[styles.hint, { color: air.muted }]}>{t(item.hint)}</Text>
          </View>
          <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} tintColor={air.muted} size={16} />
        </Touch>
      ))}
    </View>
  </>;
}

function Invoice() {
  const air = useAttention();
  const file = useRef<File | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      try { if (file.current?.exists) file.current.delete(); } catch { /* Temporary cache only. */ }
    };
  }, []);
  function unavailable() {
    if (mounted.current) showAlert(t("Couldn’t open the sample invoice"), t("Try opening the PDF again."), [
      { text: t("Back"), style: 'cancel' }, { text: t("Try again"), onPress: open },
    ]);
  }
  async function open() {
    if (!mounted.current || busy.current) return;
    busy.current = true;
    try {
      const dir = new Directory(Paths.cache, 'DocumentPicker');
      dir.create({ idempotent: true, intermediates: true });
      const pdf = file.current ?? new File(dir, 'demo-' + randomUUID() + '.pdf');
      if (!pdf.exists && !await writePreviewCopy(pdf, invoicePdf(), () => mounted.current)) return;
      file.current = pdf;
      await previewFile({ name: 'Adobe Invoice.pdf', mimeType: 'application/pdf', uri: pdf.uri,
        lastModified: pdf.modificationTime ?? Date.now() }, unavailable);
    } catch {
      unavailable();
    } finally { busy.current = false; }
  }
  return <>
    <Text style={[styles.result, { color: air.ink }]}>{t("Found the December 12 invoice.")}</Text>
    <Touch accessibilityRole="button" accessibilityLabel={t("Preview Adobe Invoice.pdf, $59.99 paid")}
      testID="demo-pdf" onPress={open} style={[panel, styles.row, { backgroundColor: air.wash }]}>
      <SymbolView name={symbols.invoice} size={24} tintColor={air.blue} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[styles.label, { color: air.blue }]}>Adobe Invoice.pdf</Text>
        <Text style={[styles.hint, { color: air.green }]}>{t("$59.99 · Paid")}</Text>
      </View>
      <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} tintColor={air.blue} size={15} />
    </Touch>
  </>;
}

const phoneCopy = {
  summary: t("Connect your inbox here. Ask your assistant to sort mail by priority."),
  invoice: t("Connect your inbox here. Find attachments in your usual AI app."),
  followup: t("Connect your inbox here. Ask your assistant to draft a follow-up."),
  reply: t("Maya Chen · Friday’s design review"),
};

type AnswerProps = { scenario: Scenario; onRegister: () => void; onReview: () => void };

export function Answer({ scenario, onRegister, onReview }: AnswerProps) {
  const air = useAttention();
  const reply = scenario.id === 'reply';
  const summary = scenario.id === 'summary';
  const rows = summary ? [
    [t("Contract renewal"), t("Expires today"), air.error],
    [t("12 newsletters"), t("Consider archiving last week’s issues"), air.green],
    [t("Flight to Copenhagen"), t("Departure moved to 4 PM"), air.blue],
  ] : [
    [t("Maya · 3 days ago"), t("Confirm Friday’s meeting"), air.amber],
    [t("Daniel · Yesterday"), t("Approve the revised estimate"), air.blue],
  ];
  return <>
    <View style={[panel, styles.answer, { backgroundColor: air.paper }]}>
      <View style={styles.context}>
        <SetupMark name="Claude" />
        <SetupMark name="ChatGPT" />
        <Text style={[styles.contextLabel, { color: air.body }]}>{t("In Claude or ChatGPT")}</Text>
      </View>
      <Text accessibilityRole="header" style={[styles.question, { color: air.ink }]}>“{t(scenario.question)}”</Text>
      <View style={[styles.response, { borderColor: air.line }]}>
        {scenario.id === 'invoice' ? <Invoice /> : reply ? (
          <Text style={[styles.result, { color: air.ink }]}>{t("Your reply is ready. Review it on your phone.")}</Text>
        ) : <>
          <Text style={[styles.result, { color: air.ink }]}>{summary ? t("27 emails. I left them in place.") : t("Two people are waiting.")}</Text>
          {rows.map(([heading, detail, color]) => (
            <View key={heading} accessible style={[styles.item, { borderColor: air.line }]}>
              <View style={[styles.dot, { backgroundColor: color }]} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.label, { color: air.ink }]}>{heading}</Text>
                <Text style={[styles.hint, { color: air.body }]}>{detail}</Text>
              </View>
            </View>
          ))}
        </>}
      </View>
    </View>
    <View style={[panel, styles.phone, { backgroundColor: air.paper }]}>
      <View style={styles.context}>
        <Image accessible={false} style={styles.mark}
          source={air.dark ? require('../ui/mark-dark.png') : require('../ui/mark.png')} />
        <Text style={[styles.label, { flex: 1, color: air.ink }]}>{t("MCPEmails on your phone")}</Text>
      </View>
      <Text style={[styles.phoneText, { color: air.body }]}>{phoneCopy[scenario.id]}</Text>
      {reply
        ? <Action testID="demo-review" label={t("Review sample draft")} onPress={() => { feedback(); onReview(); }} />
        : <Action testID="demo-register" label={t("Create account")} onPress={onRegister} />}
    </View>
  </>;
}

const styles = StyleSheet.create({
  sky: { position: 'absolute', top: 34, left: 0, right: 0, opacity: .65 },
  wisp: { position: 'absolute', width: 208, height: 94 },
  intro: { gap: space[12], alignItems: 'center', marginBottom: space[8] },
  explanation: { textAlign: 'center', fontSize: 17, lineHeight: 24, maxWidth: 300 },
  title: { fontWeight: '700', fontSize: 33, letterSpacing: -1.2, textAlign: 'center' },
  options: { gap: space[12] },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space[16], paddingHorizontal: space[20], gap: space[16] },
  label: { fontWeight: '600', fontSize: 17, letterSpacing: -.3 },
  hint: { fontSize: 15, lineHeight: 20 },
  question: { fontSize: 26, fontWeight: '600', letterSpacing: -.75 },
  answer: { padding: space[20], gap: space[16] },
  context: { flexDirection: 'row', gap: space[4], alignItems: 'center' },
  contextLabel: { flex: 1, marginLeft: space[4], fontWeight: '600', fontSize: 16 },
  response: { gap: space[12], paddingTop: space[16], borderTopWidth: StyleSheet.hairlineWidth },
  phone: { gap: space[12], padding: space[16] },
  phoneText: { fontSize: 16, lineHeight: 22 },
  mark: { width: 24, height: 24, marginRight: space[4] },
  result: { fontSize: 19, fontWeight: '600', letterSpacing: -.4 },
  item: { flexDirection: 'row', gap: space[12], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[12] },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
});
