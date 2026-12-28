// Personal mailboxes that require a generated authorization code. Keep the
// address list small enough for signup without bundling the server presets.
// Company domains may accept ordinary passwords, even at the same provider.
export const CODE_DOMAINS = {
  'qq': ['qq.com', 'foxmail.com', 'vip.qq.com'],
  'netease-163': ['163.com'],
  'netease-126': ['126.com'],
  'netease-yeah': ['yeah.net'],
  'netease-vip-163': ['vip.163.com'],
  'netease-vip-126': ['vip.126.com'],
  'netease-188': ['188.com'],
  'sina': ['sina.com'],
  'sina-cn': ['sina.cn'],
  'sina-vip': ['vip.sina.com'],
  'china-mobile-139': ['139.com'],
} as const;

const domains = new Set<string>(Object.values(CODE_DOMAINS).flat());

export function usesMailboxCode(address: string): boolean {
  const parts = address.trim().toLowerCase().split('@');
  return parts.length === 2 && Boolean(parts[0]) && domains.has(parts[1]);
}
