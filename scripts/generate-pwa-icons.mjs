// Run with Node and librsvg's rsvg-convert when the wordmark changes.
// The checked-in PNGs keep normal web builds independent of librsvg.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const images = fileURLToPath(new URL('../public/images/', import.meta.url))

// In the 452 × 104 wordmark, the four bars and dot span x=13.90..73.73.
// Center that mark on a solid white page. Leave extra room for Android masks.
function render(size, maskable = false) {
  const scale = size / (maskable ? 128 : 104)
  execFileSync('rsvg-convert', [
    '--background-color=white',
    '--page-width=' + size, '--page-height=' + size,
    '--zoom=' + scale,
    '--left=' + (size / 2 - 43.815 * scale),
    '--top=' + (size / 2 - 52 * scale),
    '--output=pwa-' + (maskable ? 'maskable-' : '') + size + '.png',
    'canvas-wordmark-light.svg',
  ], { cwd: images })
}

for (const size of [64, 128, 180, 192, 256, 512, 1024]) render(size)
render(512, true)
