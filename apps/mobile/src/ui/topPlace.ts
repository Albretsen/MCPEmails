/** "Not sent. The limit is reached." is a title and a reason. So are two lines. One sentence is only a title. */
export function titleAndReason(message: string): [title: string, reason?: string] {
  const [, title, , reason] = /^(.+?)(\.\s+|。\s*|\n+)(\S.*)$/su.exec(message) ?? [];
  return title ? [title, reason] : [message.replace(/(?<!\.)\.$|。$/u, '')];
}
