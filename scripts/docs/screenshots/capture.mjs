#!/usr/bin/env node
// Takes the web app screenshots of the manual in German and English, so they can be taken again after the app changed:
//   1. start an EMPTY development instance (see seed.mjs)
//   2. node scripts/docs/screenshots/capture.mjs --only=setup      (the wizard only shows while there are no users)
//   3. node scripts/docs/screenshots/seed.mjs                      (demo workshop, only made-up people and machines)
//   4. node scripts/docs/screenshots/capture.mjs [--only=resources,billing] [--name=part-of-a-name,another-name] [--lang=de]
//      --debug=<folder> keeps a picture of the page whenever a shot fails
// Shots are listed in shots/<area>.mjs and land in docs/_media/app/<language>/<name>.webp.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { APP_URL, DEMO_PASSWORD, PEOPLE } from './demo.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT = path.join(here, '..', '..', '..', 'docs', '_media', 'app');
const LANGUAGES = { de: 'de-DE', en: 'en-GB' };
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  wide: { width: 1600, height: 900 },
  mobile: { width: 390, height: 780 },
};
// Development-only and one-time notices that readers of the manual never see.
const HIDE =
  '[data-cy="development-license-banner"], .tsqd-parent-container { display: none !important; } ' +
  ':root { --development-license-banner-height: 0px !important; } * { caret-color: transparent !important; }';

const { values: options } = parseArgs({
  options: { only: { type: 'string' }, name: { type: 'string' }, lang: { type: 'string' }, debug: { type: 'string' } },
});

/** Signs in through the API once per person and language and keeps the cookies for all shots of that person. */
async function openContext(browser, language, viewport, person) {
  const context = await browser.newContext({
    baseURL: APP_URL,
    viewport: VIEWPORTS[viewport],
    deviceScaleFactor: 1.5,
    locale: LANGUAGES[language],
    timezoneId: 'Europe/Berlin',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    // A service worker would answer requests the shots want to answer themselves, and keeps closed pages in memory.
    serviceWorkers: 'block',
  });
  await context.addInitScript(
    ([lang, css]) => {
      localStorage.setItem('language', lang);
      localStorage.setItem('push-permission-dismissed', 'true');
      localStorage.setItem('donationPrompt:snoozedUntil', String(Date.now() + 1e10));
      localStorage.setItem('pwa-install-banner-dismissed-at', String(Date.now()));
      const add = () => document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
      if (document.head) add();
      else document.addEventListener('DOMContentLoaded', add);
    },
    [language, HIDE],
  );
  if (person) {
    const response = await context.request.post('/api/auth/session/local', {
      data: { username: PEOPLE[person].username, password: DEMO_PASSWORD, tokenLocation: 'cookie' },
      headers: { Origin: APP_URL },
    });
    if (!response.ok()) throw new Error(`Sign-in of ${person} failed: ${response.status()} ${await response.text()}`);
    // The app follows the language saved in the account, not the one of the browser.
    const saved = await context.request.patch('/api/users/me/locale', {
      data: { locale: language },
      headers: { Origin: APP_URL },
    });
    if (!saved.ok()) throw new Error(`Setting the language of ${person} failed: ${saved.status()}`);
  }
  return context;
}

async function settle(page) {
  await page.waitForLoadState('load');
  // Live updates keep connections open, so "networkidle" may never come.
  await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(400);
}

/**
 * A shot: { name, path?, as?, viewport?, run?, clip?, padding?, maxHeight?, fullPage? }
 *   as        person from demo.mjs (default "admin"), null = signed out
 *   run       async (page, { language, t }) => void: open dialogs, fill fields. t(de, en) picks the text on screen.
 *   clip      selector, or (page, { t }) => Locator: only this part of the page
 */
async function take(context, shot, language) {
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.setDefaultNavigationTimeout(20000);
  const t = (de, en) => (language === 'de' ? de : en);
  try {
    if (shot.path) await page.goto(typeof shot.path === 'function' ? await shot.path(page) : shot.path);
    await settle(page);
    if (shot.run) await shot.run(page, { language, t });
    await settle(page);
    let image;
    if (shot.clip) {
      const target = typeof shot.clip === 'function' ? shot.clip(page, { t }) : page.locator(shot.clip).first();
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      if (!box) throw new Error('The part to show is not visible');
      const { width, height } = page.viewportSize();
      const pad = shot.padding ?? 12;
      const x = Math.max(0, box.x - pad);
      const y = Math.max(0, box.y - pad);
      image = await page.screenshot({
        clip: {
          x,
          y,
          width: Math.min(width - x, box.x + box.width + pad - x),
          height: Math.min(shot.maxHeight ?? Infinity, height - y, box.y + box.height + pad - y),
        },
      });
    } else image = await page.screenshot({ fullPage: shot.fullPage ?? false });
    const file = path.join(OUTPUT, language, `${shot.name}.webp`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await sharp(image).webp({ quality: 82, effort: 6 }).toFile(file);
    console.log(`ok   ${language}/${shot.name} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
    return true;
  } catch (error) {
    console.error(`FAIL ${language}/${shot.name}: ${String(error.message).split('\n').slice(0, 4).join(' | ')}`);
    if (options.debug) await page.screenshot({ path: path.join(options.debug, `${language}-${shot.name}.png`) });
    return false;
  } finally {
    await page.close();
  }
}

const areas = options.only
  ? options.only.split(',')
  : fs
      .readdirSync(path.join(here, 'shots'))
      .map((file) => path.basename(file, '.mjs'))
      .filter((area) => area !== 'setup');
const shots = [];
for (const area of areas) shots.push(...(await import(`./shots/${area}.mjs`)).default);
const wanted = shots.filter(
  (shot) => !options.name || options.name.split(',').some((part) => shot.name.includes(part)),
);

const PARALLEL = 3;
const browser = await chromium.launch();
let failed = 0;
// One language after the other: a demo account has only one language at a time.
for (const language of Object.keys(LANGUAGES).filter((name) => !options.lang || name === options.lang)) {
  const contexts = new Map();
  const queue = [...wanted];
  const worker = async () => {
    for (let shot = queue.shift(); shot; shot = queue.shift()) {
      const person = shot.as === undefined ? 'admin' : shot.as;
      const viewport = shot.viewport ?? 'desktop';
      const key = `${person}/${viewport}`;
      if (!contexts.has(key)) contexts.set(key, openContext(browser, language, viewport, person));
      if (!(await take(await contexts.get(key), shot, language))) failed += 1;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  for (const context of contexts.values()) await (await context).close();
}
await browser.close();
if (failed) process.exitCode = 1;
