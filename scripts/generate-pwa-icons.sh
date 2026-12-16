#!/bin/sh
# Run with librsvg installed when the Canvas wordmark changes.
set -eu
cd "$(dirname "$0")/../public/images"

# The mark in the light wordmark is centered at (467.815, 450).
# Its furthest corner is 50 units from center. A 128-unit viewBox
# keeps it inside the maskable icon's 40% safe radius.
icon() {
  size=$1
  viewbox=$2
  output=$3
  sed "s/viewBox=\"424 398 452 104\"/viewBox=\"$viewbox\"/" canvas-wordmark-light.svg |
    rsvg-convert --background-color=white --width="$size" --height="$size" --output="$output"
}

for size in 128 180 192 512; do
  icon "$size" '415.815 398 104 104' "canvas-$size.png"
done
icon 512 '403.815 386 128 128' canvas-maskable-512.png
