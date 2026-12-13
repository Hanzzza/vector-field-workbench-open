// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { Dialect, Source } from '../../contracts'

// Only user edits go through inference. A legacy scene's explicit dialect
// still wins, including its interpretation of a bare multi-digit exponent.
export function inputDialect(text: string): Dialect {
  return /[\\{}]/.test(text) ? 'latex' : 'text'
}

// The scene format has a single flag for all definitions. In a mixed block
// the plain lines use text rules, and unambiguous TeX lines opt in individually.
// Never rewrite a pasted row: every diagnostic offset addresses the source.
export function definitionSource(text: string): Source {
  const rows = text.split('\n').filter((s) => s.trim())
  const allTeX = rows.length > 0 && rows.every((row) => inputDialect(row) === 'latex')
  return { text, dialect: allTeX ? 'latex' : 'text' }
}

export function definitionRow(source: Source, text: string): Source {
  return { text, dialect: source.dialect === 'latex' ? 'latex' : inputDialect(text) }
}
