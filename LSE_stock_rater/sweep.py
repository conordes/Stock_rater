"""Read sweeper links on this machine and print one JSON object per line.

The local server starts this script. It fetches each http(s) link, follows a
limited number of same-site links, and extracts readable text for the tree.
"""

import hashlib
import ipaddress
import json
import re
import socket
import sys
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import urllib.error
import urllib.request
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse
from xml.etree import ElementTree

MAX_BYTES = 1_000_000
MAX_ITEMS = 15
SKIP_TAGS = {'script', 'style', 'svg', 'template'}
SKIP_EXT = ('.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.pdf', '.zip',
            '.mp4', '.mp3', '.css', '.js', '.ico', '.woff', '.woff2')
TRACKING_PARAMS = {
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'ref', 'fbclid'
}
HOST_OK = {}
LAST_HIT = {}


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

    def handle_starttag(self, tag, attrs):
        attrs = {key.lower(): value or '' for key, value in attrs}
        if tag in SKIP_TAGS:
            self.skip += 1
            return
        if self.skip:
            return
        if tag == 'title':
            self.in_title = True
        if tag == 'meta':
            name = (attrs.get('property') or attrs.get('name') or '').lower()
            if name:
                self.metas[name] = attrs.get('content', '')
        if tag == 'a' and attrs.get('href'):
            self.hrefs.append(attrs['href'])
        if tag == 'time' and attrs.get('datetime'):
            self.dates.append(attrs['datetime'])
        if tag in {'p', 'br', 'li', 'h1', 'h2', 'h3', 'h4', 'tr', 'div', 'section'}:
            self.text_parts.append('\n')

    def handle_endtag(self, tag):
        if tag in SKIP_TAGS and self.skip:
            self.skip -= 1
            return
        if tag == 'title':
            self.in_title = False

    def handle_data(self, data):
        if self.skip:
            return
        if self.in_title:
            self.title_parts.append(data)
        else:
            self.text_parts.append(data)


def host_key(url):
    host = (urlparse(url).hostname or '').lower().removeprefix('www.')
    return host


def pace_host(url):
    host = host_key(url)
    min_gap = 5.0 if 'gdeltproject.org' in host else 0.75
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
    parts = urlparse((url or '').strip())
    if parts.scheme not in {'http', 'https'}:
        raise ValueError('Only http and https links can be read')
    if parts.username or parts.password:
        raise ValueError('Links with a password are blocked')
    if not parts.hostname:
        raise ValueError('That link has no site name')
    if resolve:
        assert_public(parts.hostname)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k.lower() not in TRACKING_PARAMS and not k.lower().startswith('utm_')]
    authority = parts.netloc.lower()
    if (parts.scheme, parts.port) in {('https', 443), ('http', 80)}:
        authority = authority.rsplit(':', 1)[0]
    return parts._replace(netloc=authority, path=parts.path or '/', query=urlencode(sorted(query)), fragment='').geturl()


class Guard(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        clean_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = urllib.request.build_opener(Guard)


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


def read_limited(response):
    chunks = []
    total = 0
    while total < MAX_BYTES:
        block = response.read(min(65536, MAX_BYTES - total))
        if not block:
            break
        chunks.append(block)
        total += len(block)
    return b''.join(chunks)


def fetch(url):
    pace_host(url)
    request = urllib.request.Request(url, headers={
        'User-Agent': 'StockRater/1.0 local research viewer',
        'Accept': 'text/html,application/xhtml+xml,application/xml,application/json,text/plain;q=0.9,*/*;q=0.1'
    })
    with OPENER.open(request, timeout=12) as response:
        final = clean_url(response.geturl())
        raw = read_limited(response)
        if b'\x00' in raw[:800]:
            raise ValueError('This file is not a text page')
        charset = response.headers.get_content_charset() or 'utf-8'
        text = raw.decode(charset, errors='replace')
        kind = classify(response.headers.get('Content-Type', ''), text)
        return {'url': final, 'text': text, 'kind': kind,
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


def parse_html(text, url):
    stripped = re.sub(r'<(script|style|svg|template)\b[^>]*>.*?</\1>', ' ', text, flags=re.I | re.S)
    parser = PageParser()
    parser.feed(stripped)
    parser.close()
    title = tidy(' '.join(parser.title_parts))[:180] or host_key(url) or 'Page'
    body = tidy(''.join(parser.text_parts))
    summary = (parser.metas.get('description') or parser.metas.get('og:description') or '').strip()
    keys = ('article:published_time', 'pubdate', 'date', 'dc.date', 'article:modified_time', 'og:updated_time')
    date = (first_date(*(parser.metas.get(k) for k in keys))
            or first_date(*structured_dates(text)) or first_date(*parser.dates))
    links = []
    unique = set()
    for href in parser.hrefs:
        if href.startswith(('#', 'mailto:', 'javascript:', 'data:')):
            continue
        try:
            absolute = clean_url(urljoin(url, href), resolve=False)
        except ValueError:
            continue
        path = urlparse(absolute).path.lower()
        if path.endswith(SKIP_EXT) or host_key(absolute) != host_key(url):
            continue
        if absolute not in unique:
            unique.add(absolute)
            links.append(absolute)
    return {
        'title': title,
        'text': body or summary or title,
        'summary': tidy(summary)[:300],
        'date': date,
        'links': links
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
            elif name == 'link' and not link:
                link = child.attrib.get('href') or value
        item_url = url
        if link:
            try:
                item_url = clean_url(urljoin(url, link))
            except ValueError:
                item_url = url
        if host_key(item_url) == host_key(url) and item_url not in links and not urlparse(item_url).path.lower().endswith(SKIP_EXT):
            links.append(item_url)
        if title or summary:
            items.append({
                'title': title or 'Headline',
                'url': item_url,
                'date': date,
                'text': summary or title,
                'summary': (summary or '')[:300],
                'kind': 'headline',
                'hop': 1
            })
        if len(items) >= MAX_ITEMS:
            break
    return items, links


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
    now = datetime.now(timezone.utc)
    for record in records:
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
        page = parse_html(text, url)
        body = page['text']
        if hop > 1:
            body = 'Linked from ' + job['parent'] + '\n\n' + body
        return [{
            'title': page['title'],
            'url': url,
            'date': page['date'],
            'text': body,
            'summary': page['summary'],
            'kind': 'page',
            'hop': hop
        }], page['links']
    if kind == 'xml':
        try:
            items, links = parse_feed(text, url)
        except ElementTree.ParseError:
            items, links = [], []
        if items:
            return items, links
    if kind == 'json':
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            data = None
        if data is not None:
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
    if hop > 1:
        body = 'Linked from ' + job['parent'] + '\n\n' + body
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


def crawl(payload):
    depth = payload.get('depth') or 1
    try:
        depth = max(1, min(100, int(depth)))
    except (TypeError, ValueError):
        depth = 1
    # All configured seeds refresh. The rest of the budget grows with depth.
    history = {key: i for i, key in enumerate(payload.get('visited') or [])}
    visited = {}
    def fingerprint(url):
        return hashlib.sha256(url.encode()).hexdigest()[:24]

    frontier = {}
    for task in payload.get('tasks') or []:
        tool_id = str(task.get('toolId') or '')
        for raw in task.get('urls') or []:
            try:
                url = clean_url(str(raw))
            except (ValueError, TypeError) as exc:
                emit({'type':'error', 'toolId':tool_id, 'url':str(raw), 'seed':True, 'message':str(exc)})
                continue
            frontier.setdefault(url, {'owners':{}, 'parent':url})['owners'][tool_id] = url

    seen = set()
    done = failures = 0
    remaining = 4 * (depth - 1)
    total = len(frontier) + remaining
    for hop in range(1, depth + 1):
        if not frontier or (hop > 1 and not remaining):
            break
        following = {}
        # Prefer unseen links, then the least recently read. Equal priorities keep page order.
        order = sorted(frontier, key=lambda url: history.get(fingerprint(url), -1)) if hop > 1 else frontier
        for url in order:
            if hop > 1 and not remaining:
                break
            if url in seen:
                continue
            seen.add(url)
            if hop > 1:
                remaining -= 1
            job = frontier[url]
            job.update(url=url, hop=hop, seed=hop == 1)
            emit({'type':'progress', 'done':done+failures, 'total':total,
                  'stage':f'Level {hop}/{depth} · Page {done+failures+1} of up to {total} · {clip(url)}'})
            started = time.perf_counter()
            try:
                assert_public(urlparse(url).hostname)
                fetched = fetch(url)
                final = fetched['url']
                visited[fingerprint(url)] = None
                visited[fingerprint(final)] = None
                if final != url and final in seen:
                    continue
                seen.add(final)
                if final in frontier:
                    job['owners'].update(frontier[final]['owners'])
                pages, links = records_from(fetched, job)
                elapsed = round(time.perf_counter() - started, 3)
                for tool_id, origin in job['owners'].items():
                    for index, page in enumerate(pages):
                        emit({'type':'page','toolId':tool_id,'origin':origin,
                              'seconds':elapsed if index == 0 else 0, **page})
                done += 1
                if hop < depth and remaining:
                    for link in links:
                        if link in seen or link in frontier:
                            continue
                        for tool_id, origin in job['owners'].items():
                            if host_key(link) == host_key(origin):
                                following.setdefault(link, {'owners':{},'parent':final})['owners'][tool_id] = origin
            except Exception as exc:
                failures += 1
                for tool_id in job['owners']:
                    emit({'type':'error','toolId':tool_id,'url':url,'seed':hop==1,
                          'seconds':round(time.perf_counter()-started,3),'message':clip(url)+' · '+short_error(exc)})
        frontier = following
    stage = f'Read {done} pages · {failures} failed'
    emit({'type':'progress','done':done+failures,'total':max(done+failures,1),'stage':stage})
    emit({'type':'done','pages':done,'visited':list(visited),'failures':failures,'stage':stage})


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
    crawl(payload)


if __name__ == '__main__':
    main()
