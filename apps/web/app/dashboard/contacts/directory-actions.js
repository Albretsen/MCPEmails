'use server';

import { randomUUID } from 'node:crypto';
import ICAL from 'ical.js';
import { DOMParser } from '@xmldom/xmldom';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookTokenEndpoint } from '@/lib/email-providers/outlook-oauth';
import { context, recordCalendarAudit } from '../calendars/store';
import { contactDav } from '../calendars/custom-dav';
import { mayWrite } from './policy.mjs';
import { validateSnapshot } from '../../../../../supabase/functions/mcp-server/contacts/vcf.ts';
import { discoverBooks } from '../../../../../supabase/functions/mcp-server/contacts/carddav-shared.ts';
import { parseCard, prepareCardDav } from '../../../../../supabase/functions/mcp-server/contacts/carddav-core.ts';
import { readOAuthDirectory, oauthToken } from '../../../../../supabase/functions/mcp-server/contacts/oauth-core.ts';
import { prepareOAuth } from '../../../../../supabase/functions/mcp-server/contacts/oauth-writes.ts';
import { checkChange } from '../../../../../supabase/functions/mcp-server/contacts/write-model.ts';

const config = () => ({env: key => process.env[key], endpoint: outlookTokenEndpoint(), markReadOnly: true});
const parse = text => parseCard(ICAL, text);
const dav = credentials => discoverBooks(credentials, contactDav, text =>
  new DOMParser({onError() { throw new Error(); }}).parseFromString(text,'application/xml'));

async function openBook(id, write = false) {
  const ctx = await context();
  if (!ctx?.operator || typeof id !== 'string') throw new Error();
  const {data: book} = await ctx.db.from('address_book_connections')
    .select('id,provider,api_key_id,secret,writes,grant_revision').match(ctx.owner).eq('id',id).single();
  if (!book || !ctx.rollout.contact(book.provider) || !ctx.keys.some(k => k.id === book.api_key_id)) throw new Error();
  const credentials = JSON.parse(decryptToken(book.secret));
  const editable = book.writes && credentials.write === true && mayWrite(ctx,book.api_key_id,book.provider);
  if (write && !editable) throw new Error();
  async function save(refresh) {
    const secret = encryptToken(JSON.stringify({...credentials,refresh}));
    const {error} = await ctx.db.from('address_book_connections').update({secret})
      .match({...ctx.owner,id,secret:book.secret,grant_revision:book.grant_revision}).select('id').single();
    if (error) throw new Error();
  }
  return {ctx, book, credentials, editable, save};
}

async function readDav(credentials) {
  const client = await dav(credentials);
  const rows = [];
  let partial = client.partial;
  for (const url of client.books) {
    try {
      for (const item of await client.report(url)) {
        try {
          const {name,emails} = parse(item.data);
          for (const email of emails) rows.push({name,email,saved:emails.length === 1});
        } catch { partial = true; }
      }
    } catch { partial = true; }
  }
  return {rows,partial};
}

// Next queues client actions. Start a bounded group on the server and let
// React stream each result separately. Each book still checks its own grant.
export async function loadBooks(ids, remote) {
  if (!Array.isArray(ids) || ids.length > 3 || new Set(ids).size !== ids.length ||
      !ids.every(id => typeof id === 'string')) throw new Error('Invalid address books');
  return ids.map(id => loadBook(id, remote && (!remote.book || remote.book === id) ? remote.query : ''));
}

async function loadBook(id, query = '') {
  try {
    if (typeof query !== 'string' || query.length > 100) throw new Error();
    const {book,credentials,editable,save} = await openBook(id);
    const directory = !!(credentials.directory || credentials.orgContacts);
    // Local filtering never discloses the search term to a provider.
    const result = book.provider === 'vcf' ? {rows: validateSnapshot(credentials.cards)}
      : book.provider === 'carddav' ? await readDav(credentials)
      : await readOAuthDirectory(book.provider, query ? credentials :
        {...credentials,directory:false,orgContacts:false}, save, fetch, query, config());
    const rows = result.rows.filter(r => typeof r.email === 'string' && r.email && typeof r.name === 'string');
    const seen = new Set(), duplicates = new Set();
    for (const r of rows) {
      const key = r.email.toLowerCase();
      if (seen.has(key)) duplicates.add(key);
      seen.add(key);
    }
    return {directory, group:credentials.directoryGroup, partial: !!result.partial || rows.length !== result.rows.length,
      rows: rows.map(({name,email,saved}) => ({name,email,
        editable: editable && saved !== false && !duplicates.has(email.toLowerCase())}))};
  } catch { return {error:true,rows:[]}; }
}

// Dashboard edits are explicit user actions. MCP proposals still require their
// separate single-use review and chat confirmation.
export async function changeContact(id, action, before, after) {
  try {
    const change = {action, currentEmail: before?.email, after};
    checkChange(change);
    const {ctx,book,credentials,save} = await openBook(id,true);
    const prepared = book.provider === 'carddav'
      ? await prepareCardDav(await dav(credentials),change,randomUUID(),parse)
      : await prepareOAuth(book.provider,await oauthToken(book.provider,credentials,save,fetch,config()),change);
    if (prepared.before?.email !== before?.email || prepared.before?.name !== before?.name) return false;
    const fresh = await openBook(id,true);
    if (fresh.book.grant_revision !== book.grant_revision) return false;
    await prepared.apply();
    await recordCalendarAudit(ctx, {create:'contact_created',update:'contact_updated',delete:'contact_deleted'}[action]);
    return true;
  } catch { return false; }
}
