import type { AnalysisSettings, LayerRequest, SampleBatch, SampleRequest } from '../contracts'
import { background } from '../field/background'
import { pathSampler } from '../field/pathline'

export function changedLayers(a: AnalysisSettings, b: AnalysisSettings) {
  return {
    scalar: a.source !== b.source || a.heat !== b.heat || a.contours !== b.contours || a.levels !== b.levels,
    trails: a.particles !== b.particles,
  }
}

export function computeLayers(
  base: SampleRequest,
  edit: LayerRequest,
  paths: ReturnType<typeof pathSampler>,
) {
  const request = { ...base, analysisSettings: edit.settings }
  const patch: Pick<Partial<SampleBatch>, 'background' | 'paths'> = {}
  if (edit.scalar)
    patch.background = edit.settings.heat || edit.settings.contours ? background(request) : undefined
  if (edit.trails) patch.paths = paths(request)
  return patch
}
