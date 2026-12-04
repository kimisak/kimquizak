/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser regression. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const demo = require('../default_questions.json');

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const origin = process.env.QUIZ_TEST_URL || 'http://127.0.0.1:3017';
    const questions = ['Alpha', 'Beta'].flatMap(category => [100, 200].map(points => ({
      id: category + points, category, points, type: 'standard', prompt: 'Question', answer: 'Answer', answered: false,
    })));
    const fixture = {
      ...demo, questions,
      settings: { ...demo.settings, boardRevealRules: {}, hostMessages: [], hideCategoryHeadersAtStart: false },
      turnState: { order: demo.teams.map(team => team.id), boardIndex: 0, lyricsIndex: 0 },
    };

    // Make IndexedDB questions arrive after the localStorage settings.
    await page.addInitScript(() => {
      const get = IDBObjectStore.prototype.get;
      const onsuccess = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess');
      IDBObjectStore.prototype.get = function (key) {
        const request = get.call(this, key);
        if (this.name === 'quiz' && key === 'questions' && location.pathname === '/config/questions') {
          Object.defineProperty(request, 'onsuccess', {
            set(handler) {
              onsuccess.set.call(this, event => setTimeout(() => handler.call(this, event), 450));
            },
          });
        }
        return request;
      };
    });

    await page.goto(origin + '/config/questions');
    await page.waitForFunction(() => localStorage.getItem('kimquizak_settings_v1'));
    await Promise.all([
      page.waitForEvent('load'),
      page.locator('.archive-panel input[type=file]').setInputFiles({
        name: 'synthetic-reveal-rules.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
      }),
    ]);

    const rules = {
      Alpha200: { when: 'category-complete', category: '__own_category__' },
      Beta200: { when: 'board-complete' },
    };
    const selectRule = async (category, rule) => {
      await page.locator(`[data-category-tab="${category}"] .question-category-tab-select`).click();
      const card = page.locator('.question-card[data-question-points="200"]');
      await card.locator('.question-card-toggle').click();
      await card.getByRole('combobox', { name: 'This question visibility' }).selectOption(rule);
    };
    const storedRules = () => page.evaluate(() =>
      JSON.parse(localStorage.getItem('kimquizak_settings_v1')).boardRevealRules?.questions);
    const linkTo = async path => {
      await page.locator(`a[href="${path}"]`).first().click();
      await page.waitForURL(`**${path}`);
    };
    const tile = (category, points) => page.getByRole('button', { name: `${category}, ${points} points`, exact: true });
    const play = async (category, points) => {
      await tile(category, points).click();
      await page.getByRole('button', { name: 'Reveal answer', exact: true }).click();
      await page.getByRole('button', { name: 'Correct', exact: true }).click();
    };

    await selectRule('Alpha', 'category-complete');
    await selectRule('Beta', 'board-complete');
    assert.deepEqual(await storedRules(), rules);

    await linkTo('/game');
    await tile('Alpha', 100).waitFor();
    assert.equal(await tile('Alpha', 200).count(), 0);
    assert.equal(await tile('Beta', 200).count(), 0);
    await linkTo('/config/questions');
    await page.locator('.question-card[data-question-points="200"]').waitFor();
    assert.deepEqual(await storedRules(), rules, 'Returning to the editor preserves both saved rules');
    await page.reload();
    await page.locator('.question-card[data-question-points="200"]').waitFor();
    assert.deepEqual(await storedRules(), rules, 'A reload with delayed questions preserves both rules');
    await page.locator('.question-card[data-question-points="200"] .question-card-toggle').click();
    assert.equal(await page.getByRole('combobox', { name: 'This question visibility' }).inputValue(), 'board-complete');

    await linkTo('/game');
    await play('Alpha', 100);
    await tile('Alpha', 200).waitFor();
    await play('Beta', 100);
    assert.equal(await tile('Beta', 200).count(), 0, 'Board finale waits for the category finale');
    await play('Alpha', 200);
    await tile('Beta', 200).waitFor();
    console.log('PASS: reveal rules survive navigation and reload, and the board unlocks in order');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
