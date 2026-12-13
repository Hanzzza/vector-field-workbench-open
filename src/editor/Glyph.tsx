// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
const symbols = {
  play: 'M5 2.5v15L17.8 10z',
  pause: 'M4 3h4v14H4zm8 0h4v14h-4z',
  stop: 'M4 4h12v12H4z',
  left: 'm13 3-7 7 7 7',
  right: 'm7 3 7 7-7 7',
  up: 'M10 18V3m-7 7 7-7 7 7',
  down: 'M10 2v15M3 10l7 7 7-7',
  out: 'M3 17 16 4H5m11 0v11',
  close: 'm4 4 12 12M4 16 16 4',
  plus: 'M2.5 10h15M10 2.5v15',
  minus: 'M2.5 10h15',
  help: 'M6 6V5l2-2h5l2 2v3l-5 3v2M10 15.5V18',
  reset: 'M2.5 4v5h5M3 9a7 7 0 1 1 1.4 5',
  download: 'M10 1v11m-5-5 5 5 5-5M2 12v5h16v-5',
  camera: 'M2 5h10v10H2zM12 9l6-4v10l-6-4',
  key: 'M10 1.5 18.5 10 10 18.5 1.5 10zM7 10h6m-3-3v6',
  link: 'M8 5l2-2a5 5 0 0 1 7 7l-2 2M5 8l-2 2a5 5 0 0 0 7 7l2-2m-5-2 6-6',
  unlink: 'M11 2a5 5 0 0 1 7 7M2 11a5 5 0 0 0 7 7M3 3l14 14',
  reverse: 'M2 6h15l-4-4M18 14H3l4 4',
  rewind: 'M3 3v14m14-14L7 10l10 7z',
  draw: 'M3 17l4-1L18 5l-3-3L4 13Z M12 5l3 3M10 17h7',
  copy: 'M7 6h10v12H7zM4 14H3V2h10v1',
  check: 'm2 10 5 5L18 4',
  grip: 'M3 6h14M3 10h14M3 14h14',
} as const
export type GlyphName = keyof typeof symbols
/** Control shapes stay identical across platform fonts. Units and shortcut labels remain text. */
export function Glyph({ name, size = 16 }: { name: GlyphName; size?: number }) {
  const solid = name === 'play' || name === 'pause' || name === 'stop'
  return (
    <svg
      className="vf-glyph"
      data-glyph={name}
      viewBox="0 0 20 20"
      width={size}
      height={size}
      focusable="false"
      aria-hidden="true"
      fill={solid ? 'currentColor' : 'none'}
      stroke={solid ? 'none' : 'currentColor'}
      strokeWidth={name === 'help' ? 2.5 : 1.8}
      strokeLinejoin="bevel"
    >
      <path d={symbols[name]} />
    </svg>
  )
}
