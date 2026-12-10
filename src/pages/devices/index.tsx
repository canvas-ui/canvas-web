import { PageHeader } from '@/components/common/page-header'
import { useSettingsMenuBack } from '@/components/common/use-settings-back'
import { useCallback, useEffect, useState } from 'react'
import { Monitor, RefreshCw, Pencil, Check, X as XIcon, Link2, ShieldOff, LayoutDashboard, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import {
  listDevices,
  removeDevice,
  updateDevice,
  type Device,
} from '@/services/devices'
import { forgetScreen, listScreens, renameScreen, type Screen } from '@/services/screens'
import { useScreen } from '@/lib/screen'
import socketService from '@/lib/socket'

// One place the device shows a canvas: a browser tab, an app window, a phone.
function ScreenRow({ screen, current, onChanged }: { screen: Screen; current: boolean; onChanged: () => void }) {
  const [name, setName] = useState<string | null>(null)
  const { showToast } = useToast()
  const act = (action: Promise<unknown>) => action
    .then(onChanged)
    .catch(err => showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Request failed', variant: 'destructive' }))
  const commit = () => {
    const next = name?.trim()
    setName(null)
    if (next && next !== screen.name) void act(renameScreen(screen.id, next))
  }
  const area = screen.viewArea
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className={`h-2 w-2 shrink-0 rounded-full ${screen.online ? 'bg-success' : 'bg-muted-foreground/40'}`} title={screen.online ? 'Online' : 'Offline'} />
      {name === null ? (
        <span className="whitespace-nowrap font-mono">{screen.address}</span>
      ) : (
        <Input
          value={name}
          onChange={e => setName(e.target.value)}
          className="h-6 w-40 text-xs"
          aria-label="Screen name"
          autoFocus
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setName(null) }}
        />
      )}
      {current && <span className="whitespace-nowrap rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">this screen</span>}
      {area && <span className="whitespace-nowrap text-muted-foreground">{area.width}×{area.height}{area.input.includes('touch') ? ' · touch' : ''}</span>}
      {screen.canvas && (
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground" title={`${screen.canvas.workspaceName}:${screen.canvas.path}`}>
          <LayoutDashboard className="h-3 w-3 shrink-0" />
          <span className="truncate">{screen.canvas.name}@{screen.canvas.workspaceName}</span>
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center">
        <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5" title="Rename this screen" onClick={() => setName(screen.name)}>
          <Pencil className="h-3 w-3" />
        </Button>
        {!screen.online && (
          <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5" title="Forget this screen and what was placed on it" onClick={() => void act(forgetScreen(screen.id))}>
            <Trash2 className="h-3 w-3" />
          </Button>
        )}
      </span>
    </li>
  )
}

function DeviceCard({
  device,
  screens,
  currentScreenId,
  isCurrent,
  onScreensChanged,
  onUpdated,
  onRemoved,
}: {
  device: Device
  screens: Screen[]
  currentScreenId: string | null
  isCurrent: boolean
  onScreensChanged: () => void
  onUpdated: (updated: Device) => void
  onRemoved: (deviceId: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(device.name)
  const [editDesc, setEditDesc] = useState(device.description ?? '')
  const [saving, setSaving] = useState(false)
  const [confirmingRevoke, setConfirmingRevoke] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const { showToast } = useToast()

  const revoke = async () => {
    setRevoking(true)
    try {
      await removeDevice(device.deviceId)
      onRemoved(device.deviceId)
      showToast({ title: 'Revoked', description: `${device.name} can no longer sign in; a running mirror stops on its next request.` })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to revoke device', variant: 'destructive' })
      setConfirmingRevoke(false)
    } finally {
      setRevoking(false)
    }
  }

  const commitEdit = async () => {
    const name = editName.trim()
    if (!name) return
    if (name === device.name && editDesc.trim() === (device.description ?? '')) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      const updated = await updateDevice(device.deviceId, {
        name,
        description: editDesc.trim() || undefined,
      })
      onUpdated({ ...device, ...updated })
      setEditing(false)
      showToast({ title: 'Saved', description: 'Device updated' })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to update device', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const cancelEdit = () => {
    setEditName(device.name)
    setEditDesc(device.description ?? '')
    setEditing(false)
  }

  const formatDate = (d?: string) =>
    d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Monitor className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            {editing ? (
              <div className="space-y-2 mb-2">
                <Input
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="h-7 text-sm"
                  placeholder="Device name"
                  autoFocus
                  disabled={saving}
                  onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') cancelEdit() }}
                />
                <Input
                  value={editDesc}
                  onChange={e => setEditDesc(e.target.value)}
                  className="h-7 text-xs"
                  placeholder="Description (optional)"
                  disabled={saving}
                  onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') cancelEdit() }}
                />
              </div>
            ) : (
              <div className="mb-1">
                <span className="text-sm font-medium">{device.name}</span>
                {isCurrent && <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">This device</span>}
                {device.online && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-success align-middle" title="Online" />}
                {device.description && (
                  <p className="text-xs text-muted-foreground mt-0.5">{device.description}</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-mono text-muted-foreground">
              <span title="Device ID">{device.deviceId}</span>
              {device.platform && <span>{device.platform}</span>}
              {device.arch && <span>{device.arch}</span>}
              {device.type && <span className="capitalize">{device.type}</span>}
            </div>

            <div className="mt-2 flex flex-wrap gap-x-4 text-[11px] text-muted-foreground">
              {device.createdAt && <span>registered {formatDate(device.createdAt)}</span>}
              {device.updatedAt && device.updatedAt !== device.createdAt && (
                <span>updated {formatDate(device.updatedAt)}</span>
              )}
              {device.lastSeen && <span>seen {formatDate(device.lastSeen)}</span>}
            </div>

            {screens.length > 0 && (
              <ul className="mt-3 space-y-1.5 border-t pt-3" aria-label={`Screens of ${device.name}`}>
                {screens.map(screen => (
                  <ScreenRow key={screen.id} screen={screen} current={screen.id === currentScreenId} onChanged={onScreensChanged} />
                ))}
              </ul>
            )}

          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {confirmingRevoke ? (
            <>
              <Button type="button" variant="destructive" size="sm" onClick={revoke} disabled={revoking}>
                {revoking ? 'Revoking…' : 'Confirm revoke'}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingRevoke(false)} disabled={revoking}>
                <XIcon className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : editing ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={commitEdit} disabled={saving || !editName.trim()}>
                <Check className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={cancelEdit} disabled={saving}>
                <XIcon className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)} title="Edit name / description">
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingRevoke(true)} title="Revoke this device: its tokens stop working and its mirrors stop syncing">
                <ShieldOff className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function DevicesPage() {
  const [devices, setDevices] = useState<Device[]>([])
  const [screens, setScreens] = useState<Screen[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const { showToast } = useToast()
  const current = useScreen().screen

  // The device holding this tab: the one whose screen it is. Listed first.
  const currentDeviceId = screens.find(screen => screen.id === current?.id)?.device.id ?? null
  const orderedDevices = currentDeviceId
    ? [...devices.filter(d => d.deviceId === currentDeviceId), ...devices.filter(d => d.deviceId !== currentDeviceId)]
    : devices

  const loadScreens = useCallback(() => {
    listScreens().then(setScreens).catch(() => { /* the device list still renders */ })
  }, [])

  // Screens come and go as tabs open and close, on this device and others.
  useEffect(() => {
    const refresh = () => {
      loadScreens()
      listDevices().then(setDevices).catch(() => { /* keep the last list */ })
    }
    loadScreens()
    return socketService.on('screens.changed', refresh)
  }, [loadScreens])

  const load = async () => {
    setIsLoading(true)
    loadScreens()
    try {
      setDevices(await listDevices())
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to load devices', variant: 'destructive' })
    } finally {
      setIsLoading(false)
    }
  }

  // Initial load: isLoading already starts true, so no synchronous spinner
  // toggle is needed here (unlike the user-driven `load` above).
  useEffect(() => {
    const run = async () => {
      try {
        setDevices(await listDevices())
      } catch (err) {
        showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to load devices', variant: 'destructive' })
      } finally {
        setIsLoading(false)
      }
    }
    void run()
  }, [showToast])

  const handleUpdated = (updated: Device) => {
    setDevices(prev => prev.map(d => d.deviceId === updated.deviceId ? updated : d))
    // Screen addresses start with the device name.
    loadScreens()
  }
  const handleRemoved = (deviceId: string) =>
    setDevices(prev => prev.filter(d => d.deviceId !== deviceId))

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-3xl p-6 pb-12 space-y-6">
        <PageHeader
          compact
          title="Devices"
          onBack={useSettingsMenuBack()}
          description="All devices registered to your account, this one first. Use the pencil to give a device a name you recognise, such as tablet; screens are addressed by it (tablet/screen0). Each device lists its screens: each browser tab or app window that has Canvas open, and the canvas placed on it. Link devices to individual workspaces in Workspace &rsaquo; Settings &rsaquo; Devices."
          actions={
            <Button type="button" variant="outline" size="sm" onClick={load} disabled={isLoading}>
              <RefreshCw className={`mr-2 h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          }
        />

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <RefreshCw className="h-4 w-4 animate-spin" />
            Loading…
          </div>
        ) : devices.length === 0 ? (
          <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground space-y-2">
            <Monitor className="h-8 w-8 mx-auto text-muted-foreground/40" />
            <p>No devices registered yet.</p>
            <p className="text-xs">
              A device registers itself the first time it connects.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {orderedDevices.map(device => (
              <DeviceCard
                key={device.deviceId}
                device={device}
                isCurrent={device.deviceId === currentDeviceId}
                screens={screens.filter(screen => screen.device.id === device.deviceId)}
                currentScreenId={current?.id ?? null}
                onScreensChanged={loadScreens}
                onUpdated={handleUpdated}
                onRemoved={handleRemoved}
              />
            ))}
          </div>
        )}

        {devices.length > 0 && (
          <div className="flex items-center gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            To link a device to a workspace, go to Workspace &rsaquo; Settings &rsaquo; Devices.
          </div>
        )}
      </div>
    </div>
  )
}
