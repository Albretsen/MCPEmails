'use server';
import { invalidateGrantListings } from '@/lib/mcp/card-listing';
import { redirect } from 'next/navigation';
import { context, recordCalendarAudit } from '../calendars/store';
import { path, loadReview, save, consent, importCards, switchAccess } from './store';
import { defaultLabel, providers, mayConnect } from './policy.mjs';
import { customDav } from '../calendars/custom-dav';
import { cardDavAccount, authenticate } from './carddav.mjs';

import {bookData} from './book-data';

export async function loadAddressBooks() {
  return bookData();
}

export async function saveBookAccess(id,revision,mode) {
  const ctx=await context();
  const dest=await switchAccess(ctx,id,revision,mode).catch(()=>null);
  if (!dest) return null;
  // Provider upgrades must still go through OAuth consent.
  if (dest.startsWith('https://')) redirect(dest);
  return bookData();
}

export async function manageContacts(form) {
  const ctx = await context();
  const get = name => String(form.get(name) ?? '');
  const key = get('key'), provider = get('provider');
  let label = get('label').trim();
  if (!label && ctx?.operator && Object.hasOwn(providers,provider)) {
    const {data,error}=await ctx.db.from('address_book_connections').select('label').match(ctx.owner).eq('provider',provider);
    if (!error && data) label=defaultLabel(provider,data);
  }
  let destination;
  if (get('access')) {
    destination = await switchAccess(ctx,get('book'),get('revision'),get('access')).catch(()=>null);
    if (!destination) destination = path + '?status=accessError';
  } else if (get('review')) {
    const id = get('review'), decision = get('decision');
    const review = await loadReview(ctx,id);
    if (review && ['approve','reject'].includes(decision)) {
      const approve = decision === 'approve';
      const table = ctx.db.from('contact_reviews');
      const query = approve ? table.update({approved:true}) : table.delete();
      const {data} = await query.match({id,connection_id:review.connection,approved:false,payload:review.payload})
        .gt('expires_at',new Date().toISOString()).select('id').maybeSingle();
      if (data) {
        await recordCalendarAudit(ctx, approve ? 'contact_approved' : 'contact_rejected');
        destination = path + '?status=' + (approve ? 'approved' : 'rejected');
      }
    }
  } else if (ctx && get('disconnect')) {
    const {data} = await ctx.db.from('address_book_connections').delete()
      .match(ctx.owner).eq('id',get('disconnect')).eq('grant_revision',get('revision')).select('api_key_id').single();
    if (data) {
      await invalidateGrantListings(ctx, [data.api_key_id]);
      await recordCalendarAudit(ctx, 'address_book_disconnected');
      destination = path + '?status=disconnected';
    }
  } else if (ctx?.rollout.contact(provider) && mayConnect(ctx,key,label,provider)) {
    const options = {
      write: get('write') === 'on',
      directory: provider === 'graph' && get('directory') === 'on',
      orgContacts: provider === 'graph' && get('orgContacts') === 'on',
      folders: provider === 'graph' && get('folders') === 'on',
    };
    if (provider === 'vcf') {
      destination = path + '?status=' + await importCards(ctx,key,label,form.get('vcf'));
    } else if (provider === 'carddav') {
      const credentials = cardDavAccount(form);
      if (credentials && await authenticate(credentials, customDav).catch(() => false) &&
          await save(ctx,key,label,provider,{...credentials,write:options.write})) destination = path + '?status=connected';
    } else {
      destination = await consent(ctx,key,label,provider,options);
    }
  }
  redirect(destination || path + '?status=error');
}
