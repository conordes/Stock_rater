// Run the frontend scoring and discovery functions with deterministic feed responses.
const fs=require('fs'),src=fs.readFileSync(__dirname+'/app.js','utf8'),assert=require('node:assert/strict');
const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const code=part('function scoreIndex()', 'function changeLabel')+part('const fillerTerms','function evidenceLink')+part('function factorsFor','function signed')+part('const secFeed','function recordRuns');
const today=new Date().toISOString(),tool={id:'news',name:'News',urls:['https://news.google.com/rss/search'],words:[{term:'expansion',weight:.6,enabled:true}],metrics:[],credibility:1};
const feed=async url=>{
 const term=new URL(url,'http://localhost').searchParams.get('term')||'';
 const article=(title,n)=>({title,date:today,publisher:'Test',link:'https://example.org/'+n});
 return Response.json(term?[article('Coal tariffs expansion '+term,2),article('ASML '+term+' expansion plans in European plants',encodeURIComponent(term))]:[article('ASML supplier SK Hynix and TSMC Samsung Micron EUV DUV BIS MATCH Act export controls Shortage Major Halt End '+Array.from({length:30},(_,i)=>'XYZ'+i).join(' '),1)]);
};
const context={URL,URLSearchParams,AbortSignal,TextDecoder,performance,period:{selectedIndex:1},API_BASE:'',tools:[tool],equipped:()=>['news'],fetch:feed,requestTimeout:ms=>AbortSignal.timeout(ms)};
const {checkSources,queryTerms,corroboration,scoreTree}=require('vm').runInNewContext(code+';({checkSources,queryTerms,corroboration,scoreTree})',context);
const item={name:'ASML',ticker:'ASML',depth:2,links:[],discovery:{searched:['tsmc','sk hynix','euv','duv','micron','samsung','match act','bis','export controls']}};
assert.deepEqual(Array.from(queryTerms(item,{text:'SK Hynix TSMC Samsung Micron EUV DUV BIS MATCH Act export controls End Major Shortage Halt'})),['SK Hynix','MATCH Act','TSMC','Samsung','Micron','EUV','DUV','BIS','export controls']);
const base={link:'https://example.org/a',title:'ASML signs agreement',branch:[{type:'Publisher',name:'News'}],intensity:1,credibility:1,direction:1,date:today,path:'root',depth:1};
for(const [n,m] of [[1,1],[2,1.25],[4,1.5],[8,1.6]]){const s={...base,alsoReported:Array.from({length:n-1},(_,i)=>({link:'https://site'+i+'.org/news',tier:'news'}))};assert.equal(corroboration(s).multiplier,m)}
const backed={...base,alsoReported:[{link:'https://www.sec.gov/a'},{link:'https://news.example.org/x'}]};assert.equal(corroboration(backed).multiplier,1.4);assert.equal(scoreTree({children:[]},[backed,{...base,direction:-1}],0).score,58)
const reports=Array.from({length:10},(_,i)=>({link:'https://news.google.com/rss/articles/'+i,publisherUrl:'https://news.site'+i+'.org'}));
assert.equal(corroboration({...base,alsoReported:[...reports,...reports,{link:'https://sec.gov/a'}]}).multiplier,1.75);
assert.equal(corroboration({...base,alsoReported:[reports[0],reports[0],{...reports[0],link:'https://site0.org/foo'}]}).count,2);
;(async()=>{
for(const depth of [1,2,5,10,100]){const result=await checkSources({...item,depth});console.log(depth,result.searches,result.discovery.latest.slice(0,3),result.requestErrors.slice(0,1));assert.equal(result.searches,depth===1?0:Math.min(39,depth*2))}
context.tools=[{...tool,urls:['https://unavailable.example/']}];
context.fetch=async u=>u==='/crawl'?new Response(JSON.stringify({type:'error',toolId:'0',message:'403 blocked'})+'\n'+JSON.stringify({type:'done',pages:0})+'\n'):feed(u);
assert.equal((await checkSources(item)).searches,4);
context.tools=[tool];
const title='ASML opens new factory';
const body='The board confirmed an expansion in chip production &amp; equipment.';
context.fetch=async url=>url==='/crawl'
  ? new Response([ {type:'page',toolId:'0',url:'https://news.example.org/destination',body_text:body},
                   {type:'done',pages:1} ].map(r=>JSON.stringify(r)+'\n').join(''))
  : Response.json([{title,link:'https://example.org/start',date:today,snippet:title+'&nbsp;&nbsp; Example',publisher:'Example'},
                   {title:'ASML expansion in Europe',link:'https://other.org/story',date:today}]);
const articles=(await checkSources({...item,depth:1})).results[0].events;
const full=articles.find(e=>e.content_source==='full_text');
assert.equal(full.direction,.6);
assert.equal(full.link,'https://news.example.org/destination');
assert.equal(full.snippet,'');
assert.equal(articles.find(e=>e.content_source==='headline_only').direction,.6);
const digest=require('vm').runInNewContext(part('function reviewDigest','function setupReview')+';reviewDigest',context)(articles);
assert.match(digest,/chip production & equipment/);
assert.match(digest,/\[full_text\]/);
assert.match(digest,/\[headline_only\]/);
assert(!digest.includes('&nbsp;'));
console.log('Body-only matches and fallback digest passed');
})()
