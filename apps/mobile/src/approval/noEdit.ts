import { t } from '../i18n/index.ts';

/** `inbox`: opens its settings, where it can be connected again. */
export type NoEdit = { why: string; inbox?: () => void };

/** Why a request can't be edited, and what to do instead. `code` comes from the server. For one this app doesn't know it says nothing. */
export function noEdit(code: string | undefined, inbox?: () => void): NoEdit | undefined {
  switch (code) {
    case 'formatting': return { why: t('Its formatting would be lost. To change it, reject it and ask your assistant for a new one.') };
    case 'forward': return { why: t('A forwarded email is sent as it is. To change it, reject it and ask for a new one.') };
    case 'draft': return { why: t('It has parts that only your mail app can keep. Change it there, then open this request again.') };
    case 'requester': return { why: t('Only the person whose assistant wrote it can edit it. You can still approve or reject it.') };
    case 'mailbox': return { why: t('Its inbox has to be connected again first.'), inbox };
  }
}
