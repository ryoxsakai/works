import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { createFixture } from './next-lesson-fixture.mjs';

const f = await createFixture();
const browser = await chromium.launch({
  executablePath: process.env.WORKS_TEST_CHROMIUM || undefined,
  args: ['--no-sandbox'],
});
function sample(test, medical = true) {
  const labels = test === '02'
    ? ['Grammar Review', 'Vocabulary Review', 'Exercise 1', 'Exercise 2']
    : ['Grammar Review', 'Vocabulary Review', 'Exercise'];
  return {
    version: 2, test, unitTitle: 'Unit ' + test,
    title: medical ? '医学部の英文法・語法1000' : '英文法・語法1000', count: 50,
    sections: labels.map((label, i) => ({
      position: i + 1, label, directions: 'Synthetic exercise for layout.',
      questions: Array.from({ length: (test === '02' ? [30, 10, 5, 5] : [30, 10, 10])[i] }, (_, j) => ({
        sourceLabel: test === '18' && i === 2 && j === 9 ? 'unknown'
          : String((Number(test) - 1) * 50 + [0, 30, 40, 45][i] + j + 1).padStart(3, '0'),
        no: [0, 30, 40, 45][i] + j + 1, kind: 'fill', options: [],
        stem: 'The sentence contains a ( ).', answer: 'blank',
        explanation: '「これはテスト用の和訳です。」\nSynthetic explanation.',
      })),
    })),
  };
}
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 640 });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== f.base) return route.abort();
      if (['/api/print/grammar-books', '/api/print/word-books'].includes(url.pathname))
        return route.fulfill({ json: [] });
      if (url.pathname === '/api/print/grammar2/medical-availability')
        return route.fulfill({ json: { unit01: true, units: ['02', '18', '19', '20'] } });
      const match = url.pathname.match(/^\/api\/print\/grammar2\/(grammar-1000(?:-medical)?)\/text\/(\d\d)$/);
      if (match) return route.fulfill({ json: sample(match[2], match[1].endsWith('-medical')) });
      return route.continue();
    });
    await page.goto(f.base + '/print/');
    await expect(page.locator('body')).toHaveAttribute('data-service-ready', 'true');
    await page.locator('[data-mode="grammar2"]').click();
    const series = page.getByRole('combobox', { name: '教材', exact: true });
    const choices = page.locator('[data-mode-panel=grammar2] [data-fixed-choices]');
    const answer = page.getByRole('checkbox', { name: '解答・解説も印刷' });
    const paper = page.getByRole('combobox', { name: '用紙', exact: true });
    await series.selectOption('grammar-1000-medical');
    const figure = page.locator('.fixed-exercise-figure');
    for (const input of await choices.locator('input:checked').all()) await input.uncheck();
    const groupCredits = page.locator('.fixed-section-title .fixed-section-source');
    const itemCredits = page.locator('.fixed-question-source');
    const selectUnit = async (unit) => {
      await choices.locator(`input[value="${unit}"]`).check();
      for (const input of await choices.locator(`input:checked:not([value="${unit}"])`).all()) await input.uncheck();
      await expect(page.locator('.fixed-question')).toHaveCount(50);
    };
    await selectUnit('02');
    await expect(groupCredits).toHaveText(['[久留米]', '[関西医科]']);
    await expect(groupCredits.locator('..').locator('strong')).toHaveText(['Exercise 1', 'Exercise 2']);
    await expect(itemCredits).toHaveCount(40);

    await selectUnit('18');
    await expect(itemCredits).toHaveCount(49);
    await expect(groupCredits).toHaveCount(0);

    await selectUnit('19');
    await expect(figure).toHaveCount(0);
    await expect(groupCredits).toHaveText(['[関西医科]']);
    await expect(itemCredits).toHaveCount(40);
    await selectUnit('20');
    await answer.check();
    for (const size of ['A4', 'A3']) {
      await paper.selectOption(size);
      await expect.poll(() => page.locator('style').evaluateAll(xs => xs.map(x => x.textContent).join(' ')))
        .toContain(size === 'A3' ? 'size: A3 landscape' : 'size: A4 portrait');
      await expect(figure).toHaveCount(1);
      await expect(figure.locator('figcaption')).toHaveText('Figure 1');
      const svg = figure.getByRole('img', { name: /カニッツァの三角形/ });
      await expect(svg).toBeVisible();
      assert.ok((await svg.evaluate(el => parseFloat(getComputedStyle(el).height))) > 45, 'Figure must have a readable printed size');
      await expect(page.locator('.fixed-question')).toHaveCount(50);
      await expect(page.locator('.g-answer-item')).toHaveCount(50);
      await expect(itemCredits).toHaveCount(40);
      await expect(itemCredits.first()).toHaveText('[福岡]');
      await expect(groupCredits).toHaveText(['[東邦]']);
      await expect(groupCredits.locator('..').locator('strong')).toHaveText(['Exercise']);
      await expect(page.locator('.g-answer-item .fixed-question-source')).toHaveCount(0);
      if (width === 1280) {
        await page.emulateMedia({ media: 'print' });
        await expect(svg).toBeVisible();
        const bytes = await page.pdf({ preferCSSPageSize: true });
        assert.equal([...Buffer.from(bytes).toString('latin1').matchAll(/\/Type \/Page\b/g)].length,
          await page.locator('.sheet-frame').count());
        await page.emulateMedia({ media: 'screen' });
      }
    }
    await series.selectOption('grammar-1000');
    for (const input of await choices.locator('input:checked').all()) await input.uncheck();
    await choices.locator('input[value="20"]').check();
    await expect(page.locator('.fixed-question')).toHaveCount(50);
    await expect(figure).toHaveCount(0);
    await expect(itemCredits).toHaveCount(0);
    await expect(groupCredits).toHaveCount(0);
    await page.close();
  }
  console.log('Medical print: one university per uniform Exercise heading and unit 20 figure on A4/A3; fallback and other sheets verified.');
} finally {
  await browser.close();
  await f.close();
}
