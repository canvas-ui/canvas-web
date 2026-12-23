import { useEffect, useRef } from 'react'
import { init, use as registerCharts } from 'echarts/core'
import { BarChart, LineChart, PieChart, ScatterChart, GraphChart, HeatmapChart } from 'echarts/charts'
import { GridComponent, VisualMapComponent, TooltipComponent, AriaComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'

registerCharts([
  GraphChart,
  HeatmapChart,
  VisualMapComponent,
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  AriaComponent,
  SVGRenderer,
])

interface Point {
  label: string
  value: number
  group?: string
}
type Kind = 'bar' | 'line' | 'pie' | 'scatter' | 'graph' | 'heatmap' | 'sparkline'

function seriesOptions(kind: Kind, points: Point[]) {
  const labels = points.map((p) => p.label)
  if (kind === 'graph') {
    const nodes = [...new Set(points.flatMap((p) => [p.label, p.group!]))]
    return {
      series: [
        {
          type: 'graph',
          layout: 'circular',
          roam: true,
          draggable: true,
          symbolSize: 16,
          label: { show: true },
          emphasis: { focus: 'adjacency' },
          data: nodes.map((name) => ({ name })),
          links: points.map((p) => ({ source: p.label, target: p.group, value: p.value })),
        },
      ],
    }
  }
  if (kind === 'heatmap') {
    const x = [...new Set(labels)]
    const y = [...new Set(points.map((p) => p.group!))]
    const values = points.map((p) => p.value)
    return {
      grid: { top: 16, bottom: 32, left: 64, right: 24 },
      xAxis: { type: 'category', data: x },
      yAxis: { type: 'category', data: y },
      visualMap: { show: false, min: Math.min(...values), max: Math.max(...values) },
      series: [{ type: 'heatmap', data: points.map((p) => [x.indexOf(p.label), y.indexOf(p.group!), p.value]) }],
    }
  }
  const compact = kind === 'sparkline'
  const series = [
    {
      type: compact ? 'line' : kind,
      showSymbol: !compact,
      data: points.map((p) => ({ name: p.label, value: p.value })),
    },
  ]
  if (kind === 'pie') return { series }
  return {
    grid: compact ? { top: 4, bottom: 4, left: 2, right: 2 } : { top: 16, bottom: 32, left: 48, right: 24 },
    xAxis: { type: 'category', data: labels, show: !compact },
    yAxis: { type: 'value', show: !compact, scale: compact },
    series,
  }
}

export default function ChartView({ kind, points }: { kind: Kind; points: Point[] }) {
  const host = useRef<HTMLDivElement>(null)
  const chart = useRef<ReturnType<typeof init> | null>(null)
  useEffect(() => {
    const element = host.current!
    const instance = init(element, undefined, { renderer: 'svg' })
    chart.current = instance
    const resize = new ResizeObserver(() => instance.resize())
    resize.observe(element)
    return () => {
      resize.disconnect()
      instance.dispose()
      chart.current = null
    }
  }, [])
  useEffect(() => {
    chart.current?.setOption(
      {
        aria: { enabled: true },
        textStyle: { color: getComputedStyle(host.current!).color },
        tooltip: {
          renderMode: 'richText',
          confine: true,
          trigger: ['pie', 'graph', 'heatmap'].includes(kind) ? 'item' : 'axis',
        },
        ...seriesOptions(kind, points),
      },
      { notMerge: true },
    )
  }, [kind, points])
  return <div ref={host} className={kind === 'sparkline' ? 'h-12 w-full min-w-0' : 'h-64 w-full min-w-0'} />
}
