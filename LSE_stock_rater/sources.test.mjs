import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const src=readFileSync(new URL('app.js',import.meta.url),'utf8');
const url='https://example.org/results';
const tools=[];
const fetch=async (endpoint,options)=>{
  assert.equal(endpoint,'/crawl');
  const {tasks}=JSON.parse(options.body);
  assert.equal(tasks[0].urls[0],url);
  return new Response(JSON.stringify({type:'page',toolId:tasks[0].toolId,url,
    title:'Results',text:'Revenue growth: 4%. Factory closure.'})+'\n');
};
const {checkSources,matchMetrics,presetMetrics}=runInNewContext(
  src.slice(src.indexOf('const fillerTerms'),src.indexOf('function relationTree'))+
  src.slice(src.indexOf('const secFeed'),src.indexOf('function recordRuns'))+
  '\n({checkSources,matchMetrics,presetMetrics})',
  {fetch,tools,URL,performance,TextDecoder,equipped:item=>item.equipped});
for(const [text,expected] of [
  ['Revenue growth: 2%',.15],['Revenue growth: 8%',.6],
  ['Revenue growth fell by 6%',-.45],['5% revenue growth',.375],
  ['Inflation / CPI: 4.5%',-.27],['PMI index 48',-.1],
  ['Revenue growth uncertain. Profit: 8%',undefined]
]) assert.equal(matchMetrics({text},presetMetrics())[0]?.value,expected,text);
const metrics=presetMetrics();
const data={metric:'Revenue growth %',actual:105,previous:100};
assert.equal(matchMetrics({text:'',data},metrics)[0].value,.375);
tools.push({id:'test',urls:[],words:[{term:'factory closure',weight:-.8,enabled:true}],metrics});
for(const equipped of [[],['test']]){
  const result=await checkSources({links:[url],equipped,depth:2});
  const event=result.results[0].events[0];
  assert.equal(event.branch[0].url,url);
  assert.equal(event.quantitative,.3);
  assert.equal(event.direction,equipped.length ? -.25 : .3);
}
console.log('Custom links and numeric weights passed');

