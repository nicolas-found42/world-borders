import { test as base, expect } from '@playwright/test';

const test = base.extend<{ browserErrors: string[] }>({
  browserErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('response', (response) => {
        if (response.status() >= 400 && response.url().startsWith(new URL(page.url()).origin))
          errors.push(`${response.status()} ${response.url()}`);
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
const main = (page: import('@playwright/test').Page) => page.locator('main.app');

test('@smoke world atlas opens on a covered year and loads era shards lazily', async ({ page }) => {
  const shards: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/data/atlas/shard-')) shards.push(request.url());
  });
  await page.goto('./');
  await expect(main(page)).toHaveAttribute('data-view', 'atlas');
  await expect(main(page)).toHaveAttribute('data-coverage', 'covered');
  await expect(main(page)).toHaveAttribute('data-loaded-year', '1');
  expect(shards.length).toBeGreaterThan(0);
  expect(shards.length).toBeLessThan(19); // never the whole atlas for one year
});

test('years across all of recorded history show polities, BCE years included', async ({ page }) => {
  for (const year of [-3400, -2000, -500, 1000, 1776, 1938, 2024]) {
    await page.goto(`./?year=${year}`);
    await expect(main(page)).toHaveAttribute('data-year', String(year));
    await expect(main(page)).toHaveAttribute('data-coverage', 'covered');
    await expect(main(page)).toHaveAttribute('data-loaded-year', String(year));
    expect(Number(await main(page).getAttribute('data-polities'))).toBeGreaterThan(0);
  }
});

test('years after the source ends say which frame is shown', async ({ page }) => {
  await page.goto('./?year=2026');
  await expect(page.locator('.coverage-status')).toContainText('Latest source frame (2024)');
  await expect(main(page)).toHaveAttribute('data-coverage', 'covered');
});

test('jumping to a BCE year and stepping across the missing year zero', async ({ page }) => {
  await page.goto('./?year=-3');
  const input = page.getByLabel('Jump to year');
  await input.fill('-1');
  await input.blur();
  await expect(page.locator('.year-display')).toContainText('1BCE');
  await page.getByRole('button', { name: 'Forward one century' }).click();
  await expect(main(page)).toHaveAttribute('data-year', '100');
  await input.focus();
  await input.fill('-1');
  await input.blur();
  await page.locator('.timeline-input').focus();
  await page.keyboard.press('ArrowRight');
  await expect(main(page)).toHaveAttribute('data-year', '1');
});

test('invalid deep-link years fall back to 1 CE', async ({ page }) => {
  await page.goto('./?year=banana');
  await expect(main(page)).toHaveAttribute('data-year', '1');
  await page.goto('./?year=9999');
  await expect(main(page)).toHaveAttribute('data-year', '2026');
});

test('sources panel states licence, changes and the conflict policy', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Sources & coverage/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('CC BY 4.0');
  await expect(dialog).toContainText('Changes:');
  await expect(dialog).toContainText('effective control');
  await expect(dialog).toContainText('How overlapping borders are decided');
});

test('the reviewed pilot stays reachable', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: /Reviewed pilot/ }).click();
  await expect(page.getByRole('button', { name: 'Play timeline', exact: true })).toBeEnabled();
  await expect(page.locator('.pilot-tag')).toContainText('PILOT');
});
