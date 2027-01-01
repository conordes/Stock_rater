const API_BASE = window.location.hostname.includes('onrender.com') || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? ''
  : 'https://stock-rater-rtoj.onrender.com';

// Give requests made during a cold start extra time without blocking rendering.
const connectionMonitor = monitorSweeper();
function requestTimeout(ms) {
  return AbortSignal.timeout(ms + (connectionMonitor.connected() ? 0 : 55000));
}

function monitorSweeper() {
  const strip=document.getElementById('connection');
  const label=document.getElementById('connectionText');
  const retry=document.getElementById('retryConnection');
  const messages={
    connecting:label.textContent,
    connected:'Sweeper connected',
    offline:'Sweeper offline — retrying...'
  };
  let timer,request,lastSuccess=0,started=Date.now();
  const waiting=new Set();
  const connected=()=>strip.dataset.state==='connected';
  function show(state) {
    if (strip.dataset.state===state) return;
    strip.dataset.state=state;
    label.textContent=messages[state];
    retry.hidden=state!=='offline';
  }
  async function probe() {
    clearTimeout(timer);
    const controller=new AbortController();
    request=controller;
    const begin=Date.now();
    const timeout=setTimeout(()=>controller.abort(),2500);
    let ok=false;
    try {
      const response=await fetch(API_BASE+'/health',{cache:'no-store',signal:controller.signal});
      ok=response.status===200 && (await response.json())?.ok===true;
    } catch { /* A cold server can time out or return a temporary HTML page. */ }
    finally { clearTimeout(timeout); }
    if (controller!==request) return;
    request=null;
    if (ok) {
      lastSuccess=Date.now();
      show('connected');
      for (const ready of waiting) ready();
      timer=setTimeout(probe,60000);
    } else {
      if (connected()) started=begin;
      const offline=Date.now()-started>=60000;
      show(offline?'offline':'connecting');
      timer=setTimeout(probe,offline?10000:Math.max(0,2500-(Date.now()-begin)));
    }
  }
  function restart() {
    request?.abort();
    started=Date.now();
    show('connecting');
    probe();
  }
  retry.onclick=restart;
  window.addEventListener('online',restart);
  window.addEventListener('offline',()=>{
    clearTimeout(timer);
    request?.abort();
    request=null;
    started=Date.now()-60000;
    show('offline');
    timer=setTimeout(probe,10000);
  });
  function ready(signal) {
    if (signal.aborted) return false;
    if (connected() && Date.now()-lastSuccess<5000) return true;
    return new Promise(resolve=>{
      function finish(ok) {
        waiting.delete(resume);
        signal.removeEventListener('abort',cancel);
        resolve(ok);
      }
      const resume=()=>finish(true),cancel=()=>finish(false);
      waiting.add(resume);
      signal.addEventListener('abort',cancel,{once:true});
      if (connected() || strip.dataset.state==='offline') restart();
    });
  }
  probe();
  return {connected,ready};
}

const key = 'stock-rater.companies.v1';
const byId = id => document.getElementById(id);
const form = byId('company');
const nameField = byId('name');
const tickerField = byId('ticker');
tickerField.addEventListener('input',()=>tickerField.setCustomValidity(''));
const notes = byId('notes');
const search = byId('search');
const status = byId('status');
const sample = {
  id: 'asml-sample',
  name: 'ASML',
  notes: 'Research questions\n• What drives demand for lithography systems?\n• How does the installed base contribute to service revenue?',
  links: ['https://www.asml.com/en/investors'],
  tags: ['Semiconductors']
};
const samples = [
  { ...sample, ticker: 'ASML', countries: ['Netherlands','Taiwan','United States'], score: 84, changes: [4.2,-1.3,6.5,0,12.8] },
  { id: 'apple-sample', name: 'Apple', ticker: 'AAPL', countries: ['United States','China','India'], tags: ['Technology'], links: ['https://investor.apple.com/'], score: 78, changes: [-3.1,2.6,0,5.4,8.9] },
  { id: 'shell-sample', name: 'Shell', ticker: 'SHEL', countries: ['United Kingdom','Netherlands'], tags: ['Energy'], links: ['https://www.shell.com/investors.html'], score: 66, changes: [0,-2.4,3.7,-4.2,6.1] },
  { id: 'nike-sample', name: 'Nike', ticker: 'NKE', countries: ['United States','Vietnam','China'], tags: ['Apparel'], links: ['https://investors.nike.com/'], score: 59, changes: [1.7,0,-4.3,2.2,-7.6] }
];
let companies = [];
let writable = false;
let selectedId = null;
let editingId = null;
let links = [];
let tags = [];
try {
  const marker = key + '.samples-v2';
  const stored = localStorage.getItem(key);
  const parsed = stored === null ? [] : JSON.parse(stored);
  if (!Array.isArray(parsed)) throw new Error('Invalid saved data');
  companies = parsed;
  if (!localStorage.getItem(marker)) {
    const merged = parsed.map(item => ({
      ...samples.find(seed => seed.id === item.id), ...item
    }));
    for (const seed of samples) {
      if (stored !== null && seed.id === sample.id) continue;
      if (!merged.some(item => item.id === seed.id || item.name.trim().toLowerCase() === seed.name.toLowerCase())) {
        merged.push(seed);
      }
    }
    localStorage.setItem(key, JSON.stringify(merged));
    companies = merged;
    localStorage.setItem(marker, '1');
  }
  writable = true;
} catch {
  status.textContent = 'Saved companies could not be read from this browser.';
}

function persist(next) {
  if (!writable) return false;
  try {
    localStorage.setItem(key, JSON.stringify(next));
    companies = next;
    return true;
  } catch {
    status.textContent = 'Could not save changes to browser storage.';
    return false;
  }
}

function renderFieldList(id, values, isLink) {

  const list = byId(id);
  list.replaceChildren();
  values.forEach((value, index) => {
    const item = document.createElement('li');
    const label = document.createElement(isLink ? 'a' : 'span');
    label.textContent = value;
    if (isLink) {
      label.href = value;
      label.target = '_blank';
      label.rel = 'noopener noreferrer';
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove ' + value);
    remove.addEventListener('click', () => {
      values.splice(index, 1);
      renderFieldList(id, values, isLink);
      byId(isLink ? 'url' : 'tag').focus();
    });
    item.append(label, remove);
    list.append(item);
  });
}

function addValue(field, values, list, isLink) {
  let value = field.value.trim();
  if (!value) return true;
  if (isLink) {
    try {
      const url = sourceUrl(value);
      if (!url) throw new Error('Invalid URL');
      value = url.href;
    } catch {
      status.textContent = 'Enter a valid URL starting with https:// or http://.';
      field.focus();
      return false;
    }
  }
  if (!values.some(existing => isLink ? canonicalLink(existing) === canonicalLink(value) : existing.toLowerCase() === value.toLowerCase())) {
    values.push(value);
  }
  field.value = '';
  status.textContent = '';
  renderFieldList(list, values, isLink);
  return true;
}

function connectField(fieldId, buttonId, add) {
  const field = byId(fieldId);
  byId(buttonId).addEventListener('click', () => {
    add();
    field.focus();
  });
  field.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    add();
  });
}
const addLink = () => addValue(byId('url'), links, 'links', true);
const addTag = () => addValue(byId('tag'), tags, 'tags', false);
connectField('url', 'add-url', addLink);
connectField('tag', 'add-tag', addTag);

function renderSaved() {
  const list = byId('saved');
  const query = search.value.trim().toLowerCase();
  const matches = companies.filter(company => (company.name+' '+(company.ticker||'')).toLowerCase().includes(query));
  byId('count').textContent = companies.length;
  byId('load').disabled = !selectedId;
  list.replaceChildren();
  if (!matches.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = query ? 'No matching companies.' : 'No saved companies yet.';
    list.append(empty);
  }
  for (const company of matches) {
    const row = document.createElement('li');
    row.className = 'saved-item' + (company.id === selectedId ? ' selected' : '');
    const pick = document.createElement('button');
    pick.className = 'pick';
    pick.setAttribute('aria-pressed', String(company.id === selectedId));
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = badgeSymbol(company);
    const content = document.createElement('span');
    content.className = 'item-text';
    content.textContent = company.name;
    if (company.tags.length) {
      const detail = document.createElement('small');
      detail.textContent = company.tags.join(' · ');
      content.append(detail);
    }
    pick.append(avatar, content);
    pick.addEventListener('click', () => {
      openCompany(company);
    });
    const remove = document.createElement('button');
    remove.className = 'remove delete';
    remove.setAttribute('aria-label', 'Delete ' + company.name);
    remove.title = 'Delete ' + company.name;
    remove.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg>';
    remove.addEventListener('click', () => {
      if (!window.confirm('Delete ' + company.name + ' from saved companies?')) return;
      if (!persist(companies.filter(item => item.id !== company.id))) return;
      if (selectedId === company.id) selectedId = null;
      if (editingId === company.id) editingId = null;
      renderSaved();
      status.textContent = company.name + ' deleted.';
      search.focus();
    });
    row.append(pick, remove);
    list.append(row);
  }
}

function openCompany(company) {
  nameField.setCustomValidity('');
  editingId = company?.id ?? null;
  selectedId = editingId;
  nameField.value = company?.name ?? '';
  tickerField.value = company?.ticker ?? '';
  tickerField.setCustomValidity('');
  notes.value = company?.notes ?? '';
  byId('url').value = '';
  byId('tag').value = '';
  links = [...(company?.links ?? [])];
  tags = [...(company?.tags ?? [])];
  renderFieldList('links', links, true);
  renderFieldList('tags', tags, false);
  renderSaved();
  status.textContent = company ? company.name + ' loaded.' : '';
  nameField.focus();
}

byId('new').addEventListener('click', () => openCompany());
byId('load').addEventListener('click', () => {
  const company = companies.find(item => item.id === selectedId);
  if (company) openCompany(company);
});
search.addEventListener('input', renderSaved);
nameField.addEventListener('input', () => nameField.setCustomValidity(''));
form.addEventListener('submit', event => {
  event.preventDefault();
  const name = nameField.value.trim();
  if (!name) {
    nameField.setCustomValidity('Enter a company name.');
    nameField.reportValidity();
    return;
  }
  const ticker=tickerField.value.trim().toUpperCase();
  if (ticker && !/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(ticker)) {
    tickerField.setCustomValidity('Enter a symbol such as SIE.DE or leave blank.');
    tickerField.reportValidity();
    return;
  }
  tickerField.value=ticker;
  if (!addLink() || !addTag()) return;
  const id = editingId ?? crypto.randomUUID();
  const saved = companies.find(item=>item.id===id);
  const company = {
    ...saved,
    ...(saved && (saved.name.toLowerCase() !== name.toLowerCase() || ticker!==(saved.ticker||'')) ?
      {price:null, quoted:false,currency:null,quoteSymbol:null} : {}),
    ticker,
    equipped: saved?.equipped ?? defaultFeeds(),
    id, name, notes: notes.value, links: [...links], tags: [...tags],
    depth: saved?.depth ?? 2
  };
  const next = editingId
    ? companies.map(item => item.id === id ? company : item)
    : [...companies, company];
  if (!persist(next)) return;
  editingId = id;
  selectedId = id;
  search.value = '';
  renderSaved();
  status.textContent = name + ' saved.';
});
renderSaved();

const period = byId('period');
const treePeriod = byId('treePeriod');
treePeriod.append(...Array.from(period.children, option => option.cloneNode(true)));
treePeriod.onchange = () => {
  period.selectedIndex = treePeriod.selectedIndex;
  const item = companies.find(c => location.hash === '#company/' + encodeURIComponent(c.id));
  if (item) renderDetail(item);
};
const daily = byId('daily');
const dailyKey = key + '.dailyDemo';
function displayDaily(enabled) {
  daily.setAttribute('aria-pressed', String(enabled));
  daily.textContent = 'Daily auto-sweep · ' + (enabled ? 'On' : 'Off');
}
try {
  displayDaily(localStorage.getItem(dailyKey) === 'true');
} catch {
  displayDaily(false);
}
daily.onclick = () => {
  const enabled = daily.getAttribute('aria-pressed') !== 'true';
  displayDaily(enabled);
  try {
    localStorage.setItem(dailyKey, String(enabled));
  } catch {
    daily.title = 'Demo setting available for this session only.';
  }
};
function scoreIndex() {
  // Compare consecutive runs using the same short-term weighting as Day.
  return Math.max(0, period.selectedIndex - 1);
}
function changeLabel(delta) {
  if (period.selectedIndex > 0) return 'Preview';
  if (delta == null) return 'No comparison yet';
  return (delta > 0 ? '↑ +' : delta < 0 ? '↓ ' : '— ') + delta.toFixed(1);
}
const query = byId('query');
const tagFilter = byId('tagFilter');
const direction = byId('direction');
const country = byId('country');
function badgeSymbol(item) {
  return item.ticker || item.quoteSymbol || item.name.slice(0,2).toUpperCase();
}

function setOptions(select, label, values) {
  const previous = select.value;
  const options = [...new Set(values)].sort();
  select.replaceChildren(new Option(label, ''), ...options.map(value => new Option(value, value)));
  if (options.includes(previous)) select.value = previous;
}

function showPage() {
  const home = !location.hash || location.hash === '#home';
  const guide = location.hash === '#guide';
  byId('welcome').hidden = !home && !guide;
  byId('landing').hidden = !home;
  byId('guide').hidden = !guide;
  document.querySelector('.top').hidden = home || guide;
  document.querySelector('main').hidden = home || guide;
  document.title = guide ? 'How to Use · Stock rater' : 'Stock rater';
  const workshop = showWorkshop();
  const builderOpen = location.hash === '#builder';
  byId('builder').hidden = !builderOpen;
  const tableOpen = location.hash === '#table';
  const current = companies.find(item => location.hash === '#company/' + encodeURIComponent(item.id));
  byId('detail').hidden = !current;
  if (current) {
    renderDetail(current);
    if (activeSweep !== current.id) refreshQuote(current);
  }
  byId('maker').hidden = home || guide || workshop || builderOpen || tableOpen || Boolean(current);
  byId('table').hidden = !tableOpen;
  for (const link of document.querySelectorAll('nav a')) {
    link.setAttribute('aria-current', link.hash === (builderOpen || workshop ? '#builder' : tableOpen || current ? '#table' : '#maker') ? 'page' : 'false');
  }
  if (tableOpen) {
    setOptions(tagFilter, 'All tags', companies.flatMap(item => item.tags));
    setOptions(country, 'All countries', companies.flatMap(item => item.countries ?? []));
    setOptions(byId('sectorFilter'), 'All sectors', companies.map(sectorOf));
    const sweeper = byId('sweeperFilter');
    const selected = sweeper.value;
    sweeper.replaceChildren(new Option('All sweepers', ''), new Option('None equipped', 'none'),
      ...tools.map(tool => new Option(tool.name, tool.id)));
    if (selected === 'none' || tools.some(tool => tool.id === selected)) sweeper.value = selected;
    renderTable();
  }
  window.scrollTo(0, 0);
}

function element(type, content, className = '') {
  const node = document.createElement(type);
  node.textContent = content;
  node.className = className;
  return node;
}

function sectorOf(item) {
  if (item.sector) return item.sector;
  const tags = item.tags.join(' ');
  if (/semiconductor|chipmaker/i.test(tags)) return 'Semiconductors';
  if (/artificial intelligence|\bai\b|software|cloud/i.test(tags)) return 'AI / Software';
  if (/industrial|manufacturing|machinery/i.test(tags)) return 'Industrials';
  if (/energy|oil|gas/i.test(tags)) return 'Energy';
  if (/consumer|retail|apparel/i.test(tags)) return 'Consumer';
  const sectors = { ASML: 'Semiconductors', AAPL: 'Consumer', NKE: 'Consumer', SHEL: 'Energy' };
  return sectors[item.ticker] ?? 'Unclassified';
}

const themes = {
  'Tariffs / Trade': /tariff|trade|export controls|sanctions/i,
  Regulation: /regulat|approval|fine|filing|investigation|litigation/i,
  'Supply Chain': /supply|supplier|shortage|outage|strike|shipping|recall/i,
  'Earnings / Guidance': /earnings|guidance|revenue|margin|cash flow/i,
  Subsidies: /subsid/i
};
function passesFilters(item) {
  const value = id => byId(id + 'Filter').value;
  if (value('sector') && value('sector') !== sectorOf(item)) return false;
  if (value('range') && value('range') !== ratingFor(currentScore(item))) return false;
  const ids = equipped(item);
  if (value('sweeper') === 'none' ? ids.length : value('sweeper') && !ids.includes(value('sweeper'))) return false;
  if (value('link') && value('link') !== (item.links.length ? 'Yes' : 'No')) return false;
  const level = item.depth ?? 2;
  if (value('depth') && value('depth') !== (level <= 2 ? 'direct' : level <= 5 ? 'chain' : 'deep')) return false;
  const days = item.lastSweepAt ? (Date.now() - item.lastSweepAt) / 86400000 : null;
  if (value('fresh') === 'unknown' && days !== null) return false;
  if (value('fresh') === 'day' && (days === null || days > 1)) return false;
  if (value('fresh') === 'week' && (days === null || days > 7)) return false;
  if (value('fresh') === 'stale' && (days === null || days <= 30)) return false;
  if (value('move')) {
    const delta = lastSweepChange(item);
    if (delta == null) return false;
    const trend = delta > 0 ? 'Up' : delta < 0 ? 'Down' : 'Flat';
    if (value('move') === 'big' ? Math.abs(delta) < 5 : value('move') !== trend) return false;
  }
  if (!value('size') && !value('theme') && !value('split')) return true;
  const root = buildTree(item)[0];
  const count = root.size - 1;
  if (value('size') && value('size') !== (count >= 50 ? 'high' : count >= 15 ? 'medium' : 'simple')) return false;
  if (value('theme')) {
    const pattern = themes[value('theme')];
    if (!item.tags.some(tag => pattern.test(tag)) && !root.signals.some(signal => pattern.test(signal.term))) return false;
  }
  if (value('split')) {
    if (!(root.qualitative * root.quantitative < 0)) return false;
    if (value('split') === 'positive' && root.qualitative < 0) return false;
    if (value('split') === 'negative' && root.qualitative > 0) return false;
  }
  return true;
}

function renderTable() {
  scoreTime = Date.now();
  const preview = period.selectedIndex > 0;
  byId('comparisonNote').textContent = (preview
    ? period.value + ' previews score weighting only. Choose Since last sweep for changes.'
    : 'Changes compare the two latest sweeps per company.') + ' Daily auto-sweep is a demo only.';
  direction.disabled = preview;
  const body = byId('rows');
  body.replaceChildren();
  const term = query.value.trim().toLowerCase();
  for (const item of companies) {
    const ticker = badgeSymbol(item);
    const places = item.countries ?? [];
    const delta = currentChange(item);
    const trend = delta > 0 ? 'Up' : delta < 0 ? 'Down' : 'Flat';
    if (!(item.name + ' ' + ticker).toLowerCase().includes(term)) continue;
    if (tagFilter.value && !item.tags.includes(tagFilter.value)) continue;
    if (country.value && !places.includes(country.value)) continue;
    if (!passesFilters(item)) continue;
    if (!preview && direction.value && (delta == null || direction.value !== trend)) continue;

    const row = document.createElement('tr');
    const identity = row.insertCell();
    const button = element('button', '', 'identity');
    const label = element('span', item.name);
    label.append(element('small', quoteLabel(item)));
    button.append(element('span', ticker, 'symbol'), label);
    identity.append(button);
    const count = sourceCount(item);
    const stats = row.insertCell();
    stats.append(element('span', places.length + (places.length === 1 ? ' country' : ' countries')),
      element('small', count + (count === 1 ? ' source' : ' sources') + ' · Depth ' + (item.depth ?? 2)));
    const score = row.insertCell();

    const value = currentScore(item);
    score.append(element('strong', value, ratingFor(value)), element('span', ' / 100'),
      element('small', changeLabel(delta), trend));
    row.addEventListener('click', () => { location.hash = 'company/' + encodeURIComponent(item.id); });
    body.append(row);
  }
  byId('empty').hidden = body.rows.length > 0;
}

const filterInputs = [query, ...document.querySelectorAll('.filters select')];
for (const control of [period, ...filterInputs]) {
  control.addEventListener('input', renderTable);
}
byId('reset').onclick = () => {
  for (const control of filterInputs) control.value = '';
  renderTable();
};


const run = byId('run');
const stage = byId('stage');
const bar = document.querySelector('progress');
const inspector = byId('inspector');
let activeSweep = null;
let liveTree = null;
let sweepController;
const stopSweep=byId('stopSweep');
stopSweep.onclick=()=>sweepController?.abort();

function sourceCount(item) {
  return item.links.length + tools.filter(tool => equipped(item).includes(tool.id)).reduce((n, tool) => n + tool.urls.length, 0);
}

function quoteLabel(item) {
  if (!item.quoted || !Number.isFinite(item.price) || item.price<=0) return 'NA';
  const currency=item.currency ?? 'USD';
  if (!/^[a-z]{3}$/i.test(currency)) return 'NA';
  const price=currency==='GBp' || currency==='GBX'
    ? item.price.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:4})+'p'
    : new Intl.NumberFormat('en-US',{style:'currency',currency}).format(item.price);
  const label=item.quoteSymbol && item.ticker && item.quoteSymbol!==item.ticker ? item.quoteSymbol+' · ' : '';
  return label+price+' · Market';
}

// Keep a bounded, company-specific index. Only public news terms go to search.
const fillerTerms = new Set(('to of if so no we up on in an at it by as is he me my now than then that these those their there some when where who which whose whom why how what just way ways still only even really very too much many most best better biggest worst top long every all any few big good bad great next last another other final full high low old ever never again for and off out over into under about after before but had have has been being was were does did do will would should can could might must may you your his her our they them its itself are here this with without while since until back near across between during against through despite amid ahead makes make made making getting get gets got take takes need needs want wants see sees shows show know worth find coming comes come gives give buy sell hold keep date time watch look looks like reports report reveals says said according plans set ready expected expectations starts latest month day days week year years today tomorrow yesterday going money million billion trillion stock stocks share shares price market markets company new news investor investors analyst analysts business wall street finance update live review fine record filing press release support skip main content footer site map contact store home faq terms privacy learn more read linked exit data page access view').split(' '));
// Search vocabulary is deliberately narrower than the scoring dictionary.
const genericTerms = new Set(('shortage shortages end ends ending major halt halts halted stop stops start rise rises fall falls jump jumps drop drops cuts cut hits hit deal deals risk risks impact growth pressure loss losses gain gains warning concerns concern outlook guidance outlook profit profits sales demand supply revenue earnings financial results quarter retirement retail tariffs tariff coal trade rates rate investment investments expansion partnership litigation sanctions outage strike recall upgrade downgrade approval customer customers supplier suppliers partner partners government country countries regulator industry sector group world economy economic international exclusive breaking report analysis reuters bloomberg yahoo associated times daily journal morningstar seeking alpha cnbc forbes insider media prediction forecast forecasts shares tech technology products product services key plans move moves years future reasons reason raises lowers million billion ceo cfo inc limited corp shares amid sparks boost boosts fears faces delays delay crisis ban woes business slump slowdown sector strong weak higher lower latest close open moves grows slows billion may all why how after here what big new first next vs').split(' '));
const specificTopics = new Set(['export controls','supply chain','artificial intelligence','data center','semiconductors','smartphones','antitrust']);
function searchTerm(term) {
  const key=term.trim().toLowerCase();
  return usableTerm(key) && !genericTerms.has(key) && (specificTopics.has(key) ||
    /^(?:[A-Z]{2,10}|[A-Z][a-zA-Z0-9-]{2,31}|i[A-Z]\w+)$/.test(term));
}
const namedTopics = ['SK Hynix','MATCH Act','TSMC','Samsung','Micron','EUV','DUV','BIS','Intel',
  'Nvidia','OpenAI','Microsoft','Apple','Amazon','Google','Foxconn','Qualcomm','Broadcom','ASML',
  'AMD','Zeiss','Tokyo Electron','Applied Materials','SMIC','Nikon','Huawei','Commerce Department',
  'European Commission','Federal Reserve','FTC','SEC','DOJ','export controls','export restrictions',
  'lithography','chipmaking','HBM','DRAM','GPU','chip equipment',...specificTopics];
const queryNoise = new Set('the this that new high low report news end major halt shortage usd eur gbp krw et est utc gmt inc ltd plc pdf rss xml html http api www cookies copyright ceo cfo eps yoy qoq more see sk match act hynix'.split(' '));

function safeLead(item,term) {
  const key=term.toLowerCase();
  return /^[\p{L}\p{N} -]{2,55}$/u.test(term) && usableTerm(key) && !queryNoise.has(key)
    && !mentions(item.name,term) && key!==item.ticker?.toLowerCase();
}
function queryTerms(item,article,entities=[]) {
  const text=[article.title,article.snippet,article.summary,article.text].filter(Boolean).join(' ')
    .replace(/\bsk[\s-]*hynix\b/gi,'SK Hynix');
  const normalized=normalizeText(text);
  const found=new Map();
  const add=term=>{
    if (safeLead(item,term)) found.set(term.toLowerCase(),term);
  };
  for (const term of [...namedTopics,...entities,...(item.countries||[])]) {
    if (normalized.includes(normalizeText(term))) add(term);
  }
  for (const m of text.matchAll(/\b(?:supplier|customer|regulator|partners? with|partner|supplied by|supplies to|manufacturer|chipmaker|client)\s+([\p{L}][\p{L}\d-]{2,31})/giu)) {
    if (/^\p{Lu}/u.test(m[1])) add(m[1]);
  }
  for (const m of text.matchAll(/\b([A-Z][\w-]{2,30})\s+(?:Corp(?:oration)?|Inc|Ltd|plc|Technologies|Semiconductor|Group)\b/g)) add(m[1]);
  for(const match of text.matchAll(/\b(?:[A-Z]{2,8}\d{0,4}|[A-Za-z]+[a-z][A-Z][A-Za-z0-9]+|[A-Z]{2,6}-\d{2,5})\b/g)) {
    add(match[0]);
  }
  return [...found.values()];
}

function searchQueue(item) {
  const candidates=new Map(), seen=new Set(), attempted=new Set();
  const prior=new Set((item.discovery?.searched || []).map(t=>t.toLowerCase()));
  function offer(term,priority) {
    if (!safeLead(item,term)) return;
    const key=term.toLowerCase();
    const entry=candidates.get(key) || {term,priority:0};
    entry.priority+=priority;
    candidates.set(key,entry);
  }
  function read(article,entities=[]) {
    const address=canonicalLink(article.link || article.url) || article.title;
    const key=article.body_text && address ? address+'#body' : address;
    if (!key || seen.has(key)) return;
    seen.add(key);
    const direct=directMatch(item,[article.title,article.snippet,article.summary,article.text].join(' '));
    for (const term of queryTerms(item,article,entities)) {
      const priority=(direct?4:1)+(mentions(article.title||'',term)?3:0)+(namedTopics.includes(term)?2:0);
      offer(term,priority);
    }
  }
  function next() {
    const choice=[...candidates.entries()].filter(([k])=>!attempted.has(k))
      .sort(([a,x],[b,y])=>Number(prior.has(a))-Number(prior.has(b)) || y.priority-x.priority || a.localeCompare(b))[0];
    if (!choice) return '';
    attempted.add(choice[0]);
    return choice[1].term;
  }
  return {read,next,offer,attempted};
}

function blockedArticle(raw) {
  const key=canonicalLink(raw);
  return !key ||
    /\/(login|logout|sign-?in|sign-?up|subscribe|account|cart|checkout|privacy(-policy)?|cookies?|terms-of-use|careers|contact-us|sitemap)(?:\/|\?|$)|\.(pdf|jpg|png|svg|zip|mp4|mp3)(?:\?|$)/i.test(key);
}
function sourceUrl(raw) {
  try {
    const value=String(raw).trim();
    const url=new URL(value.match(/^\[[^\]]*\]\((https?:\/\/.+)\)$/i)?.[1] || value);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    url.hash='';
    url.pathname=url.pathname.replace(/\/+$/,'');
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.*|preflang|fbclid|gclid|dclid|msclkid|ref|ref_src|mc_cid|mc_eid|srsltid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url;
  } catch { return null; }
}
function canonicalLink(raw) {
  const url=sourceUrl(raw);
  return url ? url.host.replace(/^www\./,'')+url.pathname.replace(/\/+$/,'')+url.search : '';
}
function companyTerm(name) {
  const parts=String(name||'').trim().split(/[\s,]+/);
  while (parts.length>1 && /^(ag|nv|inc|ltd|plc|corp|se)$/i.test(parts.at(-1).replace(/\./g,''))) parts.pop();
  return parts.join(' ');
}

function stemToken(word) {
  if (word.length<4 || !/^[a-z]+$/.test(word)) return word;
  let root=word.replace(/ies$/,'y').replace(/(ss|sh|ch|x|z)es$/,'$1').replace(/([^sui])s$/,'$1');
  root=root.replace(/(.{3,})ly$/,'$1');
  if (/(ing|ed)$/.test(root)) root=root.replace(/(.{3,}?)(ing|ed)$/,'$1').replace(/([bdglmnprt])\1$/,'$1');
  root=root.replace(/(.{3,}?)(ment|tion)$/,'$1').replace(/(.{3,})e$/,'$1');
  return root.length>=3?root:word;
}

function matchTokens(text) {
  const raw=String(text||'').toLowerCase().replace(/[’']s\b/g,'').replace(/[’']/g,'');
  return Array.from(raw.matchAll(/[\p{L}\p{N}]+/gu),m=>({
    word:m[0],stem:stemToken(m[0]),hyphen:/[-‐‑]/.test(raw[m.index+m[0].length]||'')
  }));
}

// Normalized edit similarity >= .80. Stop as soon as the edit budget is exceeded.
function nearToken(a,b) {
  const limit=Math.floor(Math.max(a.length,b.length)/5);
  if (Math.min(a.length,b.length)<5 || Math.abs(a.length-b.length)>limit ||
      Math.max(a.length,b.length)>80 || /\d/.test(a+b)) return false;
  // At most one disjoint pair can be broken per edit.
  if (a.length>=2*(limit+1)) {
    let pair=false;
    for (let i=0;i<=limit;i++) {
      if (b.includes(a.slice(i*2,i*2+2))) { pair=true; break; }
    }
    if (!pair) return false;
  }
  const row=Array.from({length:b.length+1},(_,i)=>i);
  for (let i=1;i<=a.length;i++) {
    let prev=row[0],best=i;
    row[0]=i;
    for (let j=1;j<=b.length;j++) {
      const old=row[j];
      row[j]=Math.min(row[j]+1,row[j-1]+1,prev+Number(a[i-1]!==b[j-1]));
      prev=old;
      best=Math.min(best,row[j]);
    }
    if (best>limit) return false;
  }
  return row[b.length]<=limit;
}

function matchAt(source,start,term) {
  const n=term.length;
  if (!n) return;
  if (n===1) {
    const token=source[start],target=term[0];
    if (token.word===target.word) return {kind:'exact',positions:[start]};
    if (token.stem===target.stem) return {kind:'stem',positions:[start]};
    if (token.hyphen && source[start+1]) {
      const joined=token.word+source[start+1].word;
      if (stemToken(joined)===target.stem || nearToken(joined,target.word)) return {kind:'fuzzy',positions:[start,start+1]};
    }
    if (nearToken(token.word,target.word)) return {kind:'fuzzy',positions:[start]};
    return;
  }
  if (n===2 && term[0].hyphen && source[start].word===term[0].word+term[1].word)
    return {kind:'fuzzy',positions:[start]};
  if (!term.some(t=>t.stem===source[start].stem)) return;
  if (term.every((t,j)=>source[start+j]?.stem===t.stem)) {
    return {kind:term.every((t,j)=>source[start+j].word===t.word)?'exact':'stem',
      positions:term.map((_,j)=>start+j)};
  }
  const remaining=term.map(t=>t.stem),positions=[];
  for (let j=start;j<Math.min(start+8,source.length);j++) {
    const k=remaining.indexOf(source[j].stem);
    if (k<0) continue;
    remaining.splice(k,1);
    positions.push(j);
    if (!remaining.length) break;
  }
  if (positions.length*4>=3*n) return {kind:'window',positions};
}

function textMatch(text,name) {
  const target=matchTokens(name);
  if (!target.length) return;
  const normalized=normalizeText(String(text||''));
  if (normalized.includes(' '+target.map(t=>t.word).join(' ')+' ')) return 'exact';
  let best;
  for (const line of String(text||'').split(/[!?;\n]|\.(?=\s)/)) {
    const source=matchTokens(line);
    for (let i=0;i<source.length;i++) {
      const kind=matchAt(source,i,target)?.kind;
      if (kind==='exact') return kind;
      if (kind && (!best || kind==='stem')) best=kind;
    }
  }
  return best;
}

function mentions(text,name) {
  return Boolean(textMatch(text,name));
}
function directMatch(item,text) {
  if (mentions(text,companyTerm(item.name))) return true;
  const ticker=item.ticker;
  if (!ticker) return false;
  return ticker.length>2 ? normalizeText(text).includes(normalizeText(ticker)) : text.split(/[^\p{L}\p{N}]+/u).includes(ticker);
}
function anchorScore(item,title,snippet='',entities=[]) {
  if (directMatch(item,title)) return 1;
  if (directMatch(item,snippet)) return .8;
  for (const entity of entities) {
    if (mentions(title,entity) || mentions(snippet,entity)) return .6;
  }
  // A country alone is too broad. Require a confirmed country and industry together.
  const text=title+' '+snippet;
  if ((item.countries || []).some(country=>mentions(text,country)) &&
      (item.tags || []).some(tag=>specificTopics.has(tag.toLowerCase()) && mentions(text,tag))) return .5;
  return 0;
}
// Only explicit relationships in first-hop, company-anchored sources can extend the gate.
function confirmedEntities(item,docs) {
  const names=new Set();
  for (const doc of docs) {
    if (doc.followup || doc.hop>1) continue;
    const text=doc.title+' '+(doc.snippet||'');
    for (const m of text.matchAll(/\b(?:supplier|customer|partner|regulator|partners with|supplied by|supplies to)\s+([A-Z][\w-]{1,31})/gi)) {
      const before=text.slice(0,m.index).split(/[.!?;:\n]/).pop().trim().replace(/['’]s$/,'');
      if (directMatch(item,before.split(/\s+/).slice(-5).join(' ')) && searchTerm(m[1]) && !directMatch(item,m[1])) names.add(m[1]);
    }
  }
  return [...names];
}
// Normalize monetary descriptions only for matching. Scoring still uses the original figures.
const eventActions = new Map();
for (const [type,terms] of Object.entries({
  order:'order orders ordered ordering deal deals contract contracts buys buy buying purchase purchases purchased procures procurement sourcing supply supplies supplying booking books secures',
  filing:'filing filings files filed disclosure discloses',
  acquisition:'acquisition acquisitions acquires acquire takeover merger',
  investment:'investment investments invests invest investing',
  partnership:'partnership partners alliance collaboration',
  earnings:'earnings profit profits results',
  cancellation:'cancels cancelled canceled cancel scraps terminates',
  shortage:'shortage shortages',
  approval:'approval approves approved',
  recall:'recall recalls recalled'
})) for (const word of terms.split(' ')) eventActions.set(word,type);

function eventProfile(item,event,entities) {
  const title=(event.title||'').replace(/\s+[-|–—]\s+(Reuters|Bloomberg|CNBC|Yahoo Finance|AP News)$/i,'')
    .replace(/\bSK[\s-]*hynix\b/gi,'Hynix')
    .replace(/\b(?:usd|eur|krw|gbp|jpy|cny|euros?|dollars?|won|yen|yuan)\b|[$€£¥₩]/gi,' ')
    .replace(/\b\d[\d,.]*\s*(?:trillion|billion|million|thousand|tn|bn|mn|mln|bln|[bmtk])?\b/gi,' ');
  const words=normalizeText(title).trim().split(/\s+/);
  const actions=words.map(t=>eventActions.get(t)).filter(Boolean);
  const action=actions.includes('cancellation')?'cancellation':actions[0];
  const target=new Set(normalizeText(item.name+' '+(item.ticker||'')).trim().split(' '));
  const tokens=new Set(), partners=new Set(), products=new Set();
  const names=new Set([...entities,...(item.countries||[])].map(t=>t.toLowerCase()));
  const proper=new Set((title.match(/\b[A-Z][a-zA-Z0-9-]{2,}\b/g)||[]).map(t=>t.toLowerCase()));
  for (let t of words) {
    if (!t || /^(a|an|the|in|on|to|of|for|and|its|with|at|from|by|exclusive|reuters|s|as|worth|valued|new|report|reports|says|will|is|has|signs|signed|inks|lands|wins|places|placed|equipment|machines?|tools?|company|inc|corp|ltd)$/.test(t)) continue;
    if (eventActions.has(t)) { tokens.add(eventActions.get(t)); continue; }
    if (target.has(t)) { tokens.add('@target'); continue; }
    if (/^(duv|euv|dram|hbm|gpu|cpu|nand|iphone|ipad)$/.test(t)) products.add(t);
    if (/^(scanners?|lithography|chips?|semiconductors?|systems?|technology|memory|manufacturing|advanced|production|duv|euv|dram|hbm|gpu|cpu|nand|iphone|ipad|ai)$/.test(t)) {
      tokens.add(t.replace(/s$/,''));
      continue;
    }
    tokens.add(t);
    if (names.has(t) || (proper.has(t) && usableTerm(t) && !eventActions.has(t))) partners.add(t);
  }
  return {tokens,partners,products,action,time:Date.parse(event.date)};
}
function intersects(a,b) {
  for (const t of a) if (b.has(t)) return true;
  return false;
}
function sameStory(a,b) {
  if (a.copy && a.copy===b.copy && ((a.wire && a.wire===b.wire) || intersects(a.tokens,b.tokens))) return true;
  if (a.action && b.action && a.action!==b.action) return false;
  if (a.products.size && b.products.size && !intersects(a.products,b.products)) return false;
  const partner=intersects(a.partners,b.partners);
  if (a.partners.size && b.partners.size && !partner) return false;
  const hours=Math.abs(a.time-b.time)/3600000;
  if (a.action && a.action===b.action && partner && hours<=72) return true;
  let common=0;
  for (const token of a.tokens) if (b.tokens.has(token)) common++;
  const union=a.tokens.size+b.tokens.size-common;
  return common>0 && (common===union || (common>=3 && common/union>=.45));
}
function outlet(signal) {
  return signal.branch?.find(b=>b.type==='Publisher')?.name || new URL(signal.link).hostname.replace(/^www\./,'');
}
function reportDomain(report) {
  const direct=sourceUrl(report.link);
  const publisher=sourceUrl(report.publisherUrl);
  const host=(publisher || direct)?.hostname.replace(/\.$/,'') || '';
  // A news aggregator's redirect URL does not identify an independent outlet.
  if (!host || host==='news.google.com') return '';
  const labels=host.split('.');
  const compound=/\.(co|com|gov|net|org|edu|ac|go)\.[a-z]{2}$/.test(host);
  return labels.slice(compound?-3:-2).join('.');
}
function reportTier(report,domain) {
  if (/\.(gov|mil)$|\.(gov|go)\.[a-z]{2}$/.test(domain) || filingSignal(report)) return 'official';
  if (report.tier) return report.tier;
  return report.publisherUrl || report.branch?.some(b=>b.type==='Publisher' || b.type==='Headline') ? 'news' : 'web';
}
function attribution(s) {
  const credit=[s.title,s.snippet,s.body_text?.slice(0,300)].filter(Boolean).join(' | ');
  const wire=credit.match(/(?:\(|\bvia |\bby |[-–—|]\s*|^)(Reuters|Associated Press|AP|Bloomberg|AFP|PR Newswire|GlobeNewswire)(?=\)|\s*[-–—|:]|\s*$)/i)?.[1];
  const domain=reportDomain(s);
  const origin=wire?.toLowerCase().replace('associated press','ap').replace(/\s/g,'') ||
    (/^(reuters|apnews|bloomberg|afp|prnewswire|globenewswire)\./.test(domain)?domain.split('.')[0].replace('apnews','ap'):'');
  const lead=normalizeText(s.body_text||s.snippet||'').trim().split(' ').slice(0,32);
  const headline=normalizeText(s.title||'').trim();
  return {origin,copy:lead.length>=14?lead.join(' '):headline.split(' ').length>=9?'title:'+headline:''};
}
function relationship(item,event,filing) {
  if (filing) return {label:'Company filing',weight:1};
  const text=[event.title,event.snippet,event.body_text?.slice(0,1500)].filter(Boolean).join('. ');
  const linked=text.split(/[.!?;\n]/).find(line=>directMatch(item,line) &&
    /\b(?:suppl(?:y|ies|ier|iers|ied)|partners?|partnership|customers?|clients?|orders?|contracts?)\b/i.test(line));
  if (linked) {
    const major=/\b(?:key|major|primary|exclusive|sole|largest|strategic|critical)\b/i.test(linked);
    return {label:major?'Key relationship mentioned':'Business relationship mentioned',weight:major?1:.85};
  }
  if (directMatch(item,event.title)) return {label:'Direct company headline',weight:1};
  if (directMatch(item,text)) return {label:'Company mentioned in text',weight:.65};
  return {label:'Indirect exposure',weight:.4};
}
function conflicting(a,b) {
  return Number.isFinite(b.direction) && a.direction*b.direction<0 &&
    Math.min(Math.abs(a.direction),Math.abs(b.direction))>=.15;
}
function corroboration(signal) {
  const domains=new Map(), urls=new Set();
  const origins=new Set(),copies=new Set(),independent=new Set();
  let syndicated=0,conflicts=0;
  for (const source of [signal,...(signal.alsoReported || [])]) {
    const url=canonicalLink(source.link);
    const domain=reportDomain(source);
    if (!url || !domain || urls.has(url) || domains.has(domain)) continue;
    urls.add(url);
    const {origin,copy}=source.attribution || attribution(source);
    const repeat=(origin && origins.has(origin)) || (copy && copies.has(copy));
    if (origin) origins.add(origin);
    if (copy) copies.add(copy);
    if (repeat) { syndicated++; continue; }
    if (conflicting(signal,source)) { conflicts++; continue; }
    domains.set(domain,reportTier(source,domain));
    independent.add(origin || domain);
  }
  const count=domains.size;
  const bonus=new Set(domains.values()).size>=2 ? .15 : 0;
  const base=Math.min(1.6,1+.25*Math.log2(Math.max(1,count)));
  return {count,bonus,syndicated,conflicts,domains:[...domains.keys()],independent:[...independent],multiplier:Math.min(1.75,base+bonus)};
}
function effectiveCredibility(signal) {
  return signal.credibility*(signal.relationship?.weight??1)*(signal.corroboration || corroboration(signal)).multiplier;
}
function corroborationBadge(signal) {
  const {count,bonus,multiplier}=signal.corroboration || corroboration(signal);
  const label=count>1 ? 'Corroborated by '+count+' unique domains' : count ? '1 unique domain' : 'Publisher domain unknown';
  const badge=element('small',label+' · Weight boost: '+multiplier.toFixed(2)+'x','freshness');
  badge.title=bonus ? 'Includes a 0.15 cross-category bonus' : 'Each publisher domain counts once';
  return badge;
}
function mergeCoverage(winner,other) {
  const reports=winner.alsoReported || (winner.alsoReported=[]);
  for (const report of [{title:other.title,link:other.link,direction:other.direction,attribution:attribution(other),outlet:outlet(other),publisherUrl:other.publisherUrl,tier:reportTier(other,reportDomain(other)),date:other.sourceDate || other.date},...(other.alsoReported||[])]) {
    if (!canonicalLink(report.link) || canonicalLink(report.link)===canonicalLink(winner.link)) continue;
    const published=Date.parse(report.date);
    const original=attribution(winner);
    const syndicated=report.attribution && ((original.origin && original.origin===report.attribution.origin) || (original.copy && original.copy===report.attribution.copy));
    if (!syndicated && !conflicting(winner,report) && Number.isFinite(published) && (!Number.isFinite(Date.parse(winner.date)) || published>Date.parse(winner.date))) {
      winner.sourceDate ??= winner.date || '';
      winner.date=report.date;
      winner.date_unknown=false;
    }
    const identity=r=>reportDomain(r) || (r.outlet || outlet(r)).toLowerCase();
    if (identity(report)===identity(winner)) continue;
    const i=reports.findIndex(r=>identity(r)===identity(report));
    if (i<0) reports.push(report);
    else if (published>Date.parse(reports[i].date)) reports[i]=report;
  }
}
function filingSignal(s) {
  return s.branch?.some(part=>part.type==='Filing') && /^https:\/\/www\.sec\.gov\/Archives\//i.test(s.link);
}
function uniqueSignals(item,events,entities=[]) {
  const candidates=[];
  for (const event of events) {
    if (event.info || !Number.isFinite(event.direction)) continue;
    const url=canonicalLink(event.link);
    if (!url || blockedArticle(event.link)) continue;
    const filing=filingSignal(event);
    const relevance=filing ? 1 : anchorScore(item,event.title||'',event.snippet||'',entities) ||
      (event.body_text && directMatch(item,event.body_text) ? .8 : 0);
    if (!relevance) continue;
    const copy={...event,relevance};
    if (event.alsoReported) copy.alsoReported=[...event.alsoReported];
    const profile=eventProfile(item,event,entities);
    const credit=attribution(event);
    candidates.push({event:copy,url,filing,profile:{...profile,wire:credit.origin,copy:credit.copy}});
  }
  candidates.sort((a,b)=> b.event.credibility-a.event.credibility ||
    ageInDays(a.event)-ageInDays(b.event) || b.event.relevance-a.event.relevance);
  const kept=[], urls=new Map();
  for (const c of candidates) {
    const previous=urls.get(c.url);
    if (previous) {
      // Several SEC metrics from the same filing make one observation.
      if (previous.filing && c.filing && previous.event.toolId===c.event.toolId) {
        const e=previous.event;
        const factors=new Map([...factorsFor(e),...factorsFor(c.event)].map(f=>[f.label,f]));
        if (factors.size>factorsFor(e).length) {
          e.factors=[...factors.values()];
          e.direction=e.quantitative=mean(e.factors.map(f=>f.value));
          e.term=e.factors.map(f=>f.label).join(', ');
          e.title='SEC filing · '+(e.date || '').slice(0,10);
          e.branch=e.branch.map(p=>p.type==='Metric'?{...p,name:'Financial metrics'}:p);
        }
      }
      continue;
    }
    urls.set(c.url,c);
    const match=kept.find(k=>!(c.filing && k.filing) && sameStory(k.profile,c.profile));
    if (match) {
      mergeCoverage(match.event,c.event);
      continue;
    }
    kept.push(c);
  }
  const company=companyTerm(item.name);
  return kept.map(({event,filing})=>{
    event.relationship=relationship(item,event,filing);
    if (!filing) {
      const kind=textMatch(event.title,company) || textMatch(event.snippet,company) || textMatch(event.body_text,company);
      if (kind) event.companyMatch=company+' ['+kind+']';
    }
    return event;
  });
}
function evidenceQuality(signals,index=scoreIndex()) {
  const domains=new Set();
  let conflicts=0,reprints=0,full=0,fresh=0,cred=0;
  for (const s of signals) {
    const support=s.corroboration||corroboration(s);
    (support.independent||support.domains||[]).forEach(d=>domains.add(d));
    conflicts+=Number(support.conflicts>0);
    reprints+=support.syndicated;
    full+=Number(s.content_source==='full_text'||filingSignal(s));
    fresh+=freshness(s,index);
    cred+=Math.min(1,s.credibility/1.5);
  }
  const n=signals.length||1;
  const quality=.25*Math.min(1,domains.size/5)+.2*Math.min(1,signals.length/8)+
    .2*cred/n+.15*full/n+.2*fresh/n;
  return {confidence:signals.length?Math.round(100*quality*(1-.5*conflicts/n)):null,
    domains:domains.size,events:signals.length,conflicts,reprints,full:Math.round(100*full/n),fresh:Math.round(100*fresh/n)};
}

function rememberSweep(item,prior) {
  const symbol=item.quoteSymbol||item.ticker;
  const history=[...(prior.scoreHistory||[])];
  if (symbol && item.scores.some(Number.isFinite)) {
    history.push({at:item.lastSweepAt,symbol,scores:item.scores});
  }
  item.scoreHistory=history.slice(-730);
  const memory=(prior.eventHistory||[]).map(e=>({...e}));
  const entities=confirmedEntities(item,item.liveResults);
  for (const event of item.liveResults) {
    if (event.carried) continue;
    const profile=eventProfile(item,event,entities);
    const entry=memory.find(e=>(event.link && e.link===event.link) || sameStory(profile,eventProfile(item,e,entities)));
    const date=event.sourceDate||event.date;
    if (entry && (entry.last===item.lastSweepAt || Date.parse(date)<Date.parse(entry.date))) continue;
    const title=event.title||event.term;
    const resolved=/\b(?:lifted|resolved|settled|restored|resumed|reopened|withdrawn|dismissed)\b/i.test(title)
      && !/\b(?:not|never|may|could|if|unlikely)\b/i.test(title);
    const change=entry ? event.direction-entry.direction : 0;
    const state=resolved?'Resolution reported':!entry?'First seen':change>=.15?'Improved':
      change<=-.15?'Worsened':'Unchanged';
    const next={title:title.slice(0,240),link:event.link,date,direction:event.direction,state,
      last:item.lastSweepAt,first:entry?.first||item.lastSweepAt,seen:(entry?.seen||0)+1};
    if (entry) {
      const changes=entry.changes||[];
      if (state!=='Unchanged' && (state!==entry.state || Math.abs(change)>=.15))
        changes.push({at:item.lastSweepAt,state});
      Object.assign(entry,next,{changes:changes.slice(-5)});
    }
    else memory.push(next);
  }
  item.eventHistory=memory.sort((a,b)=>b.last-a.last).slice(0,100);
}

function historicalOutcomes(history,prices,index,horizon) {
  const baselines=new Map();
  for (const row of history) {
    const score=row.scores[index];
    if (!Number.isFinite(score) || !prices.length || row.at<prices[0].at-7*86400000) continue;
    const i=prices.findIndex(p=>p.at>row.at);
    if (i<0 || i+horizon>=prices.length || prices[i].at-row.at>7*86400000) continue;
    const start=prices[i],end=prices[i+horizon];
    const move=100*(end.close/start.close-1);
    const hit=score===50 || move===0?null:(score>50)===(move>0);
    baselines.set(i,{at:row.at,start:start.at,end:end.at,score,move,hit});
  }
  return [...baselines.values()];
}

function renderMetrics(root,live=false) {
  const q=evidenceQuality(root.signals);
  const value=n=>q.events?n:'—';
  byId('metricMode').textContent=live?'Live sweep':'Last sweep';
  const rows=[
    ['Stock Rater Score',Number.isFinite(root.score)?root.score+'/100':'—'],
    ['Confidence',value(q.confidence+'%')],
    ['Independent sources (est.)',q.domains],
    ['Unique events',q.events],
    ['Contradictory signals',q.conflicts],
    ['Full articles successfully read','—'],
    ['Evidence freshness',value(q.fresh+'%')]
  ];
  const coverage=byId('articleCoverage')?.textContent;
  byId('metricRows').replaceChildren(...rows.map(([label,v],i)=>{
    const row=element('tr',''),name=element('th',label),cell=element('td',String(v));
    name.scope='row';
    if (!i && Number.isFinite(root.score)) cell.replaceChildren(element('strong',v,ratingFor(root.score)));
    if (i===5) { cell.id='articleCoverage'; cell.textContent=coverage||v; }
    row.append(name,cell);
    return row;
  }));
}
function renderArticleFlow(stats,excluded=0) {
  const total=stats?.total||0;
  const coverage=byId('articleCoverage');
  if (coverage) coverage.textContent=total?Math.round(100*stats.full/total)+'%':'—';
  byId('articleFlow').textContent=total?
    total+' unique article links · '+stats.full+' full text'+(stats.full===1?'':'s')+' · '+stats.fallback+' headline only · '+
    (total>stats.full+stats.fallback?(total-stats.full-stats.fallback)+' pending · ':'')+
    stats.matched+' with weighted matches. '+(stats.filtered!=null?
      'Across all sources, '+stats.filtered+' scored record'+(stats.filtered===1?'':'s')+' merged or filtered and '+excluded+' stale event'+(excluded===1?'':'s')+' excluded.':
      'Only relevant, distinct, fresh events reach the tree.'):
    'Article coverage counts full texts retrieved from news links. Filings and other sources can also contribute events.';
}
function renderAnalysis(item,signals) {
  const panel=byId('analysisPanel'), index=scoreIndex();
  panel.hidden=false;
  const q=evidenceQuality(signals,index);
  byId('analysisSummary').textContent=(q.confidence==null?'No active signals':'Confidence '+q.confidence+'% · '+q.events+' events · '+q.domains+' independent sources (est.) · '+q.conflicts+' conflicts')+' · History & backtest';
  const stats=[['Article / filing coverage',q.full+'%'],['Average freshness',q.fresh+'%'],
    ['Likely reprints',q.reprints],['Weak links pruned',item.sourceChecks?.pruned??'—']];
  byId('qualityStats').replaceChildren(...stats.map(([label,value])=>{
    const tile=element('div',label);
    tile.append(element('strong',value));
    return tile;
  }));
  const conflicts=byId('conflicts');
  conflicts.replaceChildren();
  for (const s of signals) {
    if (!s.corroboration?.conflicts) continue;
    const row=element('p','Possible conflict · ');
    row.append(evidenceLink(s));
    for (const r of s.alsoReported.filter(r=>conflicting(s,r))) row.append(' vs ',evidenceLink(r));
    conflicts.append(row);
  }
  const memory=item.eventHistory||[];
  const log=byId('eventHistory');
  log.replaceChildren(...memory.map(e=>{
    const row=element('p',new Date(e.last).toLocaleDateString()+' · '+e.state+' · '+e.seen+' sweeps · ');
    row.append(evidenceLink(e));
    if (e.changes?.length) row.append(element('small',' / '+e.changes.map(c=>new Date(c.at).toLocaleDateString()+' '+c.state).join(' > ')));
    return row;
  }));
  if (!memory.length) log.textContent='Run a fresh sweep to start tracking events.';
  const output=byId('backtestOutput'),button=byId('backtest'),horizon=byId('horizon');
  const symbol=item.quoteSymbol||item.ticker;
  const history=(item.scoreHistory||[]).filter(h=>h.symbol===symbol && Number.isFinite(h.scores[index]));
  const reset=()=>{
    button.disabled=!history.length;
    output.textContent=history.length?history.length+' saved scores for '+symbol+' · '+period.options[period.selectedIndex].text:
      'No saved scores for this listing and timeframe yet. Run a fresh sweep to start.';
  };
  reset();
  horizon.onchange=reset;
  button.onclick=async function runHistory() {
    button.disabled=true;
    horizon.disabled=true;
    output.textContent='Loading adjusted closes…';
    try {
      const response=await fetch(API_BASE+'/history?ticker='+encodeURIComponent(symbol),{signal:requestTimeout(10000)});
      if (!response.ok) throw Error();
      const prices=await response.json();
      if (button.onclick!==runHistory) return;
      if (!prices.length) throw Error();
      const outcomes=historicalOutcomes(history,prices,index,Number(horizon.value));
      const directional=outcomes.filter(r=>r.hit!==null);
      const hits=directional.filter(r=>r.hit).length;
      output.textContent=!outcomes.length?'No completed windows yet. Only settled prices from the last two years are used.':
        'Completed windows '+outcomes.length+' · Direction accuracy '+(directional.length?
        Math.round(100*hits/directional.length)+'% ('+hits+'/'+directional.length+')':'—');
      const day=t=>new Date(t).toLocaleDateString();
      for (const r of outcomes.reverse()) output.append(element('p','Score '+r.score+' · '+day(r.start)+' → '+day(r.end)+' · '+r.move.toFixed(2)+'%'));
    } catch {
      if (button.onclick===runHistory) output.textContent='Price history unavailable. Try again later.';
    } finally {
      if (button.onclick===runHistory) button.disabled=horizon.disabled=false;
    }
  };
  horizon.disabled=false;
}

function rankedSignals(item,index=scoreIndex()) {
  const all=item.liveResults || [];
  const eligible=item.scoreVersion===5 ? all : uniqueSignals(item,all,confirmedEntities(item,all));
  const rank=s=>(s.relevance || 1)*freshness(s,index);
  const visible=eligible.filter(s=>freshness(s,index)>=.05).sort((a,b)=>rank(b)-rank(a));
  return {visible,excluded:eligible.length-visible.length};
}

function usableTerm(term) {
  return !genericTerms.has(term.toLowerCase()) && !fillerTerms.has(term.toLowerCase()) && !/^\d+$/.test(term);
}
function discoverTerms(item, text) {
  const ignored = new Set(('the and what why with this that into for from says first more after before over about their new has its shares stock stocks news market markets company investor investors relations reports financial results quarter earnings annual year fiscal billion million today latest update global business search home contact press release price announces will could should how can here are may june july march april august september october november december january february monday tuesday wednesday thursday friday inc ltd corp plc ceo cfo '+item.name+' '+(item.ticker||'')).toLowerCase().split(/\s+/));
  const found = new Map();
  for (const term of text.match(/\b(?:[A-Z][a-zA-Z0-9-]{2,}|[A-Z]{2}|i[A-Z]\w+)\b/g) || []) {
    if (usableTerm(term) && !ignored.has(term.toLowerCase()) && term.length<=32) found.set(term.toLowerCase(),term);
  }
  for (const phrase of ['export controls','supply chain','trade deal','artificial intelligence','data center','operating margin','free cash flow','revenue','tariffs','sanctions','semiconductors','chips','smartphones','inflation','litigation','antitrust','partnership']) {
    if (normalizeText(text).includes(normalizeText(phrase))) found.set(phrase,phrase);
  }
  return [...found.values()].slice(0,16);
}

function discoveryIndex(item, events, headlines, selected) {
  const active = new Set(selected.map(t=>t.id));
  const records = new Map();
  const bodies = new Map();
  for (const e of [...events,...headlines.slice(0,70),...(item.discovery?.records ?? [])]) {
    if (!canonicalLink(e.link) || !active.has(e.toolId) || !e.link || !e.title || records.has(e.link)) continue;
    const seed = e.seed || e.branch?.[0]?.url;
    if (e.toolId==='company-links' && !item.links.includes(seed)) continue;
    const publisher = e.publisher || e.branch?.find(part=>part.type==='Publisher')?.name || '';
    const site = publisher || new URL(e.link).hostname.replace(/^www\./,'');
    const text = e.title+' '+(e.text||'').slice(0,5000);
    const terms = [...(e.terms || discoverTerms(item,text))];
    const body = normalizeText(text);
    for (const t of selected) {
      for (const w of t.words || []) {
        if (terms.length>=24) break;
        if (w.enabled && w.term.length>=5 && (body.includes(normalizeText(w.term)) ||
          e.factors?.some(f=>f.type==='Word' && f.label.split(' · ')[0]===w.term)) &&
          !terms.some(v=>v.toLowerCase()===w.term.toLowerCase())) terms.push(w.term);
      }
    }
    bodies.set(e.link,body);
    records.set(e.link,{title:e.title,link:e.link,site:e.site||site,terms,date:e.date,toolId:e.toolId,
      seed,publicNews:Boolean(e.publicNews || publisher)});
    if (records.size>=140) break;
  }
  // Recheck other sites with the new vocabulary, including lower-case mentions.
  const vocabulary = new Map();
  for (const r of records.values()) for (const term of r.terms) {
    if (usableTerm(term)) vocabulary.set(normalizeText(term),term);
  }
  for (const r of records.values()) {
    const known = new Set(r.terms.map(normalizeText));
    for (const [token,term] of vocabulary) {
      if (r.terms.length>=32) break;
      if (!known.has(token) && bodies.get(r.link).includes(token)) r.terms.push(term);
    }
  }
  return [...records.values()].filter(r=>r.terms.length);
}

function relationTree(item, nodes, events) {
  const records = item.discovery?.records;
  const limit = item.depth ?? 2;
  if (!records?.length || limit<2) return;
  const current = new Map();
  for (const e of events) {
    if(!current.has(e.link)) current.set(e.link,[]);
    current.get(e.link).push(e);
  }
  const index = new Map();
  for (const r of records) {
    if (!current.has(r.link)) continue;
    if (r.toolId==='company-links' && !item.links.includes(r.seed)) continue;
    for (const term of r.terms.filter(usableTerm)) {
      const key = term.toLowerCase();
      if (!index.has(key)) index.set(key,{term,docs:[]});
      index.get(key).docs.push(r);
    }
  }
  const shared = [...index.values()].filter(t=>new Set(t.docs.map(d=>d.site.toLowerCase())).size>1)
    .sort((a,b)=>b.docs.length-a.docs.length);
  if (!shared.length) return;
  // Start at a topic with a single bridge so a chain isn't split in the middle.
  const sharedKeys = new Set(shared.map(t=>t.term.toLowerCase()));
  for (const topic of shared) {
    topic.bridges = topic.docs.filter(d=>d.terms.some(term=>
      term.toLowerCase()!==topic.term.toLowerCase() && sharedKeys.has(term.toLowerCase()))).length;
  }
  shared.sort((a,b)=>(a.bridges||Infinity)-(b.bridges||Infinity));
  const make = (name,type,level)=>({name,type,level,children:[]});
  const group = make('Shared terms','Cross-source matches',1);
  const used = new Set();
  const linked = [];
  function expand(topic,parent,via) {
    if (used.has(topic) || parent.level>=limit) return;
    used.add(topic);
    const node = make(topic.term,'Shared term',parent.level+1);
    parent.children.push(node);
    linked.push(node);
    const docs = via ? [via,...topic.docs.filter(d=>d!==via && d.site!==via.site && !ancestors.has(d.link))] : topic.docs;
    node.refs = docs;
    if (node.level>=limit) return;
    for (const doc of docs) {
      if (doc===via) continue;
      const source = make(doc.site,'Matching source',node.level+1);
      source.refs=[doc];
      source.context=topic.term+' · '+doc.title;
      node.children.push(source);
      linked.push(source);
      if (source.level>=limit) continue;
      const next = doc.terms.map(t=>index.get(t.toLowerCase())).filter(t=>t && !used.has(t) &&
        t.docs.some(d=>d.site!==doc.site && !ancestors.has(d.link)));
      ancestors.add(doc.link);
      for (const t of next.slice(0,2)) expand(t,source,doc);
      ancestors.delete(doc.link);
    }
  }
  const ancestors = new Set();
  for (const topic of shared) expand(topic,group);
  // These nodes reference original observations. Never feed copies into the company total.
  function rollup(node) {
    const refs = new Set(node.refs);
    node.size=1;
    for (const child of node.children) {
      for (const d of rollup(child)) refs.add(d);
      node.size+=child.size;
    }
    const signals = [...refs].flatMap(d=>current.get(d.link) || []);
    const summary = scoreTree({children:[]},signals.map(e=>({...e,path:'root'})),scoreIndex());
    Object.assign(node,{signals,score:summary.score,rating:summary.rating,qualitative:summary.qualitative,quantitative:summary.quantitative});
    return refs;
  }
  rollup(group);
  nodes[0].children.unshift(group);
  nodes.push(group,...linked);
}

function buildTree(item, includeRelations=true, index=scoreIndex()) {
  const root = { name: item.name, type: 'Company', level: 0, children: [] };
  const nodes = [root];
  function child(parent, name, type, url) {
    const key = url || name;
    let node = parent.children.find(entry => (entry.url || entry.name) === key);
    if (!node) {
      node = { name, type, url, level: parent.level + 1, children: [] };
      parent.children.push(node);
      nodes.push(node);
    }
    return node;
  }

  const events = [];
  const {visible,excluded}=rankedSignals(item,index);
  root.excluded=excluded;
  for (const signal of visible) {
    if (signal.info || !Number.isFinite(signal.direction)) continue;
    let parent = root;
    let path = 'root';
    for (const part of signal.branch.slice(0, item.depth ?? 2)) {
      const feedName = parent===root && part.type==='Source' && !part.url ? signal.tool : '';
      parent = child(parent, feedName || part.name, part.type, part.url);
      path += '/' + (parent.url || parent.name);
    }
    events.push({ ...signal, corroboration:corroboration(signal), path, depth: parent.level });
  }
  scoreTree(root, events, index);
  if (includeRelations) { relationTree(item,nodes,events); return scoredBranches(root); }
  return nodes;
}

function evidenceLink(signal) {
  const label = signal.title || signal.term;
  if (!/^https?:\/\//i.test(signal.link)) return element('span', label);
  const link = element('a', label);
  link.href = signal.link;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function renderSources(item,signals) {
  const errors=[...new Set((item.sourceChecks?.requestErrors || []).map(message=>
    message.replace(/^(https?:\/\/[^/]+)\/.* · Host blocked or rate limited$/, '$1 · Host blocked or rate limited')
  ))];
  byId('requestLog').hidden=!errors.length;
  byId('requestSummary').textContent='Failed or skipped requests ('+errors.length+')';
  byId('requestList').replaceChildren(...errors.map(message=>element('li',message)));
  byId('evidence').hidden = !signals.length;
  byId('evidenceSummary').textContent = 'Evidence · ' + signals.length + ' scored signals';
  byId('signalList').replaceChildren(...signals.map(s => {
    const row = element('li','');
    row.append(evidenceLink(s), freshnessBadge(s));
    const reasons=matchReasons(s);
    if (reasons) row.append(element('small',reasons));
    return row;
  }));
  const list=byId('sources');
  list.replaceChildren();
  const feeds=[...tools.filter(t=>equipped(item).includes(t.id)),{id:'company-links',name:'Custom links',urls:item.links}];
  const backup=item.sourceChecks?.results?.find(r=>r.id==='google-backup');
  if (backup) feeds.push({id:backup.id,name:backup.name,urls:[newsFeed]});
  for (const feed of feeds) for (const url of feed.urls) {
    const result=item.sourceChecks?.results?.find(r=>r.id===feed.id);
    const check=result?.checks?.find(c=>c.url===url);
    const row=element('li','');
    const label=feed.name+' · '+new URL(url).hostname;
    const source=evidenceLink({title:label,link:check?.link||url});
    source.title=url;
    const active=signals.filter(s=>s.toolId===feed.id && s.origin===url);
    const carried=active.filter(s=>s.carried).length;
    const summary=check?.articles!=null
      ? [check.articles+' relevant links',check.searches?check.searches+' follow-ups':'',
        active.length+' scored',carried?carried+' retained':'',check.followupError||check.error||check.skipped||''].filter(Boolean).join(' · ')
      : check?.status || 'Run Sweep to check';
    row.append(source,element('span',summary));
    list.append(row);
  }
  byId('sourceSummary').textContent='Sweep sources ('+list.childElementCount+') · '+equipped(item).length+' sweepers · '+item.links.length+(item.links.length===1?' custom link':' custom links')+(backup?' · Google backup used':'');
}

function factorsFor(signal) {
  if (signal.factors) return signal.factors;
  // Older snapshots store formatted matches only.
  return Array.from((signal.term||'').matchAll(/(?:^|, )(.+?) \(([+-]?[\d.]+)\)(?=, |$)/g),m=>({
    label:m[1],value:Number(m[2]),type:m[1].includes('×') || /[↑↓]/.test(m[1]) || signal.qualitative==null ? 'Metric' : 'Word'
  }));
}
function matchReasons(signal) {
  const reasons=new Set(factorsFor(signal).filter(f=>f.kind).map(f=>f.label+' ['+f.kind+']'));
  if (signal.companyMatch) reasons.add('Company: '+signal.companyMatch);
  return [...reasons].join(', ');
}
function factors(hits,metrics) {
  return [...hits.map(w=>({type:'Word',label:w.term,value:w.weight,kind:w.kind})),
    ...metrics.map(m=>({type:'Metric',label:m.term,value:m.value}))];
}
function signed(n) { return (n>0?'+':'')+Number(n.toFixed(4)); }

// Presentation only. Factors never enter the company calculation a second time.
function scoredBranches(root) {
  const visible=[];
  function visit(node) {
    visible.push(node);
    node.signals=node.signals.filter(s=>!s.info && Number.isFinite(s.direction));
    node.children=node.children.filter(child=>Number.isFinite(child.score) && child.signals.some(s=>!s.info));
    for (const child of node.children) visit(child);
    const direct=node.refs ? node.signals.filter(s=>node.refs.some(d=>d.link===s.link)) :
      node.signals.filter(s=>s.path===node.path);
    if (node.type!=='Shared term' || !node.children.length) {
      const byMatch=new Map();
      for (const signal of direct) for (const f of factorsFor(signal)) {
        const key=JSON.stringify(f);
        if (!byMatch.has(key)) byMatch.set(key,{f,signals:new Set()});
        byMatch.get(key).signals.add(signal);
      }
      for (const {f,signals} of byMatch.values()) {
        const score=Math.round(50+50*f.value);
        const label=f.label.split(' · ')[0].replace(/ [+-]?[0-9,].*$/,'');
        const leaf={name:label+' '+signed(f.value),factor:f,type:f.type,level:node.level+1,children:[],
          score,rating:ratingFor(score),signals:[...signals],size:1};
        node.children.push(leaf);
        visible.push(leaf);
      }
    }
    node.size=1+node.children.reduce((n,c)=>n+c.size,0);
  }
  visit(root);
  return visible;
}

function inspectNode(node, button, item) {
  document.querySelector('#tree [aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-pressed', 'true');
  const info = byId('info');
  info.replaceChildren(element('strong',node.name),element('span',node.type+' · '+node.rating+' · '+node.score+'/100'));
  showBreakdown(node);
  inspector.hidden = false;
}
byId('dismiss').onclick = () => {
  inspector.hidden = true;
  document.querySelector('#tree [aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
};

function renderDetail(item,view=null) {
  scoreTime = Date.now();
  treePeriod.selectedIndex = period.selectedIndex;
  inspector.hidden = true;
  const nodes = buildTree(item);
  const depthValue = item.depth ?? 2;
  const {signals,excluded}=nodes[0];
  reviewUI.display(item,nodes[0]);
  renderMetrics(nodes[0]);
  renderArticleFlow(item.sourceChecks?.articles,excluded);
  renderAnalysis(item,signals);
  byId('scoreMode').textContent = item.liveResults?.length ?
    (item.cached ? 'Cached evidence · ' : 'Last sweep · ') + signals.length + ' scored signals · ' + new Set(signals.map(e=>e.link)).size + ' source links' :
    'Run Sweep to find scored matches';
  const shared = nodes.filter(n=>n.type==='Shared term');
  const deepest = nodes.filter(n=>!n.factor).reduce((m,n)=>Math.max(m,n.level),0);
  if(excluded) byId('scoreMode').textContent+=' · '+excluded+' stale signal'+(excluded===1?'':'s')+' excluded';
  const searched = (item.discovery?.latest ?? []).filter(usableTerm);
  byId('scoreMode').textContent += ' · '+shared.length+' shared terms · '+deepest+' levels';
  if (searched.length) byId('scoreMode').textContent += ' · Searched '+searched.slice(0,4).join(', ')+(searched.length>4?' +'+(searched.length-4)+' more':'');
  if (depthValue<4) byId('scoreMode').textContent += ' · Set depth to 4+ to trace terms across sites';

  const change = currentChange(item);
  const direction = change > 0 ? 'Up' : change < 0 ? 'Down' : 'Flat';
  byId('detailName').textContent = item.name;
  byId('monogram').textContent = badgeSymbol(item);
  byId('quote').textContent = quoteLabel(item);
  byId('stats').textContent = sourceCount(item) + ' configured feeds · ' + (nodes.length - 1) + ' connected entities · Depth ' + depthValue;
  byId('score').replaceChildren(element('strong', nodes[0].score ?? '—', ratingFor(nodes[0].score)), element('span', ' / 100 '),
    element('span', changeLabel(change), direction));
  const empty=!Number.isFinite(nodes[0].score);
  byId('emptyTree').textContent=excluded?'All signals are stale in this timeframe. Try a longer timeframe.':'No scored matches. Check the sources below or run a sweep.';
  byId('emptyTree').hidden=!empty;
  tree.hidden=empty;
  canvas.querySelector('.zoom-tools').hidden=empty;
  if (!empty) drawTree(nodes[0],item,view);
  else { cancelAnimationFrame(animation); scene=null; scenes=null; }
  inspector.hidden = true;
  renderSources(item,nodes[0].signals);
  run.disabled = Boolean(activeSweep);
  byId('progress').hidden = activeSweep !== item.id;
  sweepDepth.value = depthValue;
  renderDetailKit(item);
  sweepDepth.disabled = Boolean(activeSweep);
  showDepthWarning();
  sweepDepth.onchange = () => saveDepth(item.id);
  run.onclick = () => {
    const saved = saveDepth(item.id);
    if (saved) sweep(saved);
  };
  if (liveTree?.id===item.id) liveTree.resume();
}

function linkedTicker(links) {
  const symbols = new Set();
  for (const link of links) {
    try {
      const {hostname, pathname} = new URL(link);
      const host = hostname.replace(/^www\./, '');
      const pattern = {
        'finance.yahoo.com': /^\/quote\/([A-Z][A-Z0-9.-]{0,7})(?:\/|$)/i,
        'nasdaq.com': /^\/market-activity\/stocks\/([A-Z][A-Z0-9.-]{0,7})(?:\/|$)/i,
        'google.com': /^\/finance\/quote\/([A-Z][A-Z0-9.-]{0,7}):(?:NASDAQ|NYSE)(?:\/|$)/i
      }[host];
      const symbol = pattern instanceof RegExp && pathname.match(pattern)?.[1];
      if (symbol) symbols.add(symbol.toUpperCase());
    } catch { /* Ignore invalid saved URLs. */ }
  }
  return symbols.size === 1 ? [...symbols][0] : '';
}

async function resolveTicker(item, signal) {
  if (item.ticker) return item.ticker;
  const known=samples.find(c=>c.name.toLowerCase()===item.name.toLowerCase());
  if (known) return known.ticker;
  const linked = linkedTicker(item.links || []);
  try {
    const response = await fetch(API_BASE + '/ticker?name=' + encodeURIComponent(item.name), {
      signal: AbortSignal.any([requestTimeout(8000), signal])
    });
    if (response.ok) return (await response.json()).ticker || linked;
  } catch { /* A direct stock link can still identify the symbol. */ }
  return linked;
}

let quoteRequest;
async function refreshQuote(item) {
  quoteRequest?.abort();
  quoteRequest = new AbortController();
  const {signal} = quoteRequest;
  const ticker = await resolveTicker(item, signal);
  const quote = await fetchQuote({...item,ticker}, signal,Boolean(item.ticker));
  if (signal.aborted || activeSweep === item.id || !companies.includes(item)) return;
  const updated = {...item, ...quote};
  persist(companies.map(entry => entry === item ? updated : entry));
  if (location.hash === '#company/' + encodeURIComponent(item.id)) {
    byId('quote').textContent = quoteLabel(updated);
    byId('monogram').textContent = badgeSymbol(updated);
  } else if (location.hash === '#table') renderTable();
}

async function fetchQuote(item, signal,allowFallback) {
  if (item.ticker) {
    try {
      const response = await fetch(API_BASE + '/quote?ticker=' + encodeURIComponent(item.ticker), {
        signal: AbortSignal.any([requestTimeout(4000), signal]), cache: 'no-store'
      });
      if (response.ok) {
        const { price,currency='USD' } = await response.json();
        if (Number.isFinite(price) && price > 0) return { price,currency,quoteSymbol:item.ticker,quoted:true };
      }
    } catch { /* No verified quote available. */ }
    if (allowFallback && !signal.aborted) {
      const ticker=await resolveTicker({...item,ticker:''},signal);
      if (ticker && ticker!==item.ticker && !signal.aborted) return fetchQuote({...item,ticker},signal,false);
    }
  }
  return { price:null,currency:null,quoteSymbol:null,quoted:false };
}

// Keep partial evidence out of the company's saved snapshot and AI review.
function startLiveTree(item,signal) {
  const events=new Set();
  let timer,dirty=false,shown=false,manual=false,closed=false;
  const visible=()=>location.hash==='#company/'+encodeURIComponent(item.id);
  function schedule() {
    if (!timer && !closed && !signal.aborted && visible()) timer=setTimeout(refresh,shown?450:60);
  }
  function refresh() {
    timer=null;
    if (closed || signal.aborted || !visible() || !dirty) return;
    if (drag || !inspector.hidden) { schedule(); return; }
    dirty=false;
    const candidates=[...events].filter(e=>Number.isFinite(e.direction) && !e.info && freshness(e,scoreIndex())>=.05);
    const liveResults=uniqueSignals(item,candidates,confirmedEntities(item,candidates));
    const preview={...item,liveResults,scoreVersion:5};
    const root=buildTree(preview,false)[0];
    const empty=!Number.isFinite(root.score);
    byId('scoreMode').textContent='Live sweep · '+root.signals.length+' active signals · Provisional score';
    byId('score').replaceChildren(element('strong',root.score??'—',ratingFor(root.score)),element('span',' / 100'));
    byId('aiComparison').hidden=true;
    renderMetrics(root,true);
    byId('analysisPanel').hidden=true;
    byId('emptyTree').textContent='Waiting for the first scored signal…';
    byId('emptyTree').hidden=!empty;
    tree.hidden=empty;
    canvas.querySelector('.zoom-tools').hidden=empty;
    if (empty) return;
    const nodes=scoredBranches(root);
    byId('stats').textContent=sourceCount(item)+' configured feeds · '+(nodes.length-1)+' connected entities · Depth '+(item.depth??2);
    drawTree(root,preview,{manual:manual && shown,shown});
    shown=true;
  }
  return {
    id:item.id,
    add(batch) {
      if (closed || signal.aborted) return;
      for (const event of batch) events.add(event);
      dirty=true;
      schedule();
    },
    resume() { shown=manual=false; dirty=true; schedule(); },
    interact() { if (visible() && shown) manual=true; },
    finish() {
      closed=true;
      clearTimeout(timer);
      return {manual:manual && shown,shown};
    }
  };
}

async function sweep(item) {
  if (activeSweep) return;
  const reviewConsent=reviewUI.consent();
  quoteRequest?.abort();
  activeSweep = item.id;
  sweepController = new AbortController();
  const signal = sweepController.signal;
  stopSweep.hidden=false;
  sweepDepth.disabled = true;
  run.disabled = true;
  inspector.hidden = true;
  byId('progress').hidden = false;
  byId('detailKit').querySelectorAll('select, button').forEach(control => control.disabled = true);
  bar.value=0;
  bar.removeAttribute('value');
  stage.textContent='Sweep queued. It will start when the sweeper connects.';
  let ticker,target,result,sourceChecks;
  if (await connectionMonitor.ready(signal) && !signal.aborted && companies.includes(item)) {
    stage.textContent='Looking up the company…';
    ticker = await resolveTicker(item, signal);
    target = {...item,ticker};
    renderArticleFlow(null);
    liveTree=startLiveTree(target,signal);
    liveTree.resume();
    const quote = fetchQuote(target, signal,Boolean(item.ticker));
    stage.textContent='Checking sources…';
    const checks = checkSources(target, update => {
      stage.textContent=update.stage;
      if (update.articles && location.hash==='#company/'+encodeURIComponent(item.id)) renderArticleFlow(update.articles);
    },signal,liveTree.add).catch(()=>null);
    [result, sourceChecks] = await Promise.all([quote, checks]);
  }
  bar.value=signal.aborted || !sourceChecks ? 0 : 100;
  stopSweep.hidden=true;
  const discovery = sourceChecks?.discovery;
  if(sourceChecks) delete sourceChecks.discovery;
  const current = companies.find(entry => entry.id === item.id);
  let message = 'Company changed. Run the sweep again.';
  if(signal.aborted || !sourceChecks) message = signal.aborted ? 'Sweep stopped. Previous results kept.' : 'Sweep failed. Previous results kept.';
  else if (current === item) {
    const events = sourceChecks.results.flatMap(result => result.events);
    const failures = sourceChecks.results.reduce((sum, result) => sum + result.failures, 0);
    const pagesFailed = sourceChecks.results.reduce((sum,r)=>sum+(r.pageFailures || 0),0);
    for (const result of sourceChecks.results) {
      result.signalCount = result.events.filter(e=>!e.info).length;
      result.nodeCount = new Set(result.events.map(event => event.path)).size;
      delete result.events;
    }
    const offline = sourceChecks.results.length && sourceChecks.results.every(result => result.unavailable);
    const cached = Boolean(offline && item.liveResults?.length);
    scoreTime = Date.now();
    const liveResults = cached ? (item.scoreVersion===5 ? item.liveResults : uniqueSignals(target,item.liveResults,confirmedEntities(target,item.liveResults)))
      : events.filter(e=>!e.info).map(({text,...signal})=>signal);
    const scoredItem={...target,liveResults,scoreVersion:5};
    const scores=lambdas.map((_,i)=>buildTree(scoredItem,false,i)[0].score);
    const previous = item.scoreVersion===5 ? item.scores : null;
    const updated = {
      ...item, ticker, scoreVersion:5, ...result, sourceChecks, discovery: cached ? item.discovery : discovery, demo: false, annual: false, liveResults, events: [],
      scores, score: scores[0], lastSweepAt: Date.now(), evidenceAt: cached ? item.evidenceAt : Date.now(),
      previousSweepAt: item.lastSweepAt ?? null, previousScores: previous ?? null, cached
    };
    if (cached) sourceChecks.articles=item.sourceChecks?.articles;
    if (!cached && liveResults.length) rememberSweep(updated,item);
    message = persist(companies.map(entry => entry === item ? updated : entry))
      ? 'Complete · '+sourceChecks.pages+' pages read · '+sourceChecks.searches+' follow-up searches · ' + (result.quoted ? 'Market quote' : 'Quote unavailable') +
        (cached ? ' · Retained prior evidence' : ' · ' + rankedSignals(scoredItem).visible.length + ' active signals') +
        (failures>pagesFailed ? ' · Unavailable feeds: ' + (failures-pagesFailed) : '') + (pagesFailed ? ' · Failed page requests: '+pagesFailed : '') + (!sourceChecks.results.length ? ' · No sweepers equipped' : '')
      : 'Could not save the sweep. Check browser storage.';
  }
  if (message.startsWith('Complete')) {
    if (!recordRuns(sourceChecks.results, item.depth ?? 2)) message += ' · Could not save run statistics';
    renderTable();
    const completed=companies.find(c=>c.id===item.id);
    if (completed && !completed.cached) reviewUI.submit(completed,reviewConsent);
  }
  const view=liveTree?.finish();
  liveTree=null;
  activeSweep = null;
  sweepDepth.disabled = false;
  const openItem = companies.find(entry => location.hash === '#company/' + encodeURIComponent(entry.id));
  if (openItem) renderDetailKit(openItem);
  run.disabled = false;
  if (location.hash === '#company/' + encodeURIComponent(item.id) && current) {
    const saved=companies.find(entry => entry.id === item.id);
    renderDetail(saved,message.startsWith('Complete') && !saved.cached ? view : null);
    byId('progress').hidden = false;
    stage.textContent = message;
  } else if (location.hash === '#table') renderTable();
}


const sweepDepth = byId('sweepDepth');
const depthWarning = byId('depthWarning');
function showDepthWarning() {
  depthWarning.hidden = Number(sweepDepth.value) <= 10;
}
sweepDepth.onkeydown = event => {
  if (event.key === 'Enter') sweepDepth.blur();
};

function saveDepth(id) {
  const item = companies.find(entry => entry.id === id);
  if (!item) return;
  const value = Number(sweepDepth.value || item.depth || 2);
  sweepDepth.value = value;
  showDepthWarning();
  if (value === (item.depth ?? 2)) return item;
  const updated = { ...item, depth: value };
  if (!persist(companies.map(entry => entry === item ? updated : entry))) {
    depthWarning.textContent = 'Could not save sweep depth in browser storage.';
    depthWarning.hidden = false;
    return;
  }
  renderDetail(updated);
  return updated;
}

const canvas = document.querySelector('.canvas');
const tree = byId('tree');

// Keep labels at their native size near 100%. At wider extremes scale the canvas too.
const cardScale = z => z < .85 ? z / .85 : z > 1.5 ? z / 1.5 : 1;
const spacingScale = z => z / cardScale(z);
const svgNS = 'http://www.w3.org/2000/svg';
let scenes;
let scene;
let scale = 1;
let offsetX = 0;
let offsetY = 0;
let drag = null;
let animation = 0;
let pendingFrame = 0;
const visibleCards = new Map();
const wires = document.createElementNS(svgNS, 'svg');
wires.setAttribute('aria-hidden', 'true');
const branches=document.createElementNS(svgNS,'path');
const tips=document.createElementNS(svgNS,'path');
tips.setAttribute('stroke','#82e5bc');
tips.setAttribute('stroke-linecap','round');
tips.setAttribute('stroke-width','4');
wires.append(branches,tips);
tree.replaceChildren(wires);

function layoutTree(root, grouped, previous=null) {
  const width = grouped ? 232 : 180;
  const height = 44;
  const spacing = 88;
  const stride = width + (grouped ? 110 : 100);
  const columns = [];
  let row = 0;
  const boxes=new Map();
  const prior=previous?.boxes;
  function place(node, parent, key, order) {
    const box = { node, parent, key, order, x: node.level * stride, y: 0 };
    boxes.set(key,box);
    box.branch = node.level === 1 ? box : parent?.branch;
    // Scores can reorder the input every batch. Keep established siblings in
    // place and allocate room for new children at the end of their own branch.
    const occurrences=new Map();
    const entries=(grouped && parent ? [] : node.children).map(child=>{
      const identity=child.url
        ? canonicalLink(child.url)
        : child.factor
          ? (child.factor.label || '').split(' · ')[0]
          : child.name;
      const id=child.type+':'+identity;
      const n=occurrences.get(id)||0;
      occurrences.set(id,n+1);
      const path=key+id+'#'+n;
      return {child,path,rank:prior?.get(path)?.order??Infinity};
    });
    if (prior) entries.sort((a,b)=>a.rank-b.rank);
    const children=entries.map(({child,path},i)=>place(child,box,path,i));
    if (children.length) {
      box.y = (children[0].y + children.at(-1).y) / 2;
    } else {
      box.y = height / 2 + row * spacing;
      row++;
    }
    const column = columns[node.level] ??= [];
    column.push(box);
    return box;
  }
  place(root, null, "root", 0);
  return { grouped, boxes, columns, stride, width, height,
    totalWidth: (columns.length - 1) * stride + width,
    totalHeight: row * spacing - (grouped ? 22 : 12) };
}

const unit=t=>Math.max(0,Math.min(1,t));
const easeOut=t=>1-(1-unit(t))**3;
const mix=(a,b,t)=>a+(b-a)*t;
function prepareGrowth(layout,previous,now) {
  const prior=previous?.boxes;
  const motion=layout.growth={boxes:new Map(),start:now,end:now+380};
  for (const column of layout.columns) {
    for (const [index,box] of column.entries()) {
      const {parent}=box;
      const old=prior?.get(box.key);
      box.fromY=old?.displayY ?? old?.y ?? box.y;
      box.fromX=old?.displayX ?? old?.x ?? box.x;
      box.displayY=box.fromY;
      box.displayX=box.fromX;
      box.growing=!old;
      if (!old) {
        box.fromY=parent ? (parent.displayY ?? parent.y) : box.y;
        box.fromX=parent ? (parent.displayX ?? parent.x) + layout.width : box.x;
        box.displayY=box.fromY;
        box.displayX=box.fromX;
      }
      // Carry unfinished growth through overlapping batches instead of restarting it.
      const delay=parent ? Math.min(1050,Math.max(0,parent.born-now+(parent.parent?245:110))) : 0;
      box.born=old ? (old.born ?? now-500) : now+delay+(parent?Math.min(80,index*10):0);
      motion.end=Math.max(motion.end,box.born+400);
      motion.boxes.set(box.key,box);
    }
  }
}

// Trace a prefix of the final Bezier so its tip follows the same curve throughout.
function branchPath(x,y,endX,endY,t,tips) {
  const mid=(x+endX)/2;
  if (t>=1) return ['M',x,y,'C',mid,y,mid,endY,endX,endY].join(' ');
  const ax=mix(x,mid,t),bx=mix(ax,mid,t),by=mix(y,endY,t*t);
  const tipX=mix(bx,mix(mid,mix(mid,endX,t),t),t);
  const tipY=mix(y,endY,t*t*(3-2*t));
  tips.push('M'+tipX+' '+tipY+'h0.01');
  return ['M',x,y,'C',ax,y,bx,by,tipX,tipY].join(' ');
}

function drawTree(root, item,view=null) {
  cancelAnimationFrame(animation);
  const previous=view?.shown && scenes?.item.id===item.id ? scene : null;
  const start={scale,offsetX,offsetY};
  scenes = {
    item,
    overview: layoutTree(root, true,previous && scenes.overview),
    detail: layoutTree(root, false,previous && scenes.detail)
  };
  const layout=view && !(view.manual && scene?.grouped)?scenes.detail:scenes.overview;
  if (previous && previous.grouped===layout.grouped) {
    // Rebind surviving DOM nodes, including their inspector handlers. Only
    // missing or offscreen cards are removed by the viewport pass.
    for (const [old,card] of [...visibleCards]) {
      if (previous.boxes.get(old.key)!==old) continue;
      const next=layout.boxes.get(old.key);
      if (!next) continue;
      visibleCards.delete(old);
      visibleCards.set(next,makeCard(next,card));
    }
  }
  if (view?.manual && scene) paint(layout);
  else fitTree(layout);
  if (view && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    prepareGrowth(layout,previous,performance.now());
    if (previous && !view.manual) {
      layout.growth.camera={start,end:{scale,offsetX,offsetY}};
      ({scale,offsetX,offsetY}=start);
    }
  }
}

function makeCard(box,existing=null) {
  const node = box.node;
  const group = scene.grouped && box.parent && node.size > 1;
  const label = group ? node.name + ' Cluster (' + node.size + ' nodes)' : node.name;
  const score = (group ? 'Avg Score: ' : 'Score: ') + node.score;
  const button = existing || element('button','');
  button.className='node '+node.rating;
  button.classList.toggle('grouped', Boolean(group));

  button.dataset.level = node.level;
  button.title = node.url || label;
  const subtitle=Boolean((node.url || node.factor) && !group);
  if (!existing || button.childElementCount!==(subtitle?3:2)) {
    button.replaceChildren();
    if (subtitle) button.append(element('small', node.type || 'Link'));
    button.append(element('span', label, 'node-label'), element('span', score, 'node-score'));
  } else {
    const caption=button.lastElementChild.previousElementSibling;
    if (caption.textContent!==label) caption.textContent=label;
    if (button.lastElementChild.textContent!==score) button.lastElementChild.textContent=score;
  }
  button.setAttribute('aria-label', [label, node.type, node.rating, score].join(', '));
  if (group) {
    button.removeAttribute('aria-pressed');
    button.onclick = () => expandCluster(box);
  } else {
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => inspectNode(node, button, scenes.item);
  }
  return button;
}

function renderViewport(now=performance.now()) {
  pendingFrame = 0;
  if (!scene || !canvas.clientWidth) return;
  const motion=scene.growth;
  const moving=motion && !motion.finished;
  const progress=moving?easeOut((now-motion.start)/380):1;
  if (moving && motion.camera) {
    const {start,end}=motion.camera;
    scale=mix(start.scale,end.scale,progress);
    offsetX=mix(start.offsetX,end.offsetX,progress);
    offsetY=mix(start.offsetY,end.offsetY,progress);
  }
  if (moving) {
    for (const box of motion.boxes.values()) {
      const positionProgress=box.growing?easeOut((now-box.born)/380):progress;
      box.displayX=mix(box.fromX,box.x,positionProgress);
      box.displayY=mix(box.fromY,box.y,positionProgress);
    }
  }
  const size = cardScale(scale);
  const ratio = spacingScale(scale);
  const left = -offsetX / scale - 300;
  const right = left + canvas.clientWidth / scale + 600;
  const top = -offsetY / scale - 160;
  const bottom = top + canvas.clientHeight / scale + 320;
  const keep = new Set();
  const paths = [];
  const growingTips=[];
  const first = Math.max(0, Math.floor(left / scene.stride));
  const last = Math.min(scene.columns.length - 1, Math.ceil(right / scene.stride));
  for (let i = first; i <= last; i++) {
    for (const box of scene.columns[i]) {
      const x=box.displayX??box.x;
      const { parent } = box;
      const y=box.displayY??box.y;
      const parentY=parent?.displayY??parent?.y;
      const age=moving?now-box.born:Infinity;
      if (age<0) continue;
      if (parent && Math.max(parentY,y) >= top && Math.min(parentY,y) <= bottom) {
        const start = (parent.displayX??parent.x) * ratio + scene.width;
        paths.push(branchPath(start,parentY*ratio,x*ratio,y*ratio,easeOut(age/245),growingTips));
      }
      if (y < top || y > bottom) continue;
      keep.add(box);
      if (!visibleCards.has(box)) {
        const card = makeCard(box);
        tree.append(card);
        visibleCards.set(box, card);
      }
      const card = visibleCards.get(box);
      if (motion && !motion.finished) {
        const reveal=easeOut((age-(parent?60:0))/220);
        card.style.opacity=reveal;
        card.style.transform='';
        card.style.pointerEvents=reveal<.5?'none':'';
        card.lastElementChild.style.opacity=unit((age-(parent?245:65))/145);
      }
      card.style.left = x * ratio + "px";
      card.style.top = y * ratio - scene.height / 2 + "px";
    }
  }
  for (const [box, card] of visibleCards) {
    if (keep.has(box)) continue;
    card.remove();
    visibleCards.delete(box);
  }
  branches.setAttribute('d', paths.join(' '));
  tips.setAttribute('d',growingTips.join(' '));
  if (moving) {
    motion.finished=now>=motion.end;
    if (!motion.finished) pendingFrame=requestAnimationFrame(renderViewport);
  }
  tree.style.transform = 'translate3d(' + offsetX + 'px,' + offsetY + 'px,0) scale(' + size + ')';
  byId('zoomValue').textContent = Number((scale * 100).toFixed(scale < .1 ? 2 : 0)) + '%';
}

function paint(next = scene) {
  byId("collapse").hidden = next.grouped;
  if (scene !== next) {
    scene = next;
    tree.classList.toggle('overview', scene.grouped);
    inspector.hidden = true;
  }
  if (!pendingFrame) pendingFrame = requestAnimationFrame(renderViewport);
}

function minimumZoom(layout) {
  return Math.min(.01, (canvas.clientWidth-36)/layout.totalWidth, (canvas.clientHeight-100)/layout.totalHeight);
}
function fitTree(layout = scenes?.overview) {
  if (!layout || !canvas.clientWidth) return;
  if (layout.growth) layout.growth.camera=null;
  cancelAnimationFrame(animation);
  scale = Math.min(1, (canvas.clientWidth-44)/(layout.totalWidth+50),
    (canvas.clientHeight-100)/(layout.totalHeight+30));
  const layoutWidth = (layout.totalWidth-layout.width)*scale + layout.width*cardScale(scale);
  offsetX = (canvas.clientWidth-layoutWidth)/2;
  offsetY = 52 + (canvas.clientHeight-76-layout.totalHeight*scale)/2;
  paint(layout);
}

function zoom(factor, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  if (!scene) return;
  if (scene.growth) scene.growth.camera=null;
  liveTree?.interact();
  cancelAnimationFrame(animation);
  const next = Math.min(10, Math.max(minimumZoom(scene), scale * factor));
  const ratio = next / scale;
  offsetX = x - (x - offsetX) * ratio;
  offsetY = y - (y - offsetY) * ratio;
  scale = next;
  paint();
}

function expandCluster(box) {
  liveTree?.interact();
  cancelAnimationFrame(animation);
  const target = scenes.detail.columns[1].find(entry => entry.node === box.node);
  const startX = offsetX + box.x * scale + scene.width * cardScale(scale) / 2;
  const startY = offsetY + box.y * scale;
  const startScale = scale;
  const start = performance.now();
  function frame(now) {
    const progress = Math.min(1, (now - start) / 360);
    const ease = 1 - (1 - progress) ** 3;
    scale = startScale + (1-startScale)*ease;
    offsetX = startX + (canvas.clientWidth * .34 - startX) * ease - target.x * scale - scenes.detail.width * cardScale(scale) / 2;
    offsetY = startY + (canvas.clientHeight / 2 - startY) * ease - target.y * scale;
    paint(scenes.detail);
    if (progress < 1) animation = requestAnimationFrame(frame);
  }
  animation = requestAnimationFrame(frame);
}

byId('fit').onclick = () => { liveTree?.interact(); fitTree(scene); };
byId('collapse').onclick = () => { liveTree?.interact(); fitTree(); };
byId('plus').onclick = () => zoom(1.5);
byId('minus').onclick = () => zoom(1 / 1.5);
new ResizeObserver(() => {
  if (!scene || !canvas.clientWidth) return;
  if (scene.grouped) fitTree();
  else paint();
}).observe(canvas);
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
  zoom(Math.exp(-event.deltaY * unit * .0016), event.clientX - rect.left, event.clientY - rect.top);
}, { passive: false });
canvas.onmousedown = canvas.onauxclick = event => {
  if (event.button === 1) event.preventDefault();
};
canvas.onpointerdown = event => {
  if (!scene || drag || event.button > 1 || event.target.closest('.zoom-tools')) return;
  if (event.button === 0 && event.target.closest('.node')) return;
  liveTree?.interact();
  if (scene.growth) scene.growth.camera=null;
  cancelAnimationFrame(animation);
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX - offsetX, y: event.clientY - offsetY };
  canvas.classList.add('dragging');
};
canvas.onpointermove = event => {
  if (drag?.id !== event.pointerId) return;
  offsetX = event.clientX - drag.x;
  offsetY = event.clientY - drag.y;
  paint();
};
canvas.onlostpointercapture = event => {
  if (event.pointerId === drag?.id) {
    drag = null;
    canvas.classList.remove('dragging');
  }
};

const toolKey = key + '.sweepers';
const toolForm = byId('toolForm');
const toolStatus = byId('toolStatus');
let editingTool = null;
let tools = [];
try {
  const stored = localStorage.getItem(toolKey);
  tools = stored ? JSON.parse(stored) : [
    { id: 'gdelt', name: 'GDELT Global Events', url: 'https://api.gdeltproject.org/api/v2/doc/doc?mode=artlist&format=json', category: 0, note: 'Company and entity searches across the last three days of GDELT news.', sites: 1, delay: 5 },
    { id: 'imf', name: 'IMF PortWatch Trade', url: 'https://portwatch.imf.org/', category: 0, note: 'Port and shipping activity', sites: 1, delay: 2 }
  ];
  const installLive = !localStorage.getItem(toolKey + '.live-v1');
  if (installLive) {
    const newsWords = presetWords();
    for (const [term, weight] of Object.entries({ tariffs: -.75, lawsuit: -.6, ban: -.65,
      delays: -.45, probe: -.35, growth: .4, expands: .6, partnership: .55, cuts: -.35,
      record: .35, investment: .35, approved: .65, launches: .25, falls: -.3, rises: .3 })) {
      if (!newsWords.some(word => word.term === term)) newsWords.push({ term, weight, enabled: true });
    }
    const additions = [
      { id: 'sec-live', name: 'SEC financials', urls: ['https://data.sec.gov/api/xbrl/companyfacts/'],
        credibility: 1.5, note: 'Latest comparative annual filing for the selected ticker. Free cash flow is operating cash flow less purchases of property and equipment.' },
      { id: 'news-live', name: 'Company headlines', urls: ['https://news.google.com/rss/search'],
        credibility: .8, words: newsWords, note: 'Company-specific headlines from Google News RSS, matched against enabled terms.' }
    ];
    for (const tool of additions) if (!tools.some(entry => entry.id === tool.id)) tools.push(tool);
  }
  tools = tools.map(tool => ({
    ...tool, urls: tool.urls ?? [tool.url].filter(Boolean), credibility: tool.credibility ?? 1,
    metrics: tool.metrics ?? presetMetrics(),
    words: tool.id === 'news-live' ? headlineDefaults(tool.words ?? presetWords()) : tool.words ?? presetWords(),
    stats: tool.stats ?? { runs: 0, signals: 0, nodes: 0, depths: {} }
  }));
  const installBing=!localStorage.getItem(toolKey+'.bing-v1');
  if (installBing && !tools.some(t=>t.id==='bing-live')) {
    const base=tools.find(t=>t.id==='news-live');
    tools.push({id:'bing-live',name:'Bing News',urls:['https://www.bing.com/news/search?format=rss'],
      note:'Company and related-entity searches through Bing News RSS.',credibility:.8,
      words:structuredClone(base?.words??headlineDefaults(presetWords())),metrics:structuredClone(base?.metrics??presetMetrics()),
      stats:{runs:0,signals:0,nodes:0,depths:{}}});
  }
  localStorage.setItem(toolKey, JSON.stringify(tools));
  if (installLive && persist(companies.map(company => ({
    ...company, equipped: [...new Set([...(company.equipped ?? []), ...defaultFeeds(company)])]
  })))) localStorage.setItem(toolKey + '.live-v1', '1');
  if (installBing && persist(companies.map(c=>c.equipped?.includes('news-live') && !c.equipped.includes('bing-live')
    ? {...c,equipped:[...c.equipped,'bing-live']} : c))) localStorage.setItem(toolKey+'.bing-v1','1');
} catch {
  toolStatus.textContent = 'Could not load saved sweepers.';
}
function defaultFeeds() {
  return tools.filter(tool => ['sec-live','news-live','bing-live'].includes(tool.id)).map(tool => tool.id);
}
function equipped(item) {
  return tools.filter(tool => item?.equipped?.includes(tool.id)).map(tool => tool.id);
}
function seconds(tool) {
  return tool.urls.reduce((sum,url) => sum + (/gdelt/i.test(url) ? 5 : 2), 0);
}
function duration(value) {
  return '~' + Number(value.toFixed(1)) + 's';
}
function badge(tool) {
  return duration(seconds(tool)) + (tool.urls.length === 1 ? ' / request' : ' est.');
}
function estimate(ids, count, level) {
  const selected = tools.filter(tool => ids.includes(tool.id));
  const total = selected.reduce((sum, tool) => sum + seconds(tool), 0);
  const plan = sweepBudget(level,selected,count);
  const time = 5 + total + count * 2 + 2 * (plan.pages + plan.news);
  return 'Est. ' + duration(time) + ' · ' + selected.length + ' sweeper' + (selected.length === 1 ? '' : 's') +
    ', ' + count + ' custom link' + (count === 1 ? '' : 's') + ', Depth ' + level + ' · Up to '+plan.pages+' linked pages + '+plan.news+' news searches';
}
function renderKit(container, ids, change) {
  container.replaceChildren();
  const locked = container.id === 'detailKit' && Boolean(activeSweep);
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Add sweeper');
  const available = tools.filter(tool => !ids.includes(tool.id));
  select.add(new Option(available.length ? '+ Add sweeper' : 'All sweepers added', ''));
  for (const tool of available) select.add(new Option(tool.name + ' (' + badge(tool) + ')', tool.id));
  select.disabled = locked || !available.length;
  function commit(next) {
    if (change(next) !== false) renderKit(container, next, change);
    else select.value = '';
  }
  select.onchange = () => {
    if (select.value) commit([...ids, select.value]);
  };
  if (tools.length) container.append(select);
  else {
    const link = element('a', 'Create a sweeper');
    link.href = '#builder';
    container.append(link);
  }
  for (const tool of tools.filter(tool => ids.includes(tool.id))) {
    const chip = element('span', tool.name + ' (' + badge(tool) + ')', 'tool-chip');
    const remove = element('button', '×', 'remove');
    remove.type = 'button';
    remove.disabled = locked;
    remove.setAttribute('aria-label', 'Remove ' + tool.name);
    remove.onclick = () => commit(ids.filter(id => id !== tool.id));
    chip.append(remove);
    container.append(chip);
  }
}

function renderDetailKit(item) {
  const updateTime = () => {
    byId('detailTime').textContent = estimate(equipped(item), item.links.length, Number(sweepDepth.value || 2));
  };
  sweepDepth.oninput = () => {
    if (sweepDepth.value) sweepDepth.value = Math.min(100, Math.max(1, Math.trunc(sweepDepth.valueAsNumber)));
    showDepthWarning();
    updateTime();
  };
  renderKit(byId('detailKit'), equipped(item), next => {
    const updated = { ...item, equipped: next };
    if (!persist(companies.map(entry => entry.id === item.id ? updated : entry))) {
      byId('detailTime').textContent = 'Could not save selection.';
      return false;
    }
    item = updated;
    renderDetail(updated);
    byId('stats').textContent = byId('stats').textContent.replace(/^\d+/, String(sourceCount(item)));
    updateTime();
  });
  updateTime();
}

function storeTools(next) {
  try {
    localStorage.setItem(toolKey, JSON.stringify(next));
  } catch {
    toolStatus.textContent = 'Could not save sweepers.';
    return false;
  }
  tools = next;
  renderTools();
  return true;
}
const secFeed = 'https://data.sec.gov/api/xbrl/companyfacts/';
const newsFeed = 'https://news.google.com/rss/search';
const isSec=url=>url.replace(/\/$/,'')===secFeed.slice(0,-1);
function newsProvider(url) {
  if (url.replace(/\/$/,'')===newsFeed) return 'google';
  const u=sourceUrl(url);
  if (!u) return '';
  if (/^(www\.)?bing\.com$/.test(u.hostname) && u.pathname==='/news/search' && !u.searchParams.has('q')) return 'bing';
  if (u.hostname==='api.gdeltproject.org' && u.pathname==='/api/v2/doc/doc' &&
      ['','trade'].includes(u.searchParams.get('query')||'')) return 'gdelt';
  return '';
}
const isNews=url=>Boolean(newsProvider(url));
const isFeed=url=>isSec(url)||isNews(url);

function articleText(value) {
  let text=String(value||'');
  for (let pass=0;pass<2;pass++) {
    text=text.replace(/<[^>]+>/g,' ').replace(/&(nbsp|amp|lt|gt|quot|apos|#x[\da-f]+|#\d+);/gi,(_,code)=>{
      const named={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
      if (code[0]!=='#') return named[code.toLowerCase()];
      const n=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):Number(code.slice(1));
      return n<=0x10ffff?String.fromCodePoint(n):' ';
    });
  }
  return text.replace(/\s+/g,' ').trim();
}
function articleExcerpt(title,content,publisher) {
  const heading=articleText(title);
  let excerpt=articleText(content);
  if (heading && excerpt.toLowerCase().startsWith(heading.toLowerCase())) {
    excerpt=excerpt.slice(heading.length).replace(/^[\s.:|—–-]+/,'');
    if (excerpt.length<80 && (!publisher || normalizeText(excerpt)===normalizeText(publisher))) return '';
  }
  return excerpt.slice(0,420);
}

function articleStats(audit) {
  const stats={total:audit.size,full:0,fallback:0,matched:0};
  for (const item of audit.values()) {
    if (item.full) stats.full++;
    else if (item.full===false) stats.fallback++;
    if (item.matched) stats.matched++;
  }
  return stats;
}

async function readArticles(item,results,selected,readPages,priorLimits,signal,onProgress,errors,onSignals,audit=new Map()) {
  const pending=new Map();
  for (const result of results) {
    const tool=selected.find(t=>t.id===result.id);
    for (const event of result.events) {
      if (!event.needsArticle) continue;
      delete event.needsArticle;
      const key=canonicalLink(event.link);
      if (!key) continue;
      if (!pending.has(key)) pending.set(key,[]);
      pending.get(key).push({event,tool});
    }
  }
  let pages=0;
  if (!pending.size) return {pages,priorLimits};
  for (const key of pending.keys()) if (!audit.has(key)) audit.set(key,{});
  // Spend limited host slots on recent evidence first, including unscored headlines.
  const jobs=[...pending.keys()].filter(k=>!readPages.has(k))
    .sort((a,b)=>ageInDays(pending.get(a)[0].event)-ageInDays(pending.get(b)[0].event));
  let lastUpdate=-Infinity;
  function progress(label,force=false) {
    const now=performance.now();
    if (!force && now-lastUpdate<250) return;
    lastUpdate=now;
    const articles=articleStats(audit);
    onProgress?.({articles,stage:label+' · '+articles.total+' candidates · '+articles.full+' full texts read · '+articles.matched+' weighted matches'});
  }
  for (const k of pending.keys()) if (readPages.has(k)) scoreArticle(k);
  const destinations=new Map();
  async function batch(tasks,publisherLookup) {
    if (!tasks.length) return;
    signal?.throwIfAborted();
    const label=publisherLookup?'Checking '+tasks.length+' publisher sites':'Checking article links';
    progress(label,true);
    await readCustomSites({...item,depth:1,articleBatch:true,priorLimits,publisherLookup},tasks,msg=>{
      if (msg.type==='page' && msg.body_text) {
        const key=jobs[Number(msg.toolId)];
        readPages.set(key,msg);
        scoreArticle(key);
        progress(label);
      }
      if (msg.type==='destination') destinations.set(msg.index,msg.url);
      if (msg.type==='progress') progress(label);
      if (msg.type==='done') { pages+=msg.pages||0; priorLimits=msg.limits||priorLimits; }
      if (msg.type==='error' && msg.message) errors.push(msg.message);
    },[],signal);
  }
  await batch(jobs.map((k,i)=>({toolId:String(i),urls:[pending.get(k)[0].event.link]})));
  // Some Google News URLs serve a JS landing page instead of an HTTP redirect.
  // Only use a publisher link when its anchor or slug matches the article.
  const publishers=new Map(),lookup={};
  jobs.forEach((k,i)=>{
    if (!pending.has(k)) return;
    const e=pending.get(k)[0].event;
    const publisher=sourceUrl(e.publisherUrl);
    if (readPages.has(k) || !publisher || sourceUrl(e.link)?.hostname!=='news.google.com') return;
    if (!publishers.has(publisher.origin)) publishers.set(publisher.origin,String(publishers.size));
    const id=publishers.get(publisher.origin);
    (lookup[id]??={})[i]=e.title;
  });
  await batch([...publishers].map(([url,toolId])=>({toolId,urls:[url]})),lookup);
  await batch([...destinations].map(([toolId,url])=>({toolId,urls:[url]})));
  for (const key of pending.keys()) scoreArticle(key);
  progress('Article checks complete',true);
  return {pages,priorLimits};

  function scoreArticle(key) {
    const entries=pending.get(key);
    if (!entries) return;
    pending.delete(key);
    const page=readPages.get(key);
    if (!page) readPages.set(key,null);
    for (const {event,tool} of entries) {
      const body=articleText(page?.body_text);
      event.body_text=body && normalizeText(body)!==normalizeText(event.title)?body:'';
      event.content_source=event.body_text?'full_text':'headline_only';
      if (event.body_text) {
        event.link=page.url;
        event.text=event.body_text;
        if (event.date_unknown && page.date) Object.assign(event,signalDate(page.date));
      }
      const text=event.title+'. '+(event.body_text||event.snippet||'');
      const hits=headlineHits(text.replace(/\b(?:revenue|free cash flow|gdp) growth\b/gi,''),tool.words);
      const metrics=matchMetrics({text},tool.metrics);
      const qualitative=mean(hits.map(h=>h.weight)),quantitative=mean(metrics.map(m=>m.value));
      const direction=blend(qualitative,quantitative);
      Object.assign(event,{direction,qualitative,quantitative,info:direction==null,factors:factors(hits,metrics),
        term:[...hits,...metrics].map(h=>h.term+' ('+(h.weight??h.value)+')').join(', ')});
    }
    const entryStats=audit.get(key);
    entryStats.full=entries.some(({event})=>event.content_source==='full_text');
    entryStats.matched ||= entries.some(({event})=>Number.isFinite(event.direction));
    onSignals?.(entries.map(entry=>entry.event));
  }
}

async function readCustomSites(item, tasks, onEvent, selected, signal,onSignals) {
  const map = new Map();
  const entities = new Set();
  if (!tasks.length) return map;

  const ensure = toolId => {
    if (!map.has(toolId)) map.set(toolId, { events: [], matches: [], failures: 0, seconds: 0 });
    return map.get(toolId);
  };

  try {
    const response = await fetch(API_BASE + '/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal, body: JSON.stringify({
        depth:item.depth ?? 2, tasks, company:item.name, ticker:item.ticker,priorLimits:item.priorLimits,publisherLookup:item.publisherLookup,
        priorities:Object.fromEntries(selected.flatMap(t=>t.words.filter(w=>w.enabled && w.weight).map(w=>[w.term,w.weight]))),
        entities:confirmedEntities(item,item.liveResults || []),
        visited:item.discovery?.visited || []
      })
    });
    if (!response.ok || !response.body) {
      throw new Error('Crawl server returned ' + response.status);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        onEvent?.(msg);
        if (item.articleBatch) continue;

        if (msg.type === 'done') {
          for (const [id,reason] of Object.entries(msg.skippedSeeds || {})) ensure(id).skipped=reason;
        } else if (msg.type === 'page') {
          if (!/^https?:\/\//i.test(msg.url)) continue;
          const entry = ensure(msg.toolId);
          entry.seconds += msg.seconds || 0;
          const host = new URL(msg.url).hostname.replace(/^www\./, '');
          const tool = selected.find(t=>t.batchId===msg.toolId);
          const custom = tool.custom ? tool.seedUrl : null;
          if (custom && !entry.matches.includes(custom)) entry.matches.push(custom);
          const text=(msg.text||'').replace(/^Linked from [^\n]+\n+/,'');
          const snippet=articleExcerpt(msg.title,msg.summary||text);
          const hop=msg.hop || 1;
          const doc={title:msg.title||'',snippet,hop};
          if(hop===1) for(const entity of confirmedEntities(item,[doc])) entities.add(entity);
          if (blockedArticle(msg.url) || !(anchorScore(item,doc.title,snippet,entities) ||
            (msg.body_text && directMatch(item,msg.body_text)))) continue;
          const body = [doc.title,msg.body_text || (msg.kind==='headline'?snippet:text)].join('. ');
          const hits = headlineHits(body.replace(/\b(?:revenue|free cash flow|gdp) growth\b/gi,''),tool.words);
          const records = msg.data ? feedRecords(JSON.stringify(msg.data)) : [{text:body}];
          const metrics = records.flatMap(record=>matchMetrics(record,tool.metrics));
          const qualitative = mean(hits.map(h=>h.weight));
          const quantitative = mean(metrics.map(m=>m.value));
          const direction = blend(qualitative,quantitative);
          const term = [...new Set([...hits,...metrics].map(h=>h.term+' ('+(h.weight ?? h.value)+')'))].join(', ');
          entry.events.push({
            branch: [
              custom ? { name: new URL(custom).hostname, type: 'Custom Link', url: custom } : { name: host, type: 'Source', url: msg.url },
              { name: msg.title || host, type: msg.kind === 'headline' ? 'Headline' : 'Page', url: msg.url }
            ],
            path: msg.url,
            title: msg.title || msg.url,
            link: msg.url,
            ...signalDate(msg.date),
            snippet, hop, origin:tool.seedUrl, text: text || snippet,
            body_text:msg.body_text||'',content_source:msg.content_source||'headline_only',needsArticle:msg.kind==='headline',
            tool:tool.name,toolId:tool.id,factors:factors(hits,metrics),term:term || 'No weighted matches',
            direction,qualitative,quantitative,intensity:.5,credibility:tool.credibility,
            info: direction == null
          });
          onSignals?.([entry.events.at(-1)]);
        } else if (msg.type === 'error' && msg.toolId) {
          const entry = ensure(msg.toolId);
          entry.failures++;
          entry.seconds += msg.seconds || 0;
        }
      }
    }
  } catch (err) {
    onEvent?.({ type: 'error', message: err.message || 'Could not reach /crawl' });
    for (const task of tasks) ensure(task.toolId).failures++;
  }
  return map;
}

function sweepBudget(level,selected,links) {
  const extra=Math.max(0, Math.min(100, Math.trunc(level||2))-1);
  const urls=selected.flatMap(t=>t.urls);
  return {pages:links || urls.some(u=>!isFeed(u)) ? 4*extra : 0, news:extra && urls.some(isNews) ? 2*(extra+1) : 0};
}
async function checkSources(item, onProgress, signal,onSignals) {
  signal?.throwIfAborted();
  const requestErrors=[];
  scoreTime=Date.now();
  let pages=0, pruned=0, visited=item.discovery?.visited || [], priorLimits;
  const readPages=new Map(),articleAudit=new Map();
  const selected = tools.filter(tool => equipped(item).includes(tool.id));
  if (item.links.length) {
    const merge = (key,preferred) => {
      const ordered = [...selected].sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
      const rows = new Map();
      for (const t of ordered) for (const row of t[key]) {
        const name=row.term.toLowerCase();
        if (!rows.has(name)) rows.set(name,row);
      }
      return [...rows.values()];
    };
    selected.unshift({id:'company-links',custom:true,name:'Custom links',urls:item.links,credibility:.6,
      words:selected.length?merge('words','news-live'):headlineDefaults(presetWords()),
      metrics:selected.length?merge('metrics','sec-live'):presetMetrics()});
  }
  const budget=sweepBudget(item.depth,selected,item.links.length);
  const queue=searchQueue(item);
  let specialDone = 0;
  let specialTotal = 0;
  const tasks = [];
  for (const tool of selected) {
    const urls = [];
    for (const url of tool.urls) {
      if (isFeed(url)) specialTotal++;
      else urls.push(url);
    }
    if (urls.length) tasks.push({ toolId: tool.id, urls });
  }
  let crawlDone = 0;
  let crawlTotal = tasks.reduce((sum, task) => sum + task.urls.length, 0);
  let stage = selected.length ? 'Reading equipped sweepers...' : 'No sweepers equipped';
  const report = () => {
    const total = specialTotal + crawlTotal;
    onProgress?.({ fraction: total ? Math.min(1, (specialDone + crawlDone) / total) : 1, stage });
  };
  report();
  const crawl = (async () => {
    const all = new Map();
    const seeds = tasks.flatMap(t=>t.urls.map(url=>({toolId:t.toolId,urls:[url]})));
    if (seeds.length) {
      const batch = seeds.map((t,j)=>({...t,toolId:String(j)}));
      const owners = batch.map((t,j)=>({...selected.find(tool=>tool.id===seeds[j].toolId),seedUrl:t.urls[0],batchId:t.toolId}));
      const part = await readCustomSites(item, batch, message => {
    if (message.type === 'page') {
      if (message.body_text) readPages.set(canonicalLink(message.url),message);
      queue.read(message);
    } else if (message.type === 'done') {
      priorLimits=message.limits;
      pages=message.pages;
      pruned=message.pruned||0;
      const recent=new Set(message.visited||[]);
      visited=[...visited.filter(key=>!recent.has(key)),...recent].slice(-4000);
    } else if (message.type === 'progress') {
      crawlDone = message.done ?? crawlDone;
      crawlTotal = Math.max(message.total || 0, crawlTotal);
      stage = message.stage || stage;
      report();
    } else if (message.type === 'error' && message.message) {
      requestErrors.push(message.message);
      stage = message.message;
      report();
    }
      }, owners, signal,onSignals);
      for (const [key,entry] of part) {
        const owner = owners[Number(key)];
        const id = owner.id;
        const count=entry.events.filter(e=>!e.info).length;
        entry.checks=[{url:owner.seedUrl,skipped:entry.skipped,status:entry.skipped || (count ? count+' scored' : entry.events.length || !entry.failures ? 'No weighted matches' : 'Unavailable')}];
        if (!all.has(id)) all.set(id,entry);
        else {
          const combined=all.get(id);
          combined.events.push(...entry.events);
          combined.checks.push(...entry.checks);
          combined.matches.push(...entry.matches);
          combined.seconds+=entry.seconds;
          combined.failures+=entry.failures;
        }
      }
    }
    return all;
  })();
  const results = await Promise.all(selected.map(async tool => {
    const urls=tool.urls.filter(isFeed);
    const result=await runTool({...tool,urls},item,'',signal,[],queue.read);
    onSignals?.(result.events);
    specialDone+=urls.length;
    report();
    return result;
  }));
  const extras = await crawl;
  signal?.throwIfAborted();
  for (const result of results) {
    const tool = selected.find(entry => entry.id === result.id);
    const extra = extras.get(result.id);
    if (extra) {
      result.events.push(...extra.events);
      result.checks.push(...extra.checks);
      for (const url of extra.matches) if (!result.matches.includes(url)) result.matches.push(url);
      result.pageFailures = extra.failures;
      result.failures += extra.failures;
      result.seconds += extra.seconds;
    }
    result.unavailable = result.checks.length>0 && result.checks.every(c=>c.error || c.status==='Unavailable');
  }
  if (crawlTotal) {
    crawlDone = crawlTotal;
    report();
  }
  async function hydrate() {
    const batch=await readArticles(item,results,selected,readPages,priorLimits,signal,onProgress,requestErrors,onSignals,articleAudit);
    pages+=batch.pages;
    priorLimits=batch.priorLimits;
    signal?.throwIfAborted();
  }
  const providers=[];
  for (const tool of selected) {
    const target=results.find(r=>r.id===tool.id);
    for (const check of target.checks) {
      const provider=newsProvider(check.url);
      if (provider && !providers.some(p=>p.provider===provider)) providers.push({tool,target,check,provider});
    }
  }
  // An explicitly equipped Google feed already runs in parallel. Otherwise
  // borrow an active news tool's weights only when its coverage falls short.
  const canBackUp=providers.length>0 && !providers.some(p=>p.provider==='google');
  let backup;
  function backupEntry() {
    if (backup) return backup;
    const base=providers[0].tool;
    const tool={...base,id:'google-backup',name:'Google News (backup)',urls:[newsFeed],
      custom:false,credibility:Math.min(.8,base.credibility)};
    const check={url:newsFeed,status:'Ready',link:newsFeed+'?q='+encodeURIComponent(item.name)};
    const target={id:tool.id,name:tool.name,events:[],headlines:[],checks:[check],seconds:0,failures:0,matches:[]};
    selected.push(tool);
    results.push(target);
    backup={tool,target,check};
    return backup;
  }
  function coverage(replies) {
    const links=new Set(),titles=new Set();
    for (const reply of replies) for (const article of reply.headlines||[]) {
      const link=canonicalLink(article.link),title=normalizeText(article.title);
      if (!link || links.has(link) || titles.has(title)) continue;
      links.add(link);
      titles.add(title);
    }
    return links.size;
  }
  if (canBackUp && item.name && (providers.some(p=>p.check.error) || coverage(providers.map(p=>p.target))<3)) {
    const {tool,target,check}=backupEntry();
    onProgress?.({stage:'Checking Google News as a backup…'});
    const initial=await runTool(tool,item,'',signal,[],queue.read);
    signal?.throwIfAborted();
    Object.assign(check,initial.checks[0]);
    Object.assign(target,initial,{checks:[check]});
    onSignals?.(target.events);
  }
  if (budget.news) await hydrate();
  const headlines = results.flatMap(r=>r.headlines || []);
  const docs=results.flatMap(r=>r.events).concat(headlines);
  const entities=confirmedEntities(item,docs);
  for(const r of results) for(const c of r.checks) {
    if (c.error) requestErrors.push(r.name+' · '+c.error);
  }
  const prior = item.discovery?.searched || [];
  for (const doc of docs) queue.read(doc,entities);
  for (const doc of item.discovery?.records || []) {
    if (selected.some(t=>t.id===doc.toolId)) {
      for(const term of queryTerms(item,doc,entities)) queue.offer(term,.25);
    }
  }
  for (const term of entities) queue.offer(term,2);
  for (const term of item.countries || []) queue.offer(term,.1);
  for (const term of item.tags || []) if (namedTopics.some(t=>t.toLowerCase()===term.toLowerCase())) queue.offer(term,.1);
  const searched = [];
  // Share one entity queue and one depth budget across independent search providers.
  let searches=0;
  const available=providers.filter(p=>!p.check.blocked && !p.check.error);
  while (item.name && searches<budget.news && (available.length || (backup && !backup.check.error && !backup.check.followupError))) {
    signal?.throwIfAborted();
    const term=queue.next();
    if (!term) break;
    const round=available.slice(0,budget.news-searches);
    if (round.length) onProgress?.({stage:'Searching '+round.map(p=>p.tool.name).join(' + ')+' · "'+item.name+'" "'+term+'" · '+(searches+1)+' of up to '+budget.news});
    const replies=await Promise.all(round.map(({tool,check})=>
      runTool({...tool,urls:[check.url]},item,term,signal,entities,queue.read)));
    signal?.throwIfAborted();
    const successful=replies.filter(r=>!r.unavailable);
    if (canBackUp && !backup?.check.error && !backup?.check.followupError &&
        searches+successful.length<budget.news && (successful.length<round.length || coverage(successful)<2)) {
      const entry=backupEntry();
      onProgress?.({stage:'Google News backup · "'+item.name+'" "'+term+'"'});
      round.push(entry);
      replies.push(await runTool(entry.tool,item,term,signal,entities,queue.read));
      signal?.throwIfAborted();
    }
    for (const [i,extra] of replies.entries()) {
      const entry=round[i];
      const {target,check,tool}=entry;
      target.seconds+=extra.seconds;
      target.failures+=extra.failures;
      if (extra.unavailable) {
        check.followupError=extra.checks[0]?.error||'Unavailable';
        requestErrors.push(tool.name+' · '+term+' · '+check.followupError);
        if (entry!==backup) available.splice(available.indexOf(entry),1);
        continue;
      }
      check.searches=(check.searches||0)+1;
      searches++;
      if (searched.at(-1)!==term) searched.push(term);
      for (const article of extra.headlines) queue.read(article,entities);
      headlines.unshift(...extra.headlines.slice(0,15));
      const incoming=extra.events.map(e=>({...e,followup:term}));
      target.events.push(...incoming);
      onSignals?.(incoming);
    }
  }
  if (budget.news) for (const {tool:news,target,check} of providers) {
    for (const priorEvent of item.liveResults || []) {
      if (!priorEvent.followup || priorEvent.toolId!==news.id || priorEvent.origin!==check.url || !usableTerm(priorEvent.followup) || !anchorScore(item,priorEvent.title,priorEvent.snippet,entities)) continue;
      const age=ageInDays(priorEvent, Date.now());
      if (!priorEvent.date || age>60) continue;
      const priorText=priorEvent.title+'. '+(priorEvent.body_text||articleExcerpt(priorEvent.title,priorEvent.snippet));
      const hits=headlineHits(priorText,news.words);
      const metrics=matchMetrics({text:priorText},news.metrics);
      const qualitative=mean(hits.map(h=>h.weight)),quantitative=mean(metrics.map(m=>m.value));
      const direction=blend(qualitative,quantitative);
      if(direction==null) continue;
      const term=[...hits,...metrics].map(h=>h.term+' ('+(h.weight??h.value)+')').join(', ');
      target.events.push({...priorEvent,carried:true,factors:factors(hits,metrics),term,age,direction,qualitative,quantitative,credibility:news.credibility});
    }
  }
  await hydrate();
  const records=results.flatMap(r=>r.events);
  const retained=uniqueSignals(item,records,entities);
  const articles=articleStats(articleAudit);
  articles.filtered=records.filter(e=>!e.info && Number.isFinite(e.direction)).length-retained.length;
  for (const r of results) {
    for (const c of r.checks) {
      c.articles=new Set(r.events.filter(e=>e.origin===c.url && !e.carried).map(e=>canonicalLink(e.link))).size;
    }
    delete r.headlines;
    r.events=retained.filter(e=>e.toolId===r.id);
    for(const c of r.checks) {
      if (c.skipped || c.error || c.status==='Unavailable' || c.status.startsWith('No unique')) continue;
      const count=r.events.filter(e=>e.origin===c.url || (!e.origin && isNews(c.url) && e.followup)).length;
      c.status=count ? count+' unique matches' : 'No unique matches';
    }
  }
  const customResult=results.find(r=>r.id==='company-links');
  if(customResult) for(const url of item.links) {
    if(customResult.checks.some(c=>c.url===url)) continue;
    const other=results.find(r=>r.checks.some(c=>c.url===url));
    customResult.checks.push({url,status:other?'Also in '+other.name:'Unavailable'});
  }
  const discovery = {records:discoveryIndex(item,retained,headlines,selected),
    visited,searched:[...new Set([...prior,...searched].map(t=>t.toLowerCase()))].slice(-2000),latest:searched};
  return { links: [...item.links], simulated: [], results, discovery, pages, pruned, articles, requestErrors:[...new Set(requestErrors)], searches };
}

function presetMetrics() {
  const presets = {
    'GDP growth': .65, 'Inflation / CPI': -.6, 'Interest rate hike': -.55,
    'Trade balance': .45, 'Unemployment rate': -.5, 'Tariff rate %': -.75,
    'FX depreciation': -.4, 'PMI index': .5, 'Revenue growth %': .75,
    'Operating margin change': .65, 'Free cash flow growth': .7, 'Debt / EBITDA': -.6,
    'Capex overrun': -.45, 'Earnings surprise %': .85
  };
  return Object.entries(presets).map(([term, weight]) => ({ term, weight, enabled: true, builtin: true }));
}

function presetWords() {
  const presets = {
    sanctions: -.9, 'export controls': -.85, tariff: -.75, recall: -.7, outage: -.65,
    litigation: -.6, shortage: -.6, strike: -.55, downgrade: -.55, fine: -.5,
    protest: -.45, investigation: -.35, restructuring: -.1, review: 0, guidance: 0,
    filing: 0, partnership: .55, expansion: .6, upgrade: .6, approval: .65, subsidy: .7,
    'trade deal': .75, 'contract win': .8, 'earnings beat': .85
  };
  return Object.entries(presets).map(([term, weight]) => ({ term, weight, enabled: true, builtin: true }));
}

const lambdas = [.7, .15, .04, .015, .004];
let scoreTime = Date.now();
function ratingFor(score) {
  if (!Number.isFinite(score)) return "Unrated";
  return score >= 65 ? 'Good' : score >= 40 ? 'Mixed' : 'Bad';
}
function currentScore(item) {
  if (!item.liveResults?.length) return '—';
  return buildTree(item, false)[0].score ?? '—';
}
function currentChange(item) {
  return period.selectedIndex > 0 ? null : lastSweepChange(item);
}
function lastSweepChange(item) {
  if (!Number.isFinite(item.previousScores?.[0]) || !Number.isFinite(item.scores?.[0]) || !item.liveResults?.some(signal => !signal.info)) return null;
  return item.scores[0] - item.previousScores[0];
}
function scoreTree(root, events, index) {
  const grouped = new Map();
  for (const event of events) {
    if (!grouped.has(event.path)) grouped.set(event.path, []);
    grouped.get(event.path).push(event);
  }
  function visit(node, path) {
    node.path = path;
    node.size = 1;
    node.signals = [...(grouped.get(path) ?? [])];
    for (const child of node.children) {
      visit(child, path + '/' + (child.url ?? child.name));
      node.size += child.size;
      node.signals.push(...child.signals);
    }
    node.signals.sort((a,b)=>b.relevance*freshness(b,index)-a.relevance*freshness(a,index));
    const scored = node.signals.filter(signal => !signal.info);
    if (!scored.length) {
      node.score = null;
      node.qualitative = null;
      node.quantitative = null;
      node.rating = 'Unrated';
      return node;
    }
    let numerator = 0;
    let denominator = 0;
    const totals = { qualitative: 0, quantitative: 0 };
    const weights = { qualitative: 0, quantitative: 0 };
    // Common scaling cancels in the weighted mean and prevents underflow on old filings.
    const youngest = scored.reduce((min,s) => Math.min(min,ageInDays(s)), Infinity);
    for (const signal of scored) {
      const timeWeight = freshness(signal,index,youngest);
      const depthWeight = 1 / (1 + .5 * signal.depth);
      const weight = signal.intensity * effectiveCredibility(signal) * depthWeight * timeWeight;
      numerator += signal.direction * weight;
      denominator += weight;
      const legacy = !('qualitative' in signal) && !('quantitative' in signal);
      for (const kind of ['qualitative','quantitative']) {
        const value = legacy && kind === 'qualitative' ? signal.direction : signal[kind];
        if (value == null) continue;
        totals[kind] += value * weight;
        weights[kind] += weight;
      }
    }
    const raw = denominator > 0 ? numerator / denominator : 0;
    node.score = Math.max(0, Math.min(100, Math.round(50 + 50 * raw)));
    for (const kind of ['qualitative','quantitative']) {
      node[kind] = weights[kind] ? totals[kind] / weights[kind] : null;
    }
    node.rating = ratingFor(node.score);
    return node;
  }
  return visit(root, 'root');
}

function showBreakdown(node) {
  const info=byId('info');
  const youngest=node.signals.reduce((min,s)=>Math.min(min,ageInDays(s)),Infinity);
  const mass=s=>s.intensity*effectiveCredibility(s)*freshness(s,scoreIndex(),youngest)/(1+.5*s.depth);
  const ranked=[...node.signals].sort((a,b)=>Math.abs(b.direction*mass(b))-Math.abs(a.direction*mass(a)));
  const largest=ranked.find(s=>node.score===50 || Math.sign(s.direction)===Math.sign(node.score-50)) || ranked[0];
  const parts=node.factor?[node.factor]:factorsFor(largest);
  const names=parts.slice().sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)).slice(0,3).map(f=>{
    const label=f.label.split(' · ')[0];
    const pair=label.match(/^(.+?) ([+-]?[\d,.]+) → ([+-]?[\d,.]+)$/);
    if (!pair) return f.label+(f.kind?' ['+f.kind+']':'')+' ('+signed(f.value)+')';
    const before=Number(pair[2].replaceAll(',','')), after=Number(pair[3].replaceAll(',',''));
    const change=after-before;
    const unit=/margin change/i.test(pair[1])?' points':'%';
    const amount=unit==='%' && before ? 100*change/Math.abs(before) : change;
    return (pair[1].replace(/ growth ?%?$/i,'').replace(/ margin change$/i,' margin'))+' '+(change===0?'was flat':(change>0?'rose ':'fell ')+Math.abs(amount).toFixed(2)+unit)+' ('+signed(f.value)+')';
  }).join(', ');
  const why=node.score===50?'The weighted signals are neutral or balance out.':
    (node.score>50?'Positive':'Negative')+' signals '+(node.rating==='Mixed'?'have a slight edge.':'dominate the weighted score.');
  const reason = node.factor ? largest.tool+' assigned '+signed(node.factor.value)+' to this '+node.factor.type.toLowerCase()+'.' : why;
  info.append(element('p',reason+' '+(node.factor ? names : 'Main driver · '+largest.tool+' · '+(names||largest.term))));
  if (node.type==='Shared term') info.append(element('p','The rating comes from matching sources. The shared term connects them.'));
  if (!node.factor) info.append(element('p','Words '+(node.qualitative==null?'—':signed(node.qualitative))+' · Stats '+(node.quantitative==null?'—':signed(node.quantitative))+' · '+ranked.length+' scored '+(ranked.length===1?'signal':'signals')));
  info.append(evidenceLink(largest),freshnessBadge(largest),corroborationBadge(largest));
  const support=largest.corroboration||corroboration(largest);
  if (largest.relationship) info.append(element('p',largest.relationship.label+' · Relationship weight '+largest.relationship.weight.toFixed(2)+'×'));
  if (support.conflicts || support.syndicated) info.append(element('p',support.conflicts+' opposing reports · '+support.syndicated+' likely reprints · No confirmation boost for these reports.'));
  const coverage = s => {
    if (!s.alsoReported?.length) return;
    const group=element('details','');
    const count=s.alsoReported.length;
    group.append(element('summary','Also reported by '+count+(count===1?' source':' sources')));
    if (s.sourceDate) group.append(element('p','Primary report · '+new Date(s.sourceDate).toUTCString()+' · Freshness uses the latest report.'));
    for (const report of s.alsoReported) {
      group.append(evidenceLink({...report,title:(conflicting(s,report)?'Opposing signal · ':'')+(reportDomain(report)||report.outlet)+' · '+report.title}),freshnessBadge(report));
    }
    return group;
  };
  const primary=coverage(largest);
  if (primary) info.append(primary);
  const details=element('details','');
  details.append(element('summary','Score calculation & sources'));
  for (const s of ranked.sort((a,b)=>b.relevance*freshness(b,scoreIndex())-a.relevance*freshness(a,scoreIndex()))) {
    details.append(evidenceLink(s),freshnessBadge(s),corroborationBadge(s),element('p',s.tool+' · '+s.term+' · Direction '+signed(s.direction)+' · Intensity '+s.intensity+' · Credibility '+s.credibility+' · Depth '+s.depth));
    if (matchReasons(s)) details.append(element('small',matchReasons(s)));
    const more=s!==largest && coverage(s);
    if (more) details.append(more);
  }
  info.append(details);
  info.scrollTop=0;
}

function feedRecords(text) {
  try {
    const data = JSON.parse(text);
    const rows = Array.isArray(data) ? data : data.articles ?? data.events ?? data.results ?? data.items ?? data.data ?? [data];
    return (Array.isArray(rows) ? rows : [rows]).map(row => ({
      data: row,
      text: typeof row === 'string' ? row : JSON.stringify(row),
      date: row?.publishedAt ?? row?.published ?? row?.date ?? row?.seendate ?? row?.pubDate ?? row?.updated ?? row?.datePublished ?? row?.dateModified,
      intensity: row?.intensity ?? row?.materiality
    }));
  } catch {
    const records = text.match(/<(item|entry)\b[^>]*>[\s\S]*?<\/\1>/gi) ?? text.split(/\n+/);
    return records.map(record => ({
      text: record.replace(/<[^>]+>/g, ' '),
      date: record.match(/<(?:pubDate|published|updated)>([^<]+)/i)?.[1]
    }));
  }
}
function signalDate(...dates) {
  for (const date of dates) {
    const timestamp = Date.parse(String(date ?? '').replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
    if (Number.isFinite(timestamp)) return {date:new Date(timestamp).toISOString(), date_unknown:false};
  }
  return {date:'',date_unknown:true};
}
function ageInDays(record, now=scoreTime) {
  const timestamp = Date.parse(record.date);
  return record.date_unknown || !Number.isFinite(timestamp) ? 14 : Math.max(0,(now-timestamp)/86400000);
}
function freshness(signal,index,offset=0) {
  return Math.exp(-lambdas[index]*(ageInDays(signal)-offset));
}
function freshnessBadge(signal) {
  const days = ageInDays(signal);
  const weight = freshness(signal,scoreIndex());
  const unknown = signal.date_unknown || !Number.isFinite(Date.parse(signal.date));
  const age = unknown ? 'Date unknown' : days >= 1 ? Math.floor(days)+'d ago'
    : days >= 1/24 ? Math.floor(days*24)+'h ago' : Math.floor(days*1440)+'m ago';
  const stale = weight < .2;
  const label = age + (stale ? ' · Stale' : '') + ' · Freshness: ' + (weight < .001 ? '<0.001' : weight.toFixed(3)) + 'x';
  const badge = element('small',label,'freshness'+(stale?' stale':''));
  badge.title = unknown ? 'Undated sources are weighted as 14 days old' : new Date(signal.date).toUTCString();
  return badge;
}
function normalizeText(value) {
  return ' ' + value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
}
function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function blend(qualitative, quantitative) {
  return mean([qualitative, quantitative].filter(value => value != null));
}

function metricName(name) {
  return normalizeText(name.replace(/([a-z])([A-Z])/g, '$1 $2')).trim();
}

function numeric(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/,/g, '').replace(/[%x]$/i, '');
  return clean && Number.isFinite(Number(clean)) ? Number(clean) : null;
}

function structuredReading(data, names) {
  if (!data || typeof data !== 'object') return;
  const fields = new Map(Object.entries(data).map(([key,v])=>[metricName(key),v]));
  const nested = names.map(n=>fields.get(n)).find(v=>v!=null);
  const label = data.metric ?? data.stat ?? data.name;
  if (nested == null && !(typeof label==='string' && names.includes(metricName(label)))) return;
  const row = typeof nested==='object' && nested ? nested : data;
  const actual = numeric(row.actual ?? row.current ?? row.value ?? nested);
  const base = numeric(row.expected ?? row.forecast ?? row.consensus ?? row.previous ?? row.prior);
  const delta = numeric(row.delta ?? row.change);
  if (actual!=null && base!=null) return {actual,base,comparison:row.expected!=null || row.forecast!=null || row.consensus!=null?'consensus':'previous'};
  if (delta!=null) return {actual:delta};
  if (actual!=null) return {actual};
}

function textReading(text,names) {
  const pattern = new RegExp('\\b(?:'+names.join('|')+')\\b','g');
  for (const match of text.matchAll(pattern)) {
    const tail = text.slice(match.index+match[0].length).trim();
    const pair = tail.match(/^(?:\w+ ){0,3}from ([+-]?\d+(?:\.\d+)?) to ([+-]?\d+(?:\.\d+)?)/);
    if (pair) return {base:+pair[1],actual:+pair[2]};
    const vs = tail.match(/^(?:was |at |of )?([+-]?\d+(?:\.\d+)?) (?:vs\.?|versus|compared to) (?:expected |forecast |prior )?([+-]?\d+(?:\.\d+)?)/);
    if (vs) return {actual:+vs[1],base:+vs[2]};
    const value = tail.match(/^(?:(up|rose|increased|grew|down|fell|decreased|declined|dropped) (?:by |to )?|of |is |was |at |= )?([+-]?\d+(?:\.\d+)?)(?!\d|\.\d)/);
    if (value && !(+value[2]>=1900 && +value[2]<=2100)) return {actual:/^(down|fell|decreased|declined|dropped)$/.test(value[1]) ? -Math.abs(+value[2]) : +value[2]};
    const prefix = text.slice(0,match.index).match(/([+-]?\d+(?:\.\d+)?) percent (?:in )?$/);
    if (prefix) return {actual:+prefix[1]};
  }
}

function surpriseReading(record,name) {
  const earnings=name==='earnings surprise';
  if (!earnings && name!=='revenue growth') return;
  const names=earnings?['eps','earnings per share']:['revenue','sales'];
  const structured=structuredReading(record.data,names) ?? structuredReading(record.data?.metrics,names);
  if (structured?.base!=null) return structured;
  const measure=earnings?'(?:eps|earnings per share)':'(?:revenue|sales)';
  const value='(?:[$€£]\\s*)?([+-]?\\d+(?:\\.\\d+)?)\\s*(billion|million|trillion|bn|mn|[mbt])?\\b';
  const pattern=new RegExp('\\b'+measure+'\\s*(?:was|of|at|came in at|:)?\\s*'+value+
    '\\s*,?\\s*(vs\\.?|versus|against|compared (?:with|to)|from)\\s+(?:(?:analysts?\\W* )?(consensus|expected|forecast|estimates?|prior|previous)(?: of)?\\s*)?'+value+
    '(?:\\s+(expected|forecast|consensus|estimated|last year|previously))?','i');
  const m=record.text.replace(/(\d),(?=\d{3})/g,'$1').match(pattern);
  if (!m || Boolean(m[2])!==Boolean(m[6])) return;
  const scale=unit=>({m:1e6,mn:1e6,million:1e6,b:1e9,bn:1e9,billion:1e9,t:1e12,trillion:1e12})[unit?.toLowerCase()]||1;
  const comparison=/expected|forecast|estimate|consensus/i.test(m[4]||m[7])?'consensus':
    /prior|previous|last year|from/i.test(m[4]||m[7]||m[3])?'previous':'comparison';
  return {actual:+m[1]*scale(m[2]),base:+m[5]*scale(m[6]),comparison};
}
function matchMetrics(record,metrics) {
  const results=[];
  const text=record.text.toLowerCase().replace(/(\d),(?=\d{3})/g,'$1').replace(/(\d)%\s+(?=[a-z]+ growth)/g,'$1 percent ')
    .replace(/[_/:"%$€£]+/g,' ').replace(/\s+/g,' ');
  for(const metric of metrics){
    if (!metric.enabled) continue;
    const name=metricName(metric.term);
    if (!name) continue;
    const names=[name,...({'inflation cpi':['inflation','cpi'],'pmi index':['pmi'],'debt ebitda':['debt to ebitda']}[name] || [])];
    const reading=structuredReading(record.data,names) ?? structuredReading(record.data?.metrics,names) ?? surpriseReading(record,name) ?? textReading(text,names);
    if (!reading) continue;
    const {actual,base}=reading;
    const points=base == null ? actual-(name==='pmi index'?50:0) :
      name==='operating margin change'||base===0 ? actual-base : 100*(actual-base)/Math.abs(base);

    const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:3});
    const label=reading.comparison ? fmt(actual)+' vs '+reading.comparison+' '+fmt(base)+
      (base!==0?' ('+signed(points)+(name==='operating margin change'?' pp':'%')+')':'') :
      (base==null?'':fmt(base)+' → ')+fmt(actual);
    const normalized=Math.max(-1, Math.min(1,points/10));
    const value=normalized*metric.weight;
    results.push({term:metric.term+' '+label+' · '+fmt(normalized)+' × '+metric.weight,value:Number(value.toFixed(6))});
  }
  return results;
}

function headlineDefaults(words) {
  const additions = {
    'misses sales estimates': -.75, 'misses estimates': -.7, 'misses expectations': -.65,
    'misses revenue estimates': -.75, 'earnings miss': -.75, 'cuts guidance': -.75,
    'beats estimates': .7, 'beats sales estimates': .75, 'raises guidance': .7,
    slump: -.7, slumps: -.7, plunge: -.75, plunges: -.75, decline: -.45,
    'record low': -.75, 'record loss': -.8, 'record high': .5,
    'growth slows': -.45, 'slowing growth': -.45, 'growth stalls': -.55
  };
  const existing = new Set(words.map(w => normalizeText(w.term).trim()));
  return words.concat(Object.entries(additions).filter(([term]) => !existing.has(term))
    .map(([term,weight]) => ({term,weight,enabled:true,builtin:true})));
}

function headlineHits(title, words) {
  const terms=words.filter(w=>w.enabled).map(w=>({...w,tokens:matchTokens(w.term)})).filter(w=>w.tokens.length);
  const singles=terms.filter(t=>t.tokens.length===1), phrases=terms.filter(t=>t.tokens.length>1);
  const singleMatches=new Map();
  const hits=[];
  const priority={exact:0,stem:1,window:2,fuzzy:3};
  for (const clause of title.toLowerCase().split(/[;!?\n]|\.(?=\s)/)) {
    const source=matchTokens(clause),tokens=source.map(t=>t.word);
    const candidates=[],used=new Set();
    for (let i=0;i<source.length;i++) {
      const token=source[i];
      if (!singleMatches.has(token.word)) {
        const options=[];
        const isolated=[{...token,hyphen:false}];
        for (const term of singles) {
          const found=matchAt(isolated,0,term.tokens);
          if (found) options.push({...term,kind:found.kind});
        }
        singleMatches.set(token.word,options);
      }
      for (const option of singleMatches.get(token.word)) candidates.push({...option,positions:[i]});
      for (const term of token.hyphen?terms:phrases) {
        const found=matchAt(source,i,term.tokens);
        if (found && (term.tokens.length>1 || found.positions.length>1)) candidates.push({...term,...found});
      }
    }
    candidates.sort((a,b)=>b.positions.length-a.positions.length || priority[a.kind]-priority[b.kind] || a.positions[0]-b.positions[0]);
    for (const match of candidates) {
      if (match.positions.some(p=>used.has(p))) continue;
      const i=match.positions[0],last=match.positions.at(-1);
      const before = tokens.slice(Math.max(0,i-5),i).join(' ').split(/\b(?:but|while|although|as|yet)\b/).at(-1).trim();
      if (match.term.toLowerCase()==='fine' && /\b(?:doing|just|perfectly|works|working|looks|feeling) $/.test(before+' ')) continue;
      const after = tokens.slice(last+1,last+4).join(' ');
      // "Record" describes magnitude. A loss or slump supplies its own polarity.
      if (match.tokens.length===1 && match.tokens[0].word==='record' && !/^(?:sales|revenue|profit|profits|earnings|demand|orders)\b/.test(after)) continue;
      const negated = /\b(?:wont|cannot|cant|isnt|doesnt|didnt|hasnt|never|without|no|not|fails? to|failed to)(?: \w+){0,4}$/.test(before)
        && !/\bnot (?:only|just)\b/.test(before);
      const reversed = match.weight > 0 && (/\b(?:ends?|ending|ended|terminates?|loses?|delays?|scraps?|cancels?|halts?)(?: \w+){0,2}$/.test(before)
        || /^(?:ends|terminated|cancelled|canceled|delayed|halted)\b/.test(after));
      const movement=/^(?:fall|rise|declin|drop|jump|surge|plung|slip|increas|decreas|cut|grow)/.test(match.tokens[0].word);
      const burden=movement && (/\b(?:costs?|debt|expenses?|losses|defaults?|charges?|inflation|unemployment)(?: \w+)?$/.test(before) ||
        /^(?:in |its )?(?:costs?|debt|expenses?|losses|defaults?|charges?)\b/.test(after));
      const relief=match.weight<0 && !movement && (/^(?:(?:are|is|were|was|has|been|now|finally) ){0,2}(?:lifted|resolved|eased|removed|ended|averted|withdrawn|dismissed)\b/.test(after) ||
        /\b(?:lifts?|removes?|resolves?|ends?|avoids?|eases?)(?: \w+)?$/.test(before));
      const flip=(negated!==Boolean(reversed))!==Boolean(burden||relief);
      const context=burden?'cost or risk movement':relief?'restriction or risk lifted':negated?'negated':'reversed';
      hits.push(flip
        ? {term:match.term+' · '+context+' from '+match.weight,weight:-match.weight}
        : {term:match.term,weight:match.weight});
      hits.at(-1).kind=match.kind;
      for (const p of match.positions) used.add(p);
    }
  }
  return hits;
}

function parseSource(text) {
  if (!/<(?:rss|feed)\b/i.test(text)) return feedRecords(text);
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw Error('Invalid RSS');
  return Array.from(xml.querySelectorAll('item,entry'), row => {
    const get = tag => row.querySelector(tag)?.textContent.trim();
    const publisher = get('source') || row.getElementsByTagNameNS('*','Source')[0]?.textContent.trim();
    let link=row.querySelector('link')?.getAttribute('href') || get('link');
    const redirect=sourceUrl(link);
    if (redirect && /^(www\.)?bing\.com$/.test(redirect.hostname) && redirect.pathname==='/news/apiclick.aspx') {
      const destination=redirect.searchParams.get('url');
      if (sourceUrl(destination)) link=destination;
    }
    let title = get('title') || '';
    if (publisher && title.endsWith(' - ' + publisher)) title = title.slice(0,-publisher.length-3);
    return {text:title, ...signalDate(get('pubDate'),get('published'),get('updated')),
      data:{title,publisherUrl:row.querySelector('source')?.getAttribute('url'),snippet:get('description') || get('summary'),publisher:publisher || get('author'),link}};
  });
}

async function runTool(tool, item, query='', signal, entities=[], readLead) {
  const headlines=[], checks=[];
  const started = performance.now();
  const events = [], matches = new Set();
  const words = tool.words.filter(word => word.enabled);
  let failures = 0;
  for (const url of tool.urls) {
    const check={url,status:'Unavailable'};
    checks.push(check);
    const before=events.length;
    try {
      const sec=isSec(url), news=isNews(url);
      if (sec && !item.ticker) {
        check.status='No unique SEC ticker for '+item.name;
        check.error=check.status;
        check.link='https://www.sec.gov/edgar/search/#/q='+encodeURIComponent(item.name);
        failures++;
        continue;
      }
      const params=new URLSearchParams({ticker:item.ticker||'',name:item.name});
      if (news) params.set('provider',newsProvider(url));
      const endpoint = API_BASE + '/feeds/'+(sec?'sec':'news')+'?'+params;
      if(news) {
        const destination=new URL(url);
        destination.searchParams.set(newsProvider(url)==='gdelt'?'query':'q','"'+item.name+'"');
        check.link=destination.href;
      }
      const response = await fetch(endpoint+(news && typeof query==='string' && query ? '&term='+encodeURIComponent(query) : ''), {credentials:'omit', referrerPolicy:'no-referrer',signal:AbortSignal.any([requestTimeout(20000),...(signal?[signal]:[])])});
      if (!response.ok) {
        check.blocked=[401,403,429,504].includes(response.status);
        throw Error('HTTP '+response.status);
      }
      for (const record of parseSource(await response.text())) {
        Object.assign(record,signalDate(record.date,response.headers?.get('last-modified')));
        const data = record.data ?? {};
        if(sec && data.source) check.link=data.source;
        const title = String(data.title || record.text).slice(0,350);

        const snippet=articleExcerpt(title,data.snippet||data.description||data.summary,data.publisher);
        if (!sec && blockedArticle(data.link || data.url)) continue;
        if (news) readLead?.({title,snippet,link:data.link || data.url},entities);
        if (!sec && !anchorScore(item,title,snippet,entities)) continue;
        if (news && query && !mentions((title+' '+snippet).replace(/\bsk[\s-]*hynix\b/gi,'SK Hynix'),query)) continue;
        if (news && /^https?:\/\//i.test(data.link)) {
          headlines.push({title,snippet,link:data.link,publisher:data.publisher,toolId:tool.id,publicNews:true,date:record.date});
        }
        const hits = sec ? [] : headlineHits(title.replace(/\b(?:revenue|free cash flow|gdp) growth\b/gi,''), words);
        const metrics = matchMetrics(record, tool.metrics);
        const qualitative = mean(hits.map(hit => hit.weight));
        const quantitative = mean(metrics.map(hit => hit.value));
        const direction = blend(qualitative,quantitative);
        if (direction == null && !news) continue;
        const branch = [
          tool.custom ? {name:new URL(url).hostname,type:'Custom Link',url} : {name:tool.name,type:'Source'},
          ...(news && query ? [{name:query,type:'Search term'}] : []),
          {name:String(data.label || data.publisher || metrics[0]?.term || hits[0]?.term || 'News').slice(0,60),type:sec ? 'Metric' : 'Publisher'},
          {name:sec ? data.form + ' · ' + data.date : title,type:sec ? 'Filing' : 'Headline'}];
        const inferred = /\b(severe|major|critical|shutdown|emergency)\b/i.test(title) ? .9 : /\b(minor|limited|rumor)\b/i.test(title) ? .2 : .5;
        const intensity = Number.isFinite(record.intensity) ? Math.max(0, Math.min(1, record.intensity)) : inferred;
        events.push({branch,snippet,publisherUrl:data.publisherUrl,origin:url,path:JSON.stringify(branch.slice(0,item.depth ?? 2)),title,link:String(data.link || data.url || url),
          date:record.date,date_unknown:record.date_unknown,needsArticle:news,
          tool:tool.name,toolId:tool.id,factors:factors(hits,metrics),term:[...hits,...metrics].map(hit=>hit.term+' ('+(hit.weight ?? hit.value)+')').join(', '),
          direction,intensity,qualitative,quantitative,credibility:tool.credibility});
      }
      check.status=events.length>before ? (events.length-before)+' scored' : 'No weighted matches';
    } catch (error) { if(error.name==='TimeoutError') check.blocked=true; check.error=error.message || 'Unavailable'; failures++; }
  }
  return {id:tool.id,name:tool.name,checks,headlines,matches:[...matches],unavailable:failures===tool.urls.length,
    seconds:(performance.now()-started)/1000,failures,events};
}

function recordRuns(results, level) {
  if (!results.length) return true;
  const next = tools.map(tool => {
    const result = results.find(row => row.id === tool.id);
    if (!result) return tool;
    const stats = structuredClone(tool.stats);
    stats.runs++;
    stats.signals += result.signalCount;
    stats.nodes += result.nodeCount;
    const bucket = stats.depths[level] ??= { seconds: 0, count: 0 };
    bucket.seconds += result.seconds;
    bucket.count++;
    return { ...tool, stats };
  });
  return storeTools(next);
}

let draftUrls = [];
const linkChecks=new Map();
async function checkSource(url) {
  if (linkChecks.get(url)?.pending) return;
  linkChecks.set(url,{pending:true,label:'Checking…'});
  renderUrls();
  try {
    const response=await fetch(API_BASE+'/check-link?url='+encodeURIComponent(url),{
      cache:'no-store',credentials:'omit',signal:requestTimeout(6500)
    });
    if (!response.ok && response.status!==400) throw Error();
    const result=await response.json();
    if (typeof result.ok!=='boolean' || typeof result.label!=='string') throw Error();
    linkChecks.set(url,result);
  } catch {
    linkChecks.set(url,{ok:false,label:'Check unavailable'});
  }
  if (draftUrls.includes(url)) renderUrls();
}
byId('checkLinks').onclick=async()=>{
  const queue=draftUrls.slice();
  await Promise.all(Array.from({length:Math.min(4,queue.length)},async()=>{
    while (queue.length) await checkSource(queue.shift());
  }));
};
let sourceEdit=null;
function updateSource(url,destination) {
  const swap=urls=>{
    const next=urls.filter(u=>u!==url);
    if (destination && !next.includes(destination)) next.splice(urls.indexOf(url),0,destination);
    return next;
  };
  const saved=tools.find(t=>t.id===editingTool && t.urls.includes(url));
  if (saved) {
    const urls=swap(saved.urls);
    if (!storeTools(tools.map(t=>t===saved?{...t,urls}:t))) return;
  }
  sourceEdit=null;
  draftUrls=swap(draftUrls);
  toolStatus.textContent=saved?'Source links updated.':'Save the sweeper to keep your changes.';
  renderUrls();
  if (destination) checkSource(destination);
}
let draftWords = presetWords();
let draftMetrics = presetMetrics();
function renderUrls() {
  const list = byId('sourceList');
  const focused=sourceEdit && list.querySelector('input');
  const caret=focused && document.activeElement===focused ? [focused.selectionStart,focused.selectionEnd] : null;
  list.replaceChildren();
  const checks=draftUrls.map(url=>linkChecks.get(url));
  const busy=checks.some(c=>c?.pending);
  byId('checkLinks').disabled=busy || !draftUrls.length;
  const checked=checks.filter(c=>c && !c.pending);
  byId('linkSummary').textContent=busy?'Checking links…':checked.length?
    checked.filter(c=>c.ok).length+' valid · '+checked.filter(c=>!c.ok).length+' to review':'';
  draftUrls.forEach((url, index) => {
    const li = element('li','');
    const result=checks[index];
    const failed=result && !result.pending && !result.ok;
    const label=result?.ok?(result.redirected?'Redirected':'OK')+' ('+result.status+')':
      result?.status===404?'Dead (404)':result?.label||'Unchecked';
    const warning=[401,403,408,429,504].includes(result?.status) || ['Timed out','Check unavailable'].includes(label);
    const tone=!result?'':result.ok?'Good':warning || result.pending?'Mixed':'Bad';
    function action(text,handler) {
      const button=element('button',text);
      if (text==='Update URL') button.className='replace-link';
      button.type='button';
      button.onclick=handler;
      button.setAttribute('aria-label',text+' '+url);
      li.append(button);
    }
    if (sourceEdit?.url===url) {
      const input=element('input','');
      input.type='text';
      input.inputMode='url';
      input.value=sourceEdit.value;
      input.setAttribute('aria-label','Edit source URL');
      input.oninput=()=>{sourceEdit.value=input.value;input.setCustomValidity('');};
      li.append(input);
      const save=()=>{
        const value=input.value.trim();
        if (!sourceUrl(value)) {
          input.setCustomValidity('Enter a public HTTP or HTTPS URL.');
          input.reportValidity();
          return;
        }
        updateSource(url,value);
      };
      action('Apply',save);
      action('Cancel',()=>{sourceEdit=null;renderUrls()});
      input.onkeydown=e=>{
        if (e.key==='Enter') { e.preventDefault();save(); }
        if (e.key==='Escape') { sourceEdit=null;renderUrls(); }
      };
    } else {
      const pill=element('span',label,'link-pill '+tone);
      pill.title=result?.contentType || label;
      li.append(element('span',url,'url-text'),pill);
      if (result?.ok && result.permanent && result.finalUrl!==url && sourceUrl(result.finalUrl)) {
        action('Update URL',()=>updateSource(url,result.finalUrl));
      }
      action('Edit',()=>{
        sourceEdit={url,value:url};
        renderUrls();
        list.querySelector('input').focus();
      });
      action('Remove',()=>updateSource(url,null));
      if (failed) {
        const reason=result.reason || (result.status?
          'Site returned '+result.status+(result.status<300?' · '+(result.contentType||'Missing content type'):''):result.label);
        li.append(element('small',reason));
      }
      if (result?.redirected && result.finalUrl) li.append(element('small','Destination · '+result.finalUrl));
    }
    list.append(li);
  });
  if (caret) {
    const input=list.querySelector('input');
    input?.focus({preventScroll:true});
    input?.setSelectionRange(...caret);
  }
}
function addSource() {
  const field = byId('endpoint');
  if (!field.value.trim()) return true;
  const address = sourceUrl(field.value);
  if (!address || !['http:', 'https:'].includes(address.protocol) || address.username || address.password) {
    toolStatus.textContent = 'Enter a valid public HTTP or HTTPS URL.';
    return false;
  }
  const raw=field.value.trim();
  const url=raw.match(/^\[[^\]]*\]\((https?:\/\/.+)\)$/i)?.[1] || raw;
  const existing=draftUrls.find(link=>link===url);
  if (!existing) draftUrls.push(url);
  field.value = '';
  toolStatus.textContent = '';
  checkSource(url);
  return true;
}
byId('addSource').onclick = addSource;
byId('endpoint').onkeydown = event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addSource();
  }
};
function editTool(tool) {
  sourceEdit=null;
  editingTool = tool?.id ?? null;
  draftUrls = [...(tool?.urls ?? [])];
  draftMetrics = structuredClone(tool?.metrics ?? presetMetrics());
  draftWords = structuredClone(tool?.words ?? presetWords());
  byId('toolName').value = tool?.name ?? '';
  byId('cred').value = tool?.credibility ?? 1;
  byId('note').value = tool?.note ?? '';
  byId('endpoint').value = '';
  toolStatus.textContent = '';
  renderUrls();
  byId('toolName').focus();
}
toolForm.onreset = () => editTool(null);
toolForm.onsubmit = event => {
  event.preventDefault();
  if (!addSource()) return;
  const name = byId('toolName').value.trim();
  if (!name || !draftUrls.length) {
    toolStatus.textContent = 'Enter a name and add at least one source link.';
    return;
  }
  const previous = tools.find(tool => tool.id === editingTool);
  const tool = {
    id: editingTool ?? crypto.randomUUID(), name, urls: draftUrls, words: draftWords, metrics: draftMetrics,
    credibility: byId('cred').valueAsNumber, note: byId('note').value.trim(),
    stats: previous?.stats ?? { runs: 0, signals: 0, nodes: 0, depths: {} }
  };
  if (storeTools(previous ? tools.map(entry => entry === previous ? tool : entry) : [...tools, tool])) {
    editTool(null);
    toolStatus.textContent = 'Sweeper saved.';
  }
};
byId('editMetrics').onclick = () => { location.hash = 'metrics/' + (editingTool ?? 'draft'); };
byId('editWords').onclick = () => { location.hash = 'words/' + (editingTool ?? 'draft'); };

function renderTools() {
  const list = byId('toolList');
  list.replaceChildren();
  byId('toolCount').textContent = tools.length;
  for (const tool of tools) {
    const card = element('li', '', 'tool-card');
    const open = element('button', tool.name, 'tool-name');
    open.append(element('small', tool.urls.length + (tool.urls.length === 1 ? ' link · ' : ' links · ') +
      tool.words.length + ' words · ' + tool.metrics.length + ' stats · Weight ' + tool.credibility));
    const edit = element('button', 'Edit');
    const remove = element('button', 'Delete');
    edit.onclick = () => editTool(tool);
    remove.onclick = () => {
      if (!confirm('Delete ' + tool.name + ' from all companies?')) return;
      if (storeTools(tools.filter(entry => entry !== tool)) && editingTool === tool.id) editTool(null);
    };
    card.onclick = event => {
      if (event.target !== edit && event.target !== remove) location.hash = 'bio/' + tool.id;
    };
    card.append(open, edit, remove);
    list.append(card);
  }
  if (!tools.length) list.append(element('li', 'No saved sweepers yet.', 'empty'));
}
function showWorkshop() {
  const [route, id] = location.hash.slice(1).split('/');
  const tool = tools.find(entry => entry.id === id);
  const quantitative = route === 'metrics';
  const table = route === 'words' || quantitative;
  const visible = Boolean((table && id === 'draft') || (tool && (table || route === 'bio')));
  byId('workshop').hidden = !visible;
  if (!visible) return false;
  byId('bio').hidden = table;
  byId('words').hidden = !table;
  const title = quantitative ? 'Quantitative' : 'Qualitative';
  byId('workTitle').textContent = table ? title : tool.name;
  if (table) {
    byId('metricHint').hidden = !quantitative;
    byId('bulk').open = false;
    byId('bulk').querySelector('summary').textContent = quantitative ? 'Paste stats & weights' : 'Paste words & weights';
    byId('pasteWeights').value = '';
    byId('pasteWeights').placeholder = quantitative ? 'Revenue growth % +0.75\nInflation -0.6' : 'trade deal +0.75\nshortage -0.6';
    byId('termColumn').textContent = quantitative ? 'Stat / Metric' : 'Word / Signal';
    byId('addWord').setAttribute('aria-label', quantitative ? 'Add Stat' : 'Add Word');
    byId('term').placeholder = quantitative ? 'Stat name' : 'Word';
    byId('term').setAttribute('aria-label', byId('term').placeholder);
    byId('findWord').placeholder = quantitative ? 'Search stats…' : 'Search words…';
    byId('findWord').setAttribute('aria-label', quantitative ? 'Search stats' : 'Search words');
    byId('wordOwner').textContent = tool?.name || byId('toolName').value || 'New sweeper';
    byId('findWord').value = '';
    byId('addWord').reset();
    byId('wordStatus').textContent = tool ? 'Changes save automatically.' : 'Save the sweeper in Sweeper Maker to keep these weights.';
    renderWeights();
  } else {
    const stats = tool.stats;
    const times = Object.entries(stats.depths).map(([level, data]) =>
      'Depth ' + level + ': ' + (data.seconds / data.count).toFixed(2) + 's');
    const actions = element('div', '', 'pair');
    const open = element('button', 'Qualitative');
    const metrics = element('button', 'Quantitative');
    metrics.onclick = () => { location.hash = 'metrics/' + id; };
    actions.append(open, metrics);
    open.onclick = () => { location.hash = 'words/' + id; };
    const links = element('div', '', 'bio-links');
    for (const url of tool.urls) {
      const anchor = element('a', url);
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      links.append(anchor);
    }
    byId('bio').replaceChildren(element('p', tool.note || 'No description'), element('h3','Source Links'), links,
      element('h3','Run Stats'), element('p', stats.runs + ' runs · ' + stats.signals + ' signals · ' +
        stats.nodes + ' nodes'),
      element('p', tool.words.length + ' Qualitative words · ' + tool.metrics.length + ' Quantitative stats'),
      element('p', tool.words.filter(row => row.enabled).length + ' active words · ' +
        tool.metrics.filter(row => row.enabled).length + ' active stats'),
      element('h3','Average Time per Depth'), element('p', times.join(' · ') || 'Not run yet'), actions);
  }
  return true;
}

function weightOwner() {
  return tools.find(tool => tool.id === location.hash.split('/')[1]);
}
function weightKey() {
  return location.hash.startsWith('#metrics/') ? 'metrics' : 'words';
}
function activeRows() {
  const key = weightKey();
  return weightOwner()?.[key] ?? (key === 'metrics' ? draftMetrics : draftWords);
}
function saveWeights(next) {
  const owner = weightOwner();
  if (owner && !storeTools(tools.map(tool => tool === owner ? { ...tool, [weightKey()]: next } : tool))) {
    byId('wordStatus').textContent = 'Could not save weights.';
    return;
  }
  if (!owner || editingTool === owner.id) {
    if (weightKey() === 'metrics') draftMetrics = next;
    else draftWords = next;
  }
  byId('wordStatus').textContent = owner ? 'Weights saved.' : 'Draft updated. Save the sweeper in Sweeper Maker.';
}
byId('applyPaste').onclick = () => {
  const rows = new Map(activeRows().map(w=>[w.term.toLowerCase(),w]));
  const lines = byId('pasteWeights').value.trim().split(/\n/);
  for (const [i,line] of lines.entries()) {
    if (!line.trim() && lines.length>1) continue;
    const parts = line.trim().match(/^(.{1,100}?)[\s,:;=]+([+-]?(?:\d+\.?\d*|\.\d+))$/);
    if (!parts || Math.abs(Number(parts[2]))>1) {
      byId('wordStatus').textContent = 'Check line '+(i+1)+'. Enter a term and weight between -1 and 1.';
      return;
    }
    const term=parts[1].trim(), key=term.toLowerCase();
    rows.set(key,{...rows.get(key),term,weight:Number(parts[2]),enabled:true});
  }
  saveWeights([...rows.values()]);
  byId('findWord').value='';
  renderWeights();
};
function renderWeights() {
  const rows = byId('wordRows');
  const filter = byId('findWord').value.trim().toLowerCase();
  rows.replaceChildren();
  const words = activeRows();
  words.forEach((word, index) => {
    if (!word.term.toLowerCase().includes(filter)) return;
    const row = rows.insertRow();
    row.insertCell().textContent = word.term;
    const weight = document.createElement('input');
    weight.type = 'number';
    weight.min = -1;
    weight.max = 1;
    weight.step = 'any';
    weight.value = word.weight;
    weight.setAttribute('aria-label', word.term + ' weight');
    const enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.checked = word.enabled;
    enabled.setAttribute('aria-label', 'Enable ' + word.term);
    function update() {
      const current = activeRows();
      if (!weight.value || !weight.validity.valid) weight.value = current[index].weight;
      saveWeights(current.map((entry, i) => i === index ?
        { ...entry, weight: weight.valueAsNumber, enabled: enabled.checked } : entry));
    }
    weight.onchange = update;
    enabled.onchange = update;
    row.insertCell().append(weight);
    const controls = row.insertCell();
    controls.append(enabled);
    if (!word.builtin) {
      const remove = element('button', 'Remove', 'quiet');
      remove.onclick = () => {
        saveWeights((activeRows()).filter((_, i) => i !== index));
        renderWeights();
      };
      controls.append(remove);
    }
  });
}
byId('findWord').oninput = renderWeights;
byId('addWord').onsubmit = event => {
  event.preventDefault();
  const term = byId('term').value.trim();
  const words = activeRows();
  if (!term || words.some(word => word.term.toLowerCase() === term.toLowerCase())) {
    byId('wordStatus').textContent = 'Enter a unique signal or metric.';
    return;
  }
  saveWeights([{ term, weight: byId('weight').valueAsNumber, enabled: true }, ...words]);
  byId('addWord').reset();
  byId('findWord').value = '';
  renderWeights();
};

// Re-evaluate previously saved headlines once, without inventing a new sweep.
const newsTool = tools.find(tool => tool.id === 'news-live');
if (newsTool && companies.some(item => item.liveResults?.some(s => !s.toolId && s.tool === newsTool.name))) {
  persist(companies.map(item => {
    if (!item.liveResults?.some(s => !s.toolId && s.tool === newsTool.name)) return item;
    const liveResults = item.liveResults.flatMap(signal => {
      if (signal.toolId || signal.tool !== newsTool.name) return [signal];
      const text=signal.title+'. '+(signal.body_text||articleExcerpt(signal.title,signal.snippet));
      const hits = headlineHits(text, newsTool.words);
      const metrics = matchMetrics({text}, newsTool.metrics);
      const qualitative = mean(hits.map(h => h.weight));
      const quantitative = mean(metrics.map(m => m.value));
      const direction = blend(qualitative, quantitative);
      const term = [...hits,...metrics].map(h => h.term+' ('+(h.weight ?? h.value)+')').join(', ');
      return direction == null ? [] : [{...signal,toolId:newsTool.id,term,qualitative,quantitative,direction}];
    });
    const scores=lambdas.map((_,i)=>buildTree({...item,liveResults},false,i)[0].score);
    return {...item,liveResults,scores,score:scores[0],previousScores:null};
  }));
}
renderTools();
window.addEventListener('hashchange', showPage);
const reviewUI=setupReview();
showPage();

function reviewDigest(signals) {
  const clean=(s,n)=>String(s||'').replace(/[|\s]+/g,' ').trim().slice(0,n);
  const previous=[];
  return signals.map((s,i)=>{
    const title=clean(articleText(s.title||s.term),250);
    const full=s.content_source==='full_text' && s.body_text;
    let snippet=clean(articleExcerpt(s.title,full||s.snippet||s.summary,s.branch?.find(b=>b.type==='Publisher')?.name),420);
    const tokens=new Set(normalizeText(snippet).trim().split(/\s+/).filter(Boolean));
    const match=previous.findIndex(set=>{
      if (!tokens.size || Math.min(tokens.size,set.size)<.8*Math.max(tokens.size,set.size)) return false;
      let common=0;
      for (const word of tokens) if (set.has(word)) common++;
      return common>=.8*(set.size+tokens.size-common);
    });
    previous.push(tokens);
    if (match>=0) snippet='See ['+(match+1)+']';
    else if (snippet===title) snippet='';
    const age=s.date_unknown || !Number.isFinite(Date.parse(s.date))?'unknown':ageInDays(s).toFixed(2)+'d';
    return ['['+(i+1)+']',reportDomain(s)||sourceUrl(s.link)?.hostname||'unknown',age,title,snippet||'-',full?'[full_text]':'[headline_only]','rule_signal='+Math.round(50+50*s.direction)].join(' | ');
  }).join('\n');
}

function setupReview() {
  const on=byId('aiOn'), provider=byId('aiProvider'), key=byId('aiKey'), hint=byId('aiHint');
  const box=byId('aiComparison'), download=byId('aiDigest'), settings=byId('aiSettings');
  const reviews=new Map();
  let view, generation=0;
  const storageKey=()=> 'stock-rater.ai.'+provider.value;
  function saved() {
    try { return localStorage.getItem(storageKey()); } catch { return null; }
  }
  function consent() { return on.checked && saved() ? generation : null; }
  function refresh() {
    generation++;
    key.value='';
    key.placeholder=saved()?'Key saved in this browser':'Paste API key';
    byId('aiClear').disabled=!saved();
    byId('aiState').textContent=!on.checked?'Off':saved()?'On':'Waiting for key';
    hint.textContent=consent()===null?'Rule scoring only.':'Ready for the next sweep.';
    paint();
  }
  on.onchange=provider.onchange=refresh;
  byId('aiSave').onclick=()=>{
    if (!key.value.trim()) { hint.textContent='Paste a key first.'; return; }
    try { localStorage.setItem(storageKey(),key.value.trim()); refresh(); }
    catch { hint.textContent='Browser storage unavailable. Key was not saved.'; }
  };
  byId('aiClear').onclick=()=>{
    try { localStorage.removeItem(storageKey()); on.checked=false; refresh(); }
    catch { hint.textContent='Could not clear browser storage.'; }
  };
  download.onclick=()=>{
    if (!view?.signals.length) return;
    const a=document.createElement('a');
    a.download='digest.txt';
    a.href=URL.createObjectURL(new Blob([view.digest || reviewDigest(view.signals)],{type:'text/plain;charset=utf-8'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  function display(item,root) {
    view={id:item.id,stamp:item.lastSweepAt,index:scoreIndex(),score:root.score,signals:root.signals};
    download.disabled=!view.signals.length;
    paint();
  }
  function paint() {
    box.hidden=true;
    box.replaceChildren();
    if (!view) return;
    const r=reviews.get(view.id);
    if (!r || r.stamp!==view.stamp || r.index!==view.index || r.score!==view.score || r.generation!==consent()) return;
    box.hidden=false;
    view.digest=r.digest;
    if (!r.data) { box.textContent=r.status; return; }
    const {ai_score,delta_note,key_driver,noise_flags}=r.data;
    const delta=ai_score-r.score;
    box.append(element('strong','Rule Score: '+r.score+' / 100'),element('strong','AI Score: '+ai_score+' / 100',ratingFor(ai_score)),
      element('span',(delta>0?'+':'')+delta+' vs rule','freshness'),element('p',delta_note),
      element('p','Key Driver: '+key_driver),element('b','Noise Flags: '+(noise_flags.length||'None')));
    for (const i of noise_flags) {
      const s=r.signals[i-1];
      box.append(evidenceLink({...s,title:'['+i+'] '+(s.title||s.term)}));
    }
  }
  async function submit(item,token) {
    if (token===null || token!==consent()) return;
    const r={generation:token,stamp:item.lastSweepAt,index:scoreIndex(),status:'Reviewing sweep signals...'};
    reviews.set(item.id,r);
    try {
      const root=buildTree(item,false,r.index)[0];
      if (!root.signals.length || !Number.isInteger(root.score)) return;
      r.score=root.score;
      r.signals=root.signals;
      r.digest=reviewDigest(r.signals);
      paint();
      const response=await fetch(API_BASE+'/ai-review',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(55000),headers:{'Content-Type':'application/json'},
        body:JSON.stringify({provider:provider.value,key:saved(),company:item.name,score:r.score,digest:r.digest})});
      if (!response.ok) {
        r.status=({401:'Check your API key.',403:'Provider access denied.',429:'Provider rate or quota limit reached.',413:'Digest too large.'})[response.status] || 'AI review unavailable. Check your provider and key.';
      } else r.data=await response.json();
    } catch { r.status='AI review unavailable. Rule score unchanged.'; }
    paint();
  }
  on.checked=false;
  refresh();
  return {display,consent,submit};
}
