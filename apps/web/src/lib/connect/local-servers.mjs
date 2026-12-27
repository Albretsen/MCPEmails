/**
 * The rows of a mailbox page's settings table.
 *
 * providers.mjs holds one pair of servers per mailbox, and the public data set
 * is made from it. Alibaba and Sina run a pair per kind of address, and many
 * readers of the Chinese page have a kind the registry does not hold: a company
 * address at Alibaba, sina.cn at Sina. With only the registry's pair in the
 * table they copy a server that refuses them. `own` names the kind of address
 * the registry's pair is for.
 *
 * Every pair here uses port 993 and 465 with TLS. All of them answered on
 * 2026-12-27 with a certificate for their own domain.
 */
const OTHER_SERVERS = Object.freeze({
  zh: Object.freeze({
    aliyun: { own: '个人版', others: [['企业版', 'qiye.aliyun.com']] },
    sina: { own: 'sina.com', others: [['sina.cn', 'sina.cn'], ['VIP 邮箱', 'vip.sina.com']] },
  }),
});

const PORTS = Object.freeze({ imap: 993, smtp: 465 });

/**
 * @param {{ slug: string, imap: object, smtp: object }} provider
 * @param {string} locale
 * @returns {Array<{ protocol: 'imap' | 'smtp', kind: string, host: string, port: number, security: string }>}
 */
export function serverRows(provider, locale) {
  const { own = '', others = [] } = OTHER_SERVERS[locale]?.[provider.slug] ?? {};
  return [
    ...Object.keys(PORTS).map((protocol) => ({ protocol, kind: own, ...provider[protocol] })),
    ...others.flatMap(([kind, domain]) => Object.entries(PORTS).map(([protocol, port]) => ({
      protocol, kind, host: `${protocol}.${domain}`, port, security: 'tls',
    }))),
  ];
}
