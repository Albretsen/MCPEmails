import { t } from '../i18n/index.ts';
import { Touch, space } from '../ui/Touch';
import { File } from 'expo-file-system';
import { SymbolView } from '../ui/Symbol';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { size } from '../drafts/words';
import { ErrorText } from '../ui/Air';
import { maxBytes, maxFiles } from './attachmentProtocol';
import { files } from './fixture';
import { inlineType, previewFile, type LocalFile, type LocalFiles } from './localFiles';
import { FileMark, fileRow, Preparing, RemoveFile, useAdding } from './AddFiles';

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
  /** The form that photos and files are on their way to. */
  form: string;
  add: () => void;
  /** Why the email can’t be saved with these files, or which one was not added. `name`: the file it is about. */
  problem?: { name?: string; reason: string } | null;
};

export function Files({ local, names, setNames, show, form, add, problem }: Props) {
  const air = useAttention();
  const { open, photos, failed } = useAdding(form);
  const working = local.busy || !!open || !!photos.length;
  const full = names.length >= maxFiles;
  const wrong = problem?.reason ?? (failed ? t('Couldn’t add a file. Check your connection and try again, or choose another one.') : undefined);
  return (
    <View style={{ gap: space[8] }}>
      <Text accessibilityRole="header" style={[s.section, { color: air.body }]}>{t('Attachments')}</Text>
      <View style={[panel, { backgroundColor: air.paper }]}>
        {names.map((name, index) => {
          const file = local.find(name);
          const bytes = local.size(name);
          const color = problem?.name === name ? air.error : air.blue;
          return <View key={name} style={[fileRow.line, { borderBottomColor: air.line }]}>
            <Touch testID={'file-' + index} accessibilityRole="button" accessibilityLabel={t('Preview') + ' ' + name + (bytes ? ', ' + size(bytes) : '')}
              onPress={() => showFile(name, local, show)} style={[fileRow.row, fileRow.grow]}>
              <FileMark picture={file && inlineType(file) === 'image' ? file.uri : undefined} />
              <View style={fileRow.grow}>
                <Text style={[fileRow.name, { color }]}>{name}</Text>
                {!!bytes && <Text style={[fileRow.detail, { color: air.muted }]}>{size(bytes)}</Text>}
              </View>
            </Touch>
            <RemoveFile id={'remove-file-' + index} label={t('Remove') + ' ' + name}
              onPress={() => setNames(names.filter(value => value !== name))} />
          </View>;
        })}
        <Preparing form={form} />
        <Touch accessibilityRole="button" testID="add-files" disabled={working || full} accessibilityState={{ disabled: working || full, busy: working }} onPress={add}
          style={[fileRow.row, full && { opacity: .45 }]}>
          <View style={s.plus}>{working ? <ActivityIndicator color={air.blue} /> :
            <SymbolView name={{ ios: 'plus', android: 'add' }} size={18} tintColor={air.blue} />}</View>
          <Text style={[s.control, { color: air.blue }]}>{t('Add files')}</Text>
        </Touch>
      </View>
      <View style={{ marginHorizontal: space[4] }}>
        {wrong ? <ErrorText field message={wrong} />
          : <Text style={{ fontSize: 14, color: air.body }}>{t('Up to {count} files, {size} in total.', { count: maxFiles, size: size(maxBytes) })}</Text>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  document: { padding: 22, gap: space[16] },
  filename: { fontSize: 23, fontWeight: '700', letterSpacing: -.5 },
  prose: { fontSize: 17, lineHeight: 25 },
  control: { flexShrink: 1, fontSize: 17 },
  section: { fontSize: 15, fontWeight: '600', marginHorizontal: space[4] },
  row: { flexDirection: 'row', gap: space[12], alignItems: 'center', paddingHorizontal: space[16], paddingVertical: space[12], minHeight: 52 },
  // As wide as the picture of a file, so all names start at the same place.
  plus: { width: 40, alignItems: 'center' },
});
