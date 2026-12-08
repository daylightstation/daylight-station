import {expect} from '@playwright/test';

/** Check the owned archived fixture using the same keyboard path as Admin users: the collapsed Archived group. */
export async function assertArchivedHistory(page, fixtureId, expectedTitle) {
  const toggle=page.getByTestId('agendas-archived-toggle');
  const ownCard=page.locator(`a[href="/admin/content/agendas/${fixtureId}"]`);
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(ownCard).toHaveCount(0);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(ownCard).toHaveCount(1);
  await expect(ownCard).toBeVisible();
  await expect(ownCard).toContainText(expectedTitle);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(ownCard).toHaveCount(0);
}
