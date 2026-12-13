// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Diagnostic, EditorId, FieldDocument } from '../contracts'
import { analyze } from '../math/binding/document'
import {
  definitionNameIssue,
  definitionInUse,
  editDefinition,
  removeDefinition,
} from '../math/binding/definitionEdit'
import { definitionSource, inputDialect } from '../math/language/dialect'
import { toLatex } from '../math/language/latex'
import { ui } from '../platform/messages'
import { Glyph } from './Glyph'
import { notation } from './StageFormula'
import { EquationCard, SourceButton, type Equation } from './EquationCard'
import { FormulaEntry, type WorkingCopy } from './FormulaEntry'
import { SourceEditor } from './SourceEditor'

interface Props {
  doc: FieldDocument
  field: EditorId
  label: string
  title: string
  issues: Diagnostic[]
  revision: number
  pulse?: number
  resume?: { text: string; stale: boolean; line?: number; name?: string }
  onResumed: () => void
  commit: (patch: Partial<FieldDocument>, revision: number) => boolean
  children: ReactNode
}

function equations(doc: FieldDocument, field: EditorId): Equation[] {
  const a = analyze(doc)
  if (field === 'definitions')
    return a.allDefinitions
      .map(({ line, name, node }) => ({ line, name, latex: toLatex(node), display: notation(node) }))
      .sort((a, b) => a.line - b.line)
  if (field === 'vector')
    return [
      {
        line: 0,
        name: 'F',
        latex: '(' + a.components.map(toLatex).join(', ') + ')',
        display: '\\left(' + a.components.map(notation).join(',\\,') + '\\right)',
      },
    ]
  const node =
    field === 'potential'
      ? a.potential
      : field === 'R' && a.dimension === 3
        ? a.components[2]
        : a.previews[field]
  if (!node) return []
  return [
    { line: 0, name: field === 'potential' ? 'Φ' : field, latex: toLatex(node), display: notation(node) },
  ]
}

export function FormulaView({
  field,
  doc,
  label,
  title,
  issues,
  revision,
  pulse,
  resume,
  onResumed,
  commit,
  children,
}: Props) {
  const isBlock = field === 'definitions'
  const source = doc[field]
  const rows = useMemo(() => equations(doc, field), [doc, field])
  const [copy, setCopy] = useState<WorkingCopy>()
  const [code, setCode] = useState<number>()
  const [removing, ask] = useState<Equation>()
  const section = useRef<HTMLElement>(null)
  const caret = useRef(1)
  const consumed = useRef<Props['resume']>(undefined)
  const mustShow = issues.length > 0 || (!isBlock && field !== 'R' && !source.text.trim())
  const showCode = mustShow || code !== undefined
  const letter = isBlock ? label : field === 'potential' ? 'Φ' : field === 'vector' ? 'F' : field

  useLayoutEffect(() => {
    if (!resume || consumed.current === resume) return
    consumed.current = resume
    setCopy({
      version: resume.stale ? -1 : revision,
      line: resume.line ?? 0,
      name: resume.name,
      latex: resume.text,
      restored: true,
    })
    onResumed()
  }, [resume, revision, onResumed])
  useLayoutEffect(() => ask(undefined), [doc])
  const returnTo = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const line = returnTo.current
    if (line === undefined) return
    returnTo.current = undefined
    const area = section.current
    const row = area?.querySelector<HTMLElement>('[data-line="' + line + '"] .eq-read')
    ;(row ?? area?.querySelector<HTMLElement>('.eq-read, [data-add-definition]'))?.focus({
      preventScroll: true,
    })
  }, [copy, code])
  function close() {
    returnTo.current = copy?.line ?? (isBlock ? caret.current : 0)
    setCode(undefined)
    setCopy(undefined)
  }
  function edit(row?: Equation) {
    setCode(undefined)
    ask(undefined)
    setCopy({
      version: revision,
      line: row?.line ?? -1,
      name: isBlock ? (row?.name ?? '') : undefined,
      latex: row?.latex ?? '',
    })
  }
  function openCode(line = 1) {
    ask(undefined)
    setCopy(undefined)
    setCode(line)
  }
  function changeSource(text: string, focus = false) {
    const next = isBlock ? definitionSource(text) : { text, dialect: inputDialect(text) }
    if (commit({ [field]: next }, revision) && (focus || code === undefined)) openCode(caret.current)
  }
  function remove(row: Equation) {
    if (definitionInUse(doc, row.name) && removing !== row) ask(row)
    else {
      ask(undefined)
      commit(removeDefinition(doc, row.line), revision)
    }
  }
  function finish(name: string, text?: string, asSource = false) {
    if (!copy || copy.version !== revision) return
    const modified = text !== undefined || name !== (copy.name ?? '')
    if (modified) {
      const patch = isBlock
        ? editDefinition(doc, copy.line, name, text)
        : { [field]: { text: text ?? '', dialect: 'latex' as const } }
      if (!commit(patch, copy.version)) return
      if ((!text?.trim() && !isBlock) || analyze({ ...doc, ...patch }).issues.some((i) => i.field === field))
        asSource = true
    }
    if (asSource) openCode(copy.line < 0 ? source.text.split('\n').length + 1 : Math.max(1, copy.line))
    else close()
  }
  // R can be cleared while auto-detecting dimension. Keep the active editor
  // mounted until the user confirms, even as the plot becomes two-dimensional.
  if (field === 'R' && !copy && !showCode && !rows.length) return null
  const visual = copy && (
    <FormulaEntry
      key={copy.line}
      label={letter}
      copy={copy}
      revision={revision}
      cancel={close}
      commit={finish}
      validateName={(name) => definitionNameIssue(doc, copy.line, name)}
      pasteSource={(text, name) => {
        if (isBlock && /(^|\n)\s*\w+\s*=/.test(text)) changeSource(text, true)
        else finish(name, text, true)
      }}
    />
  )
  const component = field === 'P' || field === 'Q' || field === 'R'
  return (
    <section
      ref={section}
      className="equation-panel"
      data-source={field}
      data-dialect={source.dialect}
      aria-label={component ? field + ui(' 分量') : label}
    >
      {isBlock && (
        <div className="definition-heading">
          <h2>{label}</h2>
          {!showCode && !copy && (
            <>
              <SourceButton open={() => openCode()} />
              <button
                type="button"
                data-add-definition
                title={ui('新增定义')}
                aria-label={ui('新增定义')}
                onClick={() => edit()}
                disabled={rows.length >= 32}
              >
                <Glyph name="plus" size={14} />
                {!rows.length && ui('新增定义')}
              </button>
            </>
          )}
        </div>
      )}
      {showCode && (
        <div
          className="code-workspace"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !e.target || e.target instanceof HTMLButtonElement) return
            const done = e.key === 'Escape' || (e.key === 'Enter' && (!isBlock || e.metaKey || e.ctrlKey))
            if (done && !e.shiftKey) {
              e.preventDefault()
              e.stopPropagation()
              if (!mustShow) close()
            }
          }}
        >
          <div className="editor-tools">
            {!isBlock && (
              <b className="math-letter" title={title}>
                {letter}
              </b>
            )}
            <div className="edit-tabs">
              <button
                type="button"
                disabled={mustShow || !!copy}
                aria-label={ui('编辑公式')}
                title={mustShow ? ui('先修复源码再切换到公式。') : ui('编辑公式')}
                onClick={() => edit(rows.find((row) => row.line === caret.current) ?? rows[0])}
              >
                {ui('公式')}
              </button>
              <span aria-current="true">{ui('源码')}</span>
            </div>
            <button type="button" className="editor-apply" disabled={mustShow} onClick={close}>
              {ui('完成')}
            </button>
          </div>
          <div className="source-slot">
            <SourceEditor
              label={label + ui(' 源码')}
              value={source.text}
              diagnostics={issues}
              focusLine={code}
              onLineChange={(n) => {
                caret.current = n
              }}
              onChange={changeSource}
            />
            {pulse !== undefined && <i key={pulse} aria-hidden className="commit-pulse" />}
          </div>
          {!issues.length && (
            <small className="code-hint">
              {isBlock ? ui('每行一个定义，支持纯文本和 LaTeX。') : ui('支持纯文本与 LaTeX，回车完成。')}
            </small>
          )}
        </div>
      )}
      {!showCode &&
        rows.map((row) =>
          copy?.line === row.line ? (
            visual
          ) : (
            <EquationCard
              key={row.line}
              equation={row}
              title={isBlock ? row.name : title}
              edit={() => edit(row)}
              source={isBlock ? undefined : () => openCode()}
              busy={!!copy}
              paste={(text) => {
                if (!isBlock || /(^|\n)\s*\w+\s*=/.test(text)) changeSource(text, true)
                else if (commit(editDefinition(doc, row.line, row.name, text), revision)) openCode(row.line)
              }}
              remove={isBlock ? () => remove(row) : undefined}
            />
          ),
        )}
      {copy && (showCode || !rows.some((row) => copy.line === row.line)) && visual}
      {removing && (
        <div role="alert" className="delete-confirm">
          <span>
            {removing.name} · {ui('仍有公式引用这个变量，删除后可能改变计算结果。')}
          </span>
          <button onClick={() => ask(undefined)}>{ui('取消')}</button>
          <button className="danger-action" onClick={() => remove(removing)}>
            {ui('确认删除')}
          </button>
        </div>
      )}
      {!showCode && pulse !== undefined && <i key={pulse} aria-hidden className="commit-pulse" />}
      {children}
    </section>
  )
}
