'use client';
import {useState} from 'react';
import {hosts, servers} from '../../../../../supabase/functions/mcp-server/contacts/carddav-shared.ts';

const labels = {
  en: ['Other CardDAV', 'Username', 'Only enter a public HTTPS server you trust. It will receive this app password.'],
  nb: ['Annen CardDAV', 'Brukernavn', 'Bruk bare en offentlig HTTPS-tjener du stoler på. Den mottar dette app-passordet.'],
  es: ['Otro CardDAV', 'Usuario', 'Usa solo un servidor HTTPS público de confianza. Recibirá esta contraseña de aplicación.'],
  fr: ['Autre CardDAV', 'Identifiant', 'Utilisez uniquement un serveur HTTPS public de confiance. Il recevra ce mot de passe d’application.'],
  de: ['Anderer CardDAV-Server', 'Benutzername', 'Nur einen vertrauenswürdigen öffentlichen HTTPS-Server angeben. Er erhält dieses App-Passwort.'],
  zh: ['其他 CardDAV 服务器', '用户名', '只填写你信任的公网 HTTPS 服务器。这个应用专用密码会发送给它。'],
};

export default function CardDavFields({t, locale}) {
  const [host, select] = useState('');
  const [other, username, warning] = labels[locale] ?? labels.en;
  const custom = host === 'custom' || host === 'nextcloud';
  return <>
    <label>{t.host}<select name="host" required value={host} onChange={e => select(e.target.value)}>
      <option value="" disabled>—</option>
      {hosts.map(id => <option key={id} value={id}>{servers[id]} · {id}</option>)}
      <option value="nextcloud">Nextcloud</option>
      <option value="custom">{other}</option>
    </select></label>
    {host && <div key={host}>
      {custom && <>
        <p>{warning}</p>
        <label><span>{t.host} URL <span className="setup-required">*</span></span><input type="url" name="server_url" required maxLength={2048}
          placeholder={host === 'nextcloud' ? 'https://cloud.example.org/' : 'https://dav.example.org/.well-known/carddav'}/></label>
      </>}
      <label><span>{custom ? username : t.user} <span className="setup-required">*</span></span><input type={custom ? 'text' : 'email'} name="user" autoComplete="username" required maxLength={254}/></label>
      <label><span>{t.password} <span className="setup-required">*</span></span><input name="password" type="password" autoComplete="new-password" required maxLength={512}/></label>
    </div>}
  </>;
}
