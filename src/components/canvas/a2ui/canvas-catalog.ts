// The Canvas A2UI catalog: the A2UI basic catalog plus the Canvas components,
// under the catalog id of canvas-protocol.
import type { ReactCatalogComponent } from '@a2ui/react'
import type { Catalog } from '@a2ui/web_core'
import { basicCatalog } from '@a2ui/web_core/v1_0'
import { CANVAS_A2UI_CATALOG_ID } from '@augmentd-labs/canvas-protocol'
import { Chart, DataSource, Metric, MapComponent, Weather } from './live-components'
import { Approval, Drawing, EmailReply, ImageGallery, MediaPlayer, McpApp } from './active-components'
import { DataTable, DocumentList, EmailList } from './canvas-components'

/** The basic catalog's components and functions, plus Canvas components, under the Canvas catalog id. */
export const canvasCatalog = basicCatalog.derive({
  catalogId: CANVAS_A2UI_CATALOG_ID,
  components: [...basicCatalog.components.keys(), EmailList, DocumentList, DataTable, Approval, Drawing, EmailReply, ImageGallery, MediaPlayer, McpApp, Chart, DataSource, Metric, MapComponent, Weather],
}) as unknown as Catalog<ReactCatalogComponent>
