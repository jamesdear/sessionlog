// The app's screens at phone size, in a real browser (Chrome, through playwright-core): the
// main paths walked as a person would, and on every screen the things that break on a phone.
//
//   nothing wider than the screen (except a line you swipe along)
//   nothing to tap that's too small to hit
//   no errors in the console
//
// Each screen is saved as a picture in test-results/screens/ to look over.
//
// No account and no server: a fresh browser with a dummy sign-in stored (all a web build checks
// before showing the app) and every request off the page refused, so the app runs on what's on
// the device, as it does offline. Nothing real is read or written.
//
//   node --no-warnings scripts/test-screens.mts                 against npm run web (localhost:8082)
//   SCREENS_URL=http://localhost:8090 node … scripts/test-screens.mts   against a built copy (CI)
import { mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type * as PW from 'playwright-core';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
// the app's own copy (app/package.json devDependencies)
const { chromium } = createRequire(join(root, 'app/package.json'))('playwright-core') as typeof PW;
const URL_ = process.env.SCREENS_URL ?? 'http://localhost:8082';
const OUT = join(root, 'test-results/screens');
const PHONE = { width: 390, height: 844 };
/** Hard to hit with a thumb: shorter than this either way, or both ways under MIN_TAP_BOTH. */
const MIN_TAP = 30;
const MIN_TAP_BOTH = 40;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: process.env.HEADED ? false : true });
const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const origin = new URL(URL_).origin;
// the app's own files only: the data server and the rest are refused, as offline
// SessionLog's own sign-in, answered as the server would (server/accounts.py)
await ctx.route('**/session/**', async (r) => {
  const u = new URL(r.request().url());
  const body = r.request().postDataJSON?.() ?? {};
  const json = (status: number, j: object) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(j) });
  if (u.pathname === '/session/email') return json(200, { ok: true, message: 'If that address is invited, a code is on its way.' });
  if (u.pathname === '/session/code')
    return body.code === '123456' ? json(200, { token: 'sl_test', email: body.email, name: null, linked: false }) : json(401, { detail: 'That code isn’t right, or it’s run out. Ask for a new one.' });
  if (u.pathname === '/session/me') return json(200, { email: 'friend@example.com', name: null, linked: false });
  return json(200, { ok: true });
});
await ctx.route('**/*', (r) => {
  const u = new URL(r.request().url());
  if (u.pathname.startsWith('/session/')) return r.fallback();
  const own = u.origin === origin && !u.pathname.startsWith('/api') && !u.pathname.startsWith('/data');
  return own ? r.continue() : r.abort('internetdisconnected');
});
await ctx.addInitScript(() => {
  // signed in, as far as a web build can tell (api/client.web.ts restoreSession)
  // (not on the sign-in walk-through: ?signedout, or once signed in to SessionLog itself)
  if (!localStorage.getItem('gt.tokens') && !localStorage.getItem('sl.session') && !location.search.includes('signedout')) localStorage.setItem('gt.tokens', JSON.stringify({ access: 'test', refresh: 'test', expiresAt: Date.now() + 365 * 864e5 }));
  // the browser's own confirm() stands in for the app's dialogs on the web (lib/alert.web.ts): yes
  window.confirm = () => true;
  window.alert = () => {};
});

const page = await ctx.newPage();
const problems: string[] = [];
let screen = 'start';
page.on('pageerror', (e) => problems.push(`${screen}: page error: ${e.message}`));
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const t = m.text();
  // requests refused on purpose (above), and what the app logs when they fail
  if (/ERR_INTERNET_DISCONNECTED|Failed to load resource|Failed to fetch|NetworkError|net::/i.test(t)) return;
  problems.push(`${screen}: console error: ${t.slice(0, 200)}`);
});

/** What breaks on a phone, on the screen as it is now. */
async function check(name: string) {
  screen = name;
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  const found = await page.evaluate(
    ({ minTap, minBoth }) => {
      const out: string[] = [];
      const vw = window.innerWidth;
      const label = (el: Element) => (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) || el.getAttribute('aria-label') || el.tagName.toLowerCase();
      /** Inside a line you swipe along (overflow-x scroll): allowed past the edge. */
      const swiped = (el: Element) => {
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll') return p.scrollWidth > p.clientWidth;
        }
        return false;
      };
      /** The part of it left on show once boxes that hide what spills out of them (a ruler's far ticks) have cut it. */
      const shown = (el: Element, r: DOMRect) => {
        let [l, rt] = [r.left, r.right];
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o !== 'hidden' && o !== 'clip') continue;
          const q = p.getBoundingClientRect();
          [l, rt] = [Math.max(l, q.left), Math.min(rt, q.right)];
        }
        return { left: l, right: rt };
      };
      // a parent see-through counts too (a tab not shown is kept in the page at opacity 0)
      const visible = (r: DOMRect, el: Element) => r.width > 0 && r.height > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      if (document.scrollingElement && document.scrollingElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.scrollingElement.scrollWidth} px wide)`);
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (!visible(r, el) || el.children.length) continue; // leaves: text and icons
        const v = shown(el, r);
        if (v.right <= v.left) continue; // cut off entirely
        if ((v.right > vw + 1 || v.left < -1) && !swiped(el)) out.push(`past the edge: "${label(el)}" (${Math.round(r.left)}–${Math.round(r.right)} of ${vw})`);
      }
      const block = (el: Element) => {
        let b: Element | null = el;
        while (b && getComputedStyle(b).display.startsWith('inline')) b = b.parentElement;
        return b;
      };
      // text that spills out of its box, or runs into other text ("NOT FINISHEDTIME HELD")
      const texts: { el: Element; r: DOMRect }[] = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.children.length || !/[A-Za-z0-9]/.test(el.textContent ?? '') || swiped(el)) continue;
        const r = el.getBoundingClientRect();
        if (!visible(r, el)) continue;
        const he = el as HTMLElement;
        if (he.scrollWidth > he.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && getComputedStyle(el).whiteSpace !== 'nowrap') out.push(`text spills out of its box: "${label(el)}"`);
        // the letters, not the box they sit in (a column's box can touch the next one's)
        const range = document.createRange();
        range.selectNodeContents(el);
        const lr = range.getBoundingClientRect();
        // scrolled out of its list (under the tab bar, say): not on screen, so it clashes with nothing
        let top = lr.top;
        let bottom = lr.bottom;
        for (let p = el.parentElement; p; p = p.parentElement) {
          if (getComputedStyle(p).overflowY === 'visible') continue;
          const q = p.getBoundingClientRect();
          [top, bottom] = [Math.max(top, q.top), Math.min(bottom, q.bottom)];
        }
        if (bottom <= top) continue;
        texts.push({ el, r: lr });
      }
      for (let i = 0; i < texts.length; i++)
        for (let j = i + 1; j < texts.length; j++) {
          const a = texts[i].r;
          const b = texts[j].r;
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          // on the same line (a big number's box reaching the caption under it isn't a clash)
          const sameLine = Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < Math.min(a.height, b.height) / 2;
          // separate blocks touching: two labels that read as one; spans inside one block are one text
          const touching = w > -2 && block(texts[i].el) !== block(texts[j].el);
          if (sameLine && h > 2 && (w > 1 || touching) && !texts[i].el.contains(texts[j].el) && !texts[j].el.contains(texts[i].el)) out.push(`text overlaps: "${label(texts[i].el)}" and "${label(texts[j].el)}"`);
        }
      for (const el of document.querySelectorAll('[role="button"], button, a[href], input, textarea, [tabindex="0"]')) {
        const r = el.getBoundingClientRect();
        if (!visible(r, el)) continue;
        if (r.width < minTap || r.height < minTap || (r.width < minBoth && r.height < minBoth)) out.push(`too small to tap: "${label(el)}" (${Math.round(r.width)} × ${Math.round(r.height)})`);
      }
      return [...new Set(out)];
    },
    { minTap: MIN_TAP, minBoth: MIN_TAP_BOTH },
  );
  for (const f of found) problems.push(`${name}: ${f}`);
}

// visible only: screens further back in the stack stay in the page, hidden
const text = (t: string | RegExp) => page.getByText(t).filter({ visible: true }).first();
async function tap(t: string | RegExp) {
  await text(t).click();
}
async function sees(t: string | RegExp, what = String(t)) {
  try {
    await text(t).waitFor({ state: 'visible', timeout: 5000 });
  } catch {
    problems.push(`${screen}: expected to see ${what}`);
  }
}

try {
  // ── signing in: Google, or a code by email ──
  await page.goto(URL_ + '/?signedout');
  await sees('Email me a code');
  await check('00a-sign-in');
  await page.getByPlaceholder('Your email').fill('friend@example.com');
  await tap('Email me a code');
  await sees(/a code is on its way/);
  await page.getByPlaceholder('123456').fill('111111');
  await tap(/^Sign in$/);
  await sees(/That code isn’t right/, 'a wrong code, said so');
  await check('00b-code');
  await page.getByPlaceholder('123456').fill('123456');
  await tap(/^Sign in$/);
  await sees('Start session', 'signed in with the code');
  await tap(/^Account$/);
  await sees(/^SessionLog$/, 'who you’re signed in as');
  await check('00c-account');

  // ── home, and a session at home ──
  await page.goto(URL_);
  await sees('Start session');
  await check('01-home');
  await tap('Start session');
  await sees('Where are you?');
  await check('02-where');
  await page.getByText(/^Home$/).last().click(); // in the sheet, not the page's title
  await sees('Log an activity');
  await check('03-session');

  // ── training: the equipment here, a block added ──
  await tap(/^Training$/);
  await sees('Equipment here');
  await sees(/^Edge$/, 'the default Edge');
  await check('04-training');
  await tap(/^Change$/);
  await tap(/^Hangboard$/);
  await sees('WHICH HANGBOARD?', 'known boards, as a step on from the chips');
  await sees('Beastmaker 1000');
  await check('05a-add-hangboard');
  await tap(/^Pickup block$/);
  await sees('WHICH BLOCK?', 'known blocks to choose from');
  await sees('The Block');
  await sees(/MXEdge Lift \(large\)/);
  await check('05b-add-block');
  await tap(/^Kettlebells$/);
  await sees(/One item covers all the kettlebells here/, 'the weight is set with each set');
  await check('05c-add-kettlebells');
  await tap(/^Pickup block$/);
  await page.getByPlaceholder(/Name, e\.g\./).first().fill('Tension Block');
  await page.keyboard.press('Enter');
  await sees('Tension Block');
  await check('05-equipment');
  await tap(/^Done$/);

  // ── a set by hand: a pickup at 20 mm ──
  await sees('Just train');
  await tap('Already done one? Log it');
  await text(/^Pickup$/).click();
  await sees('Edge depth');
  await sees(/^20 mm$/, 'the depth a pickup starts at');
  await sees(/^20 kg$/, 'the load a pickup starts at');
  await check('06-log-a-set');
  await tap(/^Done$/);
  await sees(/^Pickup logged$/, 'the set saved');
  await sees(/^Undo$/, 'a way to take it back');
  await sees(/Today · 1 set/, 'the set, on the Training screen');
  // the toast goes by itself (and leaves nothing behind over the screen)
  try {
    await page.getByText(/^Pickup logged$/).waitFor({ state: 'detached', timeout: 8000 });
  } catch {
    problems.push(`${screen}: the toast stays`);
  }
  await text(/^Hang$/).click();
  await sees('Edge depth', 'a hang on the plain Edge, by depth');
  await check('07-log-a-hang');
  await tap('Already done one? Log it');

  // ── just training: the pickup again, twice, then saved as a workout ──
  await sees('SAME AGAIN');
  await check('07b-same-again');
  await page.getByText(/^Pickup · Half crimp/).filter({ visible: true }).first().click();
  await sees(/^Go$/);
  await sees(/^20 kg$/, 'the load it was done at');
  await check('15-just-train-setup');
  // an exercise with nothing to do it on here: say what, and it's added as you go
  await text(/^Curl$/).click();
  await sees('Curl: what are you using?', 'kit asked for, not hidden');
  await tap(/^Dumbbells$/);
  await page.getByLabel('Add Dumbbells').filter({ visible: true }).click();
  await sees(/^\+ Add another$/, 'the dumbbells, added and chosen');
  await check('15b-kit-as-you-go');
  await tap(/^\+ Add another$/);
  await sees('Curl: what else are you using?');
  await tap(/^Cancel$/);
  await text(/^Pickup$/).click();
  await sees(/^20 kg$/, 'back on the pickup, at its last load');
  await tap(/^Go$/);
  await sees(/^Set done$/);
  await check('16-just-train-set');
  await tap(/^Set done$/);
  await sees(/^Go again$/);
  await sees('Did fewer reps?');
  await check('17-just-train-rest');
  await tap(/^Go again$/);
  await tap(/^Set done$/);
  await tap(/^Finish$/);
  await sees('2 of 2 sets completed. They’re saved in the session.');
  await check('18-just-train-done');
  await tap('Save as a workout');
  await page.getByPlaceholder('Workout name').filter({ visible: true }).waitFor({ timeout: 5000 });
  if (!/^My session /.test(await page.getByPlaceholder('Workout name').filter({ visible: true }).inputValue())) problems.push(`${screen}: the workout made from the sets isn't named "My session …"`);
  await check('19-sets-as-workout');
  await page.getByLabel('Back').filter({ visible: true }).click();
  await tap('Back to the session');
  await sees(/Today · 3 sets/, 'all three sets, on the Training screen');

  // ── a workout: pickups, counted, one hand at a time ──
  const card = page.locator('div:visible').filter({ has: page.getByText(/^Pickup reps$/) }).filter({ has: page.getByText(/^Start$/) }).last();
  await card.getByText(/^Start$/).click();
  await sees('Tension Block');
  await check('08-timer-start');
  await tap(/^Start$/);
  await sees(/GET READY/);
  await check('09-timer-ready');
  await tap('Start now');
  await sees(/^Set done$/);
  await check('10-timer-counted');
  await tap(/^Set done$/);
  await sees(/SWITCH TO RIGHT HAND/);
  await tap('Did fewer reps?');
  await sees('REPS DONE');
  await check('11-timer-fix');
  // 4 of 5 to start with: one fewer
  await text(/^4 of 5$/).locator('xpath=preceding-sibling::*[1]').click();
  await sees(/^3 of 5$/);
  await tap(/^Save$/);
  await sees(/3 of 5 reps/, 'the correction');
  await tap('Other hand now');
  await tap(/^Set done$/);
  await sees('NEXT SET IN');
  await check('12-timer-rest');
  await page.getByLabel('Close').filter({ visible: true }).click(); // stop (the confirm says yes)
  await sees('Equipment here', 'back on the Training screen');

  // ── the session shows the sets ──
  await page.getByLabel('Back').filter({ visible: true }).click();
  await sees('Pickup · Half crimp', 'the sets in the session');
  await sees(/3\/5 reps/, 'the corrected set');
  await sees('Not finished');
  await text('Not finished').scrollIntoViewIfNeeded();
  await check('13-session-sets');

  // ── a workout copied to change: a pyramid ──
  await tap(/^Training$/);
  const pull = page.locator('div:visible').filter({ has: page.getByText(/^Pulling strength$/) }).filter({ has: page.getByText('Copy and change') }).last();
  await pull.getByText('Copy and change').click();
  if ((await page.getByPlaceholder('Workout name').filter({ visible: true }).inputValue()) !== 'Pulling strength (mine)') problems.push(`${screen}: the copy isn't named "Pulling strength (mine)"`);
  await page.getByText('Set 4 reps').first().scrollIntoViewIfNeeded();
  await sees('Set 4 reps', 'the pyramid set by set');
  await check('14-workout-editor');
} catch (e) {
  problems.push(`${screen}: stopped: ${(e as Error).message.split('\n')[0]}`);
  await page.screenshot({ path: join(OUT, `zz-stopped.png`) }).catch(() => {});
} finally {
  await browser.close();
}

if (problems.length) {
  console.error(`screens: ${problems.length} problem${problems.length === 1 ? '' : 's'} (pictures in test-results/screens)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('screens: ok (pictures in test-results/screens)');
