declare module 'gifenc' {
  export type Palette = number[][]
  export function quantize(pixels: Uint8Array, max: number, options?: { format?: string }): Palette
  export function applyPalette(pixels: Uint8Array, palette: Palette, format?: string): Uint8Array
  export function GIFEncoder(): {
    writeFrame(
      indices: Uint8Array,
      width: number,
      height: number,
      options: { palette?: Palette; delay: number; repeat: number },
    ): void
    stream: { reset(): void }
    finish(): void
    bytesView(): Uint8Array
  }
}
