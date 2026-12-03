import test from 'node:test'
import assert from 'node:assert/strict'
import { backendUploadTarget, backendUploadKey, numberedFilename, backendUploadRoots, backendUploadLabel, isBackendUploadPath, saveDestinations, takesUploads } from '../src/lib/backend-upload.ts'

const home = { driver: 'file', address: 'workspace:home', enabled: true, treePath: '/workspace/home', capabilities: { upload: true }, config: {} }
const mount = { ...home, address: 'photos', treePath: '/device/laptop/photos' }

test('uploads resolve the exact backend and preserve nested, Unicode folder names', () => {
  assert.deepEqual(backendUploadTarget('/workspace/home/Reports/Septembre été', [home]), {
    driver: 'file', address: 'workspace:home', key: 'Reports/Septembre été',
  })
  assert.equal(backendUploadTarget('/device/laptop/photos/2026', [mount]).key, '2026')
  assert.equal(backendUploadTarget('/workspace/home', [home]).key, '')
  assert.equal(backendUploadKey('Reports/été', 'notes #1.json'), 'Reports/été/notes #1.json')
})

test('structural nodes, sibling prefixes and non-writable backends cannot receive uploads', () => {
  for (const path of ['/', '/workspace', '/workspace/home-other', '/device/laptop']) {
    assert.throws(() => backendUploadTarget(path, [home, mount]))
  }
  for (const patch of [{ enabled: false }, { config: { readOnly: true } }, { capabilities: {} }, { capabilities: { upload: false } }]) {
    assert.throws(() => backendUploadTarget('/workspace/home', [{ ...home, ...patch }]))
  }
})

test('filenames and folder paths cannot smuggle traversal or path separators', () => {
  for (const filename of ['', '.', '..', '../secret', 'a/b', 'a\\b', 'bad\0name']) {
    assert.throws(() => backendUploadKey('folder', filename))
  }
  assert.throws(() => backendUploadTarget('/workspace/home/../data', [home]))
  assert.throws(() => backendUploadKey('../data', 'file.txt'))
})

test('a taken name gets a number before its extension', () => {
  assert.equal(numberedFilename('report.pdf', 0), 'report.pdf')
  assert.equal(numberedFilename('report.final.pdf', 2), 'report.final (2).pdf')
  assert.equal(numberedFilename('README', 1), 'README (1)')
  assert.equal(numberedFilename('.env', 1), '.env (1)')
})

test('an upload picker lists the backends that take files, each with its own folders', () => {
  const folder = (name, children = []) => ({ id: name, type: 'directory', name, label: name, description: '', color: null, children })
  const tree = folder('/', [
    folder('workspace', [folder('home', [folder('Invoices', [folder('2026')])]), folder('data')]),
    folder('device', [folder('laptop', [folder('photos')])]),
    folder('imap', [folder('me@example.com', [folder('INBOX')])]),
  ])
  const bucket = { driver: 's3', address: 'archive', enabled: true, treePath: '/s3/archive', capabilities: { upload: true }, config: { label: 'Archive bucket' } }
  const roots = backendUploadRoots(tree, [
    home, mount, bucket,
    { ...home, address: 'workspace:data', driver: 'cacache', treePath: '/workspace/data', capabilities: { upload: true, blobs: true } },
    { ...home, address: 'nas', treePath: '/device/nas/share', capabilities: { upload: false } },
    { driver: 'imap', address: 'me@example.com', enabled: true, treePath: '/imap/me@example.com', capabilities: {} },
  ])
  assert.deepEqual(roots.map(root => [root.path, root.parentPath, root.node.name, root.node.label]), [
    ['/workspace/home', '/workspace', 'home', 'workspace:home'],
    ['/device/laptop/photos', '/device/laptop', 'photos', 'photos'],
    ['/s3/archive', '/s3', 'archive', 'Archive bucket'],
  ])
  assert.equal(backendUploadLabel('/s3/archive/Invoices/2026', roots), 'Archive bucket/Invoices/2026')
  assert.equal(backendUploadLabel('/workspace/home', roots), 'workspace:home')
  assert.deepEqual(roots[0].node.children.map(child => child.name), ['Invoices'])
  assert.deepEqual(roots[2].node.children, [], 'a backend with nothing mirrored yet is still a destination')
  assert.ok(roots[2].node.metadata.ui.icon, 'roots carry the backend icon')
  assert.deepEqual(backendUploadRoots(null, [home]).map(root => root.path), ['/workspace/home'], 'listed before the tree has loaded')

  assert.equal(isBackendUploadPath('/workspace/home', roots), true)
  assert.equal(isBackendUploadPath('/workspace/home/Invoices/2026', roots), true)
  for (const path of ['/', '/workspace', '/workspace/home-other', '/workspace/data', '/imap/me@example.com/INBOX']) {
    assert.equal(isBackendUploadPath(path, roots), false, path)
  }
  // Every listed path is one the upload itself accepts.
  for (const root of roots) assert.doesNotThrow(() => backendUploadTarget(`${root.path}/New folder`, [home, mount, bucket]))
})

test('content stores and read-only backends take no direct uploads', () => {
  assert.equal(takesUploads(home), true)
  assert.equal(takesUploads({ ...home, capabilities: { upload: true, blobs: true } }), false)
  assert.equal(takesUploads({ ...home, capabilities: {} }), false)
})

test('picked destinations: a backend folder takes the upload, tree paths get the documents filed', () => {
  const context = { treeName: 'context', path: '/Invoices/2026/12' }
  const directory = { treeName: 'directory', path: '/Archive' }
  const backend = { treeName: 'backends', path: '/workspace/home/Scans' }
  assert.deepEqual(saveDestinations([context, backend, directory]), { saveTo: backend, fileUnder: [context, directory] })
  assert.deepEqual(saveDestinations([context, directory]), { saveTo: context, fileUnder: [directory] })
  assert.deepEqual(saveDestinations([backend]), { saveTo: backend, fileUnder: [] })
})
