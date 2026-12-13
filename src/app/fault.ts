import { ui, displayName } from '../platform/messages'
import type { PointError, Environment } from '../contracts'
import { reasonText } from '../math/language/functions'

export function describeFault(fault: PointError, env?: Environment, vector = false) {
  let label = displayName(reasonText[fault.reason])
  if (fault.reason === 'coordinate-singularity')
    return label + (fault.singularity === 'axis' ? ui(' · z 轴（x = y = 0）') : ' · r = 0')
  if (fault.component < 0) return label + ui(' · 模长')
  label += ' · ' + (env?.model?.potential ? ui('势函数 f') : 'PQR'[fault.component])
  if (fault.definition) label += ui(' · 定义 ') + fault.definition
  else if (vector) label += ui(' · 整式')
  label += ui(' 源码 [') + fault.span.start + ', ' + fault.span.end + ')'
  if (fault.trace?.length)
    label +=
      ' · ' +
      fault.trace
        .map((name) => {
          const span = env?.definitions.find((d) => d.name === name)?.span
          return ui('定义 ') + name + (span ? ' [' + span.start + ', ' + span.end + ')' : '')
        })
        .join(' → ')
  return label
}
