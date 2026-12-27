import type { DocumentPickerAsset } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useLayoutEffect, useRef } from 'react';
import { dropFile, foundFile, takeFile } from '../files/folder';
import { fromData, type FileItem } from '../files/loader.ts';
import { fromServer, type OnBytes } from '../files/server.ts';
import { fileOf, isNew, maxBytes, maxFiles, validFiles, type AttachmentInfo, type EditAttachment } from './attachmentProtocol';
import { files } from './fixture';
import { asName, freeName } from './photoUtils';

export type LocalFile = DocumentPickerAsset;

/** Those whose copy is still on the phone. */
function stillHere(kept: LocalFile[] = []) {
  return kept.flatMap(asset => {
    const uri = foundFile(asset.uri);
    return uri ? [{ ...asset, uri }] : [];
  });
}

// A review owns the copies of what was added to it. Never put a URI, file contents or native
// object in navigation, activity history or a decision sent to another device.
export type RemoteFiles = {
  attachments: AttachmentInfo[];
  /** Names the request and the exact version these belong to. */
  version: object;
  fetch: (id: string, signal: AbortSignal, onBytes: OnBytes) => Promise<unknown>;
  /** The files of text that isn’t saved yet. Like the text, they stay when a lock takes this screen away. */
  kept?: () => LocalFile[] | undefined;
};

export function useLocalFiles(remote?: RemoteFiles) {
  const assets = useRef<Map<string, LocalFile>>(null!);
  assets.current ??= new Map(stillHere(remote?.kept?.()).map(asset => [asset.name, asset]));
  const mounted = useRef(false);

  function keep(names: string[]) {
    for (const [name, asset] of assets.current) {
      if (!names.includes(name)) {
        assets.current.delete(name);
        dropFile(asset.uri);
      }
    }
  }

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; keep((remote?.kept?.() ?? []).map(({ name }) => name)); };
  }, []);

  const metaOf = (name: string) => remote?.attachments.find(item => item.name === name);
  const sample = (name: string) => !remote && Object.hasOwn(files, name);
  /** Takes files that were chosen on this phone, wherever they came from, each under a name no other file has.
   * How many there are and how large they may be is for `filesProblem`. */
  function add(chosen: readonly LocalFile[]) {
    const added: string[] = [];
    const refused: string[] = [];
    for (const asset of chosen) {
      const name = freeName(asName(asset.name), [...assets.current.keys(), ...remote ? remote.attachments.map(item => item.name) : Object.keys(files)]);
      const mimeType = asset.mimeType || 'application/octet-stream';
      if (validFiles([{ name, mime: mimeType, bytes: new Uint8Array(1) }], true)) {
        let place = { uri: asset.uri, size: asset.size ?? new File(asset.uri).size };
        try { place = takeFile(asset.uri, name); } catch { /* It can still be sent from where the picker left it. */ }
        assets.current.set(name, { ...asset, name, mimeType, ...place });
        added.push(name);
      } else {
        dropFile(asset.uri);
        refused.push(asset.name);
      }
    }
    return { added, refused };
  }

  /** What the viewer and a row need of a file, whoever has it: the server, this phone or the sample. */
  function item(name: string): FileItem {
    const meta = metaOf(name);
    if (meta) return { key: fileOf(remote!.version, meta.id), name, bytes: meta.size,
      load: fromServer((_, { signal, onBytes }) => remote!.fetch(meta.id, signal, onBytes), '', {}, meta) };
    const asset = assets.current.get(name);
    if (asset) return { key: asset.uri, name, bytes: asset.size ?? null, uri: asset.uri };
    const data = sample(name) ? new TextEncoder().encode(files[name]) : undefined;
    return { key: 'sample/' + name, name, bytes: data?.length ?? null, load: data && fromData(data) };
  }

  async function prepare(names: string[]) {
    if (!remote) return undefined;
    if (names.length > maxFiles) throw new Error();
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
        name, mime: asset.mimeType || 'application/octet-stream', bytes: await file.bytes(),
      });
      else throw new Error();
    }
    if (!mounted.current || !validFiles(attachments, true)) throw new Error();
    return attachments;
  }
  return {
    item, keep, add, prepare, remote: !!remote,
    /** Whether this file can be shown and sent. */
    has: (name: string) => !!metaOf(name) || assets.current.has(name) || sample(name),
    /** For `filesProblem`. */
    sized(name: string) {
      const meta = metaOf(name);
      return { name, size: (meta ?? assets.current.get(name))?.size, added: !meta || isNew(meta) };
    },
    /** Those of these files that are only on this phone. */
    picked: (names: string[]) => names.flatMap(name => metaOf(name) ? [] : assets.current.get(name) ?? []),
  };
}

export type LocalFiles = ReturnType<typeof useLocalFiles>;
