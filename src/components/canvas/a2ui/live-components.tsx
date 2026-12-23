import { lazy, Suspense, useEffect, useState } from 'react'
import { z } from 'zod'
import { createComponentImplementation } from '@a2ui/react'
import { DynamicStringSchema, DynamicValueSchema, WeightSchema } from '@a2ui/web_core/v1_0'
import { getDocumentDisplayInfo } from '@/lib/document-display'
import { useSurfaceCanvas } from './surface-canvas'

const ChartView = lazy(() => import('./ChartView'))
const LocationMap = lazy(() => import('./LocationMap'))
const weight = WeightSchema.optional()
const kind = z.enum(['bar', 'line', 'scatter', 'pie', 'graph', 'heatmap'])
const points = z
  .array(z.object({ label: z.string(), value: z.number().finite(), group: z.string().optional() }))
  .max(1000)
const string = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')

export const Chart = createComponentImplementation(
  {
    name: 'Chart',
    schema: z.object({ kind, points: DynamicValueSchema, title: DynamicStringSchema.optional(), weight }),
  },
  ({ props }) => {
    const data = points.safeParse(props.points)
    const type = kind.safeParse(props.kind)
    if (!data.success || !type.success) return <p>Expected a chart type and up to 1000 label/value pairs.</p>
    if (['graph', 'heatmap'].includes(type.data) && data.data.some((p) => !p.group))
      return <p>Each point needs a group.</p>
    return (
      <figure className="min-w-0">
        <figcaption className="font-medium">{string(props.title)}</figcaption>
        <Suspense fallback="Loading chart…">
          {data.data.length ? <ChartView kind={type.data} points={data.data} /> : 'No points yet.'}
        </Suspense>
      </figure>
    )
  },
)

export const Metric = createComponentImplementation(
  {
    name: 'Metric',
    schema: z.object({
      label: DynamicStringSchema,
      value: DynamicValueSchema,
      trend: DynamicStringSchema.optional(),
      history: DynamicValueSchema.optional(),
      weight,
    }),
  },
  ({ props }) => {
    const history = points.safeParse(props.history).data
    return (
      <div>
        <div className="text-sm text-muted-foreground">{string(props.label)}</div>
        <strong className="text-2xl tabular-nums">{string(props.value)}</strong> {string(props.trend)}
        {history?.length ? (
          <Suspense fallback={null}>
            <ChartView kind="sparkline" points={history} />
          </Suspense>
        ) : null}
      </div>
    )
  },
)

const location = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  label: DynamicStringSchema,
  weight,
})
export const MapComponent = createComponentImplementation({ name: 'Map', schema: location }, ({ props }) => {
  const coords = location.safeParse(props)
  if (!coords.success) return <p>Invalid map location.</p>
  return (
    <Suspense fallback="Loading map…">
      <LocationMap lat={coords.data.latitude} lon={coords.data.longitude} label={string(props.label)} />
    </Suspense>
  )
})

export const Weather = createComponentImplementation({ name: 'Weather', schema: location }, ({ props }) => {
  const coords = location.safeParse(props)
  if (!coords.success) return <p>Invalid weather location.</p>
  const { latitude, longitude } = coords.data
  return <Forecast key={latitude + ',' + longitude} lat={latitude} lon={longitude} label={string(props.label)} />
})

function Forecast({ lat, lon, label }: { lat: number; lon: number; label: string }) {
  const [reading, setReading] = useState('Loading…')
  const [refresh, reload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m`,
          { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' },
        )
        if (!response.ok) throw Error()
        const current = z
          .object({ temperature_2m: z.number(), wind_speed_10m: z.number() })
          .parse((await response.json()).current)
        if (!controller.signal.aborted)
          setReading(`${current.temperature_2m} °C · Wind ${current.wind_speed_10m} km/h`)
      } catch {
        if (!controller.signal.aborted) setReading('Weather unavailable')
      }
    }
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 900000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [lat, lon, refresh])
  return (
    <div>
      <strong>{label}</strong>
      <p aria-live="polite">{reading}</p>
      <a className="text-xs underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Open-Meteo
      </a>
      <button type="button" className="min-h-11 px-3" onClick={() => reload((n) => n + 1)}>
        Refresh
      </button>
    </div>
  )
}

export const DataSource = createComponentImplementation(
  {
    name: 'DataSource',
    schema: z.object({ name: z.string(), query: z.string().optional(), limit: z.number().optional(), weight }),
  },
  ({ props, context }) => {
    const { fetchDocuments } = useSurfaceCanvas()
    const model = context.dataContext.surface?.dataModel
    const { name, query, limit } = props
    const [status, setStatus] = useState('Loading…')
    const [revision, refresh] = useState(0)
    useEffect(() => {
      if (!model || typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name in Object.prototype)
        return
      let cancelled = false
      let loading = false
      async function load() {
        if (loading) return
        loading = true
        try {
          const result = await fetchDocuments({
            q: string(query),
            limit: Math.min(200, Math.max(1, Number(limit) || 20)),
          })
          if (cancelled) return
          const rows = result.payload.map((doc) => ({ id: doc.id, title: getDocumentDisplayInfo(doc).title }))
          model?.set('/' + name, { rows, ids: rows.map((row) => row.id), count: result.totalCount ?? rows.length })
          setStatus('Updated ' + new Date().toLocaleTimeString())
        } catch (e) {
          if (!cancelled) setStatus(String(e))
        } finally {
          loading = false
        }
      }
      void load()
      const timer = setInterval(() => {
        if (!document.hidden) void load()
      }, 60000)
      window.addEventListener('workspace:documents:refresh', load)
      return () => {
        cancelled = true
        clearInterval(timer)
        window.removeEventListener('workspace:documents:refresh', load)
      }
    }, [fetchDocuments, model, name, query, limit, revision])
    return (
      <button type="button" className="min-h-11 text-xs" onClick={() => refresh((n) => n + 1)}>
        Refresh · {status}
      </button>
    )
  },
)
