import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export default function LocationMap({ lat, lon, label }: { lat: number; lon: number; label: string }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = host.current!
    const map = L.map(element, { scrollWheelZoom: false }).setView([lat, lon], 12)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map)
    const caption = document.createElement('span')
    caption.textContent = label
    L.circleMarker([lat, lon]).addTo(map).bindPopup(caption)
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(element)
    return () => {
      observer.disconnect()
      map.remove()
    }
  }, [lat, lon, label])
  return <div className="isolate h-64" ref={host} aria-label={label} />
}
