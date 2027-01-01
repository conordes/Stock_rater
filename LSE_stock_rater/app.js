const API_BASE = window.location.hostname.includes('onrender.com') || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? ''
  : 'https://stock-rater-rtoj.onrender.com';

// Give requests made during a cold start extra time without blocking rendering.
let warmingUp = true;
fetch(API_BASE + '/health').catch(() => {}).finally(() => { warmingUp = false; });
function requestTimeout(ms) {
  return AbortSignal.timeout(ms + (warmingUp ? 55000 : 0));
}

const key = 'stock-rater.companies.v1';
const byId = id => document.getElementById(id);
const form = byId('company');
const nameField = byId('name');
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
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Invalid protocol');
      value = url.href;
    } catch {
      status.textContent = 'Enter a valid URL starting with https:// or http://.';
      field.focus();
      return false;
    }
  }
  if (!values.some(existing => isLink ? existing === value : existing.toLowerCase() === value.toLowerCase())) {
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
  const matches = companies.filter(company => company.name.toLowerCase().includes(query));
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
    avatar.textContent = company.name.slice(0, 2).toUpperCase();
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
  if (!addLink() || !addTag()) return;
  const id = editingId ?? crypto.randomUUID();
  const saved = companies.find(item=>item.id===id);
  const company = {
    ...saved,
    ...(saved && saved.name.toLowerCase() !== name.toLowerCase() ? {price:null, quoted:false} : {}),
    ticker: (saved?.name.toLowerCase() === name.toLowerCase() && saved.ticker) || samples.find(c=>c.name.toLowerCase()===name.toLowerCase())?.ticker || '',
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
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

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
    const ticker = item.ticker || item.name.slice(0, 2).toUpperCase();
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
let sweepController;
const stopSweep=byId('stopSweep');
stopSweep.onclick=()=>sweepController?.abort();

function sourceCount(item) {
  return item.links.length + tools.filter(tool => equipped(item).includes(tool.id)).reduce((n, tool) => n + tool.urls.length, 0);
}

function quoteLabel(item) {
  return item.quoted === true && Number.isFinite(item.price) && item.price > 0
    ? money.format(item.price) + ' · Market' : 'NA';
}

// Keep a bounded, company-specific index. Only public news terms go to search.
const fillerTerms = new Set(('to of if so no we up on in an at it by as is he me my now than then that these those their there some when where who which whose whom why how what just way ways still only even really very too much many most best better biggest worst top long every all any few big good bad great next last another other final full high low old ever never again for and off out over into under about after before but had have has been being was were does did do will would should can could might must may you your his her our they them its itself are here this with without while since until back near across between during against through despite amid ahead makes make made making getting get gets got take takes need needs want wants see sees shows show know worth find coming comes come gives give buy sell hold keep date time watch look looks like reports report reveals says said according plans set ready expected expectations starts latest month day days week year years today tomorrow yesterday going money million billion trillion stock stocks share shares price market markets company new news investor investors analyst analysts business wall street finance update live review fine record filing press release support skip main content footer site map contact store home faq terms privacy learn more read linked exit data page access view').split(' '));
function usableTerm(term) {
  return !fillerTerms.has(term.toLowerCase()) && !/^\d+$/.test(term);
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
    if (!active.has(e.toolId) || !e.link || !e.title || records.has(e.link)) continue;
    const seed = e.seed || e.branch?.[0]?.url;
    if (e.toolId==='company-links' && !item.links.includes(seed)) continue;
    const publisher = e.publisher || (e.branch?.[1]?.type==='Publisher' ? e.branch[1].name : '');
    const site = publisher || new URL(e.link).hostname.replace(/^www\./,'');
    const text = e.title+' '+(e.text||'').slice(0,5000);
    const terms = [...(e.terms || discoverTerms(item,text))];
    const body = normalizeText(text);
    for (const t of selected) {
      for (const w of t.words || []) {
        if (terms.length>=24) break;
        if (w.enabled && w.term.length>=5 && body.includes(normalizeText(w.term)) &&
          !terms.some(v=>v.toLowerCase()===w.term.toLowerCase())) terms.push(w.term);
      }
    }
    bodies.set(e.link,body);
    records.set(e.link,{title:e.title,link:e.link,site:e.site||site,terms,date:e.date,toolId:e.toolId,
      seed,publicNews:Boolean(e.publicNews || e.branch?.[1]?.type==='Publisher')});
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

function buildTree(item, includeRelations=true) {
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
  for (const signal of item.liveResults ?? []) {
    if (signal.info || !Number.isFinite(signal.direction)) continue;
    let parent = root;
    let path = 'root';
    for (const part of signal.branch.slice(0, item.depth ?? 2)) {
      const feedName = parent===root && part.type==='Source' && !part.url ? signal.tool : '';
      parent = child(parent, feedName || part.name, part.type, part.url);
      path += '/' + (parent.url || parent.name);
    }
    events.push({ ...signal, path, depth: parent.level });
  }
  scoreTree(root, events, scoreIndex());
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

function renderSources(item) {
  const signals = (item.liveResults || []).filter(s => !s.info && Number.isFinite(s.direction));
  byId('evidence').hidden = !signals.length;
  byId('evidenceSummary').textContent = 'Evidence · ' + signals.length + ' scored signals';
  byId('signalList').replaceChildren(...signals.sort((a,b) => ageInDays(a)-ageInDays(b)).map(s => {
    const row = element('li','');
    row.append(evidenceLink(s), freshnessBadge(s));
    return row;
  }));
  const list=byId('sources');
  list.replaceChildren();
  const feeds=[...tools.filter(t=>equipped(item).includes(t.id)),{id:'company-links',name:'Custom links',urls:item.links}];
  for (const feed of feeds) for (const url of feed.urls) {
    const result=item.sourceChecks?.results?.find(r=>r.id===feed.id);
    const check=result?.checks?.find(c=>c.url===url);
    const row=element('li','');
    const label=feed.name+' · '+new URL(url).hostname;
    const source=evidenceLink({title:label,link:check?.link||url});
    source.title=url;
    row.append(source,element('span',check?.status || 'Run Sweep to check'));
    list.append(row);
  }
  byId('sourceSummary').textContent='Sweep sources ('+list.childElementCount+') · '+feeds.filter(t=>t.urls.length && !t.id.startsWith('company-links')).length+' sweepers · '+item.links.length+(item.links.length===1?' custom link':' custom links');
}

function factorsFor(signal) {
  if (signal.factors) return signal.factors;
  // Older snapshots store formatted matches only.
  return Array.from((signal.term||'').matchAll(/(?:^|, )(.+?) \(([+-]?[\d.]+)\)(?=, |$)/g),m=>({
    label:m[1],value:Number(m[2]),type:m[1].includes('×') || /[↑↓]/.test(m[1]) || signal.qualitative==null ? 'Metric' : 'Word'
  }));
}
function factors(hits,metrics) {
  return [...hits.map(w=>({type:'Word',label:w.term,value:w.weight})),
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

function renderDetail(item) {
  scoreTime = Date.now();
  treePeriod.selectedIndex = period.selectedIndex;
  inspector.hidden = true;
  const nodes = buildTree(item);
  const depthValue = item.depth ?? 2;
  byId('scoreMode').textContent = item.liveResults?.length ?
    (item.cached ? 'Cached evidence · ' : 'Last sweep · ') + item.liveResults.filter(s=>!s.info).length + ' scored signals · ' + new Set(item.liveResults.filter(e=>!e.info).map(e=>e.link)).size + ' source links' :
    'Run Sweep to find scored matches';
  const shared = nodes.filter(n=>n.type==='Shared term');
  const deepest = nodes.filter(n=>!n.factor).reduce((m,n)=>Math.max(m,n.level),0);
  const searched = (item.discovery?.latest ?? []).filter(usableTerm);
  byId('scoreMode').textContent += ' · '+shared.length+' shared terms · '+deepest+' levels';
  if (searched.length) byId('scoreMode').textContent += ' · Searched '+searched.slice(0,4).join(', ')+(searched.length>4?' +'+(searched.length-4)+' more':'');
  if (depthValue<4) byId('scoreMode').textContent += ' · Set depth to 4+ to trace terms across sites';

  const change = currentChange(item);
  const direction = change > 0 ? 'Up' : change < 0 ? 'Down' : 'Flat';
  byId('detailName').textContent = item.name;
  byId('monogram').textContent = item.ticker || item.name.slice(0, 2).toUpperCase();
  byId('quote').textContent = quoteLabel(item);
  byId('stats').textContent = sourceCount(item) + ' configured feeds · ' + (nodes.length - 1) + ' connected entities · Depth ' + depthValue;
  byId('score').replaceChildren(element('strong', nodes[0].score ?? '—', ratingFor(nodes[0].score)), element('span', ' / 100 '),
    element('span', changeLabel(change), direction));
  const empty=!Number.isFinite(nodes[0].score);
  byId('emptyTree').hidden=!empty;
  tree.hidden=empty;
  canvas.querySelector('.zoom-tools').hidden=empty;
  if (!empty) drawTree(nodes[0],item);
  else { cancelAnimationFrame(animation); scene=null; scenes=null; }
  inspector.hidden = true;
  renderSources(item);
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
  const quote = await fetchQuote({ticker}, signal);
  if (signal.aborted || activeSweep === item.id || !companies.includes(item)) return;
  const updated = {...item, ...quote};
  persist(companies.map(entry => entry === item ? updated : entry));
  if (location.hash === '#company/' + encodeURIComponent(item.id)) {
    byId('quote').textContent = quoteLabel(updated);
  } else if (location.hash === '#table') renderTable();
}

async function fetchQuote(item, signal) {
  if (item.ticker) {
    try {
      const response = await fetch(API_BASE + '/quote?ticker=' + encodeURIComponent(item.ticker), {
        signal: AbortSignal.any([requestTimeout(4000), signal]), cache: 'no-store'
      });
      if (response.ok) {
        const { price } = await response.json();
        if (Number.isFinite(price) && price > 0) return { price, quoted: true };
      }
    } catch { /* No verified quote available. */ }
  }
  return { price: null, quoted: false };
}

async function sweep(item) {
  if (activeSweep) return;
  quoteRequest?.abort();
  activeSweep = item.id;
  sweepController = new AbortController();
  const signal = sweepController.signal;
  stopSweep.hidden=false;
  sweepDepth.disabled = true;
  run.disabled = true;
  inspector.hidden = true;
  byId('progress').hidden = false;
  stage.textContent='Looking up the company…';
  const ticker = await resolveTicker(item, signal);
  const target = {...item,ticker};
  const quote = fetchQuote(target, signal);
  let progressText = '';
  const checks = checkSources(target, update => {
    progressText=update.stage;
    stage.textContent=progressText;
  },signal).catch(()=>null);
  byId('detailKit').querySelectorAll('select, button').forEach(control => control.disabled = true);
  bar.value=0;
  bar.removeAttribute('value');
  stage.textContent=progressText || 'Checking sources…';
  const [result, sourceChecks] = await Promise.all([quote, checks]);
  bar.value=signal.aborted || !sourceChecks ? 0 : 100;
  stopSweep.hidden=true;
  const discovery = sourceChecks?.discovery;
  if(sourceChecks) delete sourceChecks.discovery;
  const current = companies.find(entry => entry.id === item.id);
  let message = 'Company changed. Run the sweep again.';
  if(signal.aborted || !sourceChecks) message = signal.aborted ? 'Sweep stopped. Previous results kept.' : 'Sweep failed. Previous results kept.';
  else if (current === item) {
    const seen=new Set();
    const events = sourceChecks.results.flatMap(result => result.events).filter(e=>{
      const key=JSON.stringify([e.link,e.title,e.term,e.toolId]);
      if(seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const failures = sourceChecks.results.reduce((sum, result) => sum + result.failures, 0);
    const pagesFailed = sourceChecks.results.reduce((sum,r)=>sum+(r.pageFailures || 0),0);
    for (const result of sourceChecks.results) {
      result.signalCount = result.events.filter(e=>!e.info).length;
      result.nodeCount = new Set(result.events.map(event => event.path)).size;
      delete result.events;
    }
    const offline = sourceChecks.results.length && sourceChecks.results.every(result => result.unavailable);
    const cached = Boolean(offline && item.liveResults?.length);
    const liveResults = cached ? item.liveResults : events.filter(e=>!e.info).map(({text,...signal})=>signal);
    scoreTime = Date.now();
    const root = buildTree({ ...item, liveResults },false)[0];
    const signals = root.signals;
    const scores = lambdas.map((_, index) => scoreTree(root, signals, index).score);
    const previous = item.scoreVersion===2 && item.liveResults?.some(e=>!e.info) && liveResults.some(e=>!e.info) ? item.scores : null;
    const updated = {
      ...item, ticker, scoreVersion:2, ...result, sourceChecks, discovery: cached ? item.discovery : discovery, demo: false, annual: false, liveResults, events: [],
      scores, score: scores[0], lastSweepAt: Date.now(), evidenceAt: cached ? item.evidenceAt : Date.now(),
      previousSweepAt: item.lastSweepAt ?? null, previousScores: previous ?? null, cached
    };
    message = persist(companies.map(entry => entry === item ? updated : entry))
      ? 'Complete · '+sourceChecks.pages+' pages read · '+sourceChecks.searches+' follow-up searches · ' + (result.quoted ? 'Market quote' : 'Quote unavailable') +
        (cached ? ' · Retained prior evidence' : ' · ' + events.filter(e=>!e.info).length + ' scored signals · ' + events.filter(e=>e.info).length + ' unscored pages') +
        (failures>pagesFailed ? ' · Unavailable feeds: ' + (failures-pagesFailed) : '') + (pagesFailed ? ' · Failed page requests: '+pagesFailed : '') + (!sourceChecks.results.length ? ' · No sweepers equipped' : '')
      : 'Could not save the sweep. Check browser storage.';
  }
  if (message.startsWith('Complete')) {
    if (!recordRuns(sourceChecks.results, item.depth ?? 2)) message += ' · Could not save run statistics';
    renderTable();
  }
  activeSweep = null;
  sweepDepth.disabled = false;
  const openItem = companies.find(entry => location.hash === '#company/' + encodeURIComponent(entry.id));
  if (openItem) renderDetailKit(openItem);
  run.disabled = false;
  if (location.hash === '#company/' + encodeURIComponent(item.id) && current) {
    renderDetail(companies.find(entry => entry.id === item.id));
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
tree.replaceChildren(wires);

function layoutTree(root, grouped) {
  const width = grouped ? 232 : 180;
  const height = 44;
  const spacing = 88;
  const stride = width + (grouped ? 110 : 100);
  const columns = [];
  let row = 0;
  function place(node, parent) {
    const box = { node, parent, x: node.level * stride, y: 0 };
    box.branch = node.level === 1 ? box : parent?.branch;
    const children = grouped && parent ? [] : node.children.map(child => place(child, box));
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
  place(root, null);
  return { grouped, columns, stride, width, height,
    totalWidth: (columns.length - 1) * stride + width,
    totalHeight: row * spacing - (grouped ? 22 : 12) };
}

function drawTree(root, item) {
  cancelAnimationFrame(animation);
  scenes = {
    item,
    overview: layoutTree(root, true),
    detail: layoutTree(root, false)
  };
  fitTree();
}

function makeCard(box) {
  const node = box.node;
  const group = scene.grouped && box.parent && node.size > 1;
  const label = group ? node.name + ' Cluster (' + node.size + ' nodes)' : node.name;
  const score = (group ? 'Avg Score: ' : 'Score: ') + node.score;
  const button = element('button', '', 'node ' + node.rating);
  button.classList.toggle('grouped', Boolean(group));
  button.style.left = box.x + 'px';
  button.style.top = (box.y - scene.height / 2) + 'px';
  button.dataset.level = node.level;
  button.title = node.url || label;
  if ((node.url || node.factor) && !group) button.append(element('small', node.type || 'Link'));
  button.append(element('span', label, 'node-label'), element('span', score, 'node-score'));
  button.setAttribute('aria-label', [label, node.type, node.rating, score].join(', '));
  if (group) {
    button.onclick = () => expandCluster(box);
  } else {
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => inspectNode(node, button, scenes.item);
  }
  return button;
}

function renderViewport() {
  pendingFrame = 0;
  if (!scene || !canvas.clientWidth) return;
  const size = cardScale(scale);
  const ratio = spacingScale(scale);
  const left = -offsetX / scale - 300;
  const right = left + canvas.clientWidth / scale + 600;
  const top = -offsetY / scale - 160;
  const bottom = top + canvas.clientHeight / scale + 320;
  const keep = new Set();
  const paths = [];
  const first = Math.max(0, Math.floor(left / scene.stride));
  const last = Math.min(scene.columns.length - 1, Math.ceil(right / scene.stride));
  for (let i = first; i <= last; i++) {
    for (const box of scene.columns[i]) {
      const { x, y, parent } = box;
      if (parent && Math.max(parent.y,y) >= top && Math.min(parent.y,y) <= bottom) {
        const start = parent.x * ratio + scene.width;
        const mid = (start + x * ratio) / 2;
        paths.push(['M', start, parent.y * ratio, 'C', mid, parent.y * ratio, mid, y * ratio, x * ratio, y * ratio].join(' '));
      }
      if (y < top || y > bottom) continue;
      keep.add(box);
      if (!visibleCards.has(box)) {
        const card = makeCard(box);
        tree.append(card);
        visibleCards.set(box, card);
      }
      const card = visibleCards.get(box);
      card.style.left = x * ratio + "px";
      card.style.top = y * ratio - scene.height / 2 + "px";
    }
  }
  for (const [box, card] of visibleCards) {
    if (keep.has(box)) continue;
    card.remove();
    visibleCards.delete(box);
  }
  if (!wires.firstChild) wires.append(document.createElementNS(svgNS, 'path'));
  wires.firstChild.setAttribute('d', paths.join(' '));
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
  cancelAnimationFrame(animation);
  const next = Math.min(10, Math.max(minimumZoom(scene), scale * factor));
  const ratio = next / scale;
  offsetX = x - (x - offsetX) * ratio;
  offsetY = y - (y - offsetY) * ratio;
  scale = next;
  paint();
}

function expandCluster(box) {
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

byId('fit').onclick = () => fitTree(scene);
byId('collapse').onclick = () => fitTree();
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
    { id: 'gdelt', name: 'GDELT Global Events', url: 'https://api.gdeltproject.org/api/v2/doc/doc?query=trade&mode=artlist&format=json', category: 0, note: 'Global trade news', sites: 1, delay: 5 },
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
  localStorage.setItem(toolKey, JSON.stringify(tools));
  if (installLive && persist(companies.map(company => ({
    ...company, equipped: [...new Set([...(company.equipped ?? []), ...defaultFeeds(company)])]
  })))) localStorage.setItem(toolKey + '.live-v1', '1');
} catch {
  toolStatus.textContent = 'Could not load saved sweepers.';
}
function defaultFeeds() {
  return tools.filter(tool => ['sec-live','news-live'].includes(tool.id)).map(tool => tool.id);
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
const isNews=url=>url.replace(/\/$/,'')===newsFeed;
const isFeed=url=>isSec(url)||isNews(url);

async function readCustomSites(item, tasks, onEvent, selected, signal) {
  const map = new Map();
  if (!tasks.length) return map;

  const ensure = toolId => {
    if (!map.has(toolId)) map.set(toolId, { events: [], matches: [], failures: 0, seconds: 0 });
    return map.get(toolId);
  };

  try {
    const response = await fetch(API_BASE + '/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal, body: JSON.stringify({ depth: item.depth ?? 2, tasks, visited:item.discovery?.visited || [] })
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

        if (msg.type === 'page') {
          if (!/^https?:\/\//i.test(msg.url)) continue;
          const entry = ensure(msg.toolId);
          entry.seconds += msg.seconds || 0;
          const host = new URL(msg.url).hostname.replace(/^www\./, '');
          const tool = selected.find(t=>t.batchId===msg.toolId);
          const custom = tool.custom ? tool.seedUrl : null;
          if (custom && !entry.matches.includes(custom)) entry.matches.push(custom);
          const body = [msg.title,msg.text || msg.summary].filter(Boolean).join('. ');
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
            text: msg.text || msg.summary || '',
            tool:tool.name,toolId:tool.id,factors:factors(hits,metrics),term:term || 'No weighted matches',
            direction,qualitative,quantitative,intensity:.5,credibility:tool.credibility,
            info: direction == null
          });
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
  return {pages:links || urls.some(u=>!isFeed(u)) ? 4*extra : 0, news:urls.some(isNews) ? extra : 0};
}
async function checkSources(item, onProgress, signal) {
  signal?.throwIfAborted();
  let pages=0, visited=item.discovery?.visited || [];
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
  let specialDone = 0;
  let specialTotal = 0;
  const tasks = [];
  for (const tool of selected) {
    const urls = [];
    for (const url of tool.urls) {
      if (isFeed(url)) specialTotal++;
      else if (tool.custom && selected.some(t=>!t.custom && t.urls.includes(url))) continue;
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
    if (message.type === 'done') {
      pages=message.pages;
      const recent=new Set(message.visited||[]);
      visited=[...visited.filter(key=>!recent.has(key)),...recent].slice(-4000);
    } else if (message.type === 'progress') {
      crawlDone = message.done ?? crawlDone;
      crawlTotal = Math.max(message.total || 0, crawlTotal);
      stage = message.stage || stage;
      report();
    } else if (message.type === 'error' && message.message) {
      stage = message.message;
      report();
    }
      }, owners, signal);
      for (const [key,entry] of part) {
        const owner = owners[Number(key)];
        const id = owner.id;
        const count=entry.events.filter(e=>!e.info).length;
        entry.checks=[{url:owner.seedUrl,status:count ? count+' scored' : entry.events.length ? 'No weighted matches' : 'Unavailable'}];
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
    const result=await runTool({...tool,urls},item,'',signal);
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
    result.unavailable = tool.urls.length > 0 && result.events.length === 0 && result.failures > 0;
  }
  if (crawlTotal) {
    crawlDone = crawlTotal;
    report();
  }
  const news = selected.find(t=>t.urls.some(isNews));
  const headlines = results.flatMap(r=>r.headlines || []);
  const prior = item.discovery?.searched || [];
  const initial = discoveryIndex(item,results.flatMap(r=>r.events),headlines,selected);
  const counts = new Map();
  for (const doc of initial.filter(d=>d.publicNews)) {
    for (const term of doc.terms.filter(usableTerm)) {
      const key = term.toLowerCase();
      counts.set(key,(counts.get(key)||0)+1);
    }
  }
  const searched = [];
  const attempted = new Set();
  const budget=sweepBudget(item.depth,selected,item.links.length);
  if (news && (item.ticker || item.name) && budget.news) {
    const target = results.find(r=>r.id===news.id);
    const titles = new Set(target.events.map(e=>normalizeText(e.title)));
    const urls = new Set(target.events.map(e=>e.link));
    const previous = new Set(prior);
    while (attempted.size<budget.news) {
      signal?.throwIfAborted();
      const term=[...counts.keys()].filter(t=>!previous.has(t) && !attempted.has(t) && /^[\p{L}\p{N} -]{2,55}$/u.test(t))
        .sort((a,b)=>counts.get(b)-counts.get(a))[0];
      if (!term) break;
      attempted.add(term);
      onProgress?.({stage:'News search '+attempted.size+' of up to '+budget.news+' · '+term});
      const extra = await runTool({...news,urls:[newsFeed]},item,term,signal);
      signal?.throwIfAborted();
      target.seconds+=extra.seconds;
      target.failures+=extra.failures;
      if (extra.unavailable) continue;
      searched.push(term);
      for (const article of extra.headlines) {
        for(const word of discoverTerms(item,article.title).filter(usableTerm)){
          const key=word.toLowerCase();
          counts.set(key,(counts.get(key)||0)+1);
        }
      }
      headlines.unshift(...extra.headlines.slice(0,15));
      for (const e of extra.events) {
        const key = normalizeText(e.title);
        if (titles.has(key) || urls.has(e.link)) continue;
        urls.add(e.link);
        titles.add(key);
        target.events.push({...e,followup:term});
      }
    }
  }
  if (news && budget.news) {
    const target=results.find(r=>r.id===news.id);
    const titles=new Set(target.events.map(e=>normalizeText(e.title)));
    for (const priorEvent of item.liveResults || []) {
      if (!priorEvent.followup || priorEvent.toolId!==news.id || titles.has(normalizeText(priorEvent.title))) continue;
      const age=ageInDays(priorEvent, Date.now());
      if (!priorEvent.date || age>60) continue;
      const hits=headlineHits(priorEvent.title,news.words);
      const metrics=matchMetrics({text:priorEvent.title},news.metrics);
      const qualitative=mean(hits.map(h=>h.weight)),quantitative=mean(metrics.map(m=>m.value));
      const direction=blend(qualitative,quantitative);
      if(direction==null) continue;
      const term=[...hits,...metrics].map(h=>h.term+' ('+(h.weight??h.value)+')').join(', ');
      target.events.push({...priorEvent,factors:factors(hits,metrics),term,age,direction,qualitative,quantitative,credibility:news.credibility});
    }
    target.events=target.events.filter(e=>!e.followup).concat(target.events.filter(e=>e.followup).slice(0,40));
  }
  for (const r of results) {
    delete r.headlines;
    for(const c of r.checks) if(isNews(c.url)) {
      const count=r.events.filter(e=>e.branch[1]?.type==='Publisher').length;
      if(count) c.status=count+' scored';
    }
  }
  const customResult=results.find(r=>r.id==='company-links');
  if(customResult) for(const url of item.links) {
    if(customResult.checks.some(c=>c.url===url)) continue;
    const other=results.find(r=>r.checks.some(c=>c.url===url));
    customResult.checks.push({url,status:other?'Also in '+other.name:'Unavailable'});
  }
  const discovery = {records:discoveryIndex(item,results.flatMap(r=>r.events),headlines,selected),
    visited,searched:[...prior,...searched].slice(-2000),latest:searched};
  return { links: [...item.links], simulated: [], results, discovery, pages, searches:attempted.size };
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
  if (!item.previousScores || !item.scores || !item.liveResults?.some(signal => !signal.info)) return null;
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
      const weight = signal.intensity * signal.credibility * depthWeight * timeWeight;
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
  const mass=s=>s.intensity*s.credibility*freshness(s,scoreIndex(),youngest)/(1+.5*s.depth);
  const ranked=[...node.signals].sort((a,b)=>Math.abs(b.direction*mass(b))-Math.abs(a.direction*mass(a)));
  const largest=ranked.find(s=>node.score===50 || Math.sign(s.direction)===Math.sign(node.score-50)) || ranked[0];
  const parts=node.factor?[node.factor]:factorsFor(largest);
  const names=parts.slice().sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)).slice(0,3).map(f=>{
    const label=f.label.split(' · ')[0];
    const pair=label.match(/^(.+?) ([+-]?[\d,.]+) → ([+-]?[\d,.]+)$/);
    if (!pair) return f.label+' ('+signed(f.value)+')';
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
  info.append(evidenceLink(largest),freshnessBadge(largest));
  const details=element('details','');
  details.append(element('summary','Score calculation & sources'));
  for (const s of ranked) {
    details.append(evidenceLink(s),freshnessBadge(s),element('p',s.tool+' · '+s.term+' · Direction '+signed(s.direction)+' · Intensity '+s.intensity+' · Credibility '+s.credibility+' · Depth '+s.depth));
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
  if (actual!=null && base!=null) return {actual,base};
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

function matchMetrics(record,metrics) {
  const results=[];
  const text=record.text.toLowerCase().replace(/(\d),(?=\d{3})/g,'$1').replace(/(\d)%\s+(?=[a-z]+ growth)/g,'$1 percent ')
    .replace(/[_/:"%$€£]+/g,' ').replace(/\s+/g,' ');
  for(const metric of metrics){
    if (!metric.enabled) continue;
    const name=metricName(metric.term);
    if (!name) continue;
    const names=[name,...({'inflation cpi':['inflation','cpi'],'pmi index':['pmi'],'debt ebitda':['debt to ebitda']}[name] || [])];
    const reading=structuredReading(record.data,names) ?? structuredReading(record.data?.metrics,names) ?? textReading(text,names);
    if (!reading) continue;
    const {actual,base}=reading;
    const points=base == null ? actual-(name==='pmi index'?50:0) :
      name==='operating margin change'||base===0 ? actual-base : 100*(actual-base)/Math.abs(base);

    const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:3});
    const label=(base==null?'':fmt(base)+' → ')+fmt(actual);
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
  const terms = words.filter(w => w.enabled).map(w => ({
    ...w, tokens: normalizeText(w.term).trim().split(' ')
  })).sort((a,b) => b.tokens.length - a.tokens.length);
  const hits = [];
  for (const clause of title.toLowerCase().replace(/[’']/g, '').split(/[,;:!?—.]|\b(?:but|while|although|as|yet)\b/)) {
    const tokens = normalizeText(clause).trim().split(' ');
    for (let i = 0; i < tokens.length; i++) {
      const match = terms.find(w => w.tokens.every((t,j) => tokens[i+j] === t));
      if (!match) continue;
      const before = tokens.slice(Math.max(0,i-5),i).join(' ');
      if (match.term.toLowerCase()==='fine' && /\b(?:doing|just|perfectly|works|working|looks|feeling) $/.test(before+' ')) continue;
      const after = tokens.slice(i+1,i+4).join(' ');
      // "Record" describes magnitude. A loss or slump supplies its own polarity.
      if (match.tokens.join(' ') === 'record' && !/^(?:sales|revenue|profit|profits|earnings|demand|orders)\b/.test(after)) continue;
      const negated = /\b(?:wont|cannot|cant|isnt|doesnt|didnt|hasnt|never|without|no|not|fails? to|failed to)(?: \w+){0,4}$/.test(before)
        && !/\bnot (?:only|just)\b/.test(before);
      const reversed = match.weight > 0 && (/\b(?:ends?|ending|ended|terminates?|loses?|delays?|scraps?|cancels?|halts?)(?: \w+){0,2}$/.test(before)
        || /^(?:ends|terminated|cancelled|canceled|delayed|halted)\b/.test(after));
      hits.push(negated || reversed
        ? {term:match.term + (negated ? ' · negated' : ' · reversed') + ' from ' + match.weight,weight:-match.weight}
        : {term:match.term,weight:match.weight});
      i += match.tokens.length - 1;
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
    const publisher = get('source');
    let title = get('title') || '';
    if (publisher && title.endsWith(' - ' + publisher)) title = title.slice(0,-publisher.length-3);
    return {text:title, ...signalDate(get('pubDate'),get('published'),get('updated')),
      data:{title,publisher:publisher || get('author'),link:row.querySelector('link')?.getAttribute('href') || get('link')}};
  });
}

async function runTool(tool, item, query='', signal) {
  const headlines=[], checks=[];
  const started = performance.now();
  const events = [], matches = new Set(), seen = new Set();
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
        check.link='https://www.sec.gov/edgar/search/#/q='+encodeURIComponent(item.name);
        failures++;
        continue;
      }
      const params=new URLSearchParams({ticker:item.ticker||'',name:item.name});
      const endpoint = API_BASE + '/feeds/'+(sec?'sec':'news')+'?'+params;
      if(news) check.link=newsFeed+'?q='+encodeURIComponent(item.name);
      const response = await fetch(endpoint+(news && typeof query==='string' && query ? '&term='+encodeURIComponent(query) : ''), {credentials:'omit', referrerPolicy:'no-referrer',signal:AbortSignal.any([requestTimeout(20000),...(signal?[signal]:[])])});
      if (!response.ok) throw Error('Unavailable');
      for (const record of parseSource(await response.text())) {
        Object.assign(record,signalDate(record.date,response.headers?.get('last-modified')));
        const data = record.data ?? {};
        if(sec && data.source) check.link=data.source;
        const title = String(data.title || record.text).slice(0,350);
        const normalized = normalizeText(title);
        if (news && typeof query==='string' && query && !normalized.includes(normalizeText(query))) continue;
        if (news && data.publisher && /^https?:\/\//i.test(data.link)) {
          headlines.push({title,link:data.link,publisher:data.publisher,toolId:tool.id,publicNews:true,date:record.date});
        }
        if (!sec && !news && ![item.ticker,item.name].some(name => name && normalizeText(record.text).includes(normalizeText(name)))) continue;

        const hits = sec ? [] : headlineHits(title.replace(/\b(?:revenue|free cash flow|gdp) growth\b/gi,''), words);
        const metrics = matchMetrics(record, tool.metrics);
        const qualitative = mean(hits.map(hit => hit.weight));
        const quantitative = mean(metrics.map(hit => hit.value));
        const direction = blend(qualitative,quantitative);
        if (direction == null || seen.has(normalized)) continue;
        seen.add(normalized);
        const branch = [
          tool.custom ? {name:new URL(url).hostname,type:'Custom Link',url} : {name:tool.name,type:'Source'},
          {name:String(data.label || data.publisher || metrics[0]?.term || hits[0].term).slice(0,60),type:sec ? 'Metric' : 'Publisher'},
          {name:sec ? data.form + ' · ' + data.date : title,type:sec ? 'Filing' : 'Headline'}];
        const inferred = /\b(severe|major|critical|shutdown|emergency)\b/i.test(title) ? .9 : /\b(minor|limited|rumor)\b/i.test(title) ? .2 : .5;
        const intensity = Number.isFinite(record.intensity) ? Math.max(0, Math.min(1, record.intensity)) : inferred;
        events.push({branch,path:JSON.stringify(branch.slice(0,item.depth ?? 2)),title,link:String(data.link || data.url || url),
          date:record.date,date_unknown:record.date_unknown,
          tool:tool.name,toolId:tool.id,factors:factors(hits,metrics),term:[...hits,...metrics].map(hit=>hit.term+' ('+(hit.weight ?? hit.value)+')').join(', '),
          direction,intensity,qualitative,quantitative,credibility:tool.credibility});
      }
      check.status=events.length>before ? (events.length-before)+' scored' : 'No weighted matches';
    } catch { failures++; }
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
let draftWords = presetWords();
let draftMetrics = presetMetrics();
function renderUrls() {
  const list = byId('sourceList');
  list.replaceChildren();
  draftUrls.forEach((url, index) => {
    const li = element('li', url);
    const remove = element('button', '×', 'remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove ' + url);
    remove.onclick = () => {
      draftUrls.splice(index, 1);
      renderUrls();
    };
    li.append(remove);
    list.append(li);
  });
}
function addSource() {
  const field = byId('endpoint');
  if (!field.value.trim()) return true;
  const address = URL.parse(field.value.trim());
  if (!address || !['http:', 'https:'].includes(address.protocol) || address.username || address.password) {
    toolStatus.textContent = 'Enter a valid public HTTP or HTTPS URL.';
    return false;
  }
  if (!draftUrls.includes(address.href)) draftUrls.push(address.href);
  field.value = '';
  toolStatus.textContent = '';
  renderUrls();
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
      const hits = headlineHits(signal.title, newsTool.words);
      const metrics = matchMetrics({text:signal.title}, newsTool.metrics);
      const qualitative = mean(hits.map(h => h.weight));
      const quantitative = mean(metrics.map(m => m.value));
      const direction = blend(qualitative, quantitative);
      const term = [...hits,...metrics].map(h => h.term+' ('+(h.weight ?? h.value)+')').join(', ');
      return direction == null ? [] : [{...signal,toolId:newsTool.id,term,qualitative,quantitative,direction}];
    });
    const root = buildTree({...item,liveResults},false)[0];
    const signals = root.signals;
    const scores = lambdas.map((_,i) => scoreTree(root,signals,i).score);
    return {...item,liveResults,scores,score:scores[0],previousScores:null};
  }));
}
renderTools();
window.addEventListener('hashchange', showPage);
showPage();
