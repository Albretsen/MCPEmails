// Called during iOS project wiring. Values follow the mobile catalog order.
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { translate, languages } = require('../src/i18n/index.ts');
const extra = {
  'Approval requested': ['Godkjenning forespurt','Solicitud de aprobación','Approbation demandée','请求批准','Freigabe angefordert','Pedido de aprovação','承認リクエスト','Approvazione richiesta','승인 요청'],
  'An approval is ready for review.': ['En forespørsel venter på godkjenning.','Tienes una solicitud pendiente de aprobación.','Une demande attend votre approbation.','有一项请求等待审核。','Eine Anfrage wartet auf deine Freigabe.','Há um pedido aguardando aprovação.','承認待ちのリクエストがあります。','Una richiesta attende la tua approvazione.','승인을 기다리는 요청이 있습니다.'],
  'Your test notification arrived.': ['Testvarselet kom frem.','Llegó la notificación de prueba.','Votre notification de test est arrivée.','测试通知已送达。','Deine Testmitteilung ist angekommen.','A notificação de teste chegou.','テスト通知が届きました。','La notifica di prova è arrivata.','테스트 알림이 도착했습니다.'],
  'Send now': ['Send nå','Enviar ahora','Envoyer maintenant','立即发送','Jetzt senden','Enviar agora','今すぐ送信','Invia ora','지금 보내기'],
  'No attachments': ['Ingen vedlegg','Sin adjuntos','Aucune pièce jointe','无附件','Keine Anhänge','Sem anexos','添付ファイルなし','Nessun allegato','첨부 파일 없음'],
  'Confirming…': ['Bekrefter…','Confirmando…','Confirmation…','正在确认…','Wird bestätigt…','Confirmando…','確認中…','Conferma…','확인 중…'],
  'Open MCPEmails to review this request.': ['Åpne MCPEmails for å se gjennom forespørselen.','Abre MCPEmails para revisar esta solicitud.','Ouvrez MCPEmails pour examiner cette demande.','打开 MCPEmails 审核此请求。','Öffne MCPEmails, um diese Anfrage zu prüfen.','Abra o MCPEmails para revisar o pedido.','MCPEmailsを開いてリクエストを確認してください。','Apri MCPEmails per esaminare la richiesta.','MCPEmails를 열어 요청을 검토하세요.'],
  'Unlock and open MCPEmails to review this request.': ['Lås opp og åpne MCPEmails for å se gjennom forespørselen.','Desbloquea y abre MCPEmails para revisar esta solicitud.','Déverrouillez et ouvrez MCPEmails pour examiner la demande.','解锁并打开 MCPEmails 审核此请求。','Entsperre dein Gerät und öffne MCPEmails, um die Anfrage zu prüfen.','Desbloqueie e abra o MCPEmails para revisar o pedido.','ロックを解除しMCPEmailsでリクエストを確認してください。','Sblocca e apri MCPEmails per esaminare la richiesta.','잠금을 해제하고 MCPEmails에서 요청을 검토하세요.'],
  'Open MCPEmails to check the latest status.': ['Åpne MCPEmails for å se oppdatert status.','Abre MCPEmails para ver el estado actual.','Ouvrez MCPEmails pour voir le dernier état.','打开 MCPEmails 查看最新状态。','Öffne MCPEmails für den aktuellen Status.','Abra o MCPEmails para conferir o status atual.','MCPEmailsを開いて最新の状態を確認してください。','Apri MCPEmails per controllare lo stato attuale.','MCPEmails에서 최신 상태를 확인하세요.'],
  'Unlock and open MCPEmails to check the latest status.': ['Lås opp og åpne MCPEmails for å se oppdatert status.','Desbloquea y abre MCPEmails para ver el estado actual.','Déverrouillez et ouvrez MCPEmails pour voir le dernier état.','解锁并打开 MCPEmails 查看最新状态。','Entsperre dein Gerät und öffne MCPEmails für den aktuellen Status.','Desbloqueie e abra o MCPEmails para conferir o status atual.','ロックを解除しMCPEmailsで最新の状態を確認してください。','Sblocca e apri MCPEmails per controllare lo stato attuale.','잠금을 해제하고 MCPEmails에서 최신 상태를 확인하세요.'],
  'Couldn’t confirm. Open MCPEmails to check the latest status.': ['Kunne ikke bekrefte. Åpne MCPEmails for å se oppdatert status.','No se pudo confirmar. Abre MCPEmails para ver el estado actual.','Confirmation impossible. Ouvrez MCPEmails pour voir le dernier état.','无法确认。打开 MCPEmails 查看最新状态。','Bestätigung fehlgeschlagen. Öffne MCPEmails für den aktuellen Status.','Falha na confirmação. Abra o MCPEmails para conferir o status atual.','確認できませんでした。MCPEmailsで最新の状態を確認してください。','Conferma non riuscita. Apri MCPEmails per controllare lo stato attuale.','확인할 수 없습니다. MCPEmails에서 최신 상태를 확인하세요.'],
};
const permissions = {
  NSFaceIDUsageDescription: ['Use Face ID to unlock MCPEmails on this device.','Bruk Face ID til å låse opp MCPEmails på denne enheten.','Usa Face ID para desbloquear MCPEmails en este dispositivo.','Utilisez Face ID pour déverrouiller MCPEmails sur cet appareil.','使用面容 ID 在此设备上解锁 MCPEmails。','Entsperre MCPEmails auf diesem Gerät mit Face ID.','Use o Face ID para desbloquear o MCPEmails neste dispositivo.','このデバイスでFace IDを使ってMCPEmailsのロックを解除します。','Usa Face ID per sbloccare MCPEmails su questo dispositivo.','이 기기에서 Face ID로 MCPEmails 잠금을 해제합니다.'],
  NSContactsUsageDescription: ['The contacts you share are suggested as recipients when you edit an email. Only addresses you choose leave this phone.','Kontaktene du deler, foreslås som mottakere når du redigerer en e-post. Bare adresser du velger, forlater telefonen.','Los contactos que compartas se sugieren como destinatarios al editar un correo. Solo salen de este móvil las direcciones que elijas.','Les contacts que vous partagez sont proposés comme destinataires quand vous modifiez un e-mail. Seules les adresses que vous choisissez quittent ce téléphone.','编辑邮件时，你共享的联系人会作为收件人推荐。只有你选择的地址会离开这部手机。','Kontakte, die du freigibst, werden beim Bearbeiten einer E-Mail als Empfänger vorgeschlagen. Nur Adressen, die du auswählst, verlassen dieses Handy.','Os contatos que você compartilhar são sugeridos como destinatários ao editar um e-mail. Só os endereços que você escolher saem deste celular.','共有した連絡先を、メールの編集中に宛先の候補として表示します。このスマホの外に送られるのは、選んだアドレスだけです。','I contatti che condividi vengono suggeriti come destinatari quando modifichi un’email. Solo gli indirizzi che scegli lasciano questo telefono.','공유한 연락처를 이메일 편집 시 받는 사람으로 추천합니다. 선택한 주소만 이 휴대폰 밖으로 전송됩니다.'],
  NSCameraUsageDescription: ['Take a photo and attach it to an email.','Ta et bilde og legg det ved en e-post.','Haz una foto y adjúntala a un correo.','Prenez une photo et joignez-la à un e-mail.','拍摄照片并添加为邮件附件。','Nimm ein Foto auf und hänge es an eine E-Mail an.','Tire uma foto e anexe a um e-mail.','写真を撮ってメールに添付します。','Scatta una foto e allegala a un’email.','사진을 찍어 이메일에 첨부합니다.'],
  // Never shown: the phone's own picker hands over only what was chosen. Apple wants a text because the library can ask for all photos.
  NSPhotoLibraryUsageDescription: ['Choose photos and attach them to an email.','Velg bilder og legg dem ved en e-post.','Elige fotos y adjúntalas a un correo.','Choisissez des photos et joignez-les à un e-mail.','选择照片并添加为邮件附件。','Wähle Fotos aus und hänge sie an eine E-Mail an.','Escolha fotos e anexe a um e-mail.','写真を選んでメールに添付します。','Scegli delle foto e allegale a un’email.','사진을 선택해 이메일에 첨부합니다.'],
};
const shared = ['Review', 'No subject', 'Attachments', 'Approve', 'Approve & send', 'Approve schedule',
  '{name} wants to send an email', 'New request', 'Expires soon', 'To {value}', 'To {first} and {count} more',
  'An approval expires soon.', '%@ approvals expire soon.', 'A mailbox needs to be reconnected.',
  'Reject', 'From', 'To', 'Cc', 'Bcc', 'Staging · No email will be sent', 'The formatting can’t be shown here.',
  'Check the sender before you approve',
  'The sender failed DKIM or DMARC, so this mail may not be from who it says. Check it carefully before you approve.',
  'The sender could not be verified, so this mail may not be from who it says. Check it before you approve.'];
// The widget's own texts, and those it shares with the app.
shared.push(...Object.keys(require('../src/i18n/launch.ts').default), 'Attention', 'All caught up',
  'Friday’s design review', 'Paper samples', 'Expires in less than a minute', 'Expires in {count} min', 'Expires in {count} h',
  'Expires in 1 day', 'Expires in {count} days');
function write(folder, file, entries) {
  const lines = Object.entries(entries).map(([key, value]) => {
    if (!value) throw new Error('Missing iOS translation for ' + key);
    return JSON.stringify(key) + ' = ' + JSON.stringify(value) + ';';
  });
  writeFileSync(join(folder, file), lines.join('\n') + '\n');
}
languages.forEach((language, index) => {
  const code = language === 'zh' ? 'zh-Hans' : language;
  const folder = join(__dirname, '../ios/MobileLanguages', code + '.lproj');
  mkdirSync(folder, { recursive: true });
  const entries = Object.fromEntries(shared.map(key => [key, translate(language, key)]));
  for (const [key, values] of Object.entries(extra)) entries[key] = index ? values[index - 1] : key;
  write(folder, 'Localizable.strings', entries);
  write(folder, 'InfoPlist.strings', Object.fromEntries(Object.entries(permissions).map(([key, values]) => [key, values[index]])));
});
