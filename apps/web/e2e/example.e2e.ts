import { expect, test } from '@playwright/test';

/* The form is the one that `pnpm gen feature` makes. Change this test together with the form. */
test('/example sends the form to the server and shows the answer', async ({ page }) => {
  await page.goto('/example');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Example');

  await page.getByLabel('Text').fill('hello');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Received: hello')).toBeVisible();
});
