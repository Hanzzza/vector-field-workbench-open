import type { Node } from '../../contracts'

interface Term {
  text: string
  precedence: number
}
function group(term: Term, minimum: number) {
  return term.precedence < minimum ? '\\left(' + term.text + '\\right)' : term.text
}
function term(node: Node): Term {
  switch (node.kind) {
    case 'number': {
      const [mantissa, exponent] = String(node.value).split('e')
      // Decimal expansion avoids a second rounding (or underflow of 10^-324)
      // when applying a preview of an extreme but representable literal.
      if (exponent && Number(mantissa) * 10 ** Number(exponent) !== node.value) {
        const digits = mantissa.replace('.', '')
        const place = 1 + Number(exponent)
        const text =
          place <= 0
            ? '0.' + '0'.repeat(-place) + digits
            : place >= digits.length
              ? digits.padEnd(place, '0')
              : digits.slice(0, place) + '.' + digits.slice(place)
        return { text, precedence: 5 }
      }
      return exponent
        ? { text: mantissa + '\\cdot 10^{' + Number(exponent) + '}', precedence: 2 }
        : { text: mantissa, precedence: 5 }
    }
    case 'axis':
      return {
        text:
          node.label === 'phi'
            ? '\\phi '
            : node.label === 'theta'
              ? '\\theta '
              : (node.label ?? 'xyz'[node.axis]),
        precedence: 5,
      }
    case 'symbol':
      return { text: node.name, precedence: 5 }
    case 'constant':
      return { text: node.name === 'pi' ? '\\pi ' : 'e', precedence: 5 }
    case 'call': {
      const arg = term(node.child).text
      if (node.name === 'sqrt') return { text: '\\sqrt{' + arg + '}', precedence: 5 }
      if (node.name === 'abs') return { text: '\\lvert ' + arg + '\\rvert ', precedence: 5 }
      return { text: '\\operatorname{' + node.name + '}(' + arg + ')', precedence: 5 }
    }
    case 'negate':
      return { text: '-' + group(term(node.child), 3), precedence: 3 }
    case 'binary': {
      const left = term(node.left),
        right = term(node.right)
      if (node.op === '/') return { text: '\\frac{' + left.text + '}{' + right.text + '}', precedence: 5 }
      if (node.op === '^') return { text: group(left, 5) + '^{' + right.text + '}', precedence: 4 }
      const precedence = node.op === '*' ? 2 : 1
      const op = node.op === '*' ? '\\cdot ' : node.op
      return { text: group(left, precedence) + op + group(right, precedence + 1), precedence }
    }
  }
}
export function toLatex(node: Node) {
  return term(node).text
}
