# canvas-web

- Calendar
    - Outlook like views (day-view, weekly, monthly)
    - Supporting multiple color-coded calendars, events shown with the color of its calendar + priority border-right (red highest, green lowest and some scale in-between)


Parked work with enough context to pick it up cold. Not a backlog of
everything; only what has been thought through.

---

## Dedicated public origin for shared canvases (design first)

Let visitors open a shared canvas without a client certificate while the
private app stays behind mTLS. Both hosts can terminate TLS at Nginx and
use the same Canvas server. Design the public entry point and server access
boundary together before implementing either.

- Propose an optional server setting `CANVAS_PUBLIC_URL=https://pub.example.org`.
  When set, generate `https://pub.example.org/<code>`. Otherwise use
  `/pub/c/<code>` on the app origin. Centralize link generation across
  `WorkspaceM2`, the workspace page and workspace settings. They currently
  prepend `window.location.origin` to `share.url`.
- Route the browser-visible path explicitly. An internal Nginx rewrite
  leaves React Router looking at `/<code>`. Reserve asset and API paths.
  Evaluate a small public entry point that reuses `PublicCanvasPage`,
  renderers, widgets and themes without booting the authenticated shell.
- Coordinate with canvas-server on how to identify public ingress reliably.
  Enforce a default-deny policy at both the proxy and server. Expose only
  the page, required static assets and share-scoped reads under
  `/rest/v2/pub/c/<code>`, including document content and thumbnails.
  Keep share management and private APIs inaccessible on the public host.
- Design an isolated transport for live updates. The Socket.IO `/pub`
  namespace currently shares the `/socket.io/` handshake with private clients.
  The page should remain usable when live updates are unavailable.
- Test both deployment modes in a fresh browser without a client certificate.
  Check copied links, direct loads, refresh, previews, downloads, live updates,
  invalid and revoked codes, and denial of private routes and unrelated files.
  Verify the private host still requires mTLS in the two-host setup.

Defer vanity URLs and per-canvas custom domains.

---

## Screens and placed canvases (server task 109052)

- The strip layout does not render a placed canvas. `ScreenHost` answers a
  placement with a failed state there; the strip needs a pinned column fed from
  `useScreen()`.
- The workspace page's own side pane (`SideWorkspaceCanvas`, opened from
  `ContentViewTabs onOpenToSide`) lists a canvas node as a folder. It should call
  `openCanvasToSide` like the tree menu does.
- A widget maximized inside `CanvasSidePane` portals into `#content-area` and
  covers the main view. It should fill the pane.
- The detached toolbox window does not register as a screen.
- A canvas with unsaved local edits ignores changes saved elsewhere until it
  is saved, and that save then overwrites them. Merge per widget instead.
- `media-player`: play, pause and seek from another screen should arrive as
  screen commands (server task 109052 step 4).
- `media-player` keeps a resume position for audio and video files only. A
  YouTube embed needs the IFrame Player API to read and set its position.
- Saving the canvas layout writes the whole layer metadata from the client's
  copy (`saveCanvasUi`), so it can put back a playback position up to one tree
  refresh old. Layout saves should go through `PATCH …/canvases/:canvas`.
- The `emails` and `media-player` widgets take `documentIds` only through the
  API; the widget settings in the UI cannot pick documents yet.
- `CanvasList` in the Workspaces menu has no search or grouping; fine for a
  handful of canvases, not for dozens.

---

## Creating on connected backends: open items (2026-11-18)

The toolbox todo form and the Calendar event panel create on connected
backends through `useCreateDestinations` (server `creates` per container).
Not covered yet:

- Home quick-add todo card (`home/cards/TodoCardBody.tsx`) and the Todos
  applet's inline add save to Canvas only. The card picks its workspace at
  save time, so it needs the destination list for the workspace chosen there.
- An existing Canvas event or todo cannot be moved onto a connected calendar
  or task list; the destination applies to new items only.
- `ConnectorsSection.tsx` still carries its own per-driver field table next to
  the one the server serves (`describe()`); the write-back switch for a new
  driver has to be added in both.

---

## Server-side appearance + live video wallpapers (not MVP)

Decided 2026-10-07. Today a wallpaper is pure CSS (`applyWallpaper` in
`src/lib/wallpaper.ts` sets `--wallpaper-image` / `--wallpaper-size`, painted
by the `surface-desk` utility in AppShell, StripShell and the apps page) and
the choice is device-local: the `canvas:wallpaper` localStorage key holds
`builtin:<id>` or a data URL, uploads capped at ~3.5 MB because that is what
localStorage fits. With ~10 browser instances across 4+ devices that model is
wrong; one setup everywhere is the goal.

### Target

- **Appearance settings live on the user's profile on the server** (theme,
  wallpaper, fit, playback), not in localStorage. localStorage stays as the
  first-paint cache so the desk does not flash.
- **Shipped wallpapers stay bundled** (`canvas-common/packages/wallpapers`,
  manifest `sources[]` by MIME). Everything else is **uploaded to the user's
  profile**; clients cache it locally (SW runtime cache, cache-first).
- **Live MP4 wallpapers** (WebM too): a real `<video autoplay muted loop
  playsinline>` layer behind the desk — CSS backgrounds cannot play video —
  with `object-fit` from the existing `fit` setting. `src/next/next.css`
  `.next-wallpaper` already reserves this slot. Frost is the theme where it
  shines; its glass blur over a playing video costs GPU every frame, so
  measure on a laptop.
  - **Playback speed is a setting** (`video.playbackRate`, e.g. 0.25–2×).
  - **User-controlled pause / stop** (a toggle in appearance settings and a
    quick action; stopped = poster only).
  - Poster / manifest `background` colour before first paint; poster only
    under `prefers-reduced-motion` (needs a `matchMedia` listener — CSS
    cannot pause a video); pause on `visibilitychange`; optionally poster on
    `navigator.connection.saveData` / low battery.
- Manifest and `WallpaperSettings` gain `kind: 'image' | 'video'` and a
  `poster` for video entries; the settings preview tile renders a `<video>`
  as well. Package authoring scripts (`scripts/wallpaper.js`, `derive.sh`)
  need an ffmpeg branch (transcode, poster frame, thumb) if any video is ever
  bundled — mind the npm package size; prefer upload over bundling.

### Serving: a per-user `/pub` route

Media elements cannot send a Bearer header and the content-ticket cookie
flow (`requestContentTicket` in `src/services/workspace.ts`) is per document
and short-lived, so it does not suit something that loads before the app is
even authenticated. Proposal: a **per-user public asset route, public by
default**, e.g. `GET /pub/users/<userId>/<asset>` (or `/pub/<handle>/…`),
backed by a user-scoped asset store in runtime-core:

- Upload: `POST /users/me/assets` (authenticated, content-addressed, size
  cap per asset and per user), returns the public URL + sha256.
- Read: plain GET, no auth, cacheable (`Cache-Control: public, max-age`,
  `ETag` = sha256, Range supported for video).
- Wallpapers are not sensitive and the user chooses what goes there, so
  public-by-default is acceptable; keep a per-asset `visibility` flag anyway
  so the same route can later serve avatars or anything the user wants
  linkable, and so a private default can be flipped per asset.
- Clients cache by sha256; the SW gets a `/pub/` cache-first runtime route
  (today its fetch handler bypasses Range requests and the offline LRU cache
  skips video, which is why wallpapers must not go through those).

### Order of work

1. runtime-core: user asset store + `/pub` route + `/users/me/appearance`
   (read/write the settings blob).
2. web: appearance settings read from the profile, localStorage as cache;
   wallpaper upload goes to `/users/me/assets`.
3. web: `DeskWallpaper` component (image + video), playback speed, pause,
   motion/visibility gating; settings preview.
4. package: `kind`/`poster` in the manifest; ffmpeg authoring only if a
   bundled video is wanted.

---

## Uploading to a backend from quick-add: open items (2026-12-02)

The Home file and photo cards save straight into a backend folder picked in
the Link To picker (`LinkToCard` `backendUploads`, `lib/backend-upload.ts`).
Not covered yet:

- "New folder" in the picker works on file backends only: the server creates
  real folders through `addBackendContainers` for the file driver and nothing
  else. On S3 and Google Drive an existing folder has to be picked.
- Tried against file backends only. S3 path mode and Google Drive report
  `capabilities.upload` and go through the same `PUT …/objects/<key>`, but no
  run has been made against either.
- The note, link and todo cards have no file to hand to a backend and keep the
  virtual trees only.
- `requestJson` in `lib/api.ts` writes `console.error` for calls made with
  `quiet`, so a taken name that the upload queue answers by numbering the file
  still shows as an API error in the console.

## Automation: Placement, Rules, Activity (2026-12-02)

Settings → Automation replaced the "Storage policies" and "Automation"
sections (`components/workspace/automation-panel.tsx`). Open:

- Placement cards and the overlap warnings read backend names as written.
  `lib/placement.ts` strips a `<driver>:` prefix from a rule's `to`; an
  address that itself contains a colon and is written bare (other than
  `workspace:<name>`) would be shortened. Resolve against the backend list
  once the server validates rules on save.
- A tree-to-tree placement from a directory folder can bring its sub-folders;
  from a context folder it is one folder (owner's call, 2026-12-02). Like
  every filing rule it adds placements only: a document moved or removed in
  the source keeps the placement the rule made, and a folder renamed in the
  source is not renamed in the destination.
- The directory tree comes first in the menu and in every folder picker
  (`tree-picker-utils.tsx` `VIRTUAL_TREE_TABS`, `WorkspaceM2`
  `DEFAULT_TAB_ORDER`; a user's own tab order still wins). Two defaults
  still point at the context tree and were left alone: a workspace URL
  without a tree opens the context root, which lists every document, and
  adding without a folder selected files there
  (`DEFAULT_WORKSPACE_TREE_NAME`). Hiding the context tree by default
  (owner's direction, 2026-12-03) waits for the server to fill it by a
  one-way projection of the data.
- The web shows three trees (context, directory, backends). A tree with a
  name of its own gets its type looked up in `LinkPlacementPanel`, but
  nothing in the menus opens the panel for one yet.
- "Apply to existing" on a rule placement asks through `window.confirm`,
  like the Rules tab. Both want the app's own dialog.
- `StoragePolicyPanel` warns about clashes with other policies only. It does
  not load the rules, so a rule storing into the same backend folder shows
  its warning on the Placement list after saving.
- The tree badge for a folder covered by a storage policy has no equivalent
  for a folder covered by a placing rule.
- Hooks & scripts keeps the hook wizard and editor as they were. The file
  list shows names below their folder heading; the editor is a plain
  textarea on a phone.
- Storage policies, server API 2.67 (2026-12-07): a policy target can name
  the content store, `{ "backend": "workspace:data" }` with no other field,
  offered when `capabilities[name].contentStore` is true in
  `GET …/storage-policies`. `folder` is absent on such a target;
  `src/services/storage-policies.ts` leaves the blob store out of the target
  choices and `describePolicyTarget` prints `backend:/`.
- `status.issues` (`count`, `byCode`, `items` with `documentId`, `code`,
  `message`) lists the documents and folders that could not be planned, and
  `status.pass` the last pass and whether a full pass is waiting. The
  Placement tab shows `status.error.message` only.

## Context menus: open items (2026-12-08)

The folder menus of the sidebar tree (`MenuTreeView`) and of the content area
(`FolderContextMenu`) use the shared rows in `components/common/context-menu`
(`MenuItem`, `SubMenu`, `MenuSeparator`). Still open:

- The document menus, the tree's bulk-selection menu and the canvas menus draw
  their own rows and have no submenus. Move them onto the shared rows.
- Up and Down arrows do not move between rows. Only Left, Right and Escape are
  handled.
- The two folder menus are separate lists. The content-area menu has no Cut,
  Paste folder, Change icon, Layer or subtree import and export. One menu
  definition should serve both.
- "Mirror to" and "Copy to" name a backend as Files & storage does
  ("file · workspace:home"), while the policy editor writes "workspace:home (file)".
  Use one naming helper.
- In a narrow window a submenu opens over its parent menu. A phone should get a
  drill-in list with a back row instead.
- After Save the policy editor stays open and shows Done. Started from a menu, it
  could close and leave the progress to the folder's badge.

## Failing tests at HEAD (2026-12-12)

- [ ] `npm test` reports 16 failures on a clean checkout: the document menu
  tests (`documentPins is not defined`), the preview editing tests
  (`linkUrlOf is not a function`) and the camera filter tests
  (`Unexpected module ./toolbox-window-link`). The test loaders have not
  followed the pins, link and toolbox window changes.
