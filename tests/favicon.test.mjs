import test from 'node:test'
import assert from 'node:assert/strict'
import { siteIcons, cacheableIcon } from '../src/lib/favicon.ts'

test('tabs and links use the same site icon without page details', () => {
  const page = 'https://News.Example.org/article?key=private#item'
  const root = 'https://news.example.org/favicon.ico'
  assert.deepEqual(siteIcons({ url: page }), [root])
  assert.deepEqual(siteIcons({ uri: page }), [root])
  assert.deepEqual(siteIcons({ url: page, favIconUrl: root }), [root])
  const saved = 'https://cdn.example.org/logo.png'
  assert.deepEqual(siteIcons({ url: page, favIconUrl: saved }), [saved, root])
})

test('non-web links have no favicon and unsafe saved URLs are ignored', () => {
  for (const uri of ['mailto:a@example.org', 'javascript:void(0)', 'https://user:pass@example.org', 'https://localhost:8001', 'https://127.0.0.1/', 'bad']) {
    assert.deepEqual(siteIcons({ uri }), [])
  }
  assert.deepEqual(siteIcons({ url: 'https://example.org', favIconUrl: 'file:///foo' }), ['https://example.org/favicon.ico'])
})

test('only public HTTPS raster icon URLs without query parameters go to the cache', () => {
  assert.ok(cacheableIcon('https://icons.duckduckgo.com/ip3/example.org.ico'))
  for (const src of ['https://example.org/a.png?key=1', 'https://example.org/a.svg', 'https://localhost/a.ico', 'https://127.0.0.1/a.png', 'http://example.org/a.ico']) {
    assert.equal(cacheableIcon(src), false)
  }
})
