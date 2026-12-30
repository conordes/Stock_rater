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
  { ...sample, ticker: 'ASML', price: 742.10, countries: ['Netherlands','Taiwan','United States'], score: 84, changes: [4.2,-1.3,6.5,0,12.8] },
  { id: 'apple-sample', name: 'Apple', ticker: 'AAPL', price: 213.49, countries: ['United States','China','India'], tags: ['Technology'], links: ['https://investor.apple.com/'], score: 78, changes: [-3.1,2.6,0,5.4,8.9] },
  { id: 'shell-sample', name: 'Shell', ticker: 'SHEL', price: 68.34, countries: ['United Kingdom','Netherlands'], tags: ['Energy'], links: ['https://www.shell.com/investors.html'], score: 66, changes: [0,-2.4,3.7,-4.2,6.1] },
  { id: 'nike-sample', name: 'Nike', ticker: 'NKE', price: 76.82, countries: ['United States','Vietnam','China'], tags: ['Apparel'], links: ['https://investors.nike.com/'], score: 59, changes: [1.7,0,-4.3,2.2,-7.6] }
];
let companies = [];
let writable = false;
let selectedId = null;
let editingId = null;
let links = [];
let tags = [];
const depth = byId('depth');
const market = byId('market');
const government = byId('government');

function normalizeDepth() {
  const value = Math.max(1, Math.min(100, Math.trunc(Number(depth.value || 2))));
  if (depth.value !== String(value)) depth.value = value;
  byId('warning').hidden = value <= 10;
  return value;
}

depth.addEventListener('input', () => {
  if (depth.value) normalizeDepth();
  else byId('warning').hidden = true;
});
depth.addEventListener('blur', normalizeDepth);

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

  if (isLink) updateMakerTime();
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
  market.checked = company?.market ?? true;
  government.checked = company?.government ?? true;
  depth.value = company?.depth ?? 2;
  normalizeDepth();
  editingId = company?.id ?? null;
  selectedId = editingId;
  nameField.value = company?.name ?? '';
  byId('ticker').value = company?.ticker ?? '';
  supplier.checked = company?.supplier ?? true;
  notes.value = company?.notes ?? '';
  byId('url').value = '';
  byId('tag').value = '';
  draftKit = company ? equipped(company) : defaultFeeds();
  links = [...(company?.links ?? [])];
  renderMakerKit();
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
  const company = {
    ...companies.find(item => item.id === id),
    ticker: byId('ticker').value.trim().toUpperCase(),
    supplier: supplier.checked, equipped: [...draftKit],
    id, name, notes: notes.value, links: [...links], tags: [...tags],
    market: market.checked, government: government.checked, depth: normalizeDepth()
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
const supplier = byId('supplier');
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function setOptions(select, label, values) {
  const previous = select.value;
  const options = [...new Set(values)].sort();
  select.replaceChildren(new Option(label, ''), ...options.map(value => new Option(value, value)));
  if (options.includes(previous)) select.value = previous;
}

function showPage() {
  const workshop = showWorkshop();
  const builderOpen = location.hash === '#builder';
  byId('builder').hidden = !builderOpen;
  const tableOpen = location.hash === '#table';
  const current = companies.find(item => location.hash === '#company/' + encodeURIComponent(item.id));
  byId('detail').hidden = !current;
  if (current) renderDetail(current);
  byId('maker').hidden = workshop || builderOpen || tableOpen || Boolean(current);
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

    score.append(element('strong', currentScore(item), ratingFor(currentScore(item))), element('span', ' / 100'),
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

function sourceCount(item) {
  return tools.filter(tool => equipped(item).includes(tool.id)).reduce((n, tool) => n + tool.urls.length, 0);
}

function quoteLabel(item) {
  if (item.price == null) return 'Sweep for price';
  return money.format(item.price) + (item.quoted ? ' · Market' : ' · Mock');
}

function buildTree(item) {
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
  item.links.forEach((url, index) => child(root, (index + 1) + ' · ' + new URL(url).hostname, 'Custom Link', url));
  const events = [];
  for (const signal of item.liveResults ?? []) {
    let parent = root;
    let path = 'root';
    for (const part of signal.branch.slice(0, item.depth ?? 2)) {
      parent = child(parent, part.name, part.type, part.url);
      path += '/' + (parent.url || parent.name);
    }
    events.push({ ...signal, path, depth: parent.level });
  }
  scoreTree(root, events, scoreIndex());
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

function renderEvidence(item) {
  const panel = byId('financials');
  const signals = item.liveResults ?? [];
  panel.hidden = !signals.length;
  panel.replaceChildren();
  if (!signals.length) return;
  const heading = element('div', '', 'panel-heading');
  heading.append(element('h3', 'Sweep evidence · ' + signals.length + (signals.length === 1 ? ' reading' : ' readings')),
    element('small', new Date(item.evidenceAt).toLocaleString()));
  panel.append(heading);
  const records = element('div', '', 'records');
  for (const signal of signals) {
    const line = element('div', '', 'record');
    const description = element('div', '');
    description.append(evidenceLink(signal), element('small', [signal.date, signal.tool, signal.term,
      'Credibility ' + signal.credibility].filter(Boolean).join(' · ')));
    if (signal.text) {
      const excerpt = element('p', signal.text.slice(0, 420));
      excerpt.className = 'excerpt';
      description.append(excerpt);
    }
    const tone = signal.info ? '' : signal.direction > 0 ? 'Up' : signal.direction < 0 ? 'Down' : 'Flat';
    line.append(description, element('strong', signal.info ? 'Text' : (signal.direction > 0 ? '+' : '') + signal.direction.toFixed(2), tone));
    records.append(line);
  }
  panel.append(records);
}

function inspectNode(node, button, item) {
  document.querySelector('#tree [aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-pressed', 'true');
  const info = byId('info');
  const pages = node.signals.filter(signal => signal.text).length;
  const captured = node.signals.filter(signal => !signal.info).length;
  info.replaceChildren(element('strong', node.name), element('span',
    [node.type, 'Depth ' + node.level, node.rating].filter(Boolean).join(' · ')),
    element('p', pages
      ? pages + (pages === 1 ? ' page of extracted text' : ' pages of extracted text')
      : captured + (captured === 1 ? ' matched record' : ' matched records') + ' in this branch'));
  if (node.url) {
    const link = element('a', node.url);
    link.href = node.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    info.append(link);
  }
  if (node.type === 'Custom Link') inspectLink(node, item);
  showBreakdown(node);
  inspector.hidden = false;
}
byId('dismiss').onclick = () => {
  inspector.hidden = true;
  document.querySelector('#tree [aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
};

function renderDetail(item) {
  const nodes = buildTree(item);
  const depthValue = item.depth ?? 2;
  byId('scoreMode').textContent = item.liveResults?.length ?
    (item.cached ? 'Cached evidence · ' : 'Last sweep · ') + item.liveResults.length + ' source-backed signals' :
    'Run Sweep to find matching evidence';
  renderEvidence(item);
  const change = currentChange(item);
  const direction = change > 0 ? 'Up' : change < 0 ? 'Down' : 'Flat';
  byId('detailName').textContent = item.name;
  byId('monogram').textContent = item.ticker || item.name.slice(0, 2).toUpperCase();
  byId('quote').textContent = quoteLabel(item);
  byId('stats').textContent = sourceCount(item) + ' configured feeds · ' + (nodes.length - 1) + ' connected entities · Depth ' + depthValue;
  byId('score').replaceChildren(element('strong', currentScore(item), ratingFor(currentScore(item))), element('span', ' / 100 '),
    element('span', changeLabel(change) + ' · ' + period.value, direction));
  drawTree(nodes[0], item);
  inspector.hidden = true;
  const sources = byId('sources');
  sources.replaceChildren();
  for (const url of item.links) {
    const link = element('a', url);
    if (/^https?:\/\//i.test(url)) link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const line = document.createElement('li');
    line.append(link);
    sources.append(line);
  }
  if (!item.links.length) sources.append(element('li', 'No custom links'));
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

async function fetchQuote(item) {
  if (item.market !== false && item.ticker) {
    try {
      const response = await fetch('/quote?ticker=' + encodeURIComponent(item.ticker), {
        signal: AbortSignal.timeout(4000), cache: 'no-store'
      });
      if (response.ok) {
        const { price } = await response.json();
        if (Number.isFinite(price) && price > 0) return { price, quoted: true };
      }
    } catch {
      // Offline or timed out. Use the local price model below.
    }
  }
  const base = item.price || samples.find(seed => seed.ticker === item.ticker)?.price || 125;
  return { price: base, quoted: false };
}

async function sweep(item) {
  if (activeSweep) return;
  activeSweep = item.id;
  sweepDepth.disabled = true;
  run.disabled = true;
  inspector.hidden = true;
  byId('progress').hidden = false;
  const quote = fetchQuote(item);
  const checks = checkSources(item);
  byId('detailKit').querySelectorAll('select, button').forEach(control => control.disabled = true);
  const steps = [
    'Fetching current stock price & market quote...',
    'Reading equipped feeds and dated headlines...',
    'Matching filing metrics and enabled words...',
    'Mapping connections & building tree to depth ' + (item.depth ?? 2) + '...',
    'Scoring nodes & updating Stock Rater Score...'
  ];
  bar.value = 0;
  for (const message of steps) {
    stage.textContent = message;
    for (let tick = 0; tick < 20; tick++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      bar.value++;
    }
  }
  const [result, sourceChecks] = await Promise.all([quote, checks]);
  const current = companies.find(entry => entry.id === item.id);
  let message = 'Company changed. Run the sweep again.';
  if (current === item) {
    const events = sourceChecks.results.flatMap(result => result.events);
    const failures = sourceChecks.results.reduce((sum, result) => sum + result.failures, 0);
    for (const result of sourceChecks.results) {
      result.signalCount = result.events.length;
      result.nodeCount = new Set(result.events.map(event => event.path)).size;
      delete result.events;
    }
    const offline = sourceChecks.results.length && sourceChecks.results.every(result => result.unavailable);
    const cached = Boolean(offline && item.liveResults?.length);
    const liveResults = cached ? item.liveResults : events;
    const root = buildTree({ ...item, liveResults })[0];
    const signals = root.signals;
    const scores = lambdas.map((_, index) => scoreTree(root, signals, index).score);
    const previous = item.liveResults?.length && liveResults.length ? item.scores : null;
    const updated = {
      ...item, ...result, sourceChecks, demo: false, annual: false, liveResults, events: [],
      scores, score: scores[0], lastSweepAt: Date.now(), evidenceAt: cached ? item.evidenceAt : Date.now(),
      previousSweepAt: item.lastSweepAt ?? null, previousScores: previous ?? null, cached
    };
    message = persist(companies.map(entry => entry === item ? updated : entry))
      ? 'Complete · ' + (result.quoted ? 'Market quote' : 'Quote unavailable') +
        (cached ? ' · Retained prior evidence' : ' · ' + events.length + ' matched signals') +
        (failures ? ' · Unavailable feeds: ' + failures : '') + (!sourceChecks.results.length ? ' · No sweepers equipped' : '')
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
  depthWarning.textContent = byId('warning').textContent;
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
  if (editingId === id) {
    depth.value = value;
    normalizeDepth();
  }
  renderDetail(updated);
  return updated;
}

const canvas = document.querySelector('.canvas');
const tree = byId('tree');

// Zoom changes gaps between cards. Text and card dimensions stay in screen pixels.
function spacingScale(value) {
  return .86 + .14 * value;
}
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
  // Open each branch gradually, keeping immediate children close to their parent.
  if (!grouped) {
    for (let level = 2; level < columns.length; level++) {
      const column = columns[level];
      for (let start = 0; start < column.length;) {
        const branch = column[start].branch;
        let end = start + 1;
        while (end < column.length && column[end].branch === branch) end++;
        for (let index = start; index < end; index++) {
          column[index].y = branch.y + (index - (start + end - 1) / 2) * spacing;
        }
        start = end;
      }
    }
  }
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
  const captured = node.signals.filter(signal => !signal.info);
  const score = captured.length ? (group ? 'Avg Score: ' : 'Score: ') + node.score : (node.signals.length ? 'Text captured' : 'No data');
  const button = element('button', '', 'node ' + node.rating);
  button.classList.toggle('grouped', Boolean(group));
  button.style.left = box.x + 'px';
  button.style.top = (box.y - scene.height / 2) + 'px';
  button.dataset.level = node.level;
  button.title = node.url || label;
  if (node.url && !group) button.append(element('small', node.type || 'Link'));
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
  const ratio = spacingScale(scale);
  const left = -offsetX / ratio - 150;
  const right = left + canvas.clientWidth / ratio + 300;
  const top = -offsetY / ratio - 160;
  const bottom = top + canvas.clientHeight / ratio + 320;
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
  tree.style.transform = 'translate3d(' + offsetX + 'px,' + offsetY + 'px,0)';
  byId('zoomValue').textContent = Math.round(scale * 100) + '%';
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

function fitTree() {
  if (!scenes || !canvas.clientWidth) return;
  cancelAnimationFrame(animation);
  const layout = scenes.overview;
  scale = 1;
  offsetX = (canvas.clientWidth - layout.totalWidth) / 2;
  offsetY = Math.max(60, (canvas.clientHeight - layout.totalHeight + 44) / 2);
  paint(layout);
}

function zoom(factor, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  if (!scene) return;
  cancelAnimationFrame(animation);
  const next = Math.min(2.5, Math.max(.25, scale * factor));
  const ratio = spacingScale(next) / spacingScale(scale);
  offsetX = x - (x - offsetX) * ratio;
  offsetY = y - (y - offsetY) * ratio;
  scale = next;
  paint();
}

function expandCluster(box) {
  cancelAnimationFrame(animation);
  const target = scenes.detail.columns[1].find(entry => entry.node === box.node);
  const startX = offsetX + box.x * spacingScale(scale) + scene.width / 2;
  const startY = offsetY + box.y * spacingScale(scale);
  const start = performance.now();
  function frame(now) {
    const progress = Math.min(1, (now - start) / 360);
    const ease = 1 - (1 - progress) ** 3;
    offsetX = startX + (canvas.clientWidth * .34 - startX) * ease - target.x * spacingScale(scale) - scenes.detail.width / 2;
    offsetY = startY + (canvas.clientHeight / 2 - startY) * ease - target.y * spacingScale(scale);
    paint(scenes.detail);
    if (progress < 1) animation = requestAnimationFrame(frame);
  }
  animation = requestAnimationFrame(frame);
}

byId('fit').onclick = fitTree;
byId('collapse').onclick = fitTree;
byId('plus').onclick = () => zoom(1.2);
byId('minus').onclick = () => zoom(1 / 1.2);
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
  if (drag || event.button > 1 || event.target.closest('.zoom-tools')) return;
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
let draftKit = [];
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
function defaultFeeds(company) {
  if (company?.market === false) return [];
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
  const time = 5 + (total + count * 2) * level;
  return 'Est. ' + duration(time) + ' · ' + selected.length + ' sweeper' + (selected.length === 1 ? '' : 's') +
    ', ' + count + ' custom link' + (count === 1 ? '' : 's') + ', Depth ' + level;
}
function updateMakerTime() {
  byId('makerTime').textContent = estimate(draftKit, links.length, Number(depth.value || 2));
}
depth.addEventListener('input', updateMakerTime);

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

function renderMakerKit() {
  renderKit(byId('makerKit'), draftKit, next => {
    draftKit = next;
    updateMakerTime();
  });
  updateMakerTime();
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
    if (editingId === item.id) {
      draftKit = next;
      renderMakerKit();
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
  draftKit = equipped({ equipped: draftKit });
  renderMakerKit();
  renderTools();
  return true;
}
const secFeed = 'https://data.sec.gov/api/xbrl/companyfacts/';
const newsFeed = 'https://news.google.com/rss/search';

async function readCustomSites(item, tasks, onEvent) {
  const map = new Map();
  if (!tasks.length) return map;

  const ensure = toolId => {
    if (!map.has(toolId)) map.set(toolId, { events: [], matches: [], failures: 0, seconds: 0 });
    return map.get(toolId);
  };

  try {
    const response = await fetch('/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ depth: item.depth ?? 2, tasks })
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
          const entry = ensure(msg.toolId);
          entry.seconds += msg.seconds || 0;
          const host = new URL(msg.url).hostname.replace(/^www\./, '');
          const custom = item.links.find(link => link === msg.url || msg.url.includes(new URL(link).hostname.replace(/^www\./, '')));
          if (custom && !entry.matches.includes(custom)) entry.matches.push(custom);
          entry.events.push({
            branch: [
              custom ? { name: new URL(custom).hostname, type: 'Custom Link', url: custom } : { name: host, type: 'Source', url: msg.url },
              { name: msg.title || host, type: msg.kind === 'headline' ? 'Headline' : 'Page', url: msg.url }
            ],
            path: msg.url,
            title: msg.title || msg.url,
            link: msg.url,
            date: msg.date || '',
            text: msg.text || msg.summary || '',
            tool: tools.find(t => t.id === msg.toolId)?.name || 'Custom site',
            toolId: msg.toolId,
            term: msg.kind === 'headline' ? 'Headline' : 'Page text',
            direction: 0,
            intensity: 0.5,
            credibility: tools.find(t => t.id === msg.toolId)?.credibility ?? 1,
            age: ageInDays({ date: msg.date }),
            info: true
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

async function checkSources(item, onProgress) {
  const selected = tools.filter(tool => equipped(item).includes(tool.id));
  let specialDone = 0;
  let specialTotal = 0;
  const tasks = [];
  for (const tool of selected) {
    const urls = [];
    for (const url of tool.urls) {
      if (url === secFeed || url === newsFeed) specialTotal++;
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
  const crawl = readCustomSites(item, tasks, message => {
    if (message.type === 'progress') {
      crawlDone = message.done ?? crawlDone;
      crawlTotal = Math.max(message.total || 0, crawlTotal);
      stage = message.stage || stage;
      report();
    } else if (message.type === 'error' && message.message) {
      stage = message.message;
      report();
    }
  });
  const results = await Promise.all(selected.map(tool => runTool(tool, item, update => {
    if (update.state === 'start') stage = update.label;
    if (update.state === 'done') {
      specialDone++;
      stage = update.label;
    }
    report();
  })));
  const extras = await crawl;
  for (const result of results) {
    const tool = selected.find(entry => entry.id === result.id);
    const extra = extras.get(result.id);
    if (extra) {
      result.events.push(...extra.events);
      for (const url of extra.matches) if (!result.matches.includes(url)) result.matches.push(url);
      result.failures += extra.failures;
      result.seconds += extra.seconds;
    }
    result.unavailable = tool.urls.length > 0 && result.events.length === 0 && result.failures > 0;
  }
  if (crawlTotal) {
    crawlDone = crawlTotal;
    report();
  }
  return { links: [...item.links], simulated: [], results };
}

function inspectLink(node, item) {
  const info = byId('info');
  const check = item.sourceChecks;
  if (!check?.links.includes(node.url)) {
    info.append(element('p', 'Run a sweep to cross-check this link.'));
  } else {
    info.append(element('p', 'Last sweep'));
    if (check.simulated.length) info.append(element('p', 'Simulated feed checks · ' + check.simulated.join(', ')));
    for (const result of check.results) {
      const outcome = result.unavailable ? 'unavailable' : result.matches.includes(node.url) ? 'domain found' : 'no domain match';
      info.append(element('p', result.name + ' · ' + outcome));
    }
    if (!check.simulated.length && !check.results.length) info.append(element('p', 'No active feeds in the last sweep.'));
  }
  inspector.hidden = false;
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
function ratingFor(score) {
  if (!Number.isFinite(score)) return "Unrated";
  return score >= 65 ? 'Good' : score >= 40 ? 'Mixed' : 'Bad';
}
function currentScore(item) {
  if (!item.scores || !item.liveResults?.some(signal => !signal.info)) return '—';
  return item.scores[scoreIndex()];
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
    for (const signal of scored) {
      const timeWeight = Math.exp(-lambdas[index] * signal.age);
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
  const info = byId('info');
  if (!node.signals.length) {
    info.append(element('p', 'No page text from the last sweep. Add a sweeper link and run Sweep.'));
    return;
  }
  const format = value => value == null ? 'No match' : (value > 0 ? '+' : '') + value.toFixed(3);
  const captured = node.signals.filter(signal => !signal.info);
  info.scrollTop = 0;
  if (captured.length) {
    info.append(element('p', 'Qualitative signal · ' + format(node.qualitative) +
      '   |   Quantitative signal · ' + format(node.quantitative)));
    info.append(element('p', (period.selectedIndex ? period.value : 'Latest') + ' score · ' + node.score + ' / 100 · ' + captured.length + (captured.length === 1 ? ' scored signal' : ' scored signals')));
  }
  for (const signal of node.signals) {
    info.append(evidenceLink(signal));
    if (signal.text) {
      const excerpt = element('p', signal.text);
      excerpt.className = 'excerpt';
      info.append(excerpt);
    }
    if (signal.info) continue;
    info.append(element('p', [signal.date,signal.tool,signal.term].filter(Boolean).join(' · ') + ' · Direction ' + format(signal.direction) +
      ' · Intensity ' + signal.intensity + ' · Source weight ' + signal.credibility +
      ' · Depth weight ' + (1 / (1 + .5 * signal.depth)).toFixed(3) +
      ' · Age ' + signal.age.toFixed(2) + ' days · Time weight ' +
      Math.exp(-lambdas[scoreIndex()] * signal.age).toPrecision(3)));
  }
}

function feedRecords(text) {
  try {
    const data = JSON.parse(text);
    const rows = Array.isArray(data) ? data : data.articles ?? data.events ?? data.results ?? data.items ?? data.data ?? [data];
    return (Array.isArray(rows) ? rows : [rows]).map(row => ({
      data: row,
      text: typeof row === 'string' ? row : JSON.stringify(row),
      date: row?.publishedAt ?? row?.published ?? row?.date ?? row?.seendate ?? row?.pubDate,
      age: row?.age_in_days ?? row?.age,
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
function ageInDays(record) {
  if (Number.isFinite(record.age)) return Math.max(0, record.age);
  const date = String(record.date ?? '').replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z');
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) ? Math.max(0, (Date.now() - timestamp) / 86400000) : 0;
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

function structuredTrend(data, names) {
  if (!data || typeof data !== 'object') return null;
  const fields = new Map(Object.entries(data).map(([key, value]) => [metricName(key), value]));
  const label = fields.get('metric') ?? fields.get('stat') ?? fields.get('name');
  const nested = names.map(name => fields.get(name)).find(value => value != null);
  if (nested == null && !(typeof label === 'string' && names.includes(metricName(label)))) return null;
  const values = nested && typeof nested === 'object' ? nested : data;
  const actual = numeric(values.actual ?? values.current ?? values.value ?? nested);
  const baseline = numeric(values.expected ?? values.forecast ?? values.consensus ?? values.previous ?? values.prior);
  if (actual != null && baseline != null) return Math.sign(actual - baseline);
  const change = numeric(values.change ?? values.delta);
  return change == null ? null : Math.sign(change);
}

function matchMetrics(record, metrics) {
  const results = [];
  const text = record.text.toLowerCase().replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/[_/:"%]+/g, ' ').replace(/\s+/g, ' ');
  for (const metric of metrics) {
    if (!metric.enabled) continue;
    const name = metricName(metric.term);
    if (!name) continue;
    const names = [name];
    if (name === 'inflation cpi') names.push('inflation', 'cpi');
    if (name === 'pmi index') names.push('pmi');
    if (name === 'debt ebitda') names.push('debt to ebitda');
    let trend = structuredTrend(record.data, names) ?? structuredTrend(record.data?.metrics, names);
    if (trend == null) {
      // Only inspect numbers immediately attached to this metric.
      const match = new RegExp('\\b(?:' + names.join('|') + ')\\b').exec(text);
      if (!match) continue;
      const tail = text.slice(match.index + match[0].length).trim().split(/[,;!\n}]/)[0];
      const comparison = tail.match(/^(?:\w+ ){0,3}from ([+-]?\d+(?:\.\d+)?) to ([+-]?\d+(?:\.\d+)?)/);
      const versus = tail.match(/^(?:was |at |of )?([+-]?\d+(?:\.\d+)?) (?:vs\.?|versus|compared to) (?:expected |forecast |prior )?([+-]?\d+(?:\.\d+)?)/);
      const movement = tail.match(/^(up|rose|increased|grew|down|fell|decreased|declined|dropped) (?:by |to )?([+-]?\d+(?:\.\d+)?)/);
      const value = tail.match(/^(?:of |was |at )?([+-]?\d+(?:\.\d+)?)/);
      if (comparison) trend = Math.sign(Number(comparison[2]) - Number(comparison[1]));
      else if (versus) trend = Math.sign(Number(versus[1]) - Number(versus[2]));
      else if (movement) trend = ['up','rose','increased','grew'].includes(movement[1]) ? 1 : -1;
      else if (value) trend = Math.sign(Number(value[1]) - (name === 'pmi index' ? 50 : 0));
      else continue;
    }
    results.push({ term: metric.term + (trend > 0 ? ' ↑' : trend < 0 ? ' ↓' : ' —'), value: metric.weight * trend });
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
  if (!/<rss\b/i.test(text)) return feedRecords(text);
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw Error('Invalid RSS');
  return Array.from(xml.querySelectorAll('item'), row => {
    const get = tag => row.querySelector(tag)?.textContent.trim();
    const publisher = get('source');
    let title = get('title') || '';
    if (publisher && title.endsWith(' - ' + publisher)) title = title.slice(0,-publisher.length-3);
    return {text:title, date:get('pubDate'), data:{title,publisher,link:get('link')}};
  });
}

async function runTool(tool, item) {
  const started = performance.now();
  const events = [], matches = new Set(), seen = new Set();
  const words = tool.words.filter(word => word.enabled);
  let failures = 0;
  for (const url of tool.urls) {
    try {
      const sec = url === 'https://data.sec.gov/api/xbrl/companyfacts/';
      const news = url === 'https://news.google.com/rss/search';
      const endpoint = sec || news ? '/feeds/' + (sec ? 'sec' : 'news') + '?ticker=' + encodeURIComponent(item.ticker) : url;
      const response = await fetch(endpoint, {credentials:'omit', referrerPolicy:'no-referrer',signal:AbortSignal.timeout(sec || news ? 20000 : 4500)});
      if (!response.ok) throw Error('Unavailable');
      for (const record of parseSource(await response.text())) {
        const data = record.data ?? {};
        const title = String(data.title || record.text).slice(0,350);
        const normalized = normalizeText(title);
        if (!sec && !news && ![item.ticker,item.name].some(name => name && normalizeText(record.text).includes(normalizeText(name)))) continue;
        const custom = item.links.find(link => url === link || String(data.link || record.text).includes(new URL(link).hostname.replace(/^www\./,'')));
        if (custom) matches.add(custom);
        const hits = headlineHits(title, words);
        const metrics = matchMetrics(record, tool.metrics);
        const qualitative = mean(hits.map(hit => hit.weight));
        const quantitative = mean(metrics.map(hit => hit.value));
        const direction = blend(qualitative,quantitative);
        if (direction == null || seen.has(normalized)) continue;
        seen.add(normalized);
        const branch = [custom ? {name:new URL(custom).hostname,type:'Custom Link',url:custom} :
          {name:sec ? 'SEC financials' : news ? 'Company news' : new URL(url).hostname,type:'Source'},
          {name:String(data.label || data.publisher || metrics[0]?.term || hits[0].term).slice(0,60),type:sec ? 'Metric' : 'Publisher'},
          {name:sec ? data.form + ' · ' + data.date : title,type:sec ? 'Filing' : 'Headline'}];
        const inferred = /\b(severe|major|critical|shutdown|emergency)\b/i.test(title) ? .9 : /\b(minor|limited|rumor)\b/i.test(title) ? .2 : .5;
        const intensity = Number.isFinite(record.intensity) ? Math.max(0, Math.min(1, record.intensity)) : inferred;
        events.push({branch,path:JSON.stringify(branch.slice(0,item.depth ?? 2)),title,link:String(data.link || data.url || url),
          date:Number.isFinite(Date.parse(record.date)) ? new Date(record.date).toISOString().slice(0,10) : '',
          tool:tool.name,toolId:tool.id,term:[...hits,...metrics].map(hit=>hit.term+' ('+(hit.weight ?? hit.value)+')').join(', '),
          direction,intensity,qualitative,quantitative,credibility:tool.credibility,age:ageInDays(record)});
      }
    } catch { failures++; }
  }
  return {id:tool.id,name:tool.name,matches:[...matches],unavailable:failures===tool.urls.length,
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
    byId('termColumn').textContent = quantitative ? 'Stat / Metric' : 'Word / Signal';
    byId('addWord').setAttribute('aria-label', quantitative ? 'Add Stat' : 'Add Word');
    byId('term').placeholder = quantitative ? 'Stat name' : 'Word';
    byId('term').setAttribute('aria-label', byId('term').placeholder);
    byId('findWord').placeholder = quantitative ? 'Search stats…' : 'Search words…';
    byId('findWord').setAttribute('aria-label', quantitative ? 'Search stats' : 'Search words');
    byId('wordOwner').textContent = tool?.name || byId('toolName').value || 'New sweeper';
    byId('findWord').value = '';
    byId('addWord').reset();
    byId('wordStatus').textContent = tool ? 'Changes save automatically.' : 'Save the sweeper in the builder to keep these weights.';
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
  byId('wordStatus').textContent = owner ? 'Weights saved.' : 'Draft updated. Save the sweeper in the builder.';
}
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
    const root = buildTree({...item,liveResults})[0];
    const signals = root.signals;
    const scores = lambdas.map((_,i) => scoreTree(root,signals,i).score);
    return {...item,liveResults,scores,score:scores[0],previousScores:null};
  }));
}
draftKit = defaultFeeds();
renderTools();
renderMakerKit();
window.addEventListener('hashchange', showPage);
showPage();