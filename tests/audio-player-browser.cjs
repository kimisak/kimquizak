/* eslint-disable @typescript-eslint/no-require-imports -- Standalone browser regression. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const demo = require('../default_questions.json');
(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(demo => {
      localStorage.setItem('kimquizak_settings_v1',JSON.stringify({...demo.settings,hostMessages:[],boardRevealRules:{},hideCategoryHeadersAtStart:false}));
      localStorage.setItem('kimquizak_teams_v1',JSON.stringify(demo.teams));
      localStorage.setItem('kimquizak_turn_state_v1',JSON.stringify({order:demo.teams.map(team=>team.id),boardIndex:0,lyricsIndex:0}));
      const audio = demo.questions.find(question=>question.type==='audio');
      localStorage.setItem('kimquizak_questions_v1',JSON.stringify([
        {...audio,id:'audio-reopen',category:'AUDIO',points:300,
          audioStartSeconds:42,audioReplayEnabled:true,answered:false},
        {...audio,id:'audio-free-replay',category:'AUDIO',points:100,
          audioStartSeconds:12,audioReplayEnabled:false,answered:false},
      ]));
      window.audioPauses = 0;
      window.audioCreates = 0;
      window.audioDestroys = 0;
      window.audioStarts = [];
      // The iframe exposes playback methods only after its ready event.
      window.YT = {
        PlayerState:{PLAYING:1,ENDED:0,BUFFERING:3,PAUSED:2,CUED:5},
        Player:class {
          constructor(host,options) {
            this.isAudioClue = Boolean(host.closest('.audio-player-host'));
            if (!this.isAudioClue) return;
            window.audioCreates++;
            window.makeAudioReady = () => {
              this.cueVideoById = () => {};
              this.pauseVideo = () => { window.audioPauses++; };
              this.getCurrentTime = () => window.audioStarts.at(-1) ?? 0;
              this.loadVideoById = ({ startSeconds }) => {
                window.audioStarts.push(startSeconds);
                options.events.onStateChange({ target: this, data: window.YT.PlayerState.PLAYING });
              };
              options.events.onReady({target:this});
            };
          }
          destroy() { if (this.isAudioClue) window.audioDestroys++; }
        },
      };
    },demo);
    const baseUrl = process.env.QUIZ_TEST_URL || 'http://localhost:3017';
    await page.goto(baseUrl+'/config/questions');
    const freeCard = page.locator('.question-card[data-question-points="100"]');
    await freeCard.click();
    const replayMode = freeCard.getByLabel('Audio replay');
    assert.equal(await replayMode.inputValue(),'off');
    assert.equal(await replayMode.locator('option[value="reduced"]').evaluate(option=>option.disabled),true);
    await replayMode.selectOption({label:'Replay without cost'});
    const customCard = page.locator('.question-card[data-question-points="300"]');
    await customCard.click();
    await customCard.getByRole('switch',{name:'Custom points'}).check();
    await customCard.getByRole('textbox',{name:'Answer 1 label'}).fill('Song title');
    await customCard.getByRole('spinbutton',{name:'Answer 1 points'}).fill('100');
    await customCard.getByRole('button',{name:'Add scoring answer'}).click();
    await customCard.getByRole('textbox',{name:'Answer 2 label'}).fill('Artist');
    await page.waitForFunction(() => new Promise(resolve => {
      const open = indexedDB.open('kimquizak-content', 1);
      open.onerror = () => resolve(false);
      open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction('quiz').objectStore('quiz').get('questions');
        read.onerror = () => { db.close(); resolve(false); };
        read.onsuccess = () => {
          const questions = read.result ?? [];
          const customAnswers = questions.find(question => question.id === 'audio-reopen')?.customScoring?.answers;
          resolve(questions.find(question => question.id === 'audio-free-replay')?.audioReplayMode === 'free'
            && customAnswers?.[0]?.points === 100
            && customAnswers?.[1]?.points === 200 && customAnswers[1].label === 'Artist');
          db.close();
        };
      };
    }));
    await page.goto(baseUrl+'/game');
    const tile = page.getByRole('button',{name:'AUDIO, 300 points',exact:true});
    const splits = page.locator('.question-modal-point-splits');
    await tile.waitFor();
    assert.equal(await splits.count(),0,'Point splits are hidden on the board');
    await tile.click();
    await page.waitForFunction(()=>window.audioCreates===1);
    assert.equal(await splits.innerText(),'2 splits · 100 + 200 pts','Splits follow the authored answer order');
    assert.equal(await page.getByText('Song title',{exact:true}).count(),0,'The indicator does not reveal scoring labels');
    await page.getByRole('button',{name:'Reveal answer',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.audio-answer-stage'));
    await page.getByRole('checkbox',{name:'Song title 100 pts'}).waitFor();
    await page.getByRole('checkbox',{name:'Artist 200 pts'}).waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>window.audioDestroys===1);
    assert.deepEqual(errors,[],'Revealing and closing an unready player must not call missing methods');
    await tile.click();
    await page.waitForFunction(()=>window.audioCreates===2);
    await page.evaluate(()=>window.makeAudioReady());
    await page.getByRole('button',{name:'Reveal answer',exact:true}).click();
    await page.waitForFunction(()=>window.audioPauses>0);
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>window.audioDestroys===2);
    assert.deepEqual(errors,[],'A ready player still pauses on answer reveal');

    const openReady = async (count, target = tile) => {
      await target.click();
      await page.waitForFunction(expected=>window.audioCreates===expected,count);
      await page.evaluate(()=>window.makeAudioReady());
    };
    const close = async (count) => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(expected=>window.audioDestroys===expected,count);
    };
    const play = page.getByRole('button',{name:'Play audio clip',exact:true});
    const stop = page.getByRole('button',{name:'■ Stop',exact:true});
    const playing = page.getByRole('button',{name:'Audio is playing',exact:true});
    await openReady(3);
    await play.click();
    await playing.waitFor();
    await page.getByRole('button',{name:'Close modal',exact:true}).click();
    await page.waitForFunction(()=>window.audioDestroys===3);

    await openReady(4);
    await page.getByText('300 pts available',{exact:true}).waitFor();
    await play.click();
    await playing.waitFor();
    await stop.click();
    assert.equal(await page.getByRole('button',{name:'Audio clip has been played',exact:true}).isDisabled(),true);
    await page.getByRole('button',{name:/Replay for 100 pts/}).click();
    await playing.waitFor();
    await stop.click();
    await page.getByText('100 pts available · 300 original',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:/Replay for 100 pts/}).count(),0,'Reduced replay is limited to one');
    await close(4);

    await openReady(5);
    await page.getByText('100 pts available · 300 original',{exact:true}).waitFor();
    assert.equal(await splits.innerText(),'2 splits · 33 + 67 pts');
    await play.click();
    await playing.waitFor();
    await page.getByRole('button',{name:'Reveal answer',exact:true}).click();
    await page.getByRole('checkbox',{name:'Song title 33 pts'}).check();
    await page.getByRole('checkbox',{name:'Artist 67 pts'}).waitFor();
    await page.locator('.custom-marking-total').filter({hasText:/^33 pts$/}).waitFor();
    await page.getByRole('button',{name:'Apply & continue',exact:true}).click();
    await page.waitForFunction(()=>window.audioDestroys===5);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kimquizak_turn_state_v1') ?? '{}')
      .audioReplayValues?.['audio-reopen'] === 100);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kimquizak_score_history_v1') ?? '[]')
      .some(entry=>entry.questionId==='audio-reopen' && entry.delta===33 && entry.reason.includes('1/2 correct answers')));

    await openReady(6,page.getByRole('button',{name:'AUDIO, 100 points',exact:true}));
    await play.click();
    await playing.waitFor();
    await stop.click();
    const freeReplay = page.getByRole('button',{name:/Replay without cost/});
    for (let attempt = 0; attempt < 3; attempt++) {
      await freeReplay.click();
      await playing.waitFor();
      await stop.click();
      await page.getByText('100 pts available',{exact:true}).waitFor();
    }
    await page.getByRole('button',{name:'Reveal answer',exact:true}).click();
    await page.getByRole('button',{name:'Correct',exact:true}).click();
    await page.waitForFunction(()=>window.audioDestroys===6);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kimquizak_score_history_v1') ?? '[]')
      .some(entry=>entry.questionId==='audio-free-replay' && entry.delta===100));
    assert.deepEqual(await page.evaluate(()=>window.audioStarts),[42,42,42,42,12,12,12,12]);
    assert.deepEqual(errors,[]);
    console.log('PASS: audio player cleanup, custom audio awards at full and reduced value, and unlimited free replay');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
