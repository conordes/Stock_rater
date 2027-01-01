const identifiers = {
  AAPL: '0000320193', ASML: '0000937966', NKE: '0000320187', SHEL: '0001306965'
};
const names = { AAPL: '"Apple" (iPhone OR AAPL OR "Apple Inc")', ASML: '"ASML"', NKE: '"Nike"', SHEL: '"Shell" (oil OR LNG OR "Shell plc")' };
const cache = new Map(), pending = new Map(), nextRequest = new Map();
const ttl = 15 * 60_000;
let cacheSize = 0;

async function retrieve(url) {
  const start = Math.max(Date.now(), nextRequest.get(url.hostname) || 0);
  const gdelt=url.hostname==='api.gdeltproject.org';
  nextRequest.set(url.hostname,start+(gdelt?5100:500));
  if (start>Date.now()) await new Promise(resolve=>setTimeout(resolve,start-Date.now()));
  const response = await fetch(url, {signal:AbortSignal.timeout(gdelt?12000:5000),
    headers:{'User-Agent':'StockRater/1.0 local research viewer'}});
  if (!response.ok) throw Object.assign(new Error('Source returned ' + response.status), {status:response.status});
  const body = await response.arrayBuffer();
  const entry = {body,headers:response.headers,expires:Date.now()+ttl};
  if (body.byteLength && body.byteLength<=32*1024*1024 && !/no-store|private/i.test(response.headers.get('cache-control') || '')) {
    cache.set(url.href,entry);
    cacheSize+=body.byteLength;
    while (cache.size>128 || cacheSize>32*1024*1024) {
      const [key,old]=cache.entries().next().value;
      cacheSize-=old.body.byteLength;
      cache.delete(key);
    }
  }
  return entry;
}

export async function download(input) {
  const url=new URL(input);
  url.searchParams.sort();
  for (const [key,entry] of cache) if (entry.expires<=Date.now()) {
    cacheSize-=entry.body.byteLength;
    cache.delete(key);
  }
  if (!cache.has(url.href) && !pending.has(url.href)) {
    pending.set(url.href,retrieve(url).finally(()=>pending.delete(url.href)));
  }
  const entry=cache.get(url.href) || await pending.get(url.href);
  return new Response(entry.body,{headers:entry.headers});
}

async function secRecords(ticker) {
  let cik = identifiers[ticker];
  if (!cik) {
    const directory = await (await download('https://www.sec.gov/files/company_tickers.json')).json();
    const company = Object.values(directory).find(entry => entry.ticker === ticker);
    if (!company) throw new Error('Ticker unavailable');
    cik = String(company.cik_str).padStart(10, '0');
  }
  const source = 'https://data.sec.gov/api/xbrl/companyfacts/CIK' + cik + '.json';
  const filing = await download(source);
  const data = await filing.json();
  const facts = data.facts['us-gaap'] ?? data.facts['ifrs-full'];
  const sales = facts.RevenueFromContractWithCustomerExcludingAssessedTax ?? facts.Revenue ?? facts.Revenues;
  const currency = Object.keys(sales.units)[0];
  const annual = sales.units[currency].filter(row => {
    const days = (Date.parse(row.end) - Date.parse(row.start)) / 86400000;
    return ['10-K', '20-F', '40-F'].includes(row.form) && days >= 350 && days <= 380;
  }).sort((a,b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
  const current = annual[0];
  const previous = annual.find(row => row.accn === current.accn &&
    Math.abs(Date.parse(current.end) - Date.parse(row.end) - 365 * 86400000) < 15 * 86400000);
  if (!previous) throw new Error('Missing comparative year');
  const link = 'https://www.sec.gov/Archives/edgar/data/' + Number(cik) + '/' +
    current.accn.replaceAll('-', '') + '/' + current.accn + '-index.html';
  function fact(key, year) {
    return facts[key]?.units[currency]?.find(row => row.accn === current.accn &&
      row.end === year.end && row.start === year.start)?.val;
  }
  function margin(year) {
    return 100 * fact('OperatingIncomeLoss', year) / year.val;
  }
  function cash(year) {
    return fact('NetCashProvidedByUsedInOperatingActivities', year) -
      fact('PaymentsToAcquirePropertyPlantAndEquipment', year);
  }
  const records = [];
  function compare(metric, label, actual, prior, percent = false) {
    if (!Number.isFinite(actual) || !Number.isFinite(prior)) return;
    const format = value => percent ? value.toFixed(2) + '%' : currency + ' ' + (value / 1e6).toLocaleString('en-US', {maximumFractionDigits: 2}) + 'm';
    const date = current.filed || filing.headers.get('last-modified');
    const published = Date.parse(date);
    records.push({ metric, label, actual, previous: prior, date, link, source,
      date_unknown: !Number.isFinite(published),
      age_in_days: Number.isFinite(published) ? Math.max(0, (Date.now()-published)/86400000) : 14,
      title: label + ' · FY' + previous.end.slice(0,4) + ' ' + format(prior) + ' → FY' + current.end.slice(0,4) + ' ' + format(actual),
      issuer: data.entityName, form: current.form });
  }
  compare('Revenue growth %', 'Revenue', current.val, previous.val);
  compare('Operating margin change', 'Operating margin', margin(current), margin(previous), true);
  compare('Free cash flow growth', 'Free cash flow', cash(current), cash(previous));
  return records;
}

export async function liveFeed(url, response) {
  const ticker = url.searchParams.get('ticker') ?? '';
  const company = (url.searchParams.get('name') || '').replace(/[^\p{L}\p{N} &.-]/gu,' ').trim().slice(0,100);
  if (!/^[A-Z][A-Z0-9.-]{0,7}$/.test(ticker) && !(company && url.pathname === '/feeds/news')) return response.writeHead(400).end();
  try {
    if (url.pathname === '/feeds/sec') {
      const records = await secRecords(ticker);
      return response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(records));
    }
    const rss = new URL('https://news.google.com/rss/search');
    const term = url.searchParams.get('term') || '';
    if (term && !/^[\p{L}\p{N} -]{2,55}$/u.test(term)) return response.writeHead(400).end();
    const search = term ? '"' + (company || ticker) + '" "' + term + '"'
      : names[ticker] ?? (company ? '"' + company + '"' : '"' + ticker + '" stock');
    const provider=url.searchParams.get('provider') || 'google';
    const anchored='"'+(company || ticker)+'"'+(term?' "'+term+'"':'');
    if (provider==='gdelt') {
      const endpoint=new URL('https://api.gdeltproject.org/api/v2/doc/doc');
      endpoint.search=new URLSearchParams({query:anchored+' sourcelang:english',mode:'artlist',format:'json',timespan:'3d',maxrecords:'25'});
      const data=await (await download(endpoint)).json();
      if (!Array.isArray(data.articles)) throw Error('Invalid GDELT response');
      const articles=data.articles.filter(a=>a.url && a.title).map(a=>({
        title:a.title,link:a.url,publisher:a.domain,date:a.seendate
      }));
      return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(articles));
    }
    if (provider==='bing') {
      rss.hostname='www.bing.com';
      rss.pathname='/news/search';
      rss.search=new URLSearchParams({q:anchored,format:'rss'});
    } else if (provider==='google') {
      rss.search = new URLSearchParams({q: search + ' when:60d', hl:'en-US', gl:'US', ceid:'US:en'});
    } else return response.writeHead(400).end();
    const feed = await download(rss);
    const xml = await feed.text();
    if (!/<(?:rss|feed)\b/i.test(xml)) throw new Error('Invalid news feed');
    const modified = feed.headers.get('last-modified');
    if (modified) response.setHeader('Last-Modified', modified);
    return response.writeHead(200, { 'Content-Type':'application/xml', 'Cache-Control':'no-store' }).end(xml);
  } catch (error) {
    const status = error.name==='TimeoutError' ? 504 : [401,403,429].includes(error.status) ? error.status : 503;
    return response.writeHead(status).end('Feed unavailable');
  }
}
