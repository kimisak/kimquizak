/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser regression. */
const { chromium } = require('playwright');
const { expect } = require('playwright/test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const demo = require('../default_questions.json');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  try {
    const page = await browser.newPage({ viewport: { width:1440, height:900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = process.env.QUIZ_TEST_URL || 'http://localhost:3017';
    const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#92cda1"/></svg>');
    const questionImage = image.replace('92cda1', 'ead08d');
    const base = { category:'MUSIC', type:'standard', prompt:'Name the song and the artist.', answer:'A fictional song · A fictional artist', answered:false };
    const fixture = { ...demo, questions:[
      { ...base, id:'single', points:100 },
      { ...base, id:'none', points:200, standardAnswerCount:2 },
      { ...base, id:'two', points:300 },
      { ...base, id:'image', points:400, standardAnswerCount:3, imageData:questionImage, imageName:'Question diagram', answerImageData:image, answerImageName:'Answer diagram' },
      { ...base, id:'three', points:500, standardAnswerCount:3 },
      { ...base, id:'many', points:600, standardAnswerCount:12 },
      { ...base, id:'four', points:700, standardAnswerCount:4 },
    ], scoreHistory:[], turnState:{ order:demo.teams.map(team => team.id), boardIndex:0, lyricsIndex:0 }, settings:{ ...demo.settings, boardRevealRules:{}, hostMessages:[], hideCategoryHeadersAtStart:false } };
    const importQuiz = async data => {
      await page.goto(origin + '/config/questions');
      await page.waitForFunction(() => localStorage.getItem('kimquizak_settings_v1'));
      await Promise.all([page.waitForEvent('load'), page.locator('.archive-panel input[type=file]').setInputFiles({ name:'synthetic-standard.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data)) })]);
      await page.locator('.question-card[data-question-points="300"]').waitFor();
    };
    const exportQuiz = async () => {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name:/Download backup/ }).click();
      return JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'));
    };
    const modal = page.locator('.standard-question-modal');
    const applyButton = modal.locator('.standard-marking-award');
    const cycleButton = modal.locator('.standard-marking-cycle');
    const selectCount = async target => {
      for (let attempt=0; attempt<=12; attempt++) {
        const match = /, (\d+) of (\d+) correct/.exec(await cycleButton.getAttribute('aria-label'));
        const current = Number(match[1]), total = Number(match[2]);
        if (current === target) return;
        await cycleButton.click();
        await expect(cycleButton).toHaveAccessibleName(new RegExp(`, ${(current+1)%(total+1)} of ${total} correct`));
      }
      assert.fail('Could not select correct-answer count');
    };
    const open = async points => {
      await page.getByRole('button', { name:`MUSIC, ${points} points`, exact:true }).click();
      if (points === 400) {
        await expect(modal.locator('.question-image-primary')).toHaveAttribute('src', questionImage);
        await expect(modal.locator('.standard-image-switch')).toHaveCount(0);
      }
      await modal.getByRole('button', { name:'Reveal answer', exact:true }).click();
    };
    const scores = () => page.evaluate(() => JSON.parse(localStorage.getItem('kimquizak_teams_v1')).map(team => team.score));
    await importQuiz(fixture);
    const card = page.locator('.question-card[data-question-points="300"]');
    await card.click();
    const answerCount = card.getByRole('spinbutton', { name:'Answers that earn points' });
    assert.equal(await answerCount.inputValue(), '1');
    await answerCount.fill('13'); await answerCount.blur();
    assert.equal(await answerCount.inputValue(), '12', 'Configured count is capped at twelve');
    await answerCount.fill('0'); await answerCount.blur();
    assert.equal(await answerCount.inputValue(), '1', 'Configured count has a minimum of one');
    await answerCount.fill(''); await answerCount.blur();
    assert.equal(await answerCount.inputValue(), '1', 'Clearing the config field restores the default');
    await answerCount.fill('2'); await answerCount.blur();
    await card.getByRole('button', { name:'Multiple choice', exact:true }).click();
    await card.getByRole('button', { name:'Standard', exact:true }).click();
    assert.equal(await answerCount.inputValue(), '2', 'Type drafts restore split scoring');
    let saved = await exportQuiz();
    assert.equal(saved.questions.find(q => q.id === 'two').standardAnswerCount, 2);
    await page.reload(); await card.click();
    assert.equal(await answerCount.inputValue(), '2', 'Answer count survives reload');
    await page.goto(origin + '/game');
    for (const viewport of [{width:1920,height:1080},{width:1280,height:720},{width:390,height:844}]) {
      await page.setViewportSize(viewport);
      for (const points of [300,400,500,600,700]) {
        await open(points);
        assert.equal(await applyButton.isDisabled(), false, 'The split control starts at zero and permits zero-credit completion');
        const layout = await modal.evaluate(root => {
          const footer = root.querySelector('.standard-marking-actions');
          const box = root.getBoundingClientRect();
          const controls = [...footer.querySelectorAll('button,input,select')];
          return { fits:footer.scrollWidth <= footer.clientWidth + 1 && footer.getBoundingClientRect().bottom <= box.bottom + 1 && controls.every(el => { const r=el.getBoundingClientRect(); return r.top >= box.top && r.right <= box.right + 1 && r.left >= box.left - 1 && r.bottom <= box.bottom + 1; }),
            scrollFits:root.querySelector('.standard-modal-scroll').scrollHeight <= root.querySelector('.standard-modal-scroll').clientHeight + 1 };
        });
        assert(layout.fits && layout.scrollFits, JSON.stringify({viewport,points,layout}));
        if (viewport.width > 700 && points <= 500) {
          const alignment = await modal.evaluate(root => {
            const box = selector => root.querySelector(selector).getBoundingClientRect();
            return {
              heading:box('.standard-marking-heading').top,
              buttons:box('.standard-marking-controls').top,
              explanation:box('.standard-marking-summary p').bottom,
              apply:box('.standard-marking-award').bottom,
            };
          });
          assert(Math.abs(alignment.heading-alignment.buttons)<2, 'Marking heading aligns with score buttons');
          assert(Math.abs(alignment.explanation-alignment.apply)<=3, 'Points explanation aligns with Apply & continue inside the shared border');
        }
        if (points === 400) {
          const switcher = modal.locator('.standard-image-switch');
          const displayed = modal.locator('.question-image-primary');
          await expect(displayed).toHaveAttribute('src', image);
          await expect(switcher).toHaveCount(1);
          await expect(switcher).toHaveAccessibleName('Show question image');
          await switcher.click();
          await expect(displayed).toHaveAttribute('src', questionImage);
          await modal.getByRole('button', { name:'Expand Question diagram', exact:true }).click();
          await expect(page.getByRole('dialog', { name:'Question diagram', exact:true })).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(modal).toBeVisible();
          await expect(switcher).toHaveAccessibleName('Show answer image');
          await switcher.click();
          await expect(displayed).toHaveAttribute('src', image);
          const switchBounds = await switcher.boundingBox();
          const imageBounds = await displayed.boundingBox();
          assert(switchBounds.y + switchBounds.height <= imageBounds.y + 1, 'Switch sits above the image without covering it');
          assert.deepEqual(await scores(), [0,0,0], 'Switching images never applies points');
          await page.screenshot({ path:`/tmp/standard-image-switch-${viewport.width}.png` });
        }
        const count = points === 300 ? 2 : points === 600 ? 12 : points === 700 ? 4 : 3;
        await expect(cycleButton).toHaveAccessibleName(new RegExp(`0 pts, 0 of ${count} correct`));
        await expect(modal.locator('.standard-marking-options, .standard-marking-result')).toHaveCount(0);
        const initial = await cycleButton.boundingBox();
        for (const value of [1,count,0]) {
          await selectCount(value);
          const current = await cycleButton.boundingBox();
          for (const dimension of ['x','y','width','height']) assert(Math.abs(current[dimension]-initial[dimension])<1, `Stable score control ${dimension}`);
          await expect(cycleButton).toHaveAccessibleName(new RegExp(`^${Math.floor(points*value/count)} pts,`));
          assert.deepEqual(await scores(), [0,0,0], 'Cycling never applies points');
        }
        // The full award wraps to zero instead of overflowing the configured count.
        await selectCount(count);
        await cycleButton.click();
        await expect(cycleButton).toHaveAccessibleName(new RegExp(`0 pts, 0 of ${count} correct`));
        await cycleButton.focus();
        await page.keyboard.press('Enter');
        await expect(cycleButton).toHaveAccessibleName(new RegExp(`, 1 of ${count} correct`));
        await page.keyboard.press('Space');
        await expect(cycleButton).toHaveAccessibleName(new RegExp(`, 2 of ${count} correct`));
        await selectCount(0);
        await cycleButton.evaluate(button => { button.click(); button.click(); });
        await expect(cycleButton).toHaveAccessibleName(new RegExp(`, 2 of ${count} correct`));
        assert.deepEqual(await scores(), [0,0,0], 'Rapid score clicks do not award points');
        await page.screenshot({ path:`/tmp/standard-split-control-${points}-${viewport.width}.png` });
        await page.keyboard.press('Escape');
      }
    }
    await page.setViewportSize({width:1440,height:900});
    await open(300);
    await selectCount(2);
    await selectCount(1);
    await applyButton.evaluate(el => { el.click(); el.click(); });
    assert.deepEqual(await scores(), [150,0,0], 'Partial credit is awarded once');
    assert.equal(await page.getByRole('button', { name:/^MUSIC, 300 points, played/ }).isDisabled(), true);
    await open(500);
    await selectCount(2);
    await applyButton.click();
    assert.deepEqual(await scores(), [150,333,0], 'Rounded partial credit goes to the next team');
    await open(200);
    await selectCount(0);
    await applyButton.click();
    assert.deepEqual(await scores(), [150,333,0], 'Zero credit closes the question without changing scores');
    await open(100);
    assert.equal(await modal.locator('.standard-marking-controls').count(), 0, 'Existing questions retain Wrong/Correct');
    await modal.getByRole('button', { name:'Correct', exact:true }).click();
    assert.deepEqual(await scores(), [250,333,0]);
    await open(400);
    await selectCount(3);
    await applyButton.click();
    assert.deepEqual(await scores(), [250,733,0], 'Full credit preserves the entire point value');
    await open(600);
    await selectCount(7);
    await applyButton.click();
    assert.deepEqual(await scores(), [250,733,350], 'The compact control awards the selected share');
    await page.goto(origin + '/config/questions');
    saved = await exportQuiz();
    assert(saved.scoreHistory.some(entry => entry.questionId === 'two' && entry.delta === 150 && entry.reason.includes('1/2 correct answers')));
    assert(saved.questions.find(q => q.id === 'none').answered);
    await importQuiz(saved);
    assert.deepEqual(await scores(), [250,733,350], 'Backup restores partial scores');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name:'Reset game progress', exact:true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kimquizak_teams_v1')).every(team => team.score === 0));
    const reset = await exportQuiz();
    assert.equal(reset.questions.length, fixture.questions.length, 'Reset keeps question content');
    assert(reset.questions.every(question => !question.answered), 'Reset clears played tiles');
    await page.locator('a[href="/game"]').first().click();
    await page.waitForURL('**/game');
    await page.getByRole('button', { name:'Spin to begin', exact:true }).click();
    await open(300);
    const openingTeam = await page.evaluate(() => JSON.parse(localStorage.getItem('kimquizak_turn_state_v1')).order[0]);
    await selectCount(2);
    await applyButton.click();
    assert.deepEqual(await scores(), fixture.teams.map(team => team.id === openingTeam ? 300 : 0), 'A reset allows the same question to be scored again');
    assert.deepEqual(errors, []);
    console.log('PASS: standard split-point config/drafts, answer UI, responsive layout, partial/full/zero scores, duplicate guard, turn advance, backup and reset');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
