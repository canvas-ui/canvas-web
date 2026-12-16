/** Default docked width shared by document readers and the toolbox. */
export const DEFAULT_SIDE_PANEL_WIDTH = 420

// Clamp the saved drag preference to the space available beside the list.
// Flex sizing handles subsequent window changes without rewriting that preference.
export function dockedPaneLimit(pane: HTMLElement) {
  const parent = pane.parentElement!
  const layout = getComputedStyle(parent)
  const listWidth = parseFloat(layout.getPropertyValue('--layout-list-width'))
  return parent.clientWidth - Math.min(listWidth, parent.clientWidth * 0.6)
    - parseFloat(layout.columnGap) - parseFloat(getComputedStyle(pane).marginRight)
}
