import { t } from '../i18n/index.ts';
import { toByteArray } from 'base64-js';
import { randomUUID } from 'expo-crypto';
import { maxBytes, maxFiles, previewMatches, safeName, validFiles, type AttachmentInfo, type EditAttachment } from './attachmentProtocol';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo';
import { useLayoutEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { showAlert } from '../ui/alert';
import { writePreviewCopy } from './previewCopy';
import { files } from './fixture';
import { asName, freeName } from './photoUtils';

export type LocalFile = DocumentPickerAsset;
const preview = requireOptionalNativeModule<{
  previewAsync(uri: string, mime: string): Promise<boolean>;
}>('AirPreview');

function removeCopy(asset: LocalFile) {
  try {
    const file = new File(asset.uri);
    if (file.parentDirectory.uri === new Directory(Paths.cache, 'DocumentPicker').uri) {
      file.delete();
    }
  } catch {
    // Cache may already have been purged.
  }
}

/** Those whose copy is still on the phone. An update of the app moves its folders, so only the name of a copy counts. */
function stillHere(kept: LocalFile[] = []) {
  return kept.flatMap(asset => {
    const copy = new File(Paths.cache, 'DocumentPicker', new File(asset.uri).name);
    return copy.exists ? [{ ...asset, uri: copy.uri }] : [];
  });
}

// A review owns its picker copies. Never put a URI, file contents or native
// object in navigation, activity history or a decision sent to another device.
export type RemoteFiles = {
  attachments: AttachmentInfo[];
  fetch: (id: string, signal: AbortSignal) => Promise<unknown>;
  /** The files of text that isn’t saved yet. Like the text, they stay when a lock takes this screen away. */
  kept?: () => LocalFile[] | undefined;
};

export function useLocalFiles(remote?: RemoteFiles) {
  const fetching = useRef<AbortController | null>(null);
  const assets = useRef<Map<string, LocalFile>>(null!);
  assets.current ??= new Map(stillHere(remote?.kept?.()).map(asset => [asset.name, asset]));
  const mounted = useRef(false);
  const [busy, setBusy] = useState(false);

  function keep(names: string[]) {
    for (const [name, asset] of assets.current) {
      if (!names.includes(name)) {
        assets.current.delete(name);
        removeCopy(asset);
      }
    }
  }

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; fetching.current?.abort(); keep((remote?.kept?.() ?? []).map(({ name }) => name)); };
  }, []);

  const metaOf = (name: string) => remote?.attachments.find(item => item.name === name);
  /** Takes files that were chosen on this phone, each under a name no other file has. */
  function add(chosen: readonly LocalFile[]) {
    const added: string[] = [];
    const refused: string[] = [];
    for (const asset of chosen) {
      const name = freeName(asName(asset.name), [...assets.current.keys(), ...remote ? remote.attachments.map(item => item.name) : Object.keys(files)]);
      const mimeType = asset.mimeType || 'application/octet-stream';
      if (validFiles([{ name, mime: mimeType, base64: 'AA==' }], true)) {
        assets.current.set(name, { ...asset, name, mimeType, size: asset.size ?? new File(asset.uri).size });
        added.push(name);
      } else {
        removeCopy(asset);
        refused.push(asset.name);
      }
    }
    return { added, refused };
  }
  async function download(name: string) {
    const meta = metaOf(name);
    if (!remote || !meta || assets.current.has(name)) return assets.current.get(name);
    if (!mounted.current || fetching.current) return;
    const controller = new AbortController();
    fetching.current = controller;
    setBusy(true);
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const file = await remote.fetch(meta.id, controller.signal);
      if (!mounted.current || controller.signal.aborted || !previewMatches(meta, file)) throw new Error();
      const directory = new Directory(Paths.cache, 'DocumentPicker');
      directory.create({ idempotent: true, intermediates: true });
      const ext = /\.[a-z0-9]{1,12}$/i.exec(name)?.[0] ?? '';
      const copy = new File(directory, randomUUID() + ext);
      const asset = { name, mimeType: meta.mime, uri: copy.uri, size: meta.size, lastModified: Date.now() };
      if (!await writePreviewCopy(copy, toByteArray(file.base64),
        () => mounted.current && !controller.signal.aborted)) throw new Error();
      assets.current.set(name, asset);
      return asset;
    } catch {
      if (mounted.current) showAlert(t('Preview unavailable'), t('Check your connection or reopen the latest draft.'));
    } finally {
      clearTimeout(timeout);
      fetching.current = null;
      if (mounted.current) setBusy(false);
    }
  }

  async function prepare(names: string[]) {
    if (!remote) return undefined;
    if (names.length > maxFiles || busy) throw new Error();
    let bytes = 0;
    const attachments: EditAttachment[] = [];
    for (const name of names) {
      const meta = metaOf(name);
      const asset = assets.current.get(name);
      const file = !meta && asset ? new File(asset.uri) : null;
      bytes += meta?.size ?? file?.size ?? 0;
      if (!mounted.current || bytes > maxBytes) throw new Error();
      if (meta) attachments.push(meta);
      else if (file && asset && file.size > 0) attachments.push({
        name, mime: asset.mimeType || 'application/octet-stream', base64: await file.base64(),
      });
      else throw new Error();
    }
    if (!mounted.current || !validFiles(attachments, true)) throw new Error();
    return attachments;
  }
  return {
    find: (name: string) => assets.current.get(name), keep, add, busy, download, prepare, remote: !!remote,
    /** Whether this file can be shown and sent. */
    has: (name: string) => !!metaOf(name) || assets.current.has(name) || (!remote && Object.hasOwn(files, name)),
    size: (name: string) => (metaOf(name) ?? assets.current.get(name))?.size,
    /** Those of these files that are only on this phone. */
    picked: (names: string[]) => names.flatMap(name => metaOf(name) ? [] : assets.current.get(name) ?? []),
  };
}

export type LocalFiles = ReturnType<typeof useLocalFiles>;

export function inlineType(file: LocalFile) {
  if (/\.(png|jpe?g|webp|heic|heif|bmp|gif)$/i.test(file.name)) return 'image';
  if (/\.(txt|md|csv|tsv|json|log|yaml|yml|xml|html?|css|js|ts|py|sql|ics|eml)$/i.test(file.name)
      || file.mimeType?.startsWith('text/')) {
    if (file.size && file.size <= 500_000) return 'text';
  }
  return 'system';
}

export async function previewFile(asset: LocalFile, onUnavailable?: () => void) {
  const mime = /\.pdf$/i.test(asset.name) ? 'application/pdf' : asset.mimeType || 'application/octet-stream';
  async function open() {
    try {
      if (await preview?.previewAsync(asset.uri, mime)) return;
    } catch {
      // Do not show OS errors containing local paths.
    }
    if (onUnavailable) return onUnavailable();
    showAlert(t('Preview unavailable'), t('This device can’t display that file. You can still keep or remove it.'));
  }
  if (Platform.OS === 'android') {
    if (/\.(apk|apks|aab|xapk|exe|msi|bat|cmd|sh|jar)$/i.test(asset.name) ||
        asset.mimeType === 'application/vnd.android.package-archive') {
      return showAlert(t('Preview unavailable'), t('Installers and executable files can’t be opened here.'));
    }
    if (mime === 'application/pdf') return open();
    return showAlert(t('Open with another app?'), t('The app you choose will be able to read this attachment.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Choose app'), onPress: open },
    ]);
  }
  await open();
}
