"""Read sweeper links on this machine and print one JSON object per line.

The local server starts this script. It fetches each http(s) link, follows a
limited number of same-site links, and extracts readable text for the tree.
"""

import hashlib
from html import unescape
import ipaddress
import json
import re
import socket
import ssl
import sys
import time
import os
import sqlite3
import threading
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor, Future, wait, FIRST_COMPLETED
from contextlib import closing
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import urllib.error
import urllib.request
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, unquote
from xml.etree import ElementTree

MAX_BYTES = 200 * 1024
TIMEOUT = 5
GDELT_HOST = 'api.gdeltproject.org'


def request_timeout(url):
    return 12 if (urlparse(url).hostname or '').rstrip('.') == GDELT_HOST else TIMEOUT


def tls_context():
    try:
        import certifi
    except ImportError:
        return ssl.create_default_context()
    return ssl.create_default_context(cafile=certifi.where())


WORKERS = 6
CACHE_TTL = 900
DOMAIN_LIMIT = 10
SKIP_TAGS = {'script', 'style', 'svg', 'template', 'nav', 'header', 'footer', 'aside', 'noscript'}
SKIP_EXT = ('.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.pdf', '.zip',
            '.mp4', '.mp3', '.css', '.js', '.ico', '.woff', '.woff2')
TRACKING_PARAMS = {
    'preflang', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'ref', 'fbclid', 'gclid', 'dclid', 'ref_src', 'msclkid', 'mc_cid', 'mc_eid', 'srsltid'
}
HOST_OK = {}
LAST_HIT = {}
CACHE_PATH = os.environ.get('STOCK_RATER_CACHE')


def cache_db():
    db = sqlite3.connect(CACHE_PATH, timeout=1)
    db.execute('CREATE TABLE IF NOT EXISTS pages (key TEXT PRIMARY KEY, expires REAL, body TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS hosts (host TEXT PRIMARY KEY, next REAL)')
    return db


def cached_page(url, page=None):
    if not CACHE_PATH:
        return
    key = hashlib.sha256(url.encode()).hexdigest()
    try:
        with closing(cache_db()) as db, db:
            now = time.time()
            if page is None:
                row = db.execute('SELECT body FROM pages WHERE key=? AND expires>?', (key,now)).fetchone()
                return json.loads(row[0]) if row else None
            db.execute('DELETE FROM pages WHERE expires<=?', (now,))
            db.execute('INSERT OR REPLACE INTO pages VALUES (?,?,?)', (key,now+CACHE_TTL,json.dumps(page,ensure_ascii=False)))
            db.execute('DELETE FROM pages WHERE key IN (SELECT key FROM pages ORDER BY expires DESC LIMIT -1 OFFSET 256)')
    except (sqlite3.Error, ValueError):
        return  # A cache miss must never fail a sweep.


def skip_reason(url):
    path = urlparse(url).path.lower()
    if path.endswith(SKIP_EXT) or re.search(
            r'/(login|logout|sign-?in|sign-?up|subscribe|account|cart|checkout|privacy(-policy)?|cookies?|terms-of-use|careers|contact-us|sitemap)(/|$)', path):
        return 'Non-article URL'
    return ''


def link_key(url):
    parts = urlparse(url)
    return parts.netloc.lower().removeprefix('www.') + parts.path.rstrip('/') + '?' + parts.query


def emit(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def tidy(text):
    lines = []
    for line in text.splitlines():
        clean = re.sub(r'[ \t]+', ' ', line).strip()
        if clean and (not lines or lines[-1] != clean):
            lines.append(clean)
    return '\n'.join(lines)[:6000]


class TextOnly(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def strip_tags(value):
    parser = TextOnly()
    parser.feed(value or '')
    parser.close()
    return ''.join(parser.parts)


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_title = False
        self.skip = 0
        self.title_parts = []
        self.text_parts = []
        self.hrefs = []
        self.metas = {}
        self.dates = []
        self.language = self.canonical = ''
        self.anchor = None
        self.body_depth = 0
        self.has_body = False
        self.body_parts = []
        self.notice = []

    def handle_starttag(self, tag, attrs):
        attrs = {key.lower(): value or '' for key, value in attrs}
        if tag in {'div','section','dialog','form','span','p','ul'}:
            marker = ' '.join(attrs.get(k,'') for k in ('id','class','aria-label','role'))
            if self.notice or re.search(r'cookie|consent|gdpr|privacy-banner|navigation|complementary|sidebar',marker,re.I):
                self.notice.append(tag)
        if self.notice:
            return
        if tag in SKIP_TAGS:
            self.skip += 1
            return
        if self.skip:
            return
        if tag == 'html':
            self.language = attrs.get('lang', '').strip().lower()
        if tag == 'link' and 'canonical' in attrs.get('rel', '').lower().split():
            self.canonical = attrs.get('href', '')
        if tag in {'article', 'main'}:
            self.body_depth += 1
            self.has_body = True
        if tag == 'title':
            self.in_title = True
        if tag == 'meta':
            name = (attrs.get('property') or attrs.get('name') or '').lower()
            if name:
                self.metas[name] = attrs.get('content', '')
        if tag == 'a':
            self.anchor = None
            lang = attrs.get('hreflang','')
            if attrs.get('href') and (not lang or re.match(r'^en(?:[-_]|$)', lang, re.I)) and 'download' not in attrs:
                self.anchor = [attrs['href'], attrs.get('aria-label', ''), self.body_depth]
                self.hrefs.append(self.anchor)
        if tag == 'time' and attrs.get('datetime'):
            self.dates.append(attrs['datetime'])
        if tag in {'p', 'br', 'li', 'h1', 'h2', 'h3', 'h4', 'tr', 'div', 'section'}:
            self.text_parts.append('\n')
            if self.body_depth:
                self.body_parts.append('\n')

    def handle_endtag(self, tag):
        if self.notice:
            if tag == self.notice[-1]:
                self.notice.pop()
            return
        if tag in SKIP_TAGS and self.skip:
            self.skip -= 1
            return
        if self.skip:
            return
        if tag in {'article', 'main'}:
            self.body_depth = max(0, self.body_depth - 1)
        if tag == 'a':
            self.anchor = None
        if tag == 'title':
            self.in_title = False

    def handle_data(self, data):
        if self.skip or self.notice:
            return
        if self.anchor is not None:
            self.anchor[1] = (self.anchor[1] + ' ' + data)[:350]
        if self.in_title:
            self.title_parts.append(data)
        else:
            self.text_parts.append(data)
            if self.body_depth:
                self.body_parts.append(data)


def host_key(url):
    host = (urlparse(url).hostname or '').lower().rstrip('.').removeprefix('www.')
    return host


def pace_host(url):
    host = host_key(url)
    min_gap = 0.5
    if CACHE_PATH:
        try:
            with closing(cache_db()) as db, db:
                db.execute('BEGIN IMMEDIATE')
                now = time.time()
                db.execute('DELETE FROM hosts WHERE next<?', (now,))
                row = db.execute('SELECT next FROM hosts WHERE host=?', (host,)).fetchone()
                start = max(now,row[0]) if row else now
                db.execute('INSERT OR REPLACE INTO hosts VALUES (?,?)', (host,start+min_gap))
            time.sleep(max(0,start-time.time()))
            return
        except sqlite3.Error:
            pass
    wait = min_gap - (time.monotonic() - LAST_HIT.get(host, 0))
    if wait > 0:
        time.sleep(wait)
    LAST_HIT[host] = time.monotonic()


def assert_public(hostname):
    key = (hostname or '').lower().rstrip('.')
    if not key or key == 'localhost' or key.endswith('.local') or key.endswith('.internal'):
        raise ValueError('Local addresses are blocked')
    if key in HOST_OK:
        if HOST_OK[key]:
            return
        raise ValueError('Only public sites can be read')
    try:
        literal = ipaddress.ip_address(key)
        addresses = [literal]
    except ValueError:
        try:
            infos = socket.getaddrinfo(key, None)
        except socket.gaierror as error:
            HOST_OK[key] = False
            raise ValueError('Could not find that site') from error
        addresses = [ipaddress.ip_address(info[4][0]) for info in infos]
    if not addresses or any(not ip.is_global for ip in addresses):
        HOST_OK[key] = False
        raise ValueError('Only public sites can be read')
    HOST_OK[key] = True


def clean_url(url, resolve=True):
    value = (url or '').strip()
    # Pasted links sometimes lose the opening bracket or closing parenthesis.
    markdown = re.search(r'\]\(\s*<?(https?://[^\s>]+)', value, re.I)
    if markdown:
        value = markdown[1]
        if value.endswith(')') and value.count(')') > value.count('('):
            value = value[:-1]
    parts = urlparse(value)
    if parts.scheme not in {'http', 'https'}:
        raise ValueError('Only http and https links can be read')
    if parts.username or parts.password:
        raise ValueError('Links with a password are blocked')
    if not parts.hostname:
        raise ValueError('That link has no site name')
    if resolve:
        assert_public(parts.hostname)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k.lower() not in TRACKING_PARAMS and not k.lower().startswith('utm_')]
    if parts.hostname.rstrip('.') == GDELT_HOST:
        present = {k.lower() for k, _ in query}
        for key, default in [('timespan', '3d'), ('maxrecords', '25')]:
            if key not in present:
                query.append((key, default))
    authority = parts.netloc.lower()
    if (parts.scheme, parts.port) in {('https', 443), ('http', 80)}:
        authority = authority.rsplit(':', 1)[0]
    return parts._replace(netloc=authority, path=parts.path.rstrip('/') or '/', query=urlencode(sorted(query)), fragment='').geturl()


class SkipPage(Exception):
    """A policy skip is not a failed request."""


def domain_key(url):
    host = host_key(url).rstrip('.')
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        pass
    labels = host.split('.')
    if len(labels) > 2 and len(labels[-1]) == 2 and labels[-2] in {'co','com','org','net','gov','edu','ac'}:
        return '.'.join(labels[-3:])
    return '.'.join(labels[-2:])


class Guard(urllib.request.HTTPRedirectHandler):
    def __init__(self):
        self.blocked = set()
        self.counts = {}
        self.expired = []
        self.lock = threading.RLock()
        self.local = threading.local()
        self.host_locks = {}
        self.opener = urllib.request.build_opener(self, urllib.request.HTTPSHandler(context=tls_context()))

    def allowed(self, url):
        with self.lock:
            return host_key(url) not in self.blocked and self.counts.get(domain_key(url), 0) < DOMAIN_LIMIT

    def reserve(self, url):
        with self.lock:
            if not self.allowed(url) or skip_reason(url):
                raise SkipPage()
            domain = domain_key(url)
            self.counts[domain] = self.counts.get(domain, 0) + 1
            host_lock = self.host_locks.setdefault(host_key(url),threading.Lock())
        assert_public(urlparse(url).hostname)
        with host_lock:
            remaining(self.local.deadline)
            pace_host(url)
            remaining(self.local.deadline)
            if host_key(url) in self.blocked:
                raise SkipPage()

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        self.reserve(clean_url(newurl, resolve=False))
        req.timeout = remaining(self.local.deadline)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def short_error(exc):
    if isinstance(exc, ValueError):
        return str(exc)
    if isinstance(exc, TimeoutError | socket.timeout):
        return 'Timed out'
    if isinstance(exc, urllib.error.HTTPError):
        return 'Site returned ' + str(exc.code)
    if isinstance(exc, urllib.error.URLError):
        reason = exc.reason
        return str(reason) if isinstance(reason, ValueError) else 'Could not reach the site'
    return 'Could not read this page'


def remaining(deadline):
    left = deadline - time.monotonic()
    if left <= 0:
        raise TimeoutError()
    return left


def read_limited(response, deadline):
    chunks = []
    total = 0
    while total < MAX_BYTES:
        left = remaining(deadline)
        sock = getattr(getattr(getattr(response,'fp',None),'raw',None),'_sock',None)
        if sock:
            sock.settimeout(left)
        block = response.read1(min(65536, MAX_BYTES - total))
        if not block:
            break
        chunks.append(block)
        total += len(block)
    return b''.join(chunks)


def fetch(url, guard):
    request = urllib.request.Request(url, headers={
        'User-Agent': 'StockRater/1.0 local research viewer',
        'Accept': 'text/html,application/xhtml+xml,application/xml,application/json,text/plain;q=0.9,*/*;q=0.1'
    })
    with guard.opener.open(request, timeout=remaining(guard.local.deadline)) as response:
        final = clean_url(response.geturl())
        raw = read_limited(response, guard.local.deadline)
        if b'\x00' in raw[:800]:
            raise ValueError('This file is not a text page')
        charset = response.headers.get_content_charset() or 'utf-8'
        text = raw.decode(charset, errors='replace')
        kind = classify(response.headers.get('Content-Type', ''), text)
        return {'url': final, 'base':response.geturl(), 'text': text, 'kind': kind,
                'cacheable':not re.search('no-store|private',response.headers.get('Cache-Control',''),re.I),
                'modified': response.headers.get('Last-Modified')}


def classify(content_type, text):
    ctype = content_type.split(';', 1)[0].strip().lower()
    sample = text.lstrip()[:300].lower()
    if 'html' in ctype or sample.startswith('<!doctype html') or sample.startswith('<html'):
        return 'html'
    if 'json' in ctype or (sample[:1] in '{[' and 'xml' not in ctype):
        return 'json'
    if 'xml' in ctype or '<rss' in sample or '<feed' in sample or '<rdf' in sample:
        return 'xml'
    if ctype.startswith('text/') or not ctype:
        return 'text'
    raise ValueError('This file is not a web page')


def first_date(*values):
    for value in values:
        if not isinstance(value, str) or not value.strip():
            continue
        try:
            try:
                dt = datetime.fromisoformat(value.strip().replace('Z', '+00:00'))
            except ValueError:
                dt = parsedate_to_datetime(value)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc).isoformat()
        except (ValueError, TypeError, OverflowError):
            continue
    return ''


def structured_dates(text):
    for match in re.finditer(r'<script\b[^>]*application/ld\+json[^>]*>(.*?)</script\s*>', text, re.I | re.S):
        try:
            data = json.loads(match.group(1))
        except (ValueError, RecursionError):
            continue
        stack = [data]
        while stack:
            obj = stack.pop()
            if isinstance(obj, list):
                stack.extend(reversed(obj))
            elif isinstance(obj, dict):
                yield obj.get('datePublished')
                yield obj.get('dateModified')
                stack.extend(reversed(obj.values()))


def readable_body(stripped, fallback):
    # Remove layout and consent blocks before either optional extractor runs.
    clean = re.sub(r'<(nav|header|footer|aside|noscript)\b[^>]*>.*?</\1\s*>', ' ', stripped, flags=re.I|re.S)
    clean = re.sub(r'<(div|section|form|dialog|span|p|ul)\b[^>]*(?:class|id|role|aria-label)=["\'][^"\']*(?:cookie|consent|gdpr|privacy-banner|navigation|sidebar|complementary)[^"\']*["\'][^>]*>.*?</\1\s*>', ' ', clean, flags=re.I|re.S)
    try:
        import trafilatura
        article = trafilatura.extract(clean, include_comments=False, favor_precision=True)
        if article:
            return tidy(article)
    except Exception:
        pass
    try:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(clean, 'html.parser')
        root = soup.find('article') or soup.find('main') or soup
        paragraphs = [p.get_text(' ', strip=True) for p in root.find_all('p')]
        if any(paragraphs):
            return tidy('\n'.join(paragraphs))
    except ImportError:
        pass
    section = re.search(r'<article\b[^>]*>(.*?)</article\s*>', clean, re.I|re.S) or re.search(r'<main\b[^>]*>(.*?)</main\s*>', clean, re.I|re.S)
    paragraphs = re.findall(r'<p\b[^>]*>(.*?)</p\s*>', section[1] if section else clean, re.I|re.S)
    return tidy('\n'.join(strip_tags(p) for p in paragraphs)) or fallback


def parse_html(text, url):
    stripped = re.sub(r'<(script|style|svg|template)\b[^>]*>.*?</\1>', ' ', text, flags=re.I | re.S)
    parser = PageParser()
    parser.feed(stripped)
    parser.close()
    if parser.language and not re.match(r'^en(?:[-_]|$)', parser.language):
        raise SkipPage()
    canonical = ''
    if parser.canonical:
        try:
            canonical = clean_url(urljoin(url, parser.canonical), resolve=False)
        except ValueError:
            pass
    title = tidy(' '.join(parser.title_parts))[:180] or host_key(url) or 'Page'
    body = tidy(''.join(parser.body_parts if parser.has_body else parser.text_parts))
    body = unescape(readable_body(stripped,body)).replace('\xa0',' ')
    if host_key(url) in {'news.google.com','consent.google.com'} or body.strip()==title:
        body = ''
    summary = (parser.metas.get('description') or parser.metas.get('og:description') or '').strip()
    keys = ('article:published_time', 'pubdate', 'date', 'dc.date', 'article:modified_time', 'og:updated_time')
    date = (first_date(*(parser.metas.get(k) for k in keys))
            or first_date(*structured_dates(text)) or first_date(*parser.dates))
    anchors = {}
    for href, label, in_body in parser.hrefs:
        if parser.has_body and not in_body:
            continue
        if href.startswith(('#', 'mailto:', 'javascript:', 'data:')):
            continue
        try:
            absolute = clean_url(urljoin(url, href), resolve=False)
        except ValueError:
            continue
        path = urlparse(absolute).path.lower()
        if path.endswith(SKIP_EXT) or host_key(absolute) != host_key(url):
            continue
        anchors[absolute] = (anchors.get(absolute,'') + ' ' + label).strip()[:500]
    return {
        'title': title,
        'text': body,
        'summary': tidy(summary)[:300],
        'date': date,
        'canonical': canonical,
        'anchors': anchors,
        'links': list(anchors)
    }


def local_name(tag):
    return tag.rsplit('}', 1)[-1].lower()


def parse_feed(text, url):
    root = ElementTree.fromstring(text)
    items = []
    links = []
    for node in root.iter():
        if local_name(node.tag) not in {'item', 'entry'}:
            continue
        title = link = date = summary = ''
        for child in list(node):
            name = local_name(child.tag)
            value = ''.join(child.itertext()).strip()
            if name == 'title' and not title:
                title = tidy(value)[:180]
            elif name in {'pubdate', 'published', 'updated', 'date'} and not date:
                date = first_date(value)
            elif name in {'description', 'summary', 'content'} and not summary:
                summary = tidy(strip_tags(value))
            elif name == 'link' and not link and child.get('rel','alternate') == 'alternate':
                link = child.attrib.get('href') or value
        if not link:
            continue
        try:
            item_url = clean_url(urljoin(url, link), resolve=False)
        except ValueError:
            continue
        if skip_reason(item_url) or link_key(item_url) == link_key(url):
            continue
        if title or summary:
            links.append(item_url)
            items.append({
                'title': title or 'Headline',
                'url': item_url,
                'date': date,
                'text': summary or title,
                'summary': (summary or '')[:300],
                'kind': 'headline',
                'hop': 1
            })
    return items, links


def json_feed(data, url):
    rows = data if isinstance(data, list) else None
    if isinstance(data, dict):
        rows = next((data[k] for k in ('items','articles','entries','results','data')
                     if isinstance(data.get(k),list)), None)
    if rows is None:
        return None
    items = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        href = row.get('url') or row.get('link') or row.get('external_url')
        title = row.get('title') or row.get('headline')
        if not isinstance(href, str) or not isinstance(title, str):
            continue
        try:
            link = clean_url(urljoin(url, href), resolve=False)
        except ValueError:
            continue
        if skip_reason(link) or link_key(link) == link_key(url):
            continue
        body = row.get('summary') or row.get('description') or row.get('content_text') or row.get('content_html') or ''
        summary = tidy(strip_tags(str(body)))
        date = first_date(*(row.get(k) for k in ('date_published','date_modified','publishedAt','datePublished','pubDate','published','updated','date')))
        items.append(dict(title=title[:180], url=link, date=date, text=summary or title,
                          summary=summary[:300], kind='headline'))
    return items if items or isinstance(data, dict) and 'items' in data else None


def json_text(data):
    parts = []

    def walk(value, depth=0):
        if len(parts) >= 40 or depth > 4:
            return
        if isinstance(value, dict):
            for key, item in list(value.items())[:30]:
                if isinstance(item, str | int | float) and not isinstance(item, bool):
                    parts.append(str(key)[:40] + ': ' + str(item)[:200])
                else:
                    walk(item, depth + 1)
        elif isinstance(value, list):
            for item in value[:20]:
                walk(item, depth + 1)
        elif isinstance(value, str):
            parts.append(value[:200])

    walk(data)
    return tidy('\n'.join(parts))


def json_title(data, url):
    if isinstance(data, dict):
        for key in ('title', 'name', 'headline'):
            if isinstance(data.get(key), str) and data[key].strip():
                return tidy(data[key])[:180]
    return host_key(url) or 'JSON'


def records_from(fetched, job):
    records, links = extract_records(fetched, job)
    if records and records[0]['kind'] == 'headline':
        job['anchors'] = {r['url']:r['title'] for r in records}
    now = datetime.now(timezone.utc)
    for record in records:
        record['hop'] = job['hop']
        data = record.get('data')
        fields = data if isinstance(data, dict) else {}
        date = first_date(record.get('date'), fields.get('datePublished'), fields.get('publishedAt'),
                          fields.get('date'), fields.get('updated'), fields.get('dateModified'), fetched.get('modified'))
        age = max(0, (now - datetime.fromisoformat(date)).total_seconds() / 86400) if date else 14
        record.update(date=date, date_unknown=not date, age_in_days=age)
    return records, links


def extract_records(fetched, job):
    url = fetched['url']
    kind = fetched['kind']
    text = fetched['text']
    hop = job['hop']
    if kind == 'html':
        page = parse_html(text, fetched.get('base',url))
        job['canonical'] = page['canonical']
        job['anchors'] = page['anchors']
        body = page['text']
        return [{
            'title': page['title'],
            'url': url,
            'date': page['date'],
            'text': body,
            'body_text': body,
            'content_source': 'full_text' if body else 'headline_only',
            'summary': page['summary'],
            'kind': 'page',
            'hop': hop
        }], page['links']
    if kind == 'xml':
        try:
            items, links = parse_feed(text, fetched.get('base',url))
        except ElementTree.ParseError:
            items, links = [], []
        return items, links
    if kind == 'json':
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            data = None
        if data is not None:
            items = json_feed(data, fetched.get('base',url))
            if items is not None:
                return items, [item['url'] for item in items]
            return [{
                'title': json_title(data, url),
                'url': url,
                'date': '',
                'text': json_text(data) or text[:1500],
                'data': data if len(text) <= 65536 else None,
                'summary': '',
                'kind': 'page',
                'hop': hop
            }], []
    body = tidy(strip_tags(text)) or 'No readable text on this page.'
    return [{
        'title': host_key(url) or 'Page',
        'url': url,
        'date': '',
        'text': body,
        'summary': '',
        'kind': 'page',
        'hop': hop
    }], []


def clip(url):
    return url if len(url) <= 110 else url[:107] + '...'


def tokens(text):
    return ' ' + ' '.join(re.findall(r'[^\W_]+', text.casefold())) + ' '


def company_term(name):
    parts = re.split(r'[\s,]+', (name or '').strip())
    while len(parts) > 1 and re.fullmatch(r'ag|nv|inc|ltd|plc|corp|se', parts[-1].replace('.', ''), re.I):
        parts.pop()
    return ' '.join(parts)


@lru_cache(maxsize=8192)
def stem_token(word):
    if len(word) < 4 or not re.fullmatch('[a-z]+', word):
        return word
    root = re.sub('ies$', 'y', word)
    root = re.sub(r'(ss|sh|ch|x|z)es$', r'\1', root)
    root = re.sub(r'([^sui])s$', r'\1', root)
    root = re.sub(r'(.{3,})ly$', r'\1', root)
    if root.endswith(('ing','ed')):
        root = re.sub(r'(.{3,}?)(ing|ed)$', r'\1', root)
        root = re.sub(r'([bdglmnprt])\1$', r'\1', root)
    root = re.sub(r'(.{3,}?)(ment|tion)$', r'\1', root)
    root = re.sub(r'(.{3,})e$', r'\1', root)
    return root if len(root) >= 3 else word


def match_tokens(text):
    clean = re.sub(r"[’']s\b", '', text.lower()).replace("'", '').replace('’','')
    return re.findall(r'[^\W_]+', clean)


@lru_cache(maxsize=8192)
def near_token(a,b):
    limit = max(len(a),len(b)) // 5
    if (min(len(a),len(b)) < 5 or abs(len(a)-len(b)) > limit or
            max(len(a),len(b)) > 80 or any(c.isdigit() for c in a+b)):
        return False
    row = list(range(len(b)+1))
    for i,x in enumerate(a,1):
        prev, row[0] = row[0], i
        for j,y in enumerate(b,1):
            prev, row[j] = row[j], min(row[j]+1,row[j-1]+1,prev+(x!=y))
        if min(row)>limit:
            return False
    return row[-1]<=limit


def entity_match(source, name):
    target = match_tokens(name)
    if not target:
        return False
    stems = [stem_token(t) for t in target]
    if len(target)==1:
        return any(stem_token(t)==stems[0] or near_token(t,target[0]) for t in source)
    words = [stem_token(t) for t in source]
    for i,word in enumerate(words):
        if word not in stems:
            continue
        if words[i:i+len(stems)]==stems:
            return True
        remaining = stems.copy()
        for token in words[i:i+8]:
            if token in remaining:
                remaining.remove(token)
        if 4*len(remaining)<=len(stems):
            return True
    return False


def link_score(url, label, targets, entities, symbols=()):
    anchor = match_tokens(label)
    slug = match_tokens(unquote(urlparse(url).path))
    direct = max((6 * entity_match(anchor,name) + 4 * entity_match(slug,name) for name in targets), default=0)
    direct = max(direct, max((6 * (symbol in tokens(label)) + 4 * (symbol in tokens(unquote(urlparse(url).path)))
                              for symbol in symbols), default=0))
    related = max((3 * entity_match(anchor,name) + 2 * entity_match(slug,name) for name in entities), default=0)
    return direct + related


def first_hop_entities(pages, targets, symbols=()):
    for page in pages:
        snippet = page.get('summary') or page.get('text', '')[:350]
        for text in (page.get('title', ''), snippet):
            for match in re.finditer(r'(?i:\b(?:supplier|customer|partner|regulator|partners with|supplied by|supplies to))\s+([A-Z][\w-]{1,31})', text):
                prefix = match_tokens(text[:match.start()])[-8:]
                if any(entity_match(prefix,name) for name in targets) or any(s in tokens(' '.join(prefix)) for s in symbols):
                    yield tokens(match[1])


def load_page(url, guard, deadline):
    guard.local.deadline = deadline
    cached = cached_page(url)
    if cached:
        with guard.lock:
            if not guard.allowed(url):
                raise SkipPage()
            domain = domain_key(url)
            guard.counts[domain] = guard.counts.get(domain,0)+1
        return cached, True
    guard.reserve(url)
    try:
        page = fetch(url, guard)
    except (urllib.error.URLError, TimeoutError) as exc:
        if (getattr(exc,'code',None) in {401,403,429} or isinstance(exc,TimeoutError)
                or isinstance(getattr(exc,'reason',None),TimeoutError)):
            with guard.lock:
                guard.blocked.update((host_key(getattr(exc,'url',None) or url),host_key(url)))
        raise
    return page, False


def schedule(pool, frontier, guard, seen, hop, skipped_seeds, counts):
    # One outstanding task per host. Fill idle slots from other hosts while
    # the main thread parses, deduplicates and emits completed responses.
    queue = list(frontier.items())
    limit = counts.get('limit',4)
    active = {}
    attempts = 0
    while queue or active:
        busy = {host_key(job['url']) for _,job in active.values()}
        pending = []
        for key,job in queue:
            url = job['url']
            if key in seen or not guard.allowed(url):
                if hop == 1 and key not in seen:
                    reason = 'Host blocked' if host_key(url) in guard.blocked else 'Domain limit reached'
                    skipped_seeds.update(dict.fromkeys(job['owners'],reason))
                continue
            if hop > 1 and (attempts >= 2*limit or counts['success']+len(active) >= limit):
                if attempts < 2*limit:
                    pending.append((key,job))
                continue
            if len(active) == WORKERS or host_key(url) in busy:
                pending.append((key,job))
                continue
            attempts += 1
            busy.add(host_key(url))
            job.update(hop=hop,seed=hop==1,started=time.perf_counter())
            job['deadline'] = time.monotonic()+request_timeout(url)
            active[pool.submit(load_page,url,guard,job['deadline'])] = (key,job)
        queue = pending
        if not active:
            break
        # Socket timeouts alone cannot bound a stalled DNS lookup or trickled headers.
        deadline = min(job['deadline'] for _,job in active.values())
        completed,pending_futures = wait(active, timeout=max(0,deadline-time.monotonic()), return_when=FIRST_COMPLETED)
        for future in pending_futures:
            key,job = active[future]
            if time.monotonic() < job['deadline']:
                continue
            del active[future]
            with guard.lock:
                guard.blocked.add(host_key(job['url']))
            if not future.cancel():
                guard.expired.append(future)
            timeout = Future()
            timeout.set_exception(TimeoutError())
            yield key,job,timeout
        for future in completed:
            key,job = active.pop(future)
            yield key,job,future


def crawl(payload):
    pool = ThreadPoolExecutor(max_workers=WORKERS)
    guard = Guard()
    try:
        crawl_levels(payload,pool,guard)
    finally:
        pool.shutdown(wait=False,cancel_futures=True)
    return any(not task.done() for task in guard.expired)


def matching_article(title, anchors, publisher):
    words = set(tokens(title).split())
    if len(words) < 4:
        return None
    best, result = .79, None
    for url, label in anchors.items():
        if domain_key(url) != domain_key(publisher) or skip_reason(url):
            continue
        slug = unquote(urlparse(url).path.rstrip('/').split('/')[-1])
        for candidate in (label, slug):
            other = set(tokens(candidate).split())
            overlap = len(words & other) / len(words | other)
            if overlap > best:
                result, best = url, overlap
    return result


def crawl_levels(payload,pool,guard):
    limits = payload.get('priorLimits') or {}
    guard.blocked.update(h for h in limits.get('blocked', []) if isinstance(h,str))
    guard.counts.update({k:v for k,v in limits.get('counts', {}).items() if isinstance(v,int) and 0<v<=DOMAIN_LIMIT})
    lookup = payload.get('publisherLookup') or {}
    try:
        depth = max(1, min(100, int(payload.get('depth', 2))))
    except (TypeError, ValueError):
        depth = 2
    ticker = str(payload.get('ticker') or '').strip().upper()
    targets = {tokens(company_term(str(payload.get('company') or '')))}
    symbols = {tokens(ticker)} if ticker else set()
    # Exchange symbols such as SIE.DE also appear without the venue suffix.
    if re.fullmatch(r'[A-Z]{3,10}\.[A-Z]{1,3}', ticker):
        symbols.add(tokens(ticker.split('.')[0]))
    targets.discard('  ')
    entities = {tokens(v) for v in payload.get('entities', []) if isinstance(v,str) and v.strip()}
    history = {key: i for i, key in enumerate(payload.get('visited') or [])}
    visited = {}
    def fingerprint(url):
        return hashlib.sha256(url.encode()).hexdigest()[:24]

    frontier = {}
    skipped_seeds = {}
    for task in payload.get('tasks') or []:
        tool_id = str(task.get('toolId') or '')
        for raw in task.get('urls') or []:
            try:
                url = clean_url(str(raw), resolve=False)
                reason = skip_reason(url)
                if reason:
                    raise ValueError(reason)
            except (ValueError, TypeError) as exc:
                emit({'type':'error','toolId':tool_id,'url':str(raw),'seed':True,'message':str(exc)})
                continue
            seed = frontier.setdefault(link_key(url), dict(url=url,owners={},parent=url))
            seed['owners'][tool_id] = url

    seen, canonical_pages = set(), set()
    done = failures = skipped = hits = 0
    total = len(frontier) + 4 * (depth - 1)
    spare = pruned = 0
    priorities = [(tokens(w),min(1,abs(v))) for w,v in (payload.get('priorities') or {}).items()
                  if isinstance(v,(int,float)) and v and w.strip()]
    def strength(text):
        normalized = tokens(text)
        return min(3,sum(weight for term,weight in priorities if term in normalized))
    for hop in range(1, depth + 1):
        if not frontier:
            break
        candidates = []
        # Reallocate unused slots to branches with fresh, weighted evidence.
        promising = any(job.get('strength',0)>=.5 for job in frontier.values())
        counts = {'success':0,'limit':4+min(spare,4) if promising else 4}
        emit({'type':'progress','done':done,'total':total,'stage':f'Checking level {hop}/{depth}…'})
        for key,job,future in schedule(pool,frontier,guard,seen,hop,skipped_seeds,counts):
            url = job['url']
            if key in seen:
                continue
            seen.add(key)
            emit({'type':'progress','done':done,'total':total,
                  'stage':f'Level {hop}/{depth} · Page {done+1} of up to {total} · {clip(url)}'})
            started = job['started']
            try:
                fetched, cached = future.result()
                hits += int(cached)
                final = fetched['url']
                final_key = link_key(final)
                visited[fingerprint(url)] = visited[fingerprint(final)] = None
                if final_key != key and final_key in seen:
                    raise SkipPage()
                seen.add(final_key)
                if final_key in frontier:
                    job['owners'].update(frontier[final_key]['owners'])
                if fetched['kind'] == 'html' and re.search(
                        r'<title[^>]*>\s*(access denied|just a moment|sign in to continue|captcha)|subscribe to (continue reading|read the full article)',
                        fetched['text'][:50000], re.I):
                    raise ValueError('Access restricted')
                pages, links = records_from(fetched,job)
                if not cached and fetched.get('cacheable') and pages:
                    cached_page(url, fetched)
                canonical = job.get('canonical') or final
                canonical_key = link_key(canonical)
                if canonical_key in canonical_pages:
                    raise SkipPage()
                canonical_pages.update((key,final_key,canonical_key))
                seen.add(canonical_key)
                visited[fingerprint(canonical)] = None
                if canonical_key in frontier:
                    job['owners'].update(frontier[canonical_key]['owners'])
                if hop == 1:
                    entities.update(first_hop_entities(pages, targets, symbols))
                elapsed = round(time.perf_counter()-started,3)
                for tool_id, origin in job['owners'].items():
                    if lookup:
                        for index,title in lookup.get(tool_id, {}).items():
                            match = matching_article(title,job.get('anchors',{}),origin)
                            if match:
                                emit({'type':'destination','index':index,'url':match})
                        continue
                    for i, page in enumerate(pages):
                        emit({'type':'page','toolId':tool_id,'origin':origin,
                              'seconds':elapsed if i == 0 else 0, **page})
                done += 1
                counts['success'] += 1
                if hop < depth:
                    evidence = strength(' '.join((p.get('title','')+' '+p.get('text','')[:2500]) for p in pages))
                    if pages and all(p.get('age_in_days',0)>30 for p in pages):
                        evidence *= .4
                    for link in links:
                        if not skip_reason(link) and guard.allowed(link):
                            candidates.append((link,job['anchors'].get(link,''),final,job['owners'],evidence,job.get('weak',0)))
            except SkipPage:
                skipped += 1
                if hop == 1:
                    skipped_seeds.update(dict.fromkeys(job['owners'],'Skipped by crawl policy'))
            except Exception as exc:
                failures += 1
                for tool_id in job['owners']:
                    emit({'type':'error','toolId':tool_id,'url':url,'seed':hop==1,
                          'seconds':round(time.perf_counter()-started,3),'message':clip(url)+' · '+short_error(exc)})

        # Rank after the full level so even the last seed can confirm an entity.
        if hop>1:
            spare += 4-counts['success']
        following = {}
        for link,label,parent,owners,evidence,weak in candidates:
            key = link_key(link)
            if key in seen or not guard.allowed(link):
                continue
            score = link_score(link,label,targets,entities,symbols)
            if not score:
                continue
            signal = evidence + strength(label+' '+unquote(urlparse(link).path))
            streak = weak+1 if score<4 and not signal else 0
            if streak>=2:
                pruned += 1
                continue
            entry = following.setdefault(key, dict(url=link, parent=parent, owners={}, score=0, strength=0, weak=streak))
            entry['strength'] = max(signal,entry['strength'])
            entry['weak'] = min(streak,entry['weak'])
            entry['score'] = max(score+signal*2,entry['score'])
            entry['owners'].update(owners)
        def priority(pair):
            entry = pair[1]
            return (-entry['score'], history.get(fingerprint(entry['url']),-1))
        frontier = dict(sorted(following.items(),key=priority))

    stage = f'Read {done} pages · {failures} failed'
    emit({'type':'progress','done':done,'total':max(done,1),'stage':stage})
    emit({'type':'done','pages':done,'cacheHits':hits,'visited':list(visited),'failures':failures,'pruned':pruned,
          'limits':{'blocked':list(guard.blocked),'counts':guard.counts},
          'skipped':skipped,'skippedSeeds':skipped_seeds,'stage':stage})


def self_test():
    html = '''<html><head><title>ASML expands capacity</title>
      <meta name="description" content="ASML expands in Veldhoven">
      </head><body><script>secret()</script><p>Plant update for investors.</p>
      <a href="/investors">Investors</a><a href="https://evil.example/off">Off</a>
      </body></html>'''
    page = parse_html(html, 'https://www.example.com/news')
    assert page['title'] == 'ASML expands capacity', page['title']
    assert 'Plant update' in page['text'], page['text']
    assert 'secret' not in page['text']
    assert page['links'] == ['https://www.example.com/investors'], page['links']
    assert 'Veldhoven' in page['summary']
    assert clean_url('https://example.com/a?utm_source=x&id=2#top', resolve=False) == 'https://example.com/a?id=2'
    try:
        assert_public('127.0.0.1')
    except ValueError:
        pass
    else:
        raise AssertionError('localhost should be blocked')
    feed = '''<?xml version="1.0"?><rss><channel><item>
      <title>Tariff delay</title><link>https://example.com/a</link>
      <pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate>
      <description>Exports &amp; guidance improved.</description>
      </item></channel></rss>'''
    items, links = parse_feed(feed, 'https://example.com/rss')
    assert items[0]['title'] == 'Tariff delay', items
    assert 'guidance' in items[0]['text']
    assert links == ['https://example.com/a'], links
    print('self-test ok')


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', line_buffering=True)
    if '--self-test' in sys.argv:
        self_test()
        return
    raw = sys.stdin.buffer.read()
    payload = json.loads(raw.decode('utf-8') or '{}')
    if crawl(payload):
        # This one-shot subprocess has flushed its final NDJSON record. Do not
        # let interpreter shutdown join workers stuck inside the OS resolver.
        sys.stdout.flush()
        os._exit(0)


if __name__ == '__main__':
    main()
