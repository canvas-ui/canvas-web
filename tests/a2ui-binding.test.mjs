import test from 'node:test'
import assert from 'node:assert/strict'
import { MessageProcessor, NodeResolver } from '@a2ui/web_core'
import { basicCatalog } from '@a2ui/web_core/v1_0'
import { A2UI_VERSION, CANVAS_A2UI_CATALOG_ID } from '@augmentd-labs/canvas-protocol'

test('A2UI resolves @path using the installed schema library and updates an existing node', () => {
  const catalog = basicCatalog.derive({ catalogId: CANVAS_A2UI_CATALOG_ID })
  const processor = new MessageProcessor([catalog])
  const send = operation => processor.processMessages([{ version: A2UI_VERSION, ...operation }])
  const surfaceId = 'surface'
  send({ createSurface: { surfaceId, catalogId: catalog.id, components: [
    { id: 'root', component: 'Text', text: { '@path': '/weather' } },
  ], dataModel: { weather: 'Nice 18°C' } } })
  const resolver = new NodeResolver(processor.model.surfacesMap.get(surfaceId), catalog)
  try {
    const node = resolver.rootNode.value
    assert.equal(node.props.value.text.value, 'Nice 18°C')
    send({ updateDataModel: { surfaceId, path: '/weather', value: 'Nice 23°C' } })
    assert.equal(node.props.value.text.value, 'Nice 23°C')
  } finally {
    resolver.dispose()
    processor.dispose()
  }
})
