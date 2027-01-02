import { expect, test, type Browser, type Page } from '@playwright/test';

const SHOTS = 'test-results/screens';
const run = Date.now().toString(36);
const problems: string[] = [];

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(600); // Let the animations finish.
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function person(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`${name}: ${message.text()}`);
  });
  return page;
}

async function signIn(page: Page, name: string) {
  await page.waitForFunction(() => 'e2eSignIn' in window);
  await page.evaluate(
    ([email, who]) =>
      (
        window as unknown as { e2eSignIn: (e: string, n: string, t: boolean) => Promise<void> }
      ).e2eSignIn(email!, who!, false),
    [`${name.toLowerCase()}-${run}@example.com`, name],
  );
  await page.getByText('I am 18 or older').click();
  await page.getByText('I agree to the privacy notice').click();
  await page.getByRole('button', { name: 'Start using Splitify' }).click();
}

const dialog = (page: Page) => page.locator('dialog[open]');

async function addExpense(page: Page, amount: string, what: string, date?: string) {
  await page.getByRole('link', { name: 'Add expense' }).click();
  await page.getByRole('textbox', { name: 'Amount', exact: true }).fill(amount);
  await page.getByLabel('What for?').fill(what);
  if (date) await page.locator('input[type=date]').fill(date);
  await page.getByRole('button', { name: /^Add ₹/ }).click();
  await expect(page.getByRole('link', { name: new RegExp(what) })).toBeVisible();
}

test('two flatmates share their bills', async ({ browser }) => {
  const aman = await person(browser, 'Aman');
  await aman.goto('/');
  await expect(aman.getByText('Only who was there pays.')).toBeVisible();
  await shot(aman, '01-landing');
  await signIn(aman, 'Aman');
  await expect(aman.getByText('Start with your flat')).toBeVisible();
  await shot(aman, '02-home-empty');

  // A group and its invite link
  await aman.getByRole('link', { name: 'Create a group' }).click();
  await dialog(aman).getByLabel('Name').fill('Flat 4B');
  await dialog(aman).getByRole('button', { name: 'Create group' }).click();
  await aman.getByRole('button', { name: 'Create an invite link' }).click();
  await expect(aman.getByAltText('QR code of the invite link')).toBeVisible();
  await shot(aman, '03-invite');
  await aman.getByRole('button', { name: 'Copy' }).click();
  const link = await aman.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/join#');
  const groupPath = new URL(aman.url()).pathname.replace('/settings', '');

  const priya = await person(browser, 'Priya');
  await priya.goto(link);
  await expect(priya.getByText('You are invited to a group.')).toBeVisible();
  expect(priya.url()).not.toContain('#');
  await signIn(priya, 'Priya');
  await priya.getByRole('button', { name: 'Join group' }).click();
  await expect(priya.getByRole('heading', { name: 'Flat 4B' })).toBeVisible();
  await expect(aman.getByText('2 people')).toBeVisible();

  // Expenses, one with a calculation and one from long ago
  await aman.getByRole('button', { name: 'Back' }).click();
  await expect(aman).toHaveURL(new RegExp(`${groupPath}$`));
  await addExpense(aman, '500+400', 'Dinner');
  await addExpense(aman, '1200', 'Electricity', '2025-03-10');
  await shot(aman, '04-group');

  await priya.getByRole('radio', { name: 'Balances' }).click();
  await expect(priya.getByText('You pay Aman')).toBeVisible();
  await shot(priya, '05-balances');
  await priya.getByRole('link', { name: 'Settle', exact: true }).click();
  await priya.getByRole('textbox', { name: 'Amount', exact: true }).fill('300');
  await priya.getByRole('radio', { name: 'UPI' }).click();
  await shot(priya, '06-settle');
  await priya.getByRole('button', { name: 'Record payment' }).click();
  await expect(priya.getByText('You pay Aman')).toBeVisible();

  // Change, comment, receipt
  await aman.getByRole('link', { name: /Dinner/ }).click();
  await aman.getByRole('link', { name: 'Edit' }).click();
  await aman.getByRole('textbox', { name: 'Amount', exact: true }).fill('960');
  await expect(aman.getByRole('textbox', { name: 'Amount', exact: true })).toHaveValue('960');
  await aman.getByRole('button', { name: 'Save changes' }).click();
  await dialog(aman).getByRole('button', { name: 'Wrong amount' }).click();
  await dialog(aman).getByRole('button', { name: 'Save changes' }).click();
  await expect(aman.getByText(/changed it to ₹960/)).toBeVisible();
  await aman.getByLabel('Comment', { exact: true }).fill('Extra roti was ₹60');
  await aman.getByRole('button', { name: 'Send' }).click();
  await expect(aman.getByText('Extra roti was ₹60')).toBeVisible();
  await aman.locator('input[type=file]').setInputFiles('apps/web/public/icon-512.png');
  await expect(aman.getByAltText('Receipt')).toBeVisible({ timeout: 60_000 });
  await shot(aman, '07-expense');

  // Refund, undo it, delete
  await aman.getByRole('button', { name: 'Refund' }).click();
  await dialog(aman).getByRole('textbox', { name: 'Refunded amount' }).fill('60');
  await dialog(aman).getByLabel('What came back?').fill('Cold roti');
  await dialog(aman).getByRole('button', { name: 'Record refund' }).click();
  await expect(aman.getByText(/was refunded/)).toBeVisible();
  await aman.getByRole('button', { name: 'Undo' }).click();
  await dialog(aman).getByRole('button', { name: 'Recorded by mistake' }).click();
  await dialog(aman).getByRole('button', { name: 'Undo refund' }).click();
  await expect(aman.getByText(/was refunded/)).toBeHidden();
  await aman.locator('.actions').getByRole('button', { name: 'Delete' }).click();
  await dialog(aman).getByRole('button', { name: 'Added twice' }).click();
  await dialog(aman).getByRole('button', { name: 'Delete expense' }).click();
  await expect(aman.getByRole('link', { name: /Electricity/ })).toBeVisible();
  await expect(aman.getByRole('link', { name: /Dinner/ })).toBeHidden();

  // A monthly bill
  await aman.getByRole('radio', { name: 'Monthly' }).click();
  await aman.getByRole('button', { name: 'Add a monthly bill' }).click();
  await dialog(aman).getByLabel('Name').fill('Rent');
  await dialog(aman).getByRole('textbox', { name: 'Amount', exact: true }).fill('18000');
  await dialog(aman).getByRole('button', { name: 'Add bill' }).click();
  await expect(dialog(aman)).toBeHidden();
  await expect(aman.getByText('Rent').first()).toBeVisible();
  await shot(aman, '08-monthly');

  await aman.getByRole('radio', { name: 'Spending' }).click();
  await expect(aman.getByText('By category')).toBeVisible();
  await shot(aman, '09-spending');

  // Money between two people
  await aman.getByRole('button', { name: 'Add', exact: true }).click();
  await dialog(aman)
    .getByRole('button', { name: /Money between two people/ })
    .click();
  await aman.getByRole('textbox', { name: 'Amount', exact: true }).fill('250');
  await aman.getByLabel('What for?').fill('Auto fare');
  await aman.getByRole('button', { name: 'Save', exact: true }).click();
  await aman.getByRole('link', { name: /Auto fare/ }).click();
  await aman.getByRole('button', { name: 'Record money paid back' }).click();
  await dialog(aman).getByRole('textbox', { name: 'Amount', exact: true }).fill('100');
  await dialog(aman).getByRole('radio', { name: 'Cash' }).click();
  await dialog(aman).getByRole('button', { name: 'Record' }).click();
  await expect(aman.getByText('₹100 paid back')).toBeVisible();
  await shot(aman, '10-debt');

  // The main pages, through the navigation
  const tabs = aman.locator('.tabs');
  await tabs.getByRole('link', { name: 'Home' }).click();
  await expect(aman.getByText(/Overall, you|All settled|It evens out/)).toBeVisible();
  await shot(aman, '11-home');
  await tabs.getByRole('link', { name: 'Activity' }).click();
  await expect(aman.getByText('Auto fare').first()).toBeVisible();
  await shot(aman, '12-activity');
  await tabs.getByRole('link', { name: 'Groups' }).click();
  await expect(aman.getByRole('link', { name: /Flat 4B/ }).first()).toBeVisible();
  await shot(aman, '13-groups');
  await tabs.getByRole('link', { name: 'Profile' }).click();
  await aman.getByRole('radio', { name: 'Dark' }).click();
  await shot(aman, '14-profile-dark');
  const download = aman.waitForEvent('download');
  await aman.getByRole('button', { name: /Export to a spreadsheet/ }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  await tabs.getByRole('link', { name: 'Home' }).click();
  await shot(aman, '15-home-dark');
  await tabs.getByRole('link', { name: 'Groups' }).click();
  await expect(aman.getByRole('heading', { level: 1, name: 'Groups' })).toBeVisible();
  await aman
    .locator('main')
    .getByRole('link', { name: /Flat 4B/ })
    .click();
  await aman.getByRole('link', { name: 'Add expense' }).click();
  await aman.getByRole('textbox', { name: 'Amount', exact: true }).fill('450');
  await shot(aman, '16-add-dark');

  // No page is wider than the phone.
  expect(await aman.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
  expect(problems).toEqual([]);
});
