import { expect, test } from '@playwright/test';

test('/example opens and shows its name', async ({ page }) => {
  const response = await page.goto('/example');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Example');
});
