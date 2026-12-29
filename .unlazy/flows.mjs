// usage: node flows.mjs  (expects vite preview on :5199). Drives every G7 flow in Brave and asserts the result.
import { chromium } from 'playwright-core';

const out = 'unslop';
const browser = await chromium.launch({ executablePath: '/usr/bin/brave', args: ['--disable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) process.exitCode = 1;
};
const nav = (v) => page.locator('nav[aria-label="Primary navigation"] button', { hasText: v }).click();

await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });

// Connect page on first load, no simulated data until asked
const connectHeading = await page.getByRole('heading', { name: 'Connect your charger' }).isVisible();
const navHidden = (await page.locator('nav[aria-label="Primary navigation"]').count()) === 0;
check('connect page', connectHeading && navHidden, `heading visible ${connectHeading}, nav hidden ${navHidden}`);
await page.getByRole('button', { name: 'Start simulator' }).click();
await page.waitForTimeout(1500);

// Model switch
const model = page.getByLabel('Simulated charger model');
await model.selectOption('AOC-C024');
await page.waitForTimeout(1500);
const c024 = (await page.locator('.device-name').textContent()).trim();
await nav('Ports');
const c024Ports = await page.getByRole('switch').count();
await model.selectOption('AOC-C025');
await page.waitForTimeout(1500);
const c025Ports = await page.getByRole('switch').count();
check('model switch', c024.includes('C024') && c025Ports === 4, `C024 shows "${c024}" with ${c024Ports} ports, C025 back to ${c025Ports} ports`);

// Profile switch
await page.getByRole('radio', { name: 'Turbo' }).click();
await page.waitForTimeout(600);
const turbo = await page.getByRole('radio', { name: 'Turbo' }).getAttribute('aria-checked');
const note = (await page.locator('.ports-mode-note').textContent()).trim();
check('profile switch', turbo === 'true', `Turbo aria-checked=${turbo}, note "${note}"`);

// Screen toggle
const screen = page.locator('button.control', { hasText: 'Screen' });
const screenBefore = (await screen.textContent()).trim();
await screen.click();
await page.waitForTimeout(600);
const screenAfter = (await screen.textContent()).trim();
check('screen toggle', screenBefore !== screenAfter, `"${screenBefore}" -> "${screenAfter}"`);
await screen.click();

// Port toggle
const c2 = page.getByRole('switch', { name: 'USB-C2 output' });
await c2.click();
await page.waitForTimeout(600);
const c2Off = await c2.getAttribute('aria-checked');
await page.screenshot({ path: `${out}/flow-port-off.png` });
await c2.click();
await page.waitForTimeout(600);
const c2On = await c2.getAttribute('aria-checked');
check('port toggle', c2Off === 'false' && c2On === 'true', `USB-C2 off=${c2Off}, back on=${c2On}`);

// Cap slider (keyboard commit)
const slider = page.getByLabel('USB-C2 power cap in watts');
const capBefore = await slider.inputValue();
await slider.focus();
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(800);
const capAfter = await slider.inputValue();
const custom = await page.getByRole('radio', { name: 'Custom' }).getAttribute('aria-checked');
check('cap slider', +capAfter === +capBefore - 10 && custom === 'true', `USB-C2 cap ${capBefore} W -> ${capAfter} W, profile Custom=${custom}`);

// Anti-brick guard + Simulated OTA flash
await nav('OTA Flash');
await page.getByRole('button', { name: 'Load test .bin' }).click();
await page.getByRole('radio', { name: /MCU Firmware/ }).click();
const blockText = (await page.locator('.guard-block').textContent()).trim();
const startDisabled = await page.getByRole('button', { name: 'Start flash' }).isDisabled();
check('OTA anti-brick guard', blockText.includes('Blocked to prevent bricking') && startDisabled, `${blockText}, Start disabled=${startDisabled}`);
await page.getByRole('radio', { name: /UI Animation/ }).click();
await page.getByRole('button', { name: 'Start flash' }).click();
await page.waitForSelector('.ota-progress');
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/flow-ota-mid.png` });
await page.waitForFunction(() => document.querySelector('.ota-message')?.textContent?.includes('Verified'), null, { timeout: 30000 });
const pct = (await page.locator('.ota-pct').textContent()).trim();
const lit = await page.locator('.chunk-map .dot-sent').count();
await page.screenshot({ path: `${out}/flow-ota-done.png` });
check('OTA simulated flash', pct === '100%' && lit === 96, `${pct}, ${lit}/96 chunk dots lit, "${(await page.locator('.ota-message').textContent()).trim()}"`);

// Animation preview renders the real 190 x 190 GIF
await page.locator('input[type="file"]').setInputFiles('assets/animations/phoenix-charging-190x190.gif');
await page.waitForFunction(() => document.querySelector('.ota-preview img')?.complete);
const previewW = await page.locator('.ota-preview img').evaluate((img) => img.naturalWidth);
const previewTitle = (await page.locator('.dropzone-title').textContent()).trim();
await page.screenshot({ path: `${out}/flow-ota-preview.png` });
check('OTA animation preview', previewW === 190 && previewTitle.includes('phoenix'), `naturalWidth ${previewW}, title "${previewTitle}"`);

// Firmware update manifest check
await page.getByRole('button', { name: 'Check for updates' }).click();
await page.waitForFunction(
  () => document.querySelector('.fw-check-status')?.textContent?.includes('updated '),
  null,
  { timeout: 10000 },
);
const fwStatus = (await page.locator('.fw-check-status').textContent()).trim();
check('OTA firmware update check', fwStatus.includes('match the Open AOHI manifest'), fwStatus);

// Inspector tabs
await nav('Inspector');
await page.getByRole('button', { name: 'Pause' }).click();
const dirs = async () => page.locator('.log-row:not(.log-head) > :nth-child(2)').allTextContents();
await page.getByRole('button', { name: 'Sent' }).click();
const sent = await dirs();
await page.getByRole('button', { name: 'Received' }).click();
const recv = await dirs();
await page.getByRole('button', { name: 'All frames' }).click();
const all = await dirs();
check(
  'inspector tabs',
  sent.length > 0 && sent.every((d) => d.trim() === 'TX') && recv.length > 0 && recv.every((d) => d.trim() === 'RX') && all.length === sent.length + recv.length,
  `Sent ${sent.length} all TX, Received ${recv.length} all RX, All ${all.length}`,
);

check('console', errors.length === 0, errors.length ? errors.join(' | ') : 'no errors');
console.log(results.join('\n'));
await browser.close();
