/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser regression. */
const { chromium } = require('playwright');
const { expect } = require('playwright/test');
const assert = require('node:assert/strict');
const demo = require('../default_questions.json');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(demo => {
      if (sessionStorage.getItem('text-fit-seeded')) return;
      const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#92cda1"/></svg>');
      const shortLines = Array.from({ length:12 }, (_, i) => `${i+1}. A`).join('\n');
      const longLines = Array.from({ length:8 }, (_, i) => `${i+1}. Name the song, the artist, and the release year.`).join('\n\n');
      const base = { type:'standard', category:'FIT', standardAnswerCount:2, answered:false };
      localStorage.setItem('kimquizak_settings_v1', JSON.stringify({ ...demo.settings, hostMessages:[], boardRevealRules:{}, hideCategoryHeadersAtStart:false }));
      localStorage.setItem('kimquizak_teams_v1', JSON.stringify(demo.teams));
      localStorage.setItem('kimquizak_turn_state_v1', JSON.stringify({ order:demo.teams.map(t => t.id), boardIndex:0, lyricsIndex:0 }));
      localStorage.setItem('kimquizak_questions_v1', JSON.stringify([
        { ...base, id:'short', points:100, prompt:shortLines, answer:shortLines },
        { ...base, id:'long', points:200, prompt:longLines, answer:longLines },
        { ...base, id:'images', points:300, prompt:longLines, answer:shortLines, imageData:image, answerImageData:image },
        { ...base, id:'single', points:400, standardAnswerCount:1, prompt:shortLines, answer:longLines },
        { ...base, id:'compact', points:500, standardAnswerCount:12, prompt:longLines, answer:shortLines },
      ]));
      sessionStorage.setItem('text-fit-seeded', 'true');
    }, demo);
    await page.goto((process.env.QUIZ_TEST_URL || 'http://localhost:3017') + '/game');

    const issues = () => page.locator('.standard-question-modal').evaluate(root => {
      const area = root.querySelector('.standard-modal-scroll').getBoundingClientRect();
      const footer = root.querySelector('.question-modal-actions').getBoundingClientRect();
      const problems = [];
      for (const element of root.querySelectorAll('.standard-fluid-copy h1, .standard-fluid-copy p')) {
        const range = document.createRange();
        range.selectNodeContents(element);
        if ([...range.getClientRects()].some(rect => rect.top < area.top-2 || rect.bottom > Math.min(area.bottom,footer.top)+2 || rect.left < area.left-2 || rect.right > area.right+2)) {
          problems.push('text outside content area');
        }
      }
      for (const element of root.querySelectorAll('.standard-modal-scroll, .standard-fluid-copy')) {
        if (element.scrollHeight > element.clientHeight+1) problems.push('vertical overflow');
        if (getComputedStyle(element).overflowY === 'auto') problems.push('scrolling enabled');
      }
      return problems;
    });

    for (const viewport of [{width:1920,height:1080},{width:1280,height:720},{width:1024,height:600},{width:390,height:844}]) {
      await page.setViewportSize(viewport);
      for (const points of [100,200,300,400,500]) {
        await page.getByRole('button', { name:`FIT, ${points} points`, exact:true }).click();
        await expect.poll(issues).toEqual([]);
        await page.getByRole('button', { name:'Reveal answer', exact:true }).click();
        await expect.poll(issues).toEqual([]);
        if (points === 300) await page.screenshot({ path:`/tmp/standard-fitted-${viewport.width}.png` });
        await page.keyboard.press('Escape');
      }
      console.log(`PASS: multiline question/answer text stays above footer, with no scrolling: ${viewport.width}x${viewport.height}`);
    }
    // Refit an open card in both directions, including restoring larger text.
    await page.setViewportSize({width:1920,height:1080});
    await page.getByRole('button', { name:'FIT, 100 points', exact:true }).click();
    await page.getByRole('button', { name:'Reveal answer', exact:true }).click();
    await expect.poll(issues).toEqual([]);
    const fontSize = () => page.locator('.standard-answer-reveal h1').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const desktopSize = await fontSize();
    await page.setViewportSize({width:390,height:844});
    await expect.poll(issues).toEqual([]);
    await page.setViewportSize({width:1920,height:1080});
    await expect.poll(fontSize).toBeCloseTo(desktopSize, 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
