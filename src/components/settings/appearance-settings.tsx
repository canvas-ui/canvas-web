import { useSplitKeys, setSplitKey, splitKeys, splitActions, splitOrder } from '@/lib/split-shortcuts'
import { useEmailFavicons, setEmailFavicons } from '@/lib/email-favicons'
import { TILE_STYLES, setTileStyle, useTileStyle } from '@/lib/tile-style'
import { setAlwaysOnReader, useAlwaysOnReader } from '@/lib/always-on-reader'
import { setDocumentOpenMode, useDocumentOpenMode } from '@/lib/document-open-mode'
import { useEffect, useRef, useState } from 'react'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  builtinIdOf,
  builtinRef,
  builtinThumbUrl,
  BUILTIN_WALLPAPERS,
  loadWallpaper,
  restoreWallpaper,
  readWallpaperFile,
  saveWallpaper,
  wallpaperImageCss,
  wallpaperSizeCss,
  WALLPAPER_FIT_OPTIONS,
  type WallpaperSettings,
} from '@/lib/wallpaper'
import { TREE_STYLE_OPTIONS, setTreeStyle, useTreeStyle } from '@/lib/tree-style'
import { LAYOUT_NAV_OPTIONS, LAYOUT_OPTIONS, setLayoutMode, setLayoutNavModifier, useLayoutMode, useLayoutNavModifier } from '@/lib/layout-mode'
import {
  DENSITY_OPTIONS,
  SCHEME_OPTIONS,
  THEMES,
  useTheme,
  type SchemePreference,
} from '@/theme'

const SCHEME_ICONS: Record<SchemePreference, typeof Sun> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
}

/**
 * Appearance settings.
 *
 * Built entirely from the theme registry, so it can never offer a theme the
 * CSS doesn't implement. Adding a theme makes it appear here automatically.
 */
export function AppearanceSettings() {
  const { theme, scheme, density, resolvedScheme, setTheme, setScheme, setDensity, reset } =
    useTheme()
  const alwaysOnReader = useAlwaysOnReader()
  const documentOpenMode = useDocumentOpenMode()
  const layout = useLayoutMode()
  const bindings = useSplitKeys()
  const favicons = useEmailFavicons()
  const tileStyle = useTileStyle()
  const treeStyle = useTreeStyle()
  const layoutNav = useLayoutNavModifier()

  return (
    <div className="space-y-8">
      <section>
        <SectionHeading
          title="Theme"
          description="Palette, shape and typography. Each theme defines its own light and dark variants."
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {THEMES.map((entry) => {
            const isActive = entry.id === theme
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setTheme(entry.id)}
                aria-pressed={isActive}
                className={cn(
                  'focus-ring group flex flex-col gap-3 rounded-lg border p-4 text-left transition-colors',
                  isActive
                    ? 'border-primary bg-accent'
                    : 'border-border hover:border-muted-foreground/40 hover:bg-accent/50',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{entry.name}</span>
                  {isActive && <Check className="size-4 shrink-0 text-primary" />}
                </div>
                <div className="flex gap-1.5" aria-hidden>
                  {entry.swatches.map((swatch) => (
                    <span
                      key={swatch}
                      className="size-6 rounded-full border border-border"
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">{entry.description}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section>
        <SectionHeading
          title="Colour scheme"
          description={
            scheme === 'system'
              ? `Following your system setting, currently ${resolvedScheme}.`
              : 'Overrides your system setting.'
          }
        />
        <SegmentedControl
          options={SCHEME_OPTIONS.map((option) => {
            const Icon = SCHEME_ICONS[option.id]
            return {
              id: option.id,
              label: option.name,
              icon: <Icon className="size-4 shrink-0" />,
            }
          })}
          value={scheme}
          onChange={setScheme}
        />
      </section>

      <section>
        <SectionHeading
          title="Density"
          description="Controls row height, hit-target size and shell spacing across the whole app."
        />
        <SegmentedControl
          options={DENSITY_OPTIONS.map((option) => ({
            id: option.id,
            label: option.name,
            title: option.description,
          }))}
          value={density}
          onChange={setDensity}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          {DENSITY_OPTIONS.find((option) => option.id === density)?.description}
        </p>
      </section>

      <section>
        <SectionHeading
          title="Layout"
          description="How menus and content share the screen. Device-local, like the wallpaper."
        />
        <SegmentedControl
          options={LAYOUT_OPTIONS.map((option) => ({
            id: option.id,
            label: option.name,
            title: option.description,
          }))}
          value={layout}
          onChange={setLayoutMode}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          {LAYOUT_OPTIONS.find((option) => option.id === layout)?.description}
        </p>
        <fieldset className="mt-4 rounded-xl border bg-muted/25 px-4 pb-4">
          <legend className="px-1 text-sm font-medium">Split view shortcuts</legend>
          <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {splitOrder.map(action => <label key={action} className="flex items-center justify-between gap-2 text-sm">
              {splitActions[action]}
              <select className="rounded-md border bg-background px-2 py-1.5" value={bindings[action]}
                onChange={event => setSplitKey(action, event.target.value)}>
                <option value="">Off</option>
                {splitKeys.map(key => <option key={key}>{key}</option>)}
              </select>
            </label>)}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Choosing a key already in use swaps the two shortcuts. Link keeps the original file in place.</span>
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => setSplitKey()}>Reset shortcuts</button>
          </div>
        </fieldset>
        {layout === 'strip' && (
          <div className="mt-4">
            <p className="mb-2 text-sm font-medium">Navigation keys</p>
            <SegmentedControl
              options={LAYOUT_NAV_OPTIONS.map((option) => ({
                id: option.id,
                label: option.name,
                title: option.description,
              }))}
              value={layoutNav}
              onChange={setLayoutNavModifier}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              {LAYOUT_NAV_OPTIONS.find((option) => option.id === layoutNav)?.description}
              {' '}Left and right walk the columns, up and down switch pin rows.
            </p>
          </div>
        )}
      </section>

      <section>
        <SectionHeading
          title="Tree style"
          description="How workspace and context trees are drawn in the menu. Device-local."
        />
        <SegmentedControl
          options={TREE_STYLE_OPTIONS.map((option) => ({
            id: option.id,
            label: option.name,
            title: option.description,
          }))}
          value={treeStyle}
          onChange={setTreeStyle}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          {TREE_STYLE_OPTIONS.find((option) => option.id === treeStyle)?.description}
        </p>
      </section>

      <section>
        <SectionHeading title="Open documents" description="Choose how documents open from lists, tiles and boards. Saved on this device." />
        <SegmentedControl
          options={[{ id: 'modal', label: 'Modal' }, { id: 'side', label: 'Side reading pane' }]}
          value={documentOpenMode}
          onChange={setDocumentOpenMode}
        />
        <p className="mt-2 text-xs text-muted-foreground">The reading pane opens beside the content and updates as you select another document. On small screens it opens as a drawer.</p>
      </section>

      <section>
        <SectionHeading title="Always-on content area" description="Keep a reading pane beside document lists on tablets and desktops. Remember the selected item in each folder, or show the first available item." />
        <SegmentedControl options={[{ id: 'on', label: 'On' }, { id: 'off', label: 'Off' }]}
          value={alwaysOnReader ? 'on' : 'off'} onChange={value => setAlwaysOnReader(value === 'on')} />
        <p className="mt-2 text-xs text-muted-foreground">On by default. The reader uses roughly half the screen; drag its divider to resize. Phones keep tap-to-open navigation. When enabled, list selections use this pane regardless of the Open documents setting.</p>
      </section>

      <section>
        <SectionHeading title="Document tiles" description="Choose the photo and media layout for tile view. Saved on this device." />
        <SegmentedControl options={TILE_STYLES} value={tileStyle} onChange={setTileStyle} />
      </section>

      <section>
        <SectionHeading title="Email sender icons" description="Favicons send sender domains to DuckDuckGo’s icon service. Initials stay on this device." />
        <SegmentedControl options={[{ id: 'off', label: 'Initials' }, { id: 'on', label: 'Favicons' }]}
          value={favicons ? 'on' : 'off'} onChange={value => setEmailFavicons(value === 'on')} />
      </section>

      <WallpaperSection />

      <section>
        <button
          type="button"
          onClick={() => { reset(); setDocumentOpenMode('modal'); setEmailFavicons(false) }}
          className="focus-ring rounded-md text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Reset to defaults
        </button>
      </section>
    </div>
  )
}

// ── Wallpaper ────────────────────────────────────────────────────────────────
// Global desk background image (local-only preference — see lib/wallpaper.ts).
// Either one of the built-ins we ship, or the user's own image; no image = the
// theme's desk color.
function WallpaperSection() {
  const [settings, setSettings] = useState(loadWallpaper)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  useEffect(() => {
    let cancelled = false
    void restoreWallpaper().then(() => {
      if (!cancelled) { setSettings(loadWallpaper()); setLoading(false) }
    })
    return () => { cancelled = true }
  }, [])

  const update = async (next: WallpaperSettings, file?: File) => {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    try {
      const settings = file ? { ...next, image: await readWallpaperFile(file) } : next
      await saveWallpaper(settings)
      setSettings(settings)
      setError(null)
    } catch (err) {
      setError(err instanceof Error && err.name !== 'QuotaExceededError' ? err.message : 'Could not store the wallpaper. Free some browser storage or try a smaller image.')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  const onPick = (file: File | undefined) => {
    if (file) void update(settings, file)
  }

  const isCustom = settings.image !== null && builtinIdOf(settings.image) === null
  const previewImage = wallpaperImageCss(settings.image)

  return (
    <section>
      <fieldset disabled={loading || saving} className="min-w-0">
        <SectionHeading
          title="Wallpaper"
          description="Background image for the desk behind all panels. Without one, the theme's desk color shows (the default)."
        />

        <div role="radiogroup" aria-label="Wallpaper" className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <WallpaperTile
            label="None"
            isActive={settings.image === null}
            onSelect={() => update({ ...settings, image: null })}
          >
            {/* `surface-desk` carries the live wallpaper, which is exactly what
                this tile must not show — it previews the bare desk color. */}
            <span
              className="flex size-full items-center justify-center surface-desk text-xs text-muted-foreground"
              style={{ backgroundImage: 'none' }}
            >
              None
            </span>
          </WallpaperTile>

          {BUILTIN_WALLPAPERS.map((wallpaper) => (
            <WallpaperTile
              key={wallpaper.id}
              label={wallpaper.title}
              title={`${wallpaper.title} — suits the ${wallpaper.scheme} scheme`}
              isActive={builtinIdOf(settings.image) === wallpaper.id}
              onSelect={() => update({ ...settings, image: builtinRef(wallpaper.id) })}
            >
              <img
                src={builtinThumbUrl(wallpaper)}
                alt=""
                loading="lazy"
                className="size-full object-cover"
                style={{ backgroundColor: wallpaper.background }}
              />
            </WallpaperTile>
          ))}

          {isCustom && (
            <WallpaperTile label="Your image" isActive onSelect={() => {}}>
              <img src={settings.image ?? undefined} alt="" className="size-full object-cover" />
            </WallpaperTile>
          )}
        </div>

        <WallpaperCredits />

        <div className="mt-4 flex flex-wrap items-center gap-3">
          {/* Live thumbnail of the current desk look, including the fit mode */}
          <div
            className="h-20 w-32 shrink-0 rounded-md border surface-desk"
            style={previewImage ? {
              backgroundImage: previewImage,
              backgroundSize: wallpaperSizeCss(settings.fit),
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat',
            } : undefined}
            aria-hidden
          />
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <label className="focus-ring inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-sm hover:bg-accent/50">
                {isCustom ? 'Change image…' : 'Use your own image…'}
                <input
                  type="file"
                  accept="image/*,.gif"
                  className="hidden"
                  onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = '' }}
                />
              </label>
              {settings.image && (
                <button
                  type="button"
                  onClick={() => update({ ...settings, image: null })}
                  className="focus-ring rounded-md border px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                >
                  Remove
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Images and animated GIFs up to 10 MB. Stored on this device.</p>
            <SegmentedControl
              options={WALLPAPER_FIT_OPTIONS.map((option) => ({ id: option.id, label: option.label, title: option.description }))}
              value={settings.fit}
              onChange={(fit) => update({ ...settings, fit })}
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
            {saving && <p role="status" className="text-xs text-muted-foreground">Saving wallpaper…</p>}
          </div>
        </div>
      </fieldset>
    </section>
  )
}

// Credit for wallpapers that aren't ours. The package's NOTICE carries the
// full terms; this is the visible attribution that goes with the artwork.
function WallpaperCredits() {
  const credited = BUILTIN_WALLPAPERS.filter((wallpaper) => wallpaper.author !== 'Canvas')
  if (credited.length === 0) return null

  return (
    <p className="mt-2 text-xs text-muted-foreground">
      {credited.map((wallpaper, index) => (
        <span key={wallpaper.id}>
          {index > 0 && ' · '}
          {wallpaper.title} © {wallpaper.author}
          {wallpaper.source && (
            <>
              {' '}
              <a
                href={wallpaper.source}
                target="_blank"
                rel="noreferrer noopener"
                className="focus-ring underline underline-offset-2 hover:text-foreground"
              >
                {new URL(wallpaper.source).hostname}
              </a>
            </>
          )}
        </span>
      ))}
    </p>
  )
}

function WallpaperTile({
  label,
  title,
  isActive,
  onSelect,
  children,
}: {
  label: string
  title?: string
  isActive: boolean
  onSelect: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isActive}
      aria-label={label}
      title={title ?? label}
      onClick={onSelect}
      className={cn(
        'focus-ring group relative aspect-video overflow-hidden rounded-md border transition-colors',
        isActive ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-muted-foreground/40',
      )}
    >
      {children}
      {isActive && (
        <span className="absolute right-1 top-1 rounded-full bg-primary p-0.5 text-primary-foreground">
          <Check className="size-3" />
        </span>
      )}
    </button>
  )
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  )
}

interface SegmentedOption<T extends string> {
  id: T
  label: string
  icon?: React.ReactNode
  title?: string
}

/**
 * A radio group styled as a segmented control.
 *
 * `role="radiogroup"` rather than a row of buttons: these are mutually
 * exclusive choices, and screen readers should announce "2 of 4", not four
 * unrelated buttons.
 */
function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
      {options.map((option) => {
        const isActive = option.id === value
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            title={option.title}
            onClick={() => onChange(option.id)}
            className={cn(
              'focus-ring flex h-control items-center gap-2 rounded-md px-3 text-sm transition-colors',
              isActive
                ? 'bg-card text-foreground shadow-elevation-1'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.icon}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
