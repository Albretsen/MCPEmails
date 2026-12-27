import { createHash, createHmac, hkdfSync, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decryptToken, encryptToken } from '../crypto.ts';
import { approvedDigest as digest, approvedVersion as version } from '../../../app/[locale]/dpa/sign/config.mjs';

export type Signer = { userId: string; email: string; preview: boolean };
type Details = { company: string; address: string; name: string; role: string };
export type SigningRecord = Details & Omit<Signer, 'userId'> & {
  id: string; createdAt: string; statement: string; version: string; digest: string; seal: string;
};
const statement = 'I have read and agree to the standard DPA and sign electronically as the authorized representative of the customer named above.';
const sample = 'This is a nonbinding preview. I am testing the signing process only.';

function mac(purpose: string, fields: unknown[]) {
  const key = process.env.ENCRYPTION_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new Error('Signing unavailable');
  const derived = hkdfSync('sha256', Buffer.from(key, 'hex'), 'mcpemails-dpa-v1', purpose, 32);
  return createHmac('sha256', Buffer.from(derived)).update(JSON.stringify(fields)).digest('hex');
}
function matches(input: string, expected: string) {
  return /^[0-9a-f]{64}$/.test(input) && timingSafeEqual(Buffer.from(input), Buffer.from(expected));
}

export async function standardDocument() {
  const source = await readFile(join(process.cwd(), 'public', 'legal', 'mcpemails-dpa-2026-12-27.pdf'));
  if (createHash('sha256').update(source).digest('hex') !== digest) throw new Error('Unapproved agreement');
  return source;
}

function token(signer: Signer, expires: number) {
  return mac('challenge', [signer.userId, signer.email, signer.preview, version, digest, expires]);
}
export function challenge(signer: Signer, now = Date.now()) {
  const expires = now + 3600000;
  return expires + '.' + token(signer, expires);
}
export function current(signer: Signer, body: Record<string, unknown>, now = Date.now()) {
  if (body.version !== version || body.digest !== digest || typeof body.challenge !== 'string') return false;
  const parts = /^(\d{13})\.([a-f0-9]{64})$/.exec(body.challenge);
  return !!parts && +parts[1] > now && matches(parts[2], token(signer, +parts[1]));
}

function field(input: unknown, limit: number) {
  if (typeof input !== 'string' || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(input)) return '';
  const value = input.normalize('NFC').trim().replace(/\s+/gu, ' ');
  return value.length <= limit && /[\p{L}\p{N}]/u.test(value) ? value : '';
}
export function details(body: Record<string, unknown>): Details | null {
  const company = field(body.company, 90);
  const address = field(body.address, 180);
  const name = field(body.name, 70);
  const role = field(body.role, 70);
  if (!company || !address || !name || !role || field(body.signedName, 70) !== name ||
      body.accept !== true || body.authorized !== true) return null;
  return { company, address, name, role };
}

function seal(userId: string, r: Omit<SigningRecord, 'seal'>) {
  return mac('acceptance', [userId, r.id, r.createdAt, r.version, r.digest, r.preview, r.email,
    r.company, r.address, r.name, r.role, r.statement, r.preview ? null : 'Albretsen AS']);
}

export function acceptance(signer: Signer, data: Details) {
  if (!field(signer.email, 254)) throw new RangeError('Unsupported email');
  const record = {
    ...data, id: randomUUID(), createdAt: new Date().toISOString(), email: signer.email,
    preview: signer.preview, statement: signer.preview ? sample : statement, version, digest,
  };
  const signed: SigningRecord = { ...record, seal: seal(signer.userId, record) };
  return { signed, row: { id: signed.id, created_at: signed.createdAt, version,
    user_id: signer.userId, encrypted_record: encryptToken(JSON.stringify(signed)) } };
}

export function retrieve(signer: Signer, row: ReturnType<typeof acceptance>['row']): SigningRecord {
  const r: SigningRecord = JSON.parse(decryptToken(row.encrypted_record));
  if (r.preview !== signer.preview || r.version !== version || r.digest !== digest || r.id !== row.id ||
      row.version !== version || signer.userId !== row.user_id || Date.parse(row.created_at) !== Date.parse(r.createdAt) ||
      !matches(r.seal, seal(signer.userId, r))) throw new Error('Invalid agreement');
  return r;
}
