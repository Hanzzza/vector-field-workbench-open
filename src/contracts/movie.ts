export type MovieFormat = 'GIF' | 'APNG'
export type MovieSpec = {
  format: MovieFormat
  width: number
  height: number
  frames: number
  seconds: number
}
export type MovieInput = MovieSpec & { index: number; next: number; pixels: ArrayBuffer }
export type MovieReply = { done: number; file?: Blob; error?: string }
