import type { Node } from '../../contracts'

function precedence(n: Node) {
  if (n.kind === 'negate') return 3
  if (n.kind !== 'binary') return 5
  if (n.op === '^') return 4
  return n.op === '+' || n.op === '-' ? 1 : 2
}
/** Preserve the operation tree, including floating-point association. */
export function toText(node: Node): string {
  switch (node.kind) {
    case 'axis':
      return node.label ?? 'xyz'[node.axis]
    case 'symbol':
    case 'constant':
      return node.name
    case 'number':
      return String(node.value)
    case 'call':
      return node.name + '(' + toText(node.child) + ')'
    case 'negate': {
      const text = toText(node.child)
      return '-' + (precedence(node.child) < 3 ? '(' + text + ')' : text)
    }
    case 'binary': {
      const level = precedence(node)
      const child = (n: Node, right: boolean) => {
        const p = precedence(n),
          text = toText(n)
        const wrap = p < level || (p === level && (node.op === '^' ? !right : right))
        return wrap ? '(' + text + ')' : text
      }
      return child(node.left, false) + node.op + child(node.right, true)
    }
  }
}
