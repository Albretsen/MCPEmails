import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from './check-calendar-providers.mjs';
const env = {NEXT_PUBLIC_APP_URL:'https://staging.mcpemails.com',STAGING_API_KEY_PRO:'fixture'};
test('provider check rejects non-staging targets before reading the key', async()=>{
  let calls=0;
  await assert.rejects(probe({...env,NEXT_PUBLIC_APP_URL:'https://mcpemails.com'},()=>calls++));
  assert.equal(calls,0);
});

test('probe checks availability and paginated book reads without returning private data',async()=>{
  const seen=[];
  const result = await probe(env,async(url,init)=>{
    assert.equal(url,env.NEXT_PUBLIC_APP_URL+'/api/mcp');
    assert.equal(init.redirect,'error');
    const {method,params}=JSON.parse(init.body);
    const names=['calendar_list','calendar_availability','address_book_list','contact_search'];
    if(method==='tools/list') return Response.json({result:{tools:names.map(name=>({name}))}});
    assert.equal(method,'tools/call');
    assert.ok(names.includes(params.name));
    seen.push(params.name);
    const {name,arguments:args}=params;
    const data={
      calendar_list:{calendars:[{calendar_id:'private',provider:'graph'}]},
      calendar_availability:{calendar_count:1,busy:[],free:[]},
      address_book_list:args.offset ? {connections:[{connection_id:'private',provider:'graph'}],has_more:false} :
        {connections:[{provider:'vcf'}],has_more:true,next_offset:1},
      contact_search:{connections:[{connection_id:'private',status:'ok'}],contacts:['private']},
    }[name];
    if(name==='contact_search') {
      assert.equal(args.source,'address_book');
      assert.equal(args.connection_id,'private');
    }
    return Response.json({result:{content:[{text:JSON.stringify(data)}]}});
  });
  assert.deepEqual(seen,['calendar_list','calendar_availability','address_book_list','address_book_list','contact_search']);
  assert.deepEqual(result,{outlookCalendars:1,outlookBooks:1,caldavCalendars:0,carddavBooks:0,reconnect:0,failures:0,incomplete:false});
});

test('a legacy list or missing calendar tool cannot pass as verified',async()=>{
  const result=await probe(env,async(_,init)=>{
    const {method}=JSON.parse(init.body);
    return Response.json({result:method==='tools/list'?{tools:[{name:'address_book_list'}]}:
      {content:[{text:'{"connections":[]}'}]}});
  });
  assert.equal(result.incomplete,true);
  assert.equal(result.failures,1);
  assert.equal(result.outlookBooks,0);
});
