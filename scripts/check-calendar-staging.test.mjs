import test from 'node:test';
import assert from 'node:assert/strict';
import { check } from './check-calendar-staging.mjs';
import { STAGING_SUPABASE_REF as ref } from './staging-lib.mjs';
const env={NEXT_PUBLIC_APP_URL:'https://staging.mcpemails.com',NEXT_PUBLIC_SUPABASE_URL:'https://'+ref+'.supabase.co',SUPABASE_PROJECT_REF:ref,SUPABASE_SERVICE_ROLE_KEY:'mock'};
test('no requests to unverified targets', async()=>{
  let called=false;
  for(const field of Object.keys(env))await assert.rejects(check({...env,[field]:''},()=>{called=true}));
  assert.equal(called,false);
});
test('only aggregate tool results and count overdue reviews',async()=>{
  const result=await check(env,async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    assert(url.startsWith(env.NEXT_PUBLIC_SUPABASE_URL+'/rest/v1/'));
    if(url.includes('_reviews')){
      assert.equal(opts.method,'HEAD');
      return new Response(null,{headers:{'content-range':'0-1/2'}});
    }
    if(url.includes('calendar_rollout'))return Response.json([{enabled:false,writes:true,calendar_providers:[],contact_providers:[]}]);
    return Response.json([{tool_name:'calendar_list',duration_ms:13,status:'success'},{tool_name:'calendar_list',duration_ms:27,status:'error',error_code:'calendar_access'},{tool_name:'calendar_list',status:'error',error_code:'personal-data'},{tool_name:'private',status:'error'}]);
  });
  assert.equal(result.overdue,2);
  assert.equal(result.writes,false);
  assert.equal(result.contactOverdue,2);
  assert.equal(result.contactWrites,false);
  assert.deepEqual(result.tools,{calendar_list:{reasons:{calendar_access:1,other:1},calls:3,unsuccessful:2,p95ms:27}});
});
