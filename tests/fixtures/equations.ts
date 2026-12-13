// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, type Page } from '@playwright/test'

// Follow the public card → source action. Diagnostics may have opened it
// already. The returned locator targets the actual editable CodeMirror surface.
export async function openSource(page: Page, label = 'P') {
  const id =
    (
      { 中间变量定义: 'definitions', '标量势函数 f': 'potential', 向量整式: 'vector' } as Record<
        string,
        string
      >
    )[label] ?? label
  const box = page.locator('[data-source="' + id + '"]')
  await expect(box).toBeVisible()
  const editor = box.getByRole('textbox', { name: / (?:源码|source)$/ })
  if (!(await editor.count())) {
    await box.hover()
    await box.locator('button[data-open-source]').click()
  }
  await expect(editor).toBeVisible()
  return editor
}
