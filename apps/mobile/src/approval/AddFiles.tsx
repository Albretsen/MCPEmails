import { useSyncExternalStore } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { FileMark, fileRow, RemoveFile } from '../files/FileRows';
import { t } from '../i18n/index.ts';
import { Mark, Row } from '../settings/Rows';
import { rounded } from '../ui/Air';
import { showAlert } from '../ui/alert';
import { Question } from '../ui/Question';
import { rowStyles } from '../ui/JoinedCard';
import { space } from '../ui/Touch';
import { phone } from './phone';
import { addFiles, addingTo, addPhotos, leaveOut, onAdding, takePhoto } from './photos';

/** What is on its way into this email. */
export const useAdding = (form: string) => useSyncExternalStore(onAdding, () => addingTo(form));

/** The rows of photos that are still being made ready. */
export function Preparing({ form }: { form: string }) {
  const air = useAttention();
  return useAdding(form).photos.map(photo => <View key={photo.uri} style={[s.line, { borderBottomColor: air.line }]}>
    <View accessible accessibilityState={{ busy: true }} style={[fileRow, { flex: 1 }]}>
      <FileMark picture={photo.uri} working />
      <View style={rowStyles.copy}>
        <Text style={[rowStyles.name, { color: air.body }]}>{t('Photo')}</Text>
        <Text style={[rowStyles.detail, { color: air.muted }]}>{t('Getting it ready…')}</Text>
      </View>
    </View>
    <RemoveFile name={t('Photo')} onPress={() => leaveOut(form, photo)} />
  </View>);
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

const s = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  sources: { overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space[16] },
});
