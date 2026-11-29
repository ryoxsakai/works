import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createFixture } from './next-lesson-fixture.mjs';

const fixture = await createFixture();
const browser = await chromium.launch(
  process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {},
);
const services = [
  ['tutor', '[data-page-tab]', '[data-page-tab-panel] > .panel > .panel-header:first-child h2'],
  ['material', '[data-material-tab]', '.material-heading h2'],
  ['admission', null, '.admission-heading h2'],
  ['todo', null, '#view-title'],
  ['memo', null, '.memo-heading h2'],
];
const out = new URL('../test-artifacts/service-spacing/', import.meta.url);
await mkdir(out, { recursive: true });
try {
  for (const width of [320, 390, 640, 641, 730, 731, 1024, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width <= 730, reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.setItem('works_session_token', 'qa'));
    const page = await context.newPage();
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== fixture.base) return route.abort();
      if (url.pathname.startsWith('/api/material-library')) {
        return route.fulfill({ json: [] });
      }
      if (url.pathname === '/api/todo') {
        return route.fulfill({ json: { tasks: [], roles: [], categories: [], revision: 1, plannerVersion: 1 } });
      }
      if (url.pathname === '/api/memo') return route.fulfill({ json: { memos: [], categories: [], revision: 1 } });
      if (url.pathname === '/api/admissions') return route.fulfill({ json: [] });
      return route.continue();
    });
    try {
      let accountGlyph, headerGeometry;
      for (const [service, tabSelector, titleSelector] of services) {
        await page.goto(`${fixture.base}/${service}/`);
        const view = width <= 730 ? page.frameLocator("iframe:not([inert])") : page;
        const title = view.locator(`${titleSelector}:visible`);
        await expect(title).toBeVisible();
        const masthead = view.locator('.works-page-title');
        await expect(masthead.locator('svg')).toHaveCount(0);
        const geometry = await masthead.evaluate(el => {
          const bar = el.closest('.works-header');
          const size = el => {
            const {width,height,top} = el.getBoundingClientRect();
            const {paddingTop,paddingBottom,paddingLeft,paddingRight,lineHeight} = getComputedStyle(el);
            return [width,height,top,paddingTop,paddingBottom,paddingLeft,paddingRight,lineHeight];
          };
          return {
            header: size(bar),
            account: size(bar.querySelector('.user-icon-btn')),
            quick: size(bar.querySelector('.works-quick-add')),
          };
        });
        assert.equal(geometry.header[1], 61);
        assert.deepEqual(geometry.account.slice(0, 4), [44, 44, 8, '0px']);
        assert.equal(geometry.quick[1], 44);
        if (headerGeometry === undefined) headerGeometry = geometry;
        assert.deepEqual(geometry, headerGeometry, `${service} at ${width}px shares the same masthead geometry`);
        const accountIcon = view.locator('.works-header .user-icon-btn > svg');
        await expect(accountIcon).toBeVisible();
        const glyph = (await accountIcon.innerHTML()).replace(/\s+/g, ' ').trim();
        if (accountGlyph === undefined) accountGlyph = glyph;
        assert.equal(glyph, accountGlyph, 'signed-in account fallback is the same in all five services');
        assert.equal(Math.round((await accountIcon.boundingBox()).width), 22, `${service} at ${width}px account icon`);
        const titleLabel = masthead;
        await expect(titleLabel).toHaveText({
          tutor: '授業管理', material: '教材管理', admission: '入試管理', todo: 'ToDo', memo: 'メモ',
        }[service]);
        assert.ok(await titleLabel.evaluate(el => el.clientWidth >= el.scrollWidth - 1), `service name fits at ${width}px`);
        const tabs = tabSelector ? await view.locator(tabSelector).all() : [null];
        let tutorBar;
        for (const tab of tabs) {
          if (tab) {
            await tab.focus();
            await page.keyboard.press('Enter');
            await expect(tab).toHaveAttribute('aria-selected', 'true');
            await expect(tab).toBeFocused();
          }
          const layout = await title.evaluate((el, key) => {
            const header = document.querySelector('.works-header');
            const column = key === 'todo' ? document.querySelector('.planner-content') : document.querySelector('main');
            const r = el.getBoundingClientRect(), s = getComputedStyle(el);
            return {
              top: r.top - header.getBoundingClientRect().bottom,
              left: r.left - column.getBoundingClientRect().left,
              size: Number.parseFloat(s.fontSize),
              height: Number.parseFloat(s.lineHeight),
              overflow: document.documentElement.scrollWidth - innerWidth,
            };
          }, service);
          await expect(title.locator('svg,i')).toHaveCount(0);
          assert.ok(await title.locator('.works-service-heading-label').innerText());
          const controls = await view.locator('main .works-heading-action:visible').evaluateAll((buttons, key) =>
            buttons.filter(button => key !== 'memo' || getComputedStyle(button.closest('.memo-menu')).position !== 'fixed')
              .map(button => {
                const r = button.getBoundingClientRect(), c = getComputedStyle(button);
                return { width:r.width, height:r.height, radius:c.borderRadius, imageFit:[...button.querySelectorAll('svg')].every(el=>el.getBoundingClientRect().width===18) };
              }),service);
          assert.ok(controls.every(x => x.height >= (width <= 730 ? 44 : 40) && x.width >= (width <= 730 ? 44 : 40) && x.radius === '8px' && x.imageFit), `${service} action sizes at ${width}px: ${JSON.stringify(controls)}`);
          const message = `${service} at ${width}px: ${JSON.stringify(layout)}`;
          assert.ok(Math.abs(layout.top - (width <= 730 ? 10 : 16)) < 1, message);
          assert.ok(Math.abs(layout.left - (width <= 730 ? 16 : Math.min(28, Math.max(16, width * 0.02)))) < 1, message);
          assert.equal(layout.size, width <= 730 ? 17 : 20, message);
          assert.ok(Math.abs(layout.height - layout.size * 1.3) < 0.1, message);
          assert.ok(layout.overflow <= 1, message);
          if (tab) {
            const layout = await tab.evaluate(el => getComputedStyle(el.closest('.page-tabs')).position);
            assert.equal(layout, width <= 640 ? 'fixed' : 'sticky', message);
            if (service === 'tutor' && width <= 640) {
              const bar = await tab.evaluate(el => {
                const menu = el.closest('.page-tabs'), bounds = menu.getBoundingClientRect();
                return {
                  left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
                  targets: [...menu.querySelectorAll('button')].map(button => button.getBoundingClientRect().width),
                };
              });
              const expectedWidth = Math.min(width - 32, 360);
              assert.ok(Math.abs(bar.width - expectedWidth) < 1, `Tutor bottom bar at ${width}px: ${JSON.stringify(bar)}`);
              assert.ok(Math.abs(bar.left - (width - expectedWidth) / 2) < 1);
              assert.ok(bar.targets.every(target => target >= 48));
              if (tutorBar) assert.deepEqual(bar, tutorBar, 'all Tutor tabs use identical mobile menu geometry');
              tutorBar = bar;
            }
          }
        }
        if (width === 390 || width === 1440) {
          await page.screenshot({ path: new URL(`${width}-${service}.png`, out).pathname });
        }
      }
    } finally {
      await context.close();
    }
  }
  assert.equal(fixture.control.writes.length, 0);
  console.log('Common header/title spacing: five services, eight viewport sizes, keyboard tab switching and no writes.');
} finally {
  await browser.close();
  await fixture.close();
}
