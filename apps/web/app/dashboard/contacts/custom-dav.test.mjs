import assert from 'node:assert/strict';
import test from 'node:test';
import {customDav} from './custom-dav.js';

test('Web DAV discovery rejects non-HTTPS, credentials, custom ports and local addresses before sending secrets',async()=>{
 for (const url of ['http://dav.example.org','https://user:secret@dav.example.org','https://dav.example.org:8443','https://127.0.0.1','https://[::1]','https://localhost','https://dav.example.org/?token=1']) {
   await assert.rejects(customDav(url,{method:'PROPFIND'}));
 }
 await assert.rejects(customDav('https://dav.example.org',{method:'PUT'}));
});
