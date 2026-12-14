import assert from 'node:assert/strict';
import test from 'node:test';
import {customDav} from './custom-dav.js';

test('Web DAV discovery rejects non-HTTPS, credentials, custom ports and local addresses before sending secrets',async()=>{
 for (const url of ['http://calendar.example.org','https://user:secret@calendar.example.org','https://calendar.example.org:8443','https://127.0.0.1','https://[::1]','https://localhost','https://calendar.example.org/?token=1']) {
   await assert.rejects(customDav(url,{method:'PROPFIND'}));
 }
 await assert.rejects(customDav('https://calendar.example.org',{method:'PUT'}));
});
