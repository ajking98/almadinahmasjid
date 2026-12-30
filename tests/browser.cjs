const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = process.env.TEST_URL || 'http://127.0.0.1:3000';
const initial = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/site.json')));

(async () => {
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  const page = await context.newPage();
  fs.mkdirSync(path.join(__dirname, '../test-results'), { recursive: true });
  try {
    await page.goto(origin);
    await page.waitForFunction(() => window.siteData && document.querySelector('#times').textContent.includes('AM'));
    assert.equal(await page.locator('h1').textContent(), initial.title);
    assert.equal(await page.locator('.grill').count(), 1);
    assert.equal(await page.locator('#whatsapp figure').count(), 1);
    assert.equal(await page.locator('footer a').getAttribute('href'), 'admin/');

    await page.goto(origin + '/admin/');
    await page.locator('#setup-message').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#login').isDisabled(), true);
    await page.getByRole('button', { name: 'Explore the editor', exact: true }).click();
    await page.getByRole('button', { name: '+ Add a time change' }).click();
    const rule = page.locator('.rule').first();
    await rule.getByLabel('Start date').fill('2020-01-01');
    await rule.getByLabel('End date').fill('2090-12-31');
    await rule.locator('.prayer-group').filter({ has: page.getByRole('heading', { name: 'Fajr', exact: true }) }).getByLabel('Iqamah', { exact: true }).fill('06:45');
    await page.getByRole('button', { name: 'Friday prayers', exact: true }).click();
    await page.getByLabel('English khutbah starts').fill('12:45');
    await page.getByLabel('Announcements start').fill('13:15');
    await page.locator('#friday-fields').getByLabel('Iqamah', { exact: true }).fill('13:45');
    await page.getByRole('button', { name: 'Page content', exact: true }).click();
    await page.getByRole('button', { name: '+ Add a section' }).click();
    const section = page.locator('#sections > article').last();
    await section.getByLabel('Section heading', { exact: true }).fill('Community dinner');
    await section.getByLabel('Text', { exact: true }).fill('Everyone is welcome.\n\n<img src=x onerror=alert(1)>');
    await section.getByLabel('Menu label (optional)').fill('Dinner');
    await page.locator('#sections > article').first().getByLabel('Show on website').uncheck();
    const popupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Preview website ↗', exact: true }).click();
    const preview = await popupPromise;
    await preview.getByRole('heading', { name: 'Community dinner', exact: true }).waitFor();
    assert.equal(await preview.locator('#quran').count(), 0);
    assert.equal(await preview.locator('#jumuah td').last().textContent(), '1:45 PM');
    assert.match(await preview.locator('#times tr').first().textContent(), /6:45 AM/);
    assert.equal(await preview.locator('img[src="x"]').count(), 0);
    assert.match(await preview.locator('main').textContent(), /<img src=x onerror=alert\(1\)>/);
    assert.equal(await preview.getByRole('link', { name: 'Dinner', exact: true }).count(), 1);
    const fridayTimes = await preview.evaluate(async () => { const csv = await (await fetch('times.csv')).text(); return row(parse(csv), 2026, 3, 13).t.slice(3, 5); });
    assert.deepEqual(fridayTimes, [765, 825]);
    const dst = await preview.evaluate(async () => {
      const csv = await (await fetch('times.csv')).text(), result = row(parse(csv), 2027, 3, 9);
      return { off: result.off, iqamah: result.t[1], confirmed: needsConfirmation(result, P[0]) };
    });
    assert.deepEqual(dst, { off: -60, iqamah: 405, confirmed: false });
    await preview.close();
    page.on('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    assert.equal(await page.locator('#change-state').textContent(), 'No unpublished changes');

    // Exercise the browser's publish lifecycle with a local mock, never the live repository.
    let current = structuredClone(initial), saved, conflict = false, expired = false;
    await page.route('**/admin/config.json', route => route.fulfill({ json: { apiUrl: 'https://admin.example.test' } }));
    await page.route('https://admin.example.test/**', async route => {
      const request = route.request();
      const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (request.url().endsWith('/login')) return route.fulfill({ headers, json: { token: 'mock-session', expiresIn: 1800 } });
      if (expired) return route.fulfill({ status: 401, headers, json: { error: 'Session expired.' } });
      assert.equal(request.headers()['authorization'], 'Bearer mock-session');
      if (request.method() === 'GET') return route.fulfill({ headers, json: { content: current, sha: 'a'.repeat(40) } });
      if (conflict) return route.fulfill({ status: 409, headers, json: { error: 'The website changed. Download a backup and reload.' } });
      saved = request.postDataJSON(); current = saved.content;
      return route.fulfill({ headers, json: { sha: 'b'.repeat(40) } });
    });
    await page.reload();
    await page.locator('#login:enabled').waitFor();
    await page.getByLabel('Admin access code').fill('test-access-code-for-browser-only');
    await page.getByRole('button', { name: 'Unlock website manager', exact: true }).click();
    await page.locator('#login-panel').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Page content', exact: true }).click();
    await page.getByLabel('Welcome message', { exact: true }).fill('A warm welcome to our community.');
    await page.getByRole('button', { name: 'Publish changes', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, publish changes', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#change-state').textContent === 'No unpublished changes');
    assert.equal(saved.content.intro, 'A warm welcome to our community.'); assert.equal(saved.sha, 'a'.repeat(40));
    assert.equal(await page.evaluate(() => Object.keys(localStorage).length), 1); // Public timetable only; no login token stored.
    await page.getByLabel('Welcome message', { exact: true }).fill('Keep this edit after a conflict.'); conflict = true;
    await page.getByRole('button', { name: 'Publish changes', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, publish changes', exact: true }).click();
    await page.locator('#status').filter({ hasText: 'The website changed' }).waitFor();
    assert.equal(await page.getByLabel('Welcome message', { exact: true }).inputValue(), 'Keep this edit after a conflict.');
    conflict = false; expired = true;
    await page.getByRole('button', { name: 'Publish changes', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, publish changes', exact: true }).click();
    await page.locator('#login-panel').waitFor({ state: 'visible' });
    assert.equal(await page.getByLabel('Welcome message', { exact: true }).inputValue(), 'Keep this edit after a conflict.');
    assert.equal(await page.locator('#publish').isDisabled(), true);
    await page.screenshot({ path: path.join(__dirname, '../test-results/admin-desktop.png'), fullPage: true });

    const mobile = await context.newPage(); await mobile.setViewportSize({ width: 390, height: 844 });
    await mobile.goto(origin + '/admin/');
    await mobile.locator('#setup-message').waitFor({ state: 'visible' });
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await mobile.screenshot({ path: path.join(__dirname, '../test-results/admin-login-mobile.png'), fullPage: true });
    await mobile.getByRole('button', { name: 'Explore the editor', exact: true }).click();
    await mobile.getByRole('button', { name: '+ Add a time change' }).click();
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await mobile.screenshot({ path: path.join(__dirname, '../test-results/admin-times-mobile.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('Browser checks passed: static site, previews, prayer overrides, Friday times, safe text, sign-in, publishing, conflicts, expiry, mobile layout.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
