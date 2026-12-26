// Build 11's review sheet has no row for these, so they lead the message text.
// Review context only. Nothing here enters the delivery payload.
const copy = {
  en: ['Replies go to', 'Sent from', 'Attachments', 'Plain-text version (differs from the text above)', 'Image'],
  nb: ['Svar går til', 'Sendes fra', 'Vedlegg', 'Versjon i ren tekst (avviker fra teksten over)', 'Bilde'],
  es: ['Las respuestas van a', 'Se envía desde', 'Archivos adjuntos', 'Versión en texto sin formato (distinta del texto anterior)', 'Imagen'],
  fr: ['Réponses envoyées à', 'Envoyé depuis', 'Pièces jointes', 'Version en texte brut (différente du texte ci-dessus)', 'Image'],
  de: ['Antworten gehen an', 'Absenderadresse', 'Anhänge', 'Nur-Text-Version (weicht vom Text oben ab)', 'Bild'],
  zh: ['回复将发送至', '发件地址', '附件', '纯文本版本（与上方文本不同）', '图片'],
  pt: ['Respostas vão para', 'Enviado de', 'Anexos', 'Versão em texto simples (diferente do texto acima)', 'Imagem'],
  ja: ['返信先', '送信元', '添付ファイル', 'テキスト形式版（上の本文と内容が異なります）', '画像'],
  it: ['Le risposte vanno a', 'Inviato da', 'Allegati', 'Versione in testo semplice (diversa dal testo sopra)', 'Immagine'],
  ko: ['답장 받는 주소', '보내는 주소', '첨부 파일', '일반 텍스트 버전(위 내용과 다름)', '이미지'],
} as const;

export function reviewLabels(language: string | undefined) {
  const tag = language?.slice(0, 2).toLowerCase() ?? 'en';
  const [replyTo, sendAs, attachments, textVersion, image] =
    tag === 'no' ? copy.nb : Object.hasOwn(copy, tag) ? copy[tag as keyof typeof copy] : copy.en;
  return { replyTo, sendAs, attachments, textVersion, image };
}

// The app's list counts on this order, the files last, and on ': ' (`fileNote` and `otherAddresses` in apps/mobile).
export function reviewNotes(labels: ReturnType<typeof reviewLabels>,
  { from, replyTo, files }: { from?: string; replyTo: string[]; files: string[] }) {
  return [
    from && labels.sendAs + ': ' + from,
    replyTo.length && labels.replyTo + ': ' + replyTo.join(', '),
    files.length && labels.attachments + ': ' + files.join(', '),
  ].filter(Boolean).join('\n');
}
