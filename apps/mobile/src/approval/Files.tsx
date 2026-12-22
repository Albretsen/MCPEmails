import { t } from '../i18n/index.ts';
import { Touch, space } from '../ui/Touch';
import { File } from 'expo-file-system';
import { SymbolView } from '../ui/Symbol';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { files } from './fixture';
import { inlineType, previewFile, type LocalFile, type LocalFiles } from './localFiles';

export function FileContents({ name, asset }: { name: string; asset?: LocalFile }) {
  const air = useAttention();
  const [text, setText] = useState<string>();
  const [failed, setFailed] = useState(false);
  const type = asset && inlineType(asset);
  useEffect(() => {
    if (type !== 'text' || !asset) return;
    let active = true;
    void new File(asset.uri).text()
      .then(result => { if (active) setText(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [asset, type]);

  return (
    <View style={[panel, s.document, { backgroundColor: air.paper }]}>
      <SymbolView name={{ ios: 'doc.text', android: 'description' }} size={32} tintColor={air.blue} />
      <Text accessibilityRole="header" style={[s.filename, { color: air.ink }]}>{name}</Text>
      {asset && type === 'image' && !failed ? (
        <Image accessibilityLabel={name} source={{ uri: asset.uri }} resizeMode="contain"
          style={{ width: '100%', aspectRatio: 1 }} onError={() => setFailed(true)} />
      ) : asset && (failed || type === 'system') ? (
        <Touch accessibilityRole="button" testID="open-preview" style={s.row} onPress={() => previewFile(asset)}>
          <Text style={[s.control, { color: air.blue }]}>{t('Open preview')}</Text>
        </Touch>
      ) : asset && text === undefined ? <ActivityIndicator color={air.blue} /> : (
        <Text selectable style={[s.prose, { color: air.ink }]}>{(asset ? text : files[name]) || t('Empty file')}</Text>
      )}
    </View>
  );
}

export async function showFile(name: string, local: LocalFiles, show: (name: string) => void) {
  feedback();
  const file = local.find(name) ?? (local.remote ? await local.download(name) : undefined);
  if (local.remote && !file) return;
  if (file && inlineType(file) === 'system') void previewFile(file);
  else show(name);
}

type Props = {
  local: LocalFiles;
  names: string[];
  setNames: (names: string[]) => void;
  show: (name: string) => void;
};

export function Files({ local, names, setNames, show }: Props) {
  const air = useAttention();
  async function add() {
    const added = await local.pick();
    if (added.length) setNames([...names, ...added]);
  }
  return (
    <View style={{ gap: space[8] }}>
      <Text accessibilityRole="header" style={[s.section, { color: air.body }]}>{t('Attachments')}</Text>
      <View style={[panel, { backgroundColor: air.paper }]}>
        {names.map((name, index) => (
          <View key={name} style={[s.line, { borderBottomColor: air.line }]}>
            <Touch testID={'file-' + index} accessibilityRole="button" accessibilityLabel={t('Preview') + ' ' + name}
              onPress={() => showFile(name, local, show)} style={[s.row, s.grow]}>
              <SymbolView name={{ ios: 'paperclip', android: 'attach_file' }} size={18} tintColor={air.blue} />
              <Text style={[s.grow, s.control, { color: air.blue }]}>{name}</Text>
            </Touch>
            <Touch accessibilityRole="button" testID={'remove-file-' + index}
              accessibilityLabel={t('Remove') + ' ' + name} style={s.remove}
              onPress={() => { feedback(); setNames(names.filter(value => value !== name)); }}>
              <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline' }} size={21} tintColor={air.error} />
            </Touch>
          </View>
        ))}
        <Touch accessibilityRole="button" testID="add-files" disabled={local.busy} onPress={add}
          style={s.row}>
          {local.busy ? <ActivityIndicator color={air.blue} /> :
            <SymbolView name={{ ios: 'plus', android: 'add' }} size={18} tintColor={air.blue} />}
          <Text style={[s.control, { color: air.blue }]}>{t('Add files')}</Text>
        </Touch>
      </View>
      <Text style={[s.hint, { color: air.body }]}>{local.remote ? t('Up to 10 files, 5 MB total. Files upload when you save.') : t('Files stay on this device for the preview.')}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  document: { padding: 22, gap: space[16] },
  filename: { fontSize: 23, fontWeight: '700', letterSpacing: -.5 },
  prose: { fontSize: 17, lineHeight: 25 },
  control: { flexShrink: 1, fontSize: 17 },
  section: { fontSize: 15, fontWeight: '600', marginHorizontal: space[4] },
  hint: { fontSize: 14, marginHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: space[12], alignItems: 'center', paddingHorizontal: space[16], paddingVertical: space[12], minHeight: 52 },
  remove: { width: 52, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
