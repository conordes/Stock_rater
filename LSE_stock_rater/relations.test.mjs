import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync('app.js','utf8');
const {buildTree,discoveryIndex}=runInNewContext(
 code.slice(code.indexOf('const fillerTerms'),code.indexOf('function evidenceLink'))+
 code.slice(code.indexOf('function presetMetrics'),code.indexOf('function recordRuns'))+
 '\n({buildTree,discoveryIndex})',{URL,scoreIndex:()=>0});
const item={name:'Example',ticker:'EX',links:[],depth:10};
const tools=[{id:'live',words:[]}];
function doc(title,site){
 return {title,site,link:'https://'+site+'.example/'+title,toolId:'live',branch:[{name:site,type:'Source'}],
 direction:.5,intensity:1,credibility:1,age:0,qualitative:.5,quantitative:null};
}
const first=[doc('Taiwan','one'),doc('Taiwan Japan','two')];
item.discovery={records:discoveryIndex(item,first,[],tools)};
item.liveResults=first;
const depth=()=>Math.max(...buildTree(item).map(n=>n.level));
assert.equal(depth(),3);
item.liveResults=[doc('Japan India','three'),doc('India Canada','four')];
item.discovery={records:discoveryIndex(item,item.liveResults,[],tools)};
assert.equal(item.discovery.records.length,4);
assert.equal(depth(),7);
assert.equal(buildTree(item)[0].signals.length,2);
assert.equal(buildTree(item)[0].score,75);
item.depth=4;
assert.equal(depth(),4);
item.discovery={records:discoveryIndex(item,item.liveResults,[],tools)};
assert.equal(item.discovery.records.length,4);
console.log('Two sweeps: 3 to 7 levels, depth limit respected, score unchanged');

