import { t } from '../i18n/index.ts';
import { dimmed, Touch, space } from '../ui/Touch';
import { SymbolView } from '../ui/Symbol';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { panel, useAttention } from '../attention/theme';
import { fileRow, FileRows, useMarkSize } from '../files/FileRows';
import { fileSize } from '../files/size.ts';
import { SectionHeading } from '../settings/Rows';
import { ErrorText } from '../ui/Air';
import { maxFiles, maxWithNew } from './attachmentProtocol';
import type { LocalFiles } from './localFiles';
import { Preparing, useAdding } from './AddFiles';

type Props = {
  local: LocalFiles;
  names: string[];
  setNames: (names: string[]) => void;
  /** The form that photos and files are on their way to. */
  form: string;
  add: () => void;
  /** Why the email can’t be saved with these files, or which one was not added. `name`: the file it is about. */
  problem?: { name?: string; reason: string } | null;
};

export function Files({ local, names, setNames, form, add, problem }: Props) {
  const air = useAttention();
  const { open, photos, failed } = useAdding(form);
  // As wide as the picture of a file, so all names start at the same place.
  const mark = useMarkSize();
  const working = !!open || !!photos.length;
  const full = names.length >= maxFiles;
  const wrong = problem?.reason ?? (failed ? t('Couldn’t add a file. Check your connection and try again, or choose another one.') : undefined);
  return (
    <View>
      {!!names.length && <SectionHeading title={t('Attachments')} />}
      <View style={[panel, { backgroundColor: air.paper }]}>
        {!!names.length && <View style={[s.line, { borderBottomColor: air.line }]}>
          <FileRows id="file" files={names.map(local.item)} wrong={problem?.name}
            remove={file => setNames(names.filter(name => name !== file.name))} />
        </View>}
        <Preparing form={form} />
        <Touch accessibilityRole="button" testID="add-files" disabled={working || full} accessibilityState={{ disabled: working || full, busy: working }} onPress={add}
          style={[fileRow, full && dimmed]}>
          <View style={{ width: mark, alignItems: 'center' }}>{working ? <ActivityIndicator color={air.blue} /> :
            <SymbolView name={{ ios: 'plus', android: 'add' }} size={18} tintColor={air.blue} />}</View>
          <Text style={[s.control, { color: air.blue }]}>{t('Add files')}</Text>
        </Touch>
      </View>
      {(!!wrong || !!names.length || working) && <View style={s.note}>
        {wrong ? <ErrorText field message={wrong} />
          : <Text style={{ fontSize: 14, lineHeight: 20, color: air.muted }}>{t('Up to {count} files, {size} in total.', { count: maxFiles, size: fileSize(maxWithNew) })}</Text>}
      </View>}
    </View>
  );
}

const s = StyleSheet.create({
  control: { flexShrink: 1, fontSize: 17 },
  note: { marginHorizontal: space[4], marginTop: space[8] },
  line: { borderBottomWidth: StyleSheet.hairlineWidth },
});
