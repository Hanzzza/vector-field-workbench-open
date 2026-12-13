export function measureHeat(el: HTMLCanvasElement, xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'image/svg+xml')
  const paths = Array.from(doc.querySelectorAll('[data-kind=streamline]'))
  const clip = JSON.parse(el.dataset.plotClip!),
    dpr = el.width / el.clientWidth
  const data = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const lum = (x: number, y: number) => {
    const k = 4 * (Math.floor(y * dpr) * el.width + Math.floor(x * dpr))
    return (
      0.2126 * linear(data[k] / 255) + 0.7152 * linear(data[k + 1] / 255) + 0.0722 * linear(data[k + 2] / 255)
    )
  }
  const ratios: number[] = []
  for (const path of paths) {
    const v = path
      .getAttribute('d')!
      .match(/[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi)!
      .map(Number)
    for (let j = 0; j + 3 < v.length; j += 16) {
      const [x, y, a, b] = v.slice(j, j + 4),
        cx = (x + a) / 2,
        cy = (y + b) / 2,
        len = Math.hypot(a - x, b - y)
      if (
        len < 1 ||
        cx < clip.x + 8 ||
        cy < clip.y + 8 ||
        cx > clip.x + clip.width - 8 ||
        cy > clip.y + clip.height - 8
      )
        continue
      const nx = (y - b) / len,
        ny = (a - x) / len
      const center = Math.max(...[-0.45, 0, 0.45].map((k) => lum(cx + k * nx, cy + k * ny)))
      const near = (lum(cx + 5 * nx, cy + 5 * ny) + lum(cx - 5 * nx, cy - 5 * ny)) / 2
      ratios.push((center + 0.05) / (near + 0.05))
    }
  }
  ratios.sort((a, b) => a - b)
  return {
    pixels: ratios.length,
    median: ratios[Math.floor(ratios.length / 2)],
    p25: ratios[Math.floor(ratios.length / 4)],
    lines: paths.length,
    halos: doc.querySelectorAll('[data-kind=streamline-halo]').length,
    contourHalos: doc.querySelectorAll('[data-kind=contour-halo]').length,
    allWhite: paths.every((p) => p.getAttribute('stroke') === '#ffffff'),
  }
}
