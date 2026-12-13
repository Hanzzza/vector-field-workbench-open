// Coordinates here and in the view transition's snapshot layer are CSS pixels, also at DPR > 1.
export const WAVE_DURATION = 500
export const WAVE_SAMPLES = 96
const STEPS = 24
const BIAS = 0.55

// Spend more of the fixed vertex budget on the arc crossing the work area.
// Keep the same angular grid on every keyframe so vertices never slide along chords.
function directions(heading: number) {
  return Array.from({ length: WAVE_SAMPLES }, (_, i) => {
    const phi = (2 * Math.PI * i) / WAVE_SAMPLES
    const theta = heading + phi - BIAS * Math.sin(phi)
    return { theta, dx: Math.cos(theta), dy: Math.sin(theta) }
  })
}

export function waveReach(ox: number, oy: number, width: number, height: number) {
  const far = Math.hypot(Math.max(ox, width - ox), Math.max(oy, height - oy))
  // Even the midpoint of the final polygon edge and the inside of the halo clear every corner.
  return (far + 12) / Math.cos(((1 + BIAS) * Math.PI) / WAVE_SAMPLES)
}

export function waveRadius(theta: number, u: number, reach: number) {
  const base = u * (1.72 - 0.72 * u)
  const swell =
    0.5 * Math.sin(3 * theta - 5.4 * u - 3.67) +
    0.3 * Math.sin(5 * theta + 8.6 * u - 1.28) +
    0.2 * Math.sin(8 * theta - 13 * u - 0.36)
  return reach * (base + 0.062 * Math.sin(Math.PI * u) * swell)
}

function band(outside: string[], inside: string[]) {
  // Close the two contours at the same angle. The joining radial edges cancel under even-odd fill.
  return 'polygon(evenodd,' + [...outside, outside[0], inside[0], ...inside.reverse()].join(',') + ')'
}

/** All three tracks share vertices and timing. The browser interpolates them without a JS frame loop. */
export function waveTracks(ox: number, oy: number, width: number, height: number, ink: boolean) {
  const reach = waveReach(ox, oy, width, height)
  const angles = directions(Math.atan2(height / 2 - oy, width / 2 - ox))
  const reveal: string[] = [],
    halo: string[] = [],
    crest: string[] = []
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS
    const front: string[] = [],
      glowOut: string[] = [],
      glowIn: string[] = [],
      tipOut: string[] = [],
      tipIn: string[] = []
    for (const { theta, dx, dy } of angles) {
      const r = waveRadius(theta, u, reach)
      const point = (d: number) => (ox + d * dx).toFixed(2) + 'px ' + (oy + d * dy).toFixed(2) + 'px'
      const glow = Math.min(r, ink ? 3.5 : 7)
      const tip = Math.min(r, ink ? 0.8 : 1.45)
      front.push(point(r))
      glowOut.push(point(r + glow))
      glowIn.push(point(r - glow))
      tipOut.push(point(r + tip))
      tipIn.push(point(r - tip))
    }
    reveal.push('polygon(' + front.join(',') + ')')
    halo.push(band(glowOut, glowIn))
    crest.push(band(tipOut, tipIn))
  }
  return { reveal, halo, crest }
}
