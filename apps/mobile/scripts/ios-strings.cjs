// Called during iOS project wiring. Every text but the permissions is one of the app's own.
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { translate, languages } = require('../src/i18n/index.ts');
const notices = require('../src/i18n/notices.ts').default;
const outside = Object.keys(require('../src/i18n/launch.ts').default);

// en, nb, es, fr, zh, de, pt, ja, it, ko
const permissions = {
  NSFaceIDUsageDescription: ['Use Face ID to unlock MCPEmails on this phone.','Bruk Face ID til å låse opp MCPEmails på denne telefonen.','Usa Face ID para desbloquear MCPEmails en este móvil.','Utilisez Face ID pour déverrouiller MCPEmails sur ce téléphone.','使用 Face ID 解锁这部手机上的 MCPEmails。','Entsperre MCPEmails auf diesem Handy mit Face ID.','Use o Face ID para desbloquear o MCPEmails neste celular.','Face IDを使って、このスマホでMCPEmailsのロックを解除します。','Usa Face ID per sbloccare MCPEmails su questo telefono.','이 휴대폰에서 Face ID를 사용해 MCPEmails 잠금을 해제합니다.'],
  NSContactsUsageDescription: ['The contacts you share are suggested as recipients when you edit an email. Only addresses you choose leave this phone.','Kontaktene du deler, foreslås som mottakere når du redigerer en e-post. Bare adresser du velger, forlater denne telefonen.','Los contactos que compartas se sugieren como destinatarios al editar un correo. Solo salen de este móvil las direcciones que elijas.','Les contacts que vous partagez sont proposés comme destinataires quand vous modifiez un e-mail. Seules les adresses que vous choisissez quittent ce téléphone.','编辑邮件时，你共享的联系人会作为收件人推荐给你。只有你选择的地址会离开这部手机。','Kontakte, die du teilst, werden beim Bearbeiten einer E-Mail als Empfänger vorgeschlagen. Nur Adressen, die du auswählst, verlassen dieses Handy.','Os contatos que você compartilhar são sugeridos como destinatários quando você edita um e-mail. Só os endereços que você escolher saem deste celular.','共有した連絡先は、メールの編集中に宛先の候補として表示されます。このスマホの外に送られるのは、選択したアドレスだけです。','I contatti che condividi vengono suggeriti come destinatari quando modifichi un’email. Solo gli indirizzi che scegli lasciano questo telefono.','공유한 연락처는 이메일을 편집할 때 받는 사람으로 추천됩니다. 선택한 주소만 이 휴대폰 밖으로 나갑니다.'],
  NSCameraUsageDescription: ['Take a photo and attach it to an email.','Ta et bilde og legg det ved en e-post.','Haz una foto y adjúntala a un correo.','Prenez une photo et joignez-la à un e-mail.','拍摄照片并添加为邮件附件。','Nimm ein Foto auf und hänge es an eine E-Mail an.','Tire uma foto e anexe a um e-mail.','写真を撮ってメールに添付します。','Scatta una foto e allegala a un’email.','사진을 찍어 이메일에 첨부합니다.'],
  // Never shown: the phone's own picker hands over only what was chosen. Apple wants a text because the library can ask for all photos.
  NSPhotoLibraryUsageDescription: ['Choose photos and attach them to an email.','Velg bilder og legg dem ved en e-post.','Elige fotos y adjúntalas a un correo.','Choisissez des photos et joignez-les à un e-mail.','选择照片并添加为邮件附件。','Wähle Fotos aus und hänge sie an eine E-Mail an.','Escolha fotos e anexe a um e-mail.','写真を選んでメールに添付します。','Scegli delle foto e allegale a un’email.','사진을 선택해 이메일에 첨부합니다.'],
};
const shared = ['Review', 'No subject', 'Attachments', 'Approve', 'Approve & send', 'Approve schedule',
  '{name} wants to send an email', 'New request', 'Expires soon', 'To {value}', 'To {first} and {count} more',
  'Reject', 'From', 'To', 'Cc', 'Bcc', 'Today', 'Tomorrow', 'Staging · No email will be sent', 'The formatting can’t be shown here.',
  'Check the sender before you approve',
  'This email failed the checks that show who sent it, so it may not be from who it says. Check it carefully before you approve.',
  'The sender couldn’t be verified, so this email may not be from who it says. Check it before you approve.',
  // What the widget shares with the app.
  'Attention', 'All caught up', 'Friday’s design review', 'Paper samples', 'Expires in less than a minute', 'Expires in {count} min',
  'Expires in {count} h', 'Expires in 1 day', 'Expires in {count} days'];
/** What iOS looks up by its English text or, for a push, by the sentence the server names. */
const iosStrings = language => Object.fromEntries([
  ...[...outside, ...shared].map(key => [key, translate(language, key)]),
  ...Object.entries(notices).map(([key, values]) => [key, values[languages.indexOf(language)]]),
]);
module.exports = { iosStrings, permissions };

function write(folder, file, entries) {
  writeFileSync(join(folder, file), Object.entries(entries).map(([key, value]) => {
    if (!value) throw new Error('Missing iOS translation for ' + key);
    return JSON.stringify(key) + ' = ' + JSON.stringify(value) + ';\n';
  }).join(''));
}
if (require.main === module) languages.forEach((language, index) => {
  const folder = join(__dirname, '../ios/MobileLanguages', (language === 'zh' ? 'zh-Hans' : language) + '.lproj');
  mkdirSync(folder, { recursive: true });
  write(folder, 'Localizable.strings', iosStrings(language));
  write(folder, 'InfoPlist.strings', Object.fromEntries(Object.entries(permissions).map(([key, values]) => [key, values[index]])));
});
