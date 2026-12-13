import type { Locator } from '@playwright/test'

export async function choose(trigger: Locator, target: string | { label: string }) {
  await trigger.click()
  const popup = trigger.page().getByRole('listbox')
  const option =
    typeof target === 'string'
      ? popup.locator('[role="option"][data-value=' + JSON.stringify(target) + ']')
      : popup.getByRole('option', { name: target.label, exact: true })
  await option.click()
  // Measurements of the settled UI must follow the new snapshot's reveal.
  if (typeof target === 'string' && ['dark', 'paper', 'default'].includes(target))
    await trigger.page().locator('html[data-theme-wave]').waitFor({ state: 'detached' })
}
