const assert = require('node:assert/strict');
const src = require('node:fs').readFileSync(__dirname+'/app.js','utf8');
const elements = {
  connection:{dataset:{state:'connecting'}},
  connectionText:{textContent:'Connecting'},
  retryConnection:{hidden:true}
};
const listeners={}, timers=new Map();
let now=0, calls=0, response='invalid';
const monitor=require('node:vm').runInNewContext(
  src.slice(src.indexOf('function monitorSweeper'),src.indexOf('const key ='))+';monitorSweeper()', {
    API_BASE:'',AbortController,Date:{now:()=>now},
    document:{getElementById:id=>elements[id]},
    window:{addEventListener:(name,fn)=>listeners[name]=fn},
    setTimeout(fn,ms){timers.set(fn,ms);return fn},
    clearTimeout:fn=>timers.delete(fn),
    fetch:async(url,{signal})=>{
      calls++;
      if(response==='hang') return new Promise((_,reject)=>signal.addEventListener('abort',reject));
      if(response==='invalid') return new Response('<html>Starting</html>');
      return Response.json({ok:response==='ready'});
    }
  });
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function tick(ms) {
  const [fn,delay]=timers.entries().next().value;
  assert.equal(delay,ms);
  timers.delete(fn);
  now+=delay;
  fn();
  await flush();
}
(async()=>{
  assert.equal(calls,1);
  let starts=0;
  const queued=monitor.ready(new AbortController().signal).then(ok=>{if(ok) starts++});
  await flush();
  response='hang';
  await tick(2500);
  await tick(2500);
  response='down';
  await tick(0);
  while(now<60000) await tick(2500);
  assert.equal(elements.connection.dataset.state,'offline');
  assert.equal(elements.retryConnection.hidden,false);
  assert.equal(starts,0);
  await tick(10000);
  response='ready';
  elements.retryConnection.onclick();
  await flush();
  assert.equal(starts,1);
  await queued;
  assert(monitor.connected());
  assert(elements.retryConnection.hidden);
  listeners.offline();
  response='down';
  const controller=new AbortController();
  const canceled=monitor.ready(controller.signal);
  controller.abort();
  assert.equal(await canceled,false);
  response='ready';
  listeners.online();
  await flush();
  assert(monitor.connected());
  assert.equal(starts,1);
  console.log('Wake, timeout, automatic and manual retries, recovery and cancellation passed');
})();
