// Run inside the recovered web container. Never return response bodies or credentials.
const http = require('node:http');
const password = require('node:fs').readFileSync(0, 'utf8').trim();
const host = 'staging.mcpemails.com';
const headers = { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'content-type': 'application/json' };
let step = 'startup';
async function check(path, code, init={}) {
  const r = await fetch('http://backend:8080' + path, {headers, ...init, redirect:'manual', signal:AbortSignal.timeout(5000)});
  if (r.status !== code) throw Error('response ' + r.status);
  return r;
}
function web(path, cookie = '') {
  return new Promise((resolve, reject) => {
    const req = http.get({host:'127.0.0.1',port:3000,path,headers:{
      host,'x-forwarded-host':host,'x-forwarded-port':'443','x-forwarded-proto':'https',cookie,
    }}, r => {
      let text = '';
      r.on('data', b => text += b);
      r.on('end', () => resolve({code:r.statusCode, html:text.includes('<html'), to:r.headers.location}));
    });
    req.on('error',reject).setTimeout(8000, () => req.destroy(Error('timeout')));
  });
}
(async()=>{
  for (let i=0;i<30;i++) {
    try {
      await check('/auth/v1/health',200);
      await check('/rest/v1/',200);
      if ((await web('/login')).code===200) break;
    } catch {}
    await new Promise(r=>setTimeout(r,1000));
  }
  step='anonymous web access';
  const anon=await web('/dashboard');
  if (![302,307].includes(anon.code)||!anon.to.includes('/login')) throw Error();
  step='password login';
  const session=await (await check('/auth/v1/token?grant_type=password',200,{
    method:'POST',body:JSON.stringify({email:'eustaging@fixture.invalid',password}),
  })).json();
  headers.Authorization='Bearer '+session.access_token;
  step='session identity';
  if ((await (await check('/auth/v1/user',200)).json()).email!=='eustaging@fixture.invalid') throw Error();
  step='workspace isolation';
  const rows=await (await check('/rest/v1/workspaces?select=id',200)).json();
  if(rows.length!==1||rows[0].id!=='00000000-0000-0000-0000-000000000001') throw Error();
  step='authenticated web dashboard';
  const cookie='sb-eustaging-auth-token=base64-'+Buffer.from(JSON.stringify(session)).toString('base64url');
  const dashboard=await web('/dashboard',cookie);
  if(dashboard.code!==200||!dashboard.html) throw Error();
  step='logout';
  await check('/auth/v1/logout?scope=local',204,{method:'POST'});
  console.log('PASS recovered Auth password, REST workspace isolation, anonymous redirect, authenticated web dashboard, logout');
})().catch(()=>{console.error('Failure at '+step);process.exit(1)});
