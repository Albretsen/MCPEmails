import { useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Image, Linking, StyleSheet, Text, View } from 'react-native';
import { feedback, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { Mark, Row } from '../settings/Rows';
import { rounded } from '../ui/Air';
import { showAlert } from '../ui/alert';
import { Question } from '../ui/Question';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { phone } from './phone';
import { addFiles, addingTo, addPhotos, leaveOut, onAdding, takePhoto } from './photos';

/** What is on its way into this email. */
export const useAdding = (form: string) => useSyncExternalStore(onAdding, () => addingTo(form));

/** A file at the start of its row: a small picture of a photo, or a paperclip. */
export function FileMark({ picture, working }: { picture?: string; working?: boolean }) {
  const air = useAttention();
  const [broken, setBroken] = useState<string>();
  return <View style={[s.mark, { backgroundColor: air.wash, borderColor: air.line }]}>
    {picture && picture !== broken
      ? <Image source={{ uri: picture }} resizeMode="cover" resizeMethod="resize" onError={() => setBroken(picture)}
        style={[StyleSheet.absoluteFill, working && { opacity: .4 }]} />
      : !working && <SymbolView name={{ ios: 'paperclip', android: 'attach_file' }} size={18} tintColor={air.blue} />}
    {working && <ActivityIndicator color={air.blue} />}
  </View>;
}

/** The rows of photos that are still being made ready. */
export function Preparing({ form }: { form: string }) {
  const air = useAttention();
  return useAdding(form).photos.map(photo => <View key={photo.uri} style={[fileRow.line, { borderBottomColor: air.line }]}>
    <View accessible accessibilityState={{ busy: true }} style={[fileRow.row, fileRow.grow]}>
      <FileMark picture={photo.uri} working />
      <View style={fileRow.grow}>
        <Text style={[fileRow.name, { color: air.body }]}>{t('Photo')}</Text>
        <Text style={[fileRow.detail, { color: air.muted }]}>{t('Getting it ready…')}</Text>
      </View>
    </View>
    <RemoveFile label={t('Remove') + ' ' + t('Photo')} onPress={() => leaveOut(form, photo)} />
  </View>);
}

export function RemoveFile({ id, label, onPress }: { id?: string; label: string; onPress: () => void }) {
  return <Touch testID={id} accessibilityRole="button" accessibilityLabel={label} style={s.remove} onPress={() => { feedback(); onPress(); }}>
    <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline' }} size={21} tintColor={useAttention().error} />
  </Touch>;
}

/** Where a new file comes from. `room` and `count`: the bytes and the files the email still has a place for. */
export function AddFiles({ form, room, count, close }: { form: string; room: number; count: number; close: () => void }) {
  const air = useAttention();
  const from = (open: () => Promise<unknown>) => () => { close(); void open(); };
  const line = <View style={[s.divider, { backgroundColor: air.line }]} />;
  return <Question id="add-question" title={t('Add files')} cancel={close} choices={[{ label: t('Cancel'), id: 'add-cancel', kind: 'quiet', press: close }]}>
    <View style={[rounded, s.sources, { backgroundColor: air.page }]}>
      <Row id="add-library" title={t('Photo library')} end={<View />} icon={<Mark name={{ ios: 'photo.on.rectangle', android: 'photo_library' }} />}
        onPress={from(() => addPhotos(form, room, count))} />
      {line}
      {phone?.camera && <>
        <Row id="add-camera" title={t('Take photo')} end={<View />} icon={<Mark name={{ ios: 'camera', android: 'photo_camera' }} />}
          onPress={from(async () => {
            if (await takePhoto(form, room)) return;
            showAlert(t('Turn on the camera?'), t('Allow the camera for MCPEmails in your phone’s settings. Then you can take a photo here.'), [
              { text: t('Open settings'), onPress: () => void Linking.openSettings() },
              { text: t('Cancel'), style: 'cancel' },
            ]);
          })} />
        {line}
      </>}
      <Row id="add-from-files" title={t('Files')} end={<View />} icon={<Mark name={{ ios: 'folder', android: 'folder' }} />}
        onPress={from(() => addFiles(form, room))} />
    </View>
  </Question>;
}

/** Every file in the form has the same row, also one that is still on its way. */
export const fileRow = StyleSheet.create({
  grow: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: space[12], alignItems: 'center', paddingHorizontal: space[16], paddingVertical: 10, minHeight: 60 },
  name: { fontSize: 17, lineHeight: 22 },
  detail: { fontSize: 14, lineHeight: 19 },
});

const s = StyleSheet.create({
  mark: { width: 40, height: 40, borderRadius: 10, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  remove: { width: 52, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  sources: { overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space[16] },
});
