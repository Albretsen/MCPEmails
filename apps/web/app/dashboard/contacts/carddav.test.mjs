import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cardDavAccount, authenticate} from './carddav.mjs';
import {customDav} from '../calendars/custom-dav.js';
import {hosts, cardRoot} from '../../../../../supabase/functions/mcp-server/contacts/carddav-shared.ts';

function account(host, server_url, user='user@example.org', password='a b') {
  const form = new FormData();
  for (const [name,value] of Object.entries({host, server_url, user, password})) form.set(name,value);
  return cardDavAccount(form);
}

test('address book presets use provider endpoints and preserve significant password characters', () => {
  for (const host of hosts) {
    const credentials = account(host);
    assert.equal(credentials.host, host);
    assert.equal(cardRoot(credentials).origin, 'https://' + host);
  }
  assert.equal(cardRoot(account('contacts.zohocloud.ca')).pathname,'/.well-known/carddav');
  assert.equal(cardRoot(account('contacts.zoho.in')).pathname,'/.well-known/carddav');
  assert.equal(account('contacts.zoho.eu').password,'ab');
  assert.equal(account('carddav.fastmail.com').password,'ab');
  assert.equal(account('carddav.address.yahoo.com').password,'ab');
  assert.equal(account('carddav.aol.com').password,'ab');
  assert.equal(account('contacts.icloud.com',null,'user@example.org','abcd-efgh').password,'abcd-efgh');
  for (const host of ['carddav.gmx.net','carddav.web.de']) {
    assert.equal(account(host).password,'a b');
    assert.equal(cardRoot(account(host)).pathname,'/CardDavProxy/carddav/current-user-principal-uri/');
  }
  assert.equal(account('other.example.org'), null);
  assert.equal(account('carddav.aol.com', null, 'username'), null);
});

test('Nextcloud supports subfolders, other HTTPS services support discovery or explicit paths', async () => {
  const base = 'https://cloud.example.org';
  for (const path of ['/team','/team/','/team/remote.php/dav','/team/remote.php/dav/']) {
    assert.deepEqual(account('nextcloud',base + path,'alice'),{
      host:'cloud.example.org',path:'/team/remote.php/dav/',user:'alice',password:'a b',
    });
  }
  assert.equal(account('custom',base).path,'/.well-known/carddav');
  assert.equal(account('custom',base + '/abc').path,'/abc');
  assert.equal(account('custom',base,'user:password'),null);
  for (const input of ['http://dav.example.org','https://localhost','https://127.0.0.1','https://[::1]',
    'https://0x7f000001','https://dav.example.org:444','https://name@dav.example.org',base + '/%2fsecret',
    base + '?q=test',base + '#frag',base + '//other.example.org/']) {
    assert.equal(account('custom',input),null,input);
  }
  assert.equal(await authenticate({host:'127.0.0.1',path:'/',user:'a',password:'b'}, customDav).catch(()=>false),false);
});

test('before saving, require successful metadata discovery and never send credentials outside the selected service', async () => {
  const creds = account('nextcloud', 'https://cloud.example.org', 'alice');
  const calls = [];
  const xml = data => new Response('<multistatus xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"><response>' +
    data + '</response></multistatus>',{status:207});
  const send = async (url,init) => {
    assert.equal(url.hostname,creds.host);
    assert.equal(init.method,'PROPFIND');
    assert.equal(init.redirect,'manual');
    assert.equal(init.headers.authorization,'Basic ' + btoa('alice:a b'));
    calls.push(url.pathname);
    if (calls.length === 1) return xml('<current-user-principal><href>/p</href></current-user-principal>');
    if (calls.length === 2) return xml('<c:addressbook-home-set><href>/home/</href></c:addressbook-home-set>');
    return xml('<href>personal/</href><resourcetype><c:addressbook/></resourcetype>');
  };
  assert.equal(await authenticate(creds,send),true);
  assert.deepEqual(calls,['/remote.php/dav/','/p','/home/']);
  for (const location of ['https://other.example.org','https://p01-contacts.icloud.com','http://cloud.example.org']) {
    let n=0;
    await assert.rejects(authenticate(creds,async () => {
      n++;
      return new Response(null,{status:302, headers:{location}});
    }));
    assert.equal(n,1);
  }
  await assert.rejects(authenticate(creds,async () => xml('<current-user-principal><href>/p</href></current-user-principal>')));
});
