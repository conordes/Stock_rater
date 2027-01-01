const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const tail=(file,start)=>{const s=fs.readFileSync(__dirname+'/'+file,'utf8');return s.slice(s.indexOf(start))};
const fields={},store=new Map(),flagged=[];
function byId(id){return fields[id]??={value:'',replaceChildren(){},append(...values){flagged.push(...values)}}}
const s={title:'First | line',snippet:'a '.repeat(200),direction:.4};
const root={score:70,signals:[s,{...s,title:'Second'}]};
const expected={ai_score:76,noise_flags:[2],delta_note:'Stronger signal',key_driver:'New order'};
let calls=0,invalid=false;
const review=vm.runInNewContext(tail('server.mjs','async function review(')+';review',{
  Buffer,AbortSignal,fetch:async(url,opts)=>{
    calls++;
    assert(!opts.body.includes('test-secret'));
    const text=JSON.stringify(invalid?{...expected,ai_score:101}:expected);
    if(url.includes('openai.com')){
      assert.equal(opts.headers.Authorization,'Bearer test-secret');
      return Response.json({choices:[{message:{content:text}}]});
    }
    assert.equal(opts.headers['x-goog-api-key'],'test-secret');
    return Response.json({candidates:[{content:{parts:[{text}]}}]});
  }
});
const helpers=tail('app.js','function articleText(').split('async function readArticles')[0];
const ui=vm.runInNewContext(helpers+tail('app.js','function reviewDigest(')+';setupReview()',{
  byId,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
  element:(_,v)=>v,evidenceLink:s=>s.title,ratingFor:()=>'',buildTree:()=>[root],scoreIndex:()=>0,
  normalizeText:t=>t,reportDomain:()=> 'example.org',API_BASE:'',AbortSignal,
  fetch:async(path,opts)=>{
    assert.equal(path,'/ai-review');
    const digest=JSON.parse(opts.body).digest;
    assert.equal(digest.split('\n').length,2);
    assert(digest.includes('See [1]'));
    assert(digest.split(' | ')[4].length<=420);
    let status,result;
    await review({method:'POST',headers:{'content-type':'application/json'},async *[Symbol.asyncIterator](){yield Buffer.from(opts.body)}},
      {writeHead(n){status=n;return this},end(data){result=data}});
    return new Response(result,{status});
  }
});
(async()=>{
  const item={id:1,name:'Example',lastSweepAt:2};
  ui.display(item,root);
  const run=()=>ui.submit(item,ui.consent());
  await run();
  fields.aiOn.checked=true;
  fields.aiOn.onchange();
  await run();
  assert.equal(calls,0);
  for(const provider of ['openai','gemini']){
    fields.aiProvider.value=provider;
    fields.aiProvider.onchange();
    fields.aiKey.value='test-secret';
    fields.aiSave.onclick();
    await run();
    assert(flagged.includes('+6 vs rule'));
    assert(flagged.includes('[2] Second'));
    flagged.length=0;
  }
  assert.equal(calls,2);
  invalid=true;
  await run();
  assert.match(fields.aiComparison.textContent,/unavailable/);
  fields.aiClear.onclick();
  assert.equal(store.size,1);
  await run();
  assert.equal(calls,3);
  assert.equal(root.score,70);
  console.log('AI review tests passed');
})();
