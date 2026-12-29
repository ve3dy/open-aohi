// usage: node shot.mjs <outPrefix> [width] [height] [theme]
import { chromium } from 'playwright-core';

const [prefix = 'unslop/shot', w = '1440', h = '900', theme = 'dark'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/brave', args: ['--disable-gpu'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
if (theme === 'light') {
  await page.getByRole('button', { name: /theme/i }).first().click();
  await page.waitForTimeout(300);
}
await page.screenshot({ path: `${prefix}-${w}-${theme}-connect.png`, fullPage: true });
await page.getByRole('button', { name: 'Start simulator' }).click();
await page.waitForTimeout(2500);
const views = ['Overview', 'Ports', 'OTA Flash', 'Inspector'];
for (const v of views) {
  const btn = page.locator('nav[aria-label="Primary navigation"] button', { hasText: v });
  if (await btn.count()) await btn.first().click();
  else await page.getByRole('button', { name: v }).first().click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${prefix}-${w}-${theme}-${v.replace(/\s+/g, '').toLowerCase()}.png`, fullPage: true });
}
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no console errors');
await browser.close();
