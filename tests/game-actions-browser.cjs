/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser regression. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const demo = require('../default_questions.json');

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  try {
    const origin = process.env.QUIZ_TEST_URL || 'http://127.0.0.1:3017';
    const page = await browser.newPage({ viewport:{ width:1440, height:960 }, reducedMotion:'reduce' });
    const teams = Array.from({ length:4 }, (_, index) => ({
      ...demo.teams[index % demo.teams.length], players:[], id:`team-${index + 1}`, name:`Team ${index + 1}`, score:0,
    }));
    const questions = [
      { id:'mcq', category:'Test', points:100, type:'mcq', prompt:'Pick the right answer', answer:'', mcqOptions:['Wrong A','Wrong B','Right'], mcqCorrectIndexes:[2], mcqRotateOnMiss:true, answered:false },
      { id:'sort', category:'Test', points:200, type:'sort', prompt:'Sort letters', answer:'', sortItemsText:'A\nB', sortStartingItem:'A', sortRotateOnMiss:true, answered:false },
      { id:'spare', category:'Test', points:300, type:'standard', prompt:'Spare', answer:'Answer', answered:false },
      { id:'connections', category:'Test', points:400, type:'connections', prompt:'Find a group', answer:'', answered:false,
        connectionsGrid:'3x3', connectionsRequired:1, connectionsGuessSeconds:0,
        connectionsGroups:[
          { label:'Group A', words:['A1','A2','A3'] },
          { label:'Group B', words:['B1','B2','B3'] },
          { label:'Group C', words:['C1','C2','C3'] },
        ] },
    ];
    const fixture = {
      ...demo, teams, questions,
      scoreHistory:[],
      turnState:{
        order:teams.map(team => team.id), boardIndex:0, lyricsIndex:0,
        gameActions:[
          { id:'old-undo', kind:'note', label:'Undid score change for Team 4 · +100 pts · Old host adjustment', createdAt:'2026-01-01T12:00:00.000Z' },
          { id:'old-draw', kind:'draw', label:'Draw turn order · Team 1 → Team 2 → Team 3 → Team 4',
            order:[], boardIndex:0, lyricsIndex:0, createdAt:'2026-01-01T11:59:00.000Z' },
        ],
      },
      settings:{ ...demo.settings, boardRevealRules:{}, hostMessages:[], hideCategoryHeadersAtStart:false },
    };
    await page.goto(origin + '/config/questions');
    await page.waitForFunction(() => localStorage.getItem('kimquizak_settings_v1'));
    await Promise.all([page.waitForEvent('load'), page.locator('.archive-panel input[type=file]').setInputFiles({
      name:'game-actions.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(fixture)),
    })]);
    await page.goto(origin + '/game');
    const currentBoardTeam = () => page.locator('.turn-order-current .turn-order-name').innerText();
    const currentRoundTeam = () => page.locator('.game-modal-shell .question-modal-team-context .team-pill-name').innerText();
    const turn = () => page.evaluate(() => JSON.parse(localStorage.getItem('kimquizak_turn_state_v1')));
    const score = name => page.getByRole('spinbutton', { name:`Set score for ${name}` }).inputValue();
    const row = text => page.locator('.scoreboard-history-entry').filter({ hasText:text });
    const open = points => page.getByRole('button', { name:`Test, ${points} points`, exact:true }).click();
    const close = () => page.getByRole('button', {name:'Close modal'}).click();
    const history = () => page.getByRole('button', {name:/^History/}).click();

    assert.equal(await currentBoardTeam(), 'Team 1');
    await open(100);
    const pick = name => page.locator('.mcq-option').filter({ has:page.getByText(name,{ exact:true }) }).click();
    await pick('Wrong A');
    assert.equal(await currentRoundTeam(), 'Team 2');
    await pick('Wrong B');
    assert.equal(await currentRoundTeam(), 'Team 3');
    assert.equal((await turn()).boardIndex, 0);
    await pick('Right');
    await close();
    assert.equal(await currentBoardTeam(), 'Team 2');
    assert.equal(await score('Team 3'), '100');

    await open(200);
    assert.equal(await currentRoundTeam(), 'Team 2');
    await page.getByRole('button',{ name:'Place before A', exact:true }).click();
    assert.equal(await currentRoundTeam(), 'Team 3');
    assert.equal((await turn()).boardIndex, 1);
    await page.getByRole('button',{ name:'Place after A', exact:true }).click();
    await close();
    assert.equal(await currentBoardTeam(), 'Team 3');
    assert.equal(await score('Team 3'), '300');

    // Give another team enough points to overtake the leader after the first click.
    const otherScore = page.getByRole('spinbutton', { name:'Set score for Team 2' });
    await otherScore.fill('250');
    await otherScore.press('Enter');
    const subtraction = page.getByRole('button', { name:'Subtract 100 points from Team 3' });
    await subtraction.dblclick({ delay:180 });
    assert.equal(await score('Team 3'), '100');
    assert.equal(await score('Team 2'), '250');
    await page.reload();
    await history();
    const oldUndo = row('Old host adjustment');
    assert.equal(await oldUndo.locator('.team-pill-name').innerText(), 'Team 4');
    assert.equal(await oldUndo.locator('.scoreboard-history-delta').innerText(), '+100 pts');
    assert.equal(await oldUndo.locator('.scoreboard-history-state').innerText(), 'Undone');
    assert.deepEqual(await row('Draw turn order').locator('.team-pill-name').allTextContents(), teams.map(team => team.name));
    const correction = row('Host adjustment').first();
    assert.equal(await correction.locator('.team-pill-name').innerText(), 'Team 3');
    assert.equal(await correction.locator('.scoreboard-history-delta').innerText(), '−100 pts');
    await page.setViewportSize({ width:390, height:844 });
    assert(await correction.evaluate(element => element.scrollWidth <= element.clientWidth));
    await page.setViewportSize({ width:1440, height:960 });
    await correction.getByRole('button', {name:'Undo',exact:true}).click();
    assert.equal(await row('Host adjustment').first().locator('.scoreboard-history-state').innerText(), 'Undone');
    assert.equal(await score('Team 3'), '200');
    await row('Test · 200 · Question completed').getByRole('button',{name:'Undo',exact:true}).click();
    assert.equal(await score('Team 3'), '0');
    assert.equal(await score('Team 2'), '250');
    assert.equal(await currentBoardTeam(), 'Team 2');
    await page.getByRole('button',{name:'Test, 200 points',exact:true}).waitFor();

    const ordered = (order, index) => [...order.slice(index), ...order.slice(0, index)];
    const previousState = await turn();
    let previousQueue = ordered(previousState.order, previousState.boardIndex);
    page.on('dialog', dialog => dialog.accept());
    await page.evaluate(() => { Math.random = () => 0.99; });
    for (let index = 0; index < 3; index++) {
      await page.getByRole('button',{name:'Redraw',exact:true}).click();
      await page.getByRole('button',{name:'Redraw',exact:true}).waitFor();
      const {order, boardIndex} = await turn();
      assert.notDeepEqual(order, previousQueue);
      assert.equal(boardIndex, 0);
      assert.deepEqual([...order].sort(), teams.map(team => team.id).sort());
      assert.deepEqual(
        await row('Draw turn order').first().locator('.team-pill-name').allTextContents(),
        order.map(id => teams.find(team => team.id === id).name),
      );
      previousQueue = order;
    }
    for (let index = 0; index < 3; index++) {
      await row('Draw turn order').getByRole('button',{name:'Undo',exact:true}).click();
    }
    assert.deepEqual((await turn()).order, previousState.order);
    assert.equal(await currentBoardTeam(), 'Team 2');

    await open(400);
    await page.getByRole('button',{ name:'Start round', exact:true }).click();
    const guess = async words => {
      for (const word of words) await page.getByRole('button',{ name:word, exact:true }).click();
      await page.getByRole('button',{ name:'Submit group', exact:true }).click();
    };
    await guess(['A1','B1','C1']);
    await page.getByRole('button',{ name:'Clear', exact:true }).click();
    await guess(['A2','B2','C2']);
    assert.equal(await currentRoundTeam(), 'Team 4');
    assert.equal((await turn()).boardIndex, 1);
    await page.getByRole('button',{ name:'Clear', exact:true }).click();
    await guess(['A1','A2','A3']);
    await close();
    assert.equal(await score('Team 4'), '400');
    assert.equal(await currentBoardTeam(), 'Team 3');
    console.log('PASS: rollover awards, independent board order, redraws, stable double-click corrections and persisted undo');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
