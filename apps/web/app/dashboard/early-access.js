'use server';
import {context} from './calendars/store';
import {applyForAccess} from './provider-setup.mjs';

export async function requestEarlyAccess(product) {
  return applyForAccess(await context(),product);
}
