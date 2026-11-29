// Browser tests against the production build. Run by .github/workflows/deploy.yml.
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL_ = process.env.APP_URL ?? 'http://localhost:8080/tadfa3/';
mkdirSync('screenshots', { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
const page = await context.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));

let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${name}: ${error.message.split('\n').slice(0, 6).join(' | ')}`);
    await page.screenshot({ path: `screenshots/fail-${failures}.png` });
    await page.keyboard.press('Escape');
  }
}
const check = (ok, message) => { if (!ok) throw new Error(message); };
const button = (name) => page.getByRole('button', { name, exact: true });
const item = (name) => page.locator('button.name, button.tile').filter({ hasText: name }).first();
const gone = (locator) => locator.waitFor({ state: 'detached' });
const menu = async (name, action) => {
  await button(`Actions for ${name}`).click();
  await page.getByRole('menuitem', { name: action }).click();
};

await step('loads with an empty folder', async () => {
  await page.goto(URL_);
  await page.getByText('This folder is empty').waitFor();
});

await step('icon font renders icons, not their names', async () => {
  await page.evaluate(() => document.fonts.ready);
  const wide = await page.$$eval('mat-icon', (icons) => icons
    .filter((i) => i.offsetParent && i.getBoundingClientRect().width > 70).map((i) => i.textContent));
  check(!wide.length, `icons shown as text: ${wide}`);
});

await step('creates a folder and rejects a slash in names', async () => {
  await button('New folder').or(page.getByRole('button', { name: /New folder/ })).first().click();
  await page.getByLabel('Name', { exact: true }).fill('a/b');
  check(await button('Create').isDisabled(), 'Create should be disabled');
  await page.getByLabel('Name', { exact: true }).fill('Photos');
  await button('Create').click();
  await item('Photos').waitFor();
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWMjWgAAAABJRU5ErkJggg==', 'base64');
await step('uploads files', async () => {
  await page.getByTestId('file-input').setInputFiles([
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello from the test') },
    { name: 'dot.png', mimeType: 'image/png', buffer: png },
  ]);
  await item('notes.txt').waitFor();
  await item('dot.png').waitFor();
});

await step('keeps files after a reload', async () => {
  await page.reload();
  await item('notes.txt').waitFor();
});

await step('opens a folder and the Back button returns', async () => {
  await item('Photos').click();
  await page.getByText('This folder is empty').waitFor();
  check(page.url().includes('#/folder/'), page.url());
  await page.goBack();
  await item('notes.txt').waitFor();
});

await step('previews a text file', async () => {
  await item('notes.txt').click();
  await page.getByRole('dialog').getByText('hello from the test').waitFor();
  await button('Close').click();
  await gone(page.getByRole('dialog'));
});

await step('downloads one file unchanged', async () => {
  const waiting = page.waitForEvent('download');
  await menu('notes.txt', /Download/);
  const download = await waiting;
  check(download.suggestedFilename() === 'notes.txt', download.suggestedFilename());
  check(readFileSync(await download.path(), 'utf8') === 'hello from the test', 'wrong contents');
});

await step('renames', async () => {
  await menu('notes.txt', /Rename/);
  await page.getByLabel('Name', { exact: true }).fill('renamed.txt');
  await button('Save').click();
  await item('renamed.txt').waitFor();
});

await step('stars an item and lists it under Starred', async () => {
  await menu('renamed.txt', /Add star/);
  await page.getByRole('link', { name: /Starred/ }).click();
  await gone(item('dot.png')); // unstarred items are not listed
  await item('renamed.txt').waitFor();
  await page.getByRole('link', { name: /My files/ }).click();
  await item('dot.png').waitFor();
});

await step('searches and clears the search', async () => {
  await page.locator('h1, body').first().click({ position: { x: 600, y: 700 } });
  await page.keyboard.press('/');
  await page.keyboard.type('renam');
  await page.getByText('Search results (1)').waitFor();
  await button('Clear search').click();
  await item('dot.png').waitFor();
});

await step('downloads a selection as ZIP', async () => {
  await page.getByRole('checkbox', { name: 'Select renamed.txt' }).check();
  await page.getByRole('checkbox', { name: 'Select dot.png' }).check();
  await page.getByText('2 selected').waitFor();
  await page.screenshot({ path: 'screenshots/selection.png' });
  const waiting = page.waitForEvent('download');
  await button('Download selected').click();
  check((await waiting).suggestedFilename() === 'local-drive.zip', 'wrong name');
});

await step('moves a selection', async () => {
  await button('Move selected').click();
  await page.getByRole('dialog').getByRole('button', { name: /Photos/ }).click();
  await gone(item('renamed.txt'));
  await item('Photos').click();
  await item('renamed.txt').waitFor();
});

await step('shows grid view with an image thumbnail and sorting', async () => {
  await page.getByRole('radio', { name: 'Grid view' }).or(button('Grid view')).first().click();
  await page.locator('app-thumbnail img').waitFor();
  await button('Sort').click();
  await page.getByRole('menuitem', { name: /Size/ }).click();
  await page.screenshot({ path: 'screenshots/grid.png' });
  await page.getByRole('radio', { name: 'List view' }).or(button('List view')).first().click();
});

await step('deletes a selection with the keyboard', async () => {
  await page.getByRole('checkbox', { name: 'Select all items' }).check();
  await page.keyboard.press('Delete');
  await button('Delete').click();
  await page.getByText('This folder is empty').waitFor();
});

await step('uploads a folder, keeping its structure', async () => {
  const root = join(mkdtempSync(join(tmpdir(), 'up-')), 'Trip');
  mkdirSync(join(root, 'day1'), { recursive: true });
  writeFileSync(join(root, 'day1', 'plan.md'), '# plan');
  await page.goto(URL_); // start at the top level
  await item('My files').or(item('Photos')).first().waitFor();
  await page.getByTestId('folder-input').setInputFiles(root);
  await item('Trip').click();
  await item('day1').click();
  await item('plan.md').waitFor();
});

await step('switches theme and remembers it', async () => {
  await page.goto(URL_);
  await button('Use dark theme').click();
  await page.reload();
  await button('Use light theme').waitFor();
  await page.screenshot({ path: 'screenshots/dark.png' });
});

await step('fits a phone screen with the sidebar closed', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.reload();
  await item('Trip').waitFor();
  await page.waitForTimeout(500);
  check(!(await page.getByTestId('file-input').locator('..').isVisible()), 'sidebar is open');
  await page.screenshot({ path: 'screenshots/phone.png' });
  const overflow = await page.evaluate(() => [...document.querySelectorAll('main, .table-wrap, .controls')]
    .filter((el) => el.scrollWidth > el.clientWidth + 1)
    .map((el) => `${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`));
  check(!overflow.length, `horizontal overflow: ${overflow}`);
  const long = `${'a-very-long-file-name-without-spaces-'.repeat(4)}.txt`;
  await page.getByTestId('file-input').setInputFiles({ name: long, mimeType: 'text/plain', buffer: Buffer.from('x') });
  await page.getByRole('checkbox', { name: `Select ${long}` }).check();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'screenshots/phone-selection.png' });
  const offscreen = await page.evaluate(() => [...document.querySelectorAll('.controls button, .selection button, td.mat-column-actions button')]
    .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
    .map((el) => el.getAttribute('aria-label') ?? el.textContent.trim()));
  check(!offscreen.length, `buttons off screen: ${offscreen}`);
  const search = await page.locator('mat-form-field.search').boundingBox();
  check(search.width >= 150, `search box only ${search.width}px wide`);
});

await step('has no console errors', async () => check(!errors.length, errors.join(' | ')));

await browser.close();
console.log(failures ? `${failures} step(s) failed` : 'All steps passed');
process.exit(failures ? 1 : 0);
