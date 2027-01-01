import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { liveFeed } from './live.mjs';

const sweepScript = fileURLToPath(new URL('./sweep.py', import.meta.url));

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']]
]);
const port = Number(process.env.PORT ?? process.env.STOCK_RATER_PORT ?? 4173);

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        request.destroy();
        reject(Object.assign(new Error('Too much to read'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

function crawlPages(request, response) {
  if (request.method !== 'POST') {
    response.writeHead(405).end();
    return;
  }
  readBody(request, 1_500_000).then(body => {
    let payload;
    try {
      payload = JSON.parse(body.toString('utf8') || '{}');
    } catch {
      response.writeHead(400).end('Expected JSON');
      return;
    }
    const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
    const seeds = tasks.reduce((sum, task) => sum + (Array.isArray(task.urls) ? task.urls.length : 0), 0);
    if (!seeds) {
      response.writeHead(400).end('Add a link first');
      return;
    }
    if (response.destroyed) return;
    const child = spawn('python', ['-u', sweepScript], {
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
    });
    child.stdin.on('error', () => {});
    let stderr = '';
    let finished = false;
    response.once('close', () => {
      if (!finished && child.exitCode === null) child.kill();
    });
    const headers = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' };
    const end = extra => {
      if (finished) return;
      finished = true;
      if (extra) response.write(extra);
      response.end();
    };
    child.stderr.on('data', chunk => {
      if (stderr.length < 2000) stderr += chunk;
    });
    child.once('error', error => {
      end(JSON.stringify({ type: 'error', message: 'Python is not available: ' + error.message, seed: false }) + '\n');
    });
    response.writeHead(200, headers);
    child.stdout.pipe(response, { end: false });
    child.on('close', code => {
      const extra = code ? JSON.stringify({ type: 'error', message: (stderr || 'Page reader stopped').trim().slice(0, 300), seed: false }) + '\n' : '';
      end(extra);
    });
    child.stdin.end(body);
  }).catch(error => {
    if (!response.headersSent) response.writeHead(error.status || 500).end(error.message || 'Could not read the sweep');
  });
}

createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/health') {
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('ok');
    return;
  }
  if (url.pathname === '/ticker') {
    const normalize = s => s.trim().toLowerCase().replace(/\.com\b/g,'').replace(/[.,]/g,'').replace(/\s+(incorporated|inc|corp|corporation|ltd|plc|nv|co|limited)$/,'').replace(/\s+com$/,'').trim();
    const name = normalize(url.searchParams.get('name') || '');
    try {
      const feed = await fetch('https://www.sec.gov/files/company_tickers.json', {
        headers:{'User-Agent':'StockRater/1.0 local research viewer'},signal:AbortSignal.timeout(6000)
      });
      const matches = Object.values(await feed.json()).filter(c => normalize(c.title) === name || c.ticker.toLowerCase() === name);
      response.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ticker:matches.length===1 ? matches[0].ticker : ''}));
    } catch { response.writeHead(503).end(); }
    return;
  }
  if (url.pathname === '/feeds/sec' || url.pathname === '/feeds/news') return liveFeed(url, response);
  if (url.pathname === '/crawl') return crawlPages(request, response);
  if (url.pathname === '/quote') {
    const symbol = url.searchParams.get('ticker') ?? '';
    if (!/^[A-Z][A-Z0-9.-]{0,7}$/.test(symbol)) {
      response.writeHead(400).end();
      return;
    }
    try {
      const feed = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + symbol + '?range=1d&interval=1d', {
        signal: AbortSignal.timeout(3500)
      });
      if (!feed.ok) throw new Error('Quote unavailable');
      const meta = (await feed.json()).chart.result[0].meta;
      const price = meta.regularMarketPrice;
      if (meta.currency !== 'USD' || meta.symbol !== symbol || !Number.isFinite(price) || price <= 0) {
        throw new Error('Invalid quote');
      }
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ price }));
    } catch {
      response.writeHead(503).end();
    }
    return;
  }
  const asset = assets.get(request.url.split('?')[0]);
  if (!asset) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [file, type] = asset;
    const content = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(content);
  } catch {
    response.writeHead(500).end('Could not read application asset.');
  }
}).listen(port, process.env.STOCK_RATER_HOST || '0.0.0.0', () => {
  console.log('Stock rater running at http://' + (process.env.STOCK_RATER_HOST || '0.0.0.0') + ':' + port);
});
