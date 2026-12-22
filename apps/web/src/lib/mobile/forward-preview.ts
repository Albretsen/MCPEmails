// Build 11 renders plain text in the review sheet. This is review context
// only. It must never replace the optional note in the delivery payload.
const copy = {
  en: ['Automation', 'Forwards the original message and its attachments.', 'Forwards the original message without its attachments.', 'Note'],
  nb: ['Automatisering', 'Videresender originalmeldingen med vedlegg.', 'Videresender originalmeldingen uten vedlegg.', 'Merknad'],
  es: ['Automatización', 'Se reenviará el mensaje original con sus archivos adjuntos.', 'Se reenviará el mensaje original sin sus archivos adjuntos.', 'Nota'],
  fr: ['Automatisation', 'Le message original sera transféré avec ses pièces jointes.', 'Le message original sera transféré sans ses pièces jointes.', 'Note'],
  de: ['Automatisierung', 'Die ursprüngliche Nachricht wird mit Anhängen weitergeleitet.', 'Die ursprüngliche Nachricht wird ohne Anhänge weitergeleitet.', 'Notiz'],
  zh: ['自动化', '将转发原邮件及其附件。', '将转发原邮件，不含原附件。', '附言'],
  pt: ['Automação', 'A mensagem original será encaminhada com os anexos.', 'A mensagem original será encaminhada sem os anexos.', 'Nota'],
  ja: ['自動化', '元のメールを添付ファイルと一緒に転送します。', '元のメールを添付ファイルなしで転送します。', 'メモ'],
  it: ['Automazione', 'Il messaggio originale verrà inoltrato con gli allegati.', 'Il messaggio originale verrà inoltrato senza gli allegati.', 'Nota'],
  ko: ['자동화', '원본 메일과 첨부 파일을 전달합니다.', '원본 메일에서 첨부 파일을 제외하고 전달합니다.', '메모'],
} as const;

export function forwardPreview(language: string | undefined, rule: string, files: boolean, note: string) {
  const tag = language?.slice(0, 2).toLowerCase() ?? 'en';
  const [automation, withFiles, withoutFiles, label] =
    tag === 'no' ? copy.nb : Object.hasOwn(copy, tag) ? copy[tag as keyof typeof copy] : copy.en;
  return [rule && automation + ' · ' + rule, files ? withFiles : withoutFiles,
    note.trim() && label + '\n' + note].filter(Boolean).join('\n\n');
}
