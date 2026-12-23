import { chromium } from 'playwright'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

// Silence in a PCM WAV container lets the browser exercise real playback offline.
const wav = Buffer.alloc(44 + 160000, 128)
wav.write('RIFF')
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(8000, 24)
wav.writeUInt32LE(8000, 28)
wav.writeUInt16LE(1, 32)
wav.writeUInt16LE(8, 34)
wav.write('data', 36)
wav.writeUInt32LE(wav.length - 44, 40)

const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  optimizeDeps: {
    include: [
      '@modelcontextprotocol/ext-apps/app-bridge',
      'leaflet',
      '@excalidraw/excalidraw',
      'echarts/core',
      'echarts/charts',
      'echarts/components',
      'echarts/renderers',
    ],
  },
})
const b = await chromium.launch()
try {
  await server.listen()
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  p.setDefaultTimeout(15000)
  const calls = [],
    states = {},
    errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.stack.slice(0, 600))
  })
  p.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 200))
  })
  await p.addInitScript(
    () => window === window.top && localStorage.setItem('authToken', 'canvas-dummy-local-token'),
  )
  const tile = (color) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`
  await p.route('https://tile.openstreetmap.org/**', (r) =>
    r.fulfill({ contentType: 'image/svg+xml', body: tile('gray') }),
  )
  await p.route('**/v1/forecast*', (r) =>
    r.fulfill({ json: { current: { temperature_2m: 18, wind_speed_10m: 5 } } }),
  )
  let savedDrawing, suggest
  await p.routeWebSocket('**/socket.io/**', socket => {
    socket.send('0' + JSON.stringify({ sid: 'sketch', upgrades: [], pingInterval: 30000, pingTimeout: 20000 }))
    socket.onMessage(message => {
      if (message.startsWith('40')) socket.send('40{"sid":"sketch"}')
      if (!message.startsWith('42["subscribe"')) return
      const shapes = [{ type: 'rectangle', x: 200, y: 200, text: 'Agent box' }, { type: 'arrow', x: 360, y: 240, width: 80, height: 0 }]
      suggest = batch => socket.send('42' + JSON.stringify(['drawing.suggested', { documentId: 7, shapes: batch }]))
      suggest(shapes)
    })
  })
  await p.route('**/rest/**', (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname,
      id = path.split('/').pop()
    let payload = {}
    if (path.endsWith('/12/content'))
      return r.fulfill({
        contentType: 'text/html',
        body: `<body><script>
addEventListener('message',e=>{
 if(e.data.id===1) parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*')
 if(e.data.method==='ui/notifications/tool-input') document.body.innerText='App '+e.data.params.arguments.temp
})
parent.postMessage({jsonrpc:'2.0',id:1,method:'ui/initialize',params:{appInfo:{name:'example',version:'1.0'},appCapabilities:{},protocolVersion:'2026-01-26'}},'*')
</script>`,
      })
    if (id === 'thumbnail')
      return r.fulfill({ contentType: 'image/svg+xml', body: tile(path.includes('/3/') ? 'red' : 'green') })
    if (path.endsWith('/content')) return r.fulfill({ body: wav, contentType: 'audio/wav' })
    if (path.includes('/documents/') && +id)
      payload = {
        id: +id,
        schema: 'data/schema/file',
        data: { title: 'Track ' + id },
        metadata: { contentType: +id < 3 ? 'audio/wav' : 'image/svg+xml', title: 'Track ' + id },
      }
    if (id === '7') payload = {
      id: 7, schema: 'data/schema/drawing', data: { title: 'Board', scene: JSON.stringify({
        type: 'excalidraw', version: 2, elements: [{ id: 'user', type: 'ellipse', x: 0, y: 0, width: 100, height: 50 }],
      }) },
    }
    if (id === 'blobs') payload = { url: 'stored://preview', size: req.postDataBuffer().length }
    if (id === 'documents' && req.method() === 'PUT') savedDrawing = req.postDataJSON().documents[0]
    if (path.endsWith('/accounts')) payload = [{ driver: 'imap', address: 'me@example.org', canSend: true }]
    if (path.includes('reply-target'))
      payload = { driver: 'imap', address: 'me@example.org', recipients: { to: ['test@example.org'], cc: [] } }
    if (id.startsWith('pa_'))
      payload = {
        actionId: id,
        status: states[id] || 'pending',
        title: 'Question ' + id,
        actions: [],
        editable: [],
      }
    if (id === 'decisions' || id === 'send') {
      const body = req.postDataJSON()
      calls.push(body)
      if (id === 'decisions') {
        const actionId = (body.approve || body.decline)[0]
        states[actionId] = body.approve ? 'approved' : 'declined'
        payload = { results: [{ actionId, status: states[actionId] }] }
      } else payload = { status: 'accepted', requestId: body.requestId }
    }
    return r.fulfill({ json: { status: 'success', statusCode: 200, payload } })
  })
  await p.goto(server.resolvedUrls.local[0] + 'tests/browser/a2ui.html')
  await p.getByText('18 °C · Wind 5 km/h').waitFor()
  await p.locator('img[alt="image-3"]').waitFor()
  await p.locator('img[alt="image-4"]').waitFor()
  await p.locator('.leaflet-control-zoom-in').tap()
  await p.getByText('Open sandboxed app', { exact: false }).tap()
  await p.frameLocator('iframe').getByText('App 18').waitFor()
  await p.getByLabel('Next', { exact: true }).tap()
  await p.waitForFunction(() => document.querySelector('audio')?.currentSrc.includes('/2/'))
  await p.getByText('Approve', { exact: true }).first().tap()
  await p.getByText('approved', { exact: true }).waitFor()
  await p.getByText('Reject', { exact: true }).last().tap()
  await p.getByText('declined', { exact: true }).waitFor()
  const body = p.getByLabel('Reply body')
  assert.equal(await body.inputValue(), 'Prepared reply')
  await body.fill('My edited reply')
  await p.getByLabel('Cc', { exact: true }).fill('cc@example.org')
  await p.getByLabel('Bcc', { exact: true }).fill('bcc@example.org')
  await p.locator('figure svg').first().waitFor()
  await p.evaluate(() => window.draw(27))
  await p.waitForFunction(() => document.querySelector('audio')?.currentTime > 0)
  await p.frameLocator('iframe').getByText('App 27').waitFor()
  assert.equal(await body.inputValue(), 'My edited reply')
  assert.ok(await p.getByText('Test track', { exact: true }).count())
  await p.getByText('Send', { exact: true }).tap()
  await p.getByText('Reply sent.').waitFor()

  assert.equal(calls.length, 3)
  assert.equal(calls[2].text, 'My edited reply')
  assert.equal(calls[2].bcc[0], 'bcc@example.org')
  assert.equal(calls[2].cc[0], 'cc@example.org')
  assert.deepEqual(states, { pa_123: 'approved', pa_456: 'declined' })
  assert.equal(await p.locator('figure svg').count(), 6)
  assert.ok(await p.locator('figure svg path').count())
  await p.getByText('Edit drawing · Board').tap()
  await p.getByText('Insert (2)').tap()
  suggest([{ type: 'text', x: 0, y: 0, text: 'Discard me' }])
  await p.getByText('Dismiss', { exact: true }).tap()
  assert.equal(savedDrawing, undefined)
  await p.getByRole('button', { name: 'Save', exact: true }).tap()
  await p.getByText('Edit drawing · Board').waitFor()
  await p.locator('.excalidraw').waitFor({ state: 'detached' })
  const { elements } = JSON.parse(savedDrawing.data.scene)
  assert.ok(!elements.some(el => el.text === 'Discard me'))
  assert.ok(elements.some(el => el.id === 'user'))
  assert.ok(elements.some(el => el.text === 'Agent box'))
  assert.equal(elements.filter(el => el.type === 'arrow').length, 1)
  assert.equal(savedDrawing.locations[0].url, 'stored://preview')
  await p.evaluate(() => window.draw(28, false))
  await p.getByText('Sign in to reply.').waitFor()
  assert.equal(await p.getByText('Approve', { exact: true }).count(), 0)
  assert.deepEqual(errors, [])
} finally {
  await b.close()
  await server.close()
}
