/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser regression. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const demo = require('../default_questions.json');
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = process.env.QUIZ_TEST_URL || 'http://127.0.0.1:3016';
    const groups = [
      { label:'Things you can fold', words:['Paper','Laundry','Arms','Poker hand'] },
      { label:'Musical instruments', words:['Piano','Flute','Drums','Violin'] },
      { label:'Weather', words:['Rain','Snow','Hail','Fog'] },
      { label:'Norwegian letters and words', words:['Æ','Ø','Å','Snø'] },
    ];
    const question = { id:'connections', category:'GAMES', points:400, type:'connections', prompt:'Find the connections', answer:'', answered:false, connectionsGroups:groups };
    const fixture = { ...demo, questions:[question, { id:'spare', category:'GAMES', points:100, type:'standard', prompt:'Spare', answer:'Answer', answered:false }], turnState:{ order:demo.teams.map(team => team.id), boardIndex:0, lyricsIndex:0 }, settings:{ ...demo.settings, boardRevealRules:{}, hostMessages:[], hideCategoryHeadersAtStart:false } };
    const importQuiz = async data => {
      await page.goto(origin + '/config/questions');
      await page.waitForFunction(() => localStorage.getItem('kimquizak_settings_v1'));
      await Promise.all([page.waitForEvent('load'), page.locator('.archive-panel input[type=file]').setInputFiles({ name:'synthetic-connections.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data)) })]);
    };
    const exportQuiz = async () => {
      const promise = page.waitForEvent('download');
      await page.getByRole('button', { name:/Download backup/ }).click();
      return JSON.parse(fs.readFileSync(await (await promise).path(), 'utf8'));
    };
    const open = async () => {
      await page.locator('a[href="/game"]').first().click();
      await page.waitForURL('**/game');
      await page.getByRole('button', { name:'GAMES, 400 points', exact:true }).click();
    };
    const progress = () => page.evaluate(() => JSON.parse(localStorage.getItem('kimquizak_turn_state_v1')).connectionsProgress?.connections);
    const scores = () => page.evaluate(() => JSON.parse(localStorage.getItem('kimquizak_teams_v1')).map(team => team.score));
    const modal = page.locator('.connections-modal');
    const pick = async words => { for (const word of words) await modal.getByRole('button', { name:word, exact:true }).click(); };
    const submit = () => modal.getByRole('button', { name:'Submit group', exact:true });
    const assertFits = async () => {
      const issues = await modal.evaluate(root => {
        const box = root.getBoundingClientRect();
        const nodes = [root, ...root.querySelectorAll('.connections-body,.connections-play-grid,.connections-tile,.connections-group,.connections-actions')];
        return nodes.flatMap(node => {
          const rect = node.getBoundingClientRect();
          return rect.bottom > box.bottom + 1 || rect.right > box.right + 1 || node.scrollHeight > node.clientHeight + 2 ? [{ className:node.className, viewport:innerWidth, height:node.clientHeight, scrollHeight:node.scrollHeight }] : [];
        });
      });
      assert.deepEqual(issues, [], 'Connections fits the card');
    };
    // Author the new type, including type-draft restoration and backup.
    await importQuiz({ ...fixture, questions:[{ ...question, type:'standard', connectionsGroups:undefined, answer:'A' }, fixture.questions[1]] });
    const card = page.locator('.question-card[data-question-points="400"]');
    await card.click();
    await card.getByRole('button', { name:'Connections', exact:true }).click();
    assert.equal(await card.getByRole('spinbutton', { name:'Seconds per guess' }).inputValue(), '120');
    assert.equal(await card.getByRole('spinbutton', { name:'Shared mistake limit' }).inputValue(), '4');
    const puzzleText = groups.map(group => `${group.label}: ${group.words.join(', ')}`).join('\n');
    await card.getByRole('textbox', { name:'Connections puzzle', exact:true }).fill('Unfinished connection:');
    let draft = await exportQuiz();
    assert.equal(draft.questions[0].connectionsText, 'Unfinished connection:');
    await page.reload();
    await card.click();
    assert.equal(await card.getByRole('textbox', { name:'Connections puzzle', exact:true }).inputValue(), 'Unfinished connection:');
    await card.getByRole('textbox', { name:'Connections puzzle', exact:true }).fill(puzzleText);
    for (const width of [1920,1440,1024,768,390,320]) {
      await page.setViewportSize({width,height:900});
      const fits = await card.locator('.question-type-picker').evaluate(element => element.scrollWidth <= element.clientWidth && [...element.children].every(button => button.getBoundingClientRect().right <= element.getBoundingClientRect().right));
      assert(fits, `Question types fit at ${width}`);
      await page.waitForFunction(() => {
        const input = document.querySelector('.connections-text-input');
        return input && input.scrollHeight <= input.clientHeight + 2 && input.scrollWidth <= input.clientWidth;
      });
    }
    await page.setViewportSize({width:1440,height:900});
    const expectedWrongGuess = ['Rain', 'Drums', 'Piano', 'Flute'];
    await card.getByRole('button', { name:'Add wrong guess message' }).click();
    const messageFields = card.getByRole('group', { name:'Wrong guess message 1' });
    for (const [index, tile] of expectedWrongGuess.entries()) {
      await messageFields.getByRole('combobox', { name:`Tile ${index + 1}` }).selectOption(tile);
    }
    await messageFields.getByRole('textbox', { name:'Message' }).fill('FELLESSKÅL');
    await card.getByRole('button', { name:'Standard', exact:true }).click();
    await card.getByRole('button', { name:'Connections', exact:true }).click();
    assert.equal(await card.getByRole('textbox', { name:'Connections puzzle', exact:true }).inputValue(), puzzleText);
    let saved = await exportQuiz();
    assert.deepEqual(saved.questions[0].connectionsGroups, groups);
    assert.deepEqual(saved.questions[0].connectionsGuessMessages, [{ tiles:expectedWrongGuess, message:'FELLESSKÅL' }]);
    await open();
    assert.equal(await modal.locator('.connections-tile').count(), 0, 'No puzzle before starting');
    await modal.getByRole('button', { name:'Start round', exact:true }).click();
    assert.equal(await modal.locator('.connections-tile').count(), 16);
    assert.equal(await modal.getByText(groups[0].label, { exact:true }).count(), 0, 'Connections concealed');
    assert(await submit().isDisabled());
    for (const viewport of [{ width:1440,height:900 }, { width:1280,height:720 }, { width:1024,height:600 }, { width:390,height:844 }]) {
      await page.setViewportSize(viewport); await assertFits();
    }
    await page.setViewportSize({ width:1440,height:900 });
    await page.screenshot({ path:'/tmp/kimquizak-connections-play.png' });
    await pick(groups[0].words);
    await submit().evaluate(button => { button.click(); button.click(); });
    assert.deepEqual(await scores(), [100,0,0]);
    assert.equal((await progress()).teamId, demo.teams[0].id);
    const deadline = (await progress()).deadline;
    assert(deadline - Date.now() > 118000, 'A correct guess starts a fresh two-minute timer');
    const beforeShuffle = await modal.locator('.connections-tile').allTextContents();
    const beforeState = await progress();
    await modal.getByRole('button', {name:'Shuffle',exact:true}).click();
    const tileOrder = await modal.locator('.connections-tile').allTextContents();
    assert.notDeepEqual(tileOrder, beforeShuffle);
    assert.deepEqual([...tileOrder].sort(), [...beforeShuffle].sort());
    assert.deepEqual({...await progress(),order:beforeState.order},beforeState);
    assert.equal(await modal.locator('.connections-group.earned').count(),1);
    const completedRow = modal.locator('.connections-group.earned').first();
    const groupTextSizes = () => completedRow.evaluate(row => {
      const fontSize = selector => parseFloat(getComputedStyle(row.querySelector(selector)).fontSize);
      return { title:fontSize('strong'), words:fontSize('.connections-group-words') };
    });
    const desktopText = await groupTextSizes();
    assert(desktopText.title >= 30 && desktopText.words >= 24, 'Completed groups use shared-screen text sizes');
    await page.setViewportSize({ width:390,height:844 });
    const mobileText = await groupTextSizes();
    assert(mobileText.title < desktopText.title && mobileText.words < desktopText.words, 'Completed groups scale for narrow screens');
    await assertFits();
    await page.setViewportSize({ width:1440,height:900 });
    await page.locator('.game-modal-overlay').click({ position:{ x:5, y:5 } });
    assert(await modal.isVisible(), 'The backdrop leaves an unfinished round open');
    assert.equal((await progress()).deadline, deadline, 'A backdrop click leaves the timer running');
    await pick(['Piano','Flute','Drums','Rain']); await submit().click();
    assert.equal((await progress()).teamId, demo.teams[0].id);
    assert.equal((await progress()).mistakes, 1);
    const baitNotice = modal.locator('.connections-hint.is-baited');
    assert.equal(await modal.locator('.connections-hint').count(), 1);
    assert.equal(await modal.locator('.connections-team-handoff').count(), 0);
    assert.equal(await baitNotice.locator('strong').textContent(), 'Baited');
    assert.equal(await baitNotice.locator('.connections-guess-message span').innerText(), 'FELLESSKÅL');
    assert.match(await baitNotice.locator('small').innerText(), /One away! Uses a mistake/);
    assert(await baitNotice.locator('.connections-guess-message span').evaluate(element => parseFloat(getComputedStyle(element).fontSize) >= 40));
    for (const viewport of [{ width:1024,height:600 }, { width:390,height:844 }]) {
      await page.setViewportSize(viewport); await assertFits();
      const noticeFits = await baitNotice.evaluate(element => {
        const notice = element.getBoundingClientRect();
        const body = element.parentElement.getBoundingClientRect();
        return notice.left >= body.left && notice.right <= body.right
          && Math.abs((notice.left + notice.right) - (body.left + body.right)) <= 2;
      });
      assert(noticeFits, 'The bait notice stays centered within the card');
    }
    await page.setViewportSize({ width:1440,height:900 });
    const selectedWords = () => modal.locator('.connections-tile[aria-pressed="true"]').allTextContents();
    assert.deepEqual((await selectedWords()).sort(), ['Piano','Flute','Drums','Rain'].sort(), 'A one-away guess keeps all four tiles selected');
    assert(await submit().isDisabled(), 'An unchanged wrong combination cannot be submitted again');
    await modal.locator('.connections-hint').waitFor({state:'detached'});
    assert.equal((await selectedWords()).length,4,'Selection survives fading feedback');
    await modal.getByRole('button',{name:'Rain',exact:true}).click();
    assert.equal((await selectedWords()).length,3);
    await modal.getByRole('button',{name:'Violin',exact:true}).click();
    assert(await submit().isEnabled());
    await submit().click();
    assert.equal((await selectedWords()).length,0,'Solved tiles leave the active selection');
    assert.deepEqual(await scores(), [200,0,0]);
    assert.equal(await modal.locator('.connections-guess-message').count(), 0);
    await page.reload();
    await page.getByRole('button', { name:'GAMES, 400 points', exact:true }).click();
    assert.equal((await progress()).solved.length, 2);
    page.once('dialog', dialog => dialog.accept());
    await modal.getByRole('button', { name:'End round', exact:true }).click();
    assert.equal((await progress()).finishReason, 'host');
    assert.equal(await modal.locator('.connections-group.revealed').count(), 0);
    await page.waitForFunction(() => document.querySelectorAll('.connections-group.revealed').length === 1);
    assert(await modal.getByRole('button', { name:'Continue', exact:true }).isDisabled());
    await page.waitForFunction(() => document.querySelectorAll('.connections-group.revealed').length === 2);
    assert.deepEqual(await scores(), [200,0,0], 'Answer reveal awards no points');
    await page.screenshot({ path:'/tmp/kimquizak-connections-answers.png' });
    await page.locator('.game-modal-close').click();
    assert.deepEqual(await scores(), [200,0,0], 'Closing a finished round keeps its points');
    await page.locator('a[href="/config/questions"]').first().click();
    saved = await exportQuiz();
    assert(saved.questions[0].answered);
    await importQuiz(saved);
    assert.deepEqual(await scores(), [200,0,0]);
    assert.equal((await progress()).solved.length, 2);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name:'Reset game progress', exact:true }).click();
    assert.equal(await progress(), undefined);
    assert.deepEqual(await scores(), [0,0,0]);
    // Closing a round in progress resets the timer, points, and rollover.
    const rolloverBait = { tiles:['Piano','Flute','Rain','Snow'], message:'Godt forsøk!' };
    await importQuiz({ ...fixture, questions:[{ ...question, connectionsGuessMessages:[rolloverBait] }, fixture.questions[1]] });
    await open(); await modal.getByRole('button', { name:'Start round', exact:true }).click();
    await pick(groups[0].words); await submit().click();
    await pick(['Piano','Flute','Rain','Snow']); await submit().click();
    assert.deepEqual(await scores(), [100,0,0]);
    assert.equal((await progress()).teamId, demo.teams[1].id);
    const handoff = baitNotice.locator('.connections-team-handoff');
    assert(await handoff.isVisible());
    assert.equal(await modal.locator('.connections-hint').count(), 1, 'Baited and Next team share the notice');
    assert.equal(await handoff.locator('.team-pill-name').innerText(), demo.teams[1].name);
    assert.equal(await modal.locator('.question-modal-team-context .team-pill-name').innerText(), demo.teams[1].name);
    await page.locator('.game-modal-close').click();
    await modal.waitFor({ state:'detached' });
    assert.equal(await progress(), undefined, 'The close button clears the unfinished round');
    assert.deepEqual(await scores(), [0,0,0]);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kimquizak_score_history_v1'))), []);
    await page.getByRole('button', { name:'GAMES, 400 points', exact:true }).click();
    assert(await modal.getByRole('button', { name:'Start round', exact:true }).isVisible());
    assert.equal((await progress()).teamId, demo.teams[0].id);
    assert.equal((await progress()).deadline, null);
    assert.deepEqual((await progress()).attempts, []);
    await page.keyboard.press('Escape');
    await modal.waitFor({ state:'detached' });
    assert.equal(await progress(), undefined);
    // Timer is per guess; rollover off retains team until shared limit.
    await importQuiz({ ...fixture, questions:[{ ...question, connectionsRotateOnMiss:false, connectionsGuessSeconds:2, connectionsMistakeLimit:2 }, fixture.questions[1]] });
    await open(); await modal.getByRole('button', { name:'Start round', exact:true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kimquizak_turn_state_v1')).connectionsProgress.connections.mistakes === 1);
    assert.equal((await progress()).teamId, demo.teams[0].id);
    assert(!(await progress()).finished);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kimquizak_turn_state_v1')).connectionsProgress.connections.finished);
    assert.equal((await progress()).finishReason, 'mistakes');
    assert.deepEqual(await scores(), [0,0,0]);
    // A clean sweep ends immediately and pays the whole question pool.
    await importQuiz({ ...fixture, questions:[{ ...question, connectionsGuessSeconds:0 }, fixture.questions[1]] });
    await open(); await modal.getByRole('button', { name:'Start round', exact:true }).click();
    for (const group of groups) { await pick(group.words); await submit().click(); }
    assert.equal((await progress()).finishReason, 'solved');
    assert.deepEqual(await scores(), [400,0,0]);
    assert(await modal.getByRole('button', { name:'Continue', exact:true }).isEnabled());
    // Four real connections, but the host can require any 1, 2 or 3 to finish.
    for (const target of [1,2,3]) {
      await importQuiz({ ...fixture, questions:[{ ...question, connectionsGuessSeconds:0 },fixture.questions[1]] });
      await card.click();
      await card.getByRole('combobox',{name:'Connections needed to finish',exact:true}).selectOption(String(target));
      saved = await exportQuiz();
      assert.equal(saved.questions[0].connectionsGroups.length,4);
      assert.equal(saved.questions[0].connectionsRequired,target);
      await importQuiz(saved);
      await open();
      assert(!/timer|seconds per guess/i.test(await modal.innerText()), 'Disabled timer has no text');
      assert(await modal.getByRole('heading',{name:`Find any ${target} of 4 connections`,exact:true}).isVisible());
      const initialOrder = (await progress()).order;
      await modal.getByRole('button',{name:'Start round',exact:true}).click();
      assert.notDeepEqual((await progress()).order,initialOrder,'Reveal actually shuffles the order');
      assert.equal(await modal.locator('.connections-tile').count(),16);
      assert.equal(await modal.locator('[role=timer]').count(),0);
      for (let index=0; index<target; index++) {
        await pick(groups[3-index].words); await submit().click();
        assert.equal((await progress()).finished,index === target-1);
      }
      assert.equal((await progress()).finishReason,'solved');
      assert.deepEqual(await scores(),[400,0,0]);
      assert.equal(await modal.locator('.connections-group.earned').count(),target);
      assert.equal(await modal.locator('.connections-group.pending').count(),4-target);
      assert(await modal.getByRole('button',{name:'Continue',exact:true}).isDisabled());
      await modal.getByRole('button',{name:'Reveal all now',exact:true}).click();
      assert.equal(await modal.locator('.connections-group.revealed').count(),4-target);
      assert.deepEqual(await scores(),[400,0,0], 'Revealing the remaining real groups adds no points');
      for (const viewport of [{width:1280,height:720},{width:390,height:844}]) {
        await page.setViewportSize(viewport); await assertFits();
      }
      await page.setViewportSize({width:1440,height:900});
    }
    assert.deepEqual(errors, []);
    console.log('PASS: Connections authoring, drafts, layout, scoring, rollover, per-guess timeout, animated answers, persistence, backup and reset');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
