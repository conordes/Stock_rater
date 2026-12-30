import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('./app.js',import.meta.url),'utf8');
const engine = runInNewContext(source.slice(source.indexOf('function presetMetrics'),source.indexOf('function parseSource')) +
  '\n({headlineHits,headlineDefaults,presetWords,mean,scoreTree})');
const words = engine.headlineDefaults(engine.presetWords().concat(
  [{term:'growth',weight:.4,enabled:true},{term:'record',weight:.35,enabled:true}]));
function score(title) {
  const hits = engine.headlineHits(title,words);
  const direction = engine.mean(hits.map(h=>h.weight));
  if (direction === null) return null;
  return engine.scoreTree({children:[]},[{path:'root',direction,intensity:.5,credibility:.8,depth:3,age:13}],0).score;
}
for (const [title,expected] of [
  ["Nike misses sales estimates as record China slump clouds Hill's turnaround",14],
  ['Nike won’t return to growth for 3 more years',30],
  ["Nike won't return to growth",30],
  ['Nike ends partnership with team',22],
  ['Nike announces partnership',78],
  ['Nike returns to growth',70],
  ['Nike posts record profits',68],
  ['Nike sets track record',null],
  ['Nike growth slows',28],
  ['Nike beats sales estimates',88]
]) {
  const result = score(title);
  console.log(title,result);
  assert.equal(result,expected);
}
const growth = words.find(w=>w.term==='growth');
growth.weight = .8;
assert.equal(score('No growth'),10);
growth.enabled = false;
assert.equal(score('No growth'),null);
