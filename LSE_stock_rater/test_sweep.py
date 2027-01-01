import json
import io
import time
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import sweep


class CrawlTests(unittest.TestCase):
    root = 'https://example.org/'

    def test_pasted_urls(self):
        target = 'https://example.org/article_(part)'
        for raw in ('[Read]('+target+')', target+']('+target, '[Read](<'+target+'>)', target):
            self.assertEqual(sweep.clean_url(raw, resolve=False), target)

    def test_gdelt_only(self):
        url = 'https://api.gdeltproject.org/api/v2/doc/doc?query=trade'
        clean = sweep.clean_url(url, resolve=False)
        self.assertEqual(clean, url.split('?')[0]+'?maxrecords=25&query=trade&timespan=3d')
        self.assertEqual(sweep.clean_url(clean, resolve=False), clean)
        custom = sweep.clean_url(url+'&timespan=1d&maxrecords=7', resolve=False)
        self.assertTrue(custom.endswith('?maxrecords=7&query=trade&timespan=1d'))
        self.assertEqual(sweep.request_timeout(clean), 12)
        other = 'https://api.gdeltproject.org.example.org/?query=trade'
        self.assertEqual(sweep.clean_url(other, resolve=False), other)
        self.assertEqual(sweep.request_timeout(other), 5)

    def test_tls_verification(self):
        for modules in ({}, {'certifi': None}):
            with patch.dict('sys.modules', modules):
                context = sweep.tls_context()
                self.assertTrue(context.check_hostname)
                self.assertEqual(context.verify_mode, sweep.ssl.CERT_REQUIRED)

    def setUp(self):
        self.enterContext(patch.object(sweep,'CACHE_PATH',None))

    def collect(self, pages, seeds=None, depth=2):
        self.calls, self.messages = [], []

        def read(url, guard):
            self.calls.append(url)
            entry = pages.get(url, '<p>Acme results</p>')
            if entry == 'timeout':
                raise TimeoutError()
            if isinstance(entry, int):
                raise HTTPError(url, entry, 'blocked', {}, None)
            return dict(url=url, text=entry, kind=sweep.classify('', entry))

        with patch.object(sweep, 'assert_public'), patch.object(sweep, 'pace_host'), \
                patch.object(sweep, 'fetch', read), patch.object(sweep, 'emit', self.messages.append):
            sweep.crawl(dict(company='Acme', ticker='ACM', depth=depth,
                             tasks=[dict(toolId='a', urls=seeds or [self.root])]))
        return [m for m in self.messages if m['type'] == 'page']

    def test_body_and_priority(self):
        menus = ''.join(f'<{tag}><a href="/acme-{tag}">Acme</a></{tag}>'
                        for tag in ['nav', 'aside', 'header', 'footer'])
        page = '<html lang="en-US">' + menus + '''<a href="/acme-menu">Acme</a><article>
          <a href="/shortage">Shortage</a><a href="/partner">TSMC</a>
          <a href="/story">ACM</a><a href="/acme-results/?prefLang=nl&utm_x=z#news"><b>Acme</b></a>
          <a href="/acme-results?prefLang=pl">Acme</a></article></html>'''
        second = 'https://other.org/'
        self.collect({self.root:page,second:'<html><title>Acme supplier TSMC</title></html>'},
                     ['[Label](https://example.org/?prefLang=fr)',second])
        self.assertCountEqual(self.calls[:2], [self.root,second])
        self.assertEqual(self.calls[2:], [self.root+'acme-results',self.root+'story',self.root+'partner'])

    def test_canonical_and_language(self):
        pages = {self.root+'a':'<html><link rel="canonical" href="/article"></html>',
                 self.root+'b':'<html><link rel="canonical" href="/article/?utm_source=z"></html>',
                 self.root+'c':'<html lang="nl"><a href="/acme-more">Acme</a></html>'}
        self.assertEqual(len(self.collect(pages,list(pages))),1)
        self.assertEqual(len(self.calls),3)
        self.assertEqual(self.messages[-1]['failures'],0)

    def test_feeds(self):
        target = 'https://publisher.org/article'
        for document in [
            f'<rss><channel><link>{self.root}home</link><item><title>Acme</title><link>{target}</link></item></channel></rss>',
            f'<feed><entry><title>Acme</title><link rel="self" href="/self"/><link href="{target}"/></entry></feed>',
            json.dumps(dict(home_page_url=self.root+'home',items=[dict(title='Acme',url=target)]))
        ]:
            self.collect({self.root:document})
            self.assertEqual(self.calls,[self.root,target])

    def test_breaker_and_cap(self):
        seeds = [self.root+str(i) for i in range(1050)]
        other = 'https://other.org/'
        for code in (403,429,'timeout'):
            self.collect({seeds[0]:code},seeds+[other])
            self.assertCountEqual(self.calls,[seeds[0],other])
            self.assertEqual(sum(m['type']=='error' for m in self.messages),1)
        self.collect({},seeds)
        self.assertEqual(len(self.calls),10)

    def test_body_only(self):
        html = '''<html><header>strike</header><script>earnings</script><style>sale</style>
        <aside>stock</aside><nav>forecast</nav><footer>sales</footer>
        <main><div id="cookie-banner"><p>recall</p></div><article>Acme expands</article></main></html>'''
        self.assertEqual(sweep.parse_html(html,self.root)['text'],'Acme expands')

    def test_article_body_and_publisher_lookup(self):
        title = 'Acme announces new factory in Germany'
        target = self.root+'factory'
        self.assertEqual(sweep.matching_article(title, {target:title}, self.root), target)
        self.assertIsNone(sweep.matching_article(title, {target:'Other factory news'}, self.root))
        self.assertIsNone(sweep.matching_article(title, {'https://other.org/story':title}, self.root))
        html = '<title>Acme</title><header>recall</header><main><article><p>Expansion&nbsp;&amp; investment.</p></article></main>'
        rows,_ = sweep.records_from(dict(url=target,kind='html',text=html),dict(hop=1))
        self.assertEqual(rows[0]['body_text'],'Expansion & investment.')
        self.assertEqual(rows[0]['content_source'],'full_text')
        self.assertFalse(sweep.parse_html(html,'https://news.google.com/rss/articles/X')['text'])

    def test_limits_and_ttl(self):
        body = io.BytesIO(b'x'*300000)
        self.assertEqual(len(sweep.read_limited(body,time.monotonic()+5)),204800)
        with self.assertRaises(TimeoutError):
            sweep.read_limited(body,time.monotonic()-1)
        with tempfile.TemporaryDirectory() as folder, patch.object(sweep,'CACHE_PATH',folder+'/cache.sqlite'):
            page = {'url':self.root,'text':'test'}
            sweep.cached_page(self.root,page)
            self.assertEqual(sweep.cached_page(self.root),page)
            with patch.object(sweep.time,'time',return_value=time.time()+901):
                self.assertIsNone(sweep.cached_page(self.root))

    def test_parallel_hosts_and_spacing(self):
        times = []
        barrier = threading.Barrier(2,timeout=2)
        def read(url,guard):
            if url.startswith(self.root):
                times.append(time.monotonic())
            if not url.endswith('second'):
                barrier.wait()
            return dict(url=url,text='Acme',kind='text')
        with patch.object(sweep,'assert_public'), patch.object(sweep,'fetch',read), patch.object(sweep,'emit') as emit:
            sweep.crawl({'tasks':[{'urls':[self.root,self.root+'second','https://other.org/']}]})
            self.assertEqual(emit.call_args.args[0]['pages'],3)
        self.assertGreaterEqual(times[1]-times[0],.49)

    def test_stalled_request_does_not_hold_up_completion(self):
        gate = threading.Event()
        def stalled(url,guard):
            gate.wait(2)
            raise TimeoutError()
        with patch.object(sweep,'TIMEOUT',.1), patch.object(sweep,'assert_public'), \
                patch.object(sweep,'pace_host'), patch.object(sweep,'fetch',stalled), patch.object(sweep,'emit') as emit:
            try:
                start = time.monotonic()
                sweep.crawl({'tasks':[{'urls':[self.root]}]})
                self.assertLess(time.monotonic()-start,1)
                self.assertEqual(emit.call_args.args[0]['failures'],1)
            finally:
                gate.set()


if __name__ == '__main__':
    unittest.main()
