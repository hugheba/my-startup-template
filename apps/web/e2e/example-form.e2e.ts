import { expect, test } from '@playwright/test';

/* The other tests call the server action directly. This one sends the form through Next.js. */
test('/example sends the form to the server and shows the answer', async ({ page }) => {
  await page.goto('/example');
  await page.getByLabel('Text').fill('hello');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Received: hello')).toBeVisible();
});
