/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
module.exports = async (page, baseUrl, backup) => {
  // Layout-only checks: never load Google Maps or incur panorama API usage.
  await page.route(/https:\/\/.*(googleapis|google|gstatic)\.com\/.*/,route=>route.abort());
  const timelineLabel = 'Historic milestones shaped the surrounding region and brought trade, travel, culture and new ideas to nearby communities.';
  const fixture={...backup,scoreHistory:[],
    settings:{...backup.settings,boardRevealRules:{},hostMessages:[],hideCategoryHeadersAtStart:false},
    turnState:{order:backup.teams.map(t=>t.id),boardIndex:0,lyricsIndex:0},
    questions:[
      {id:'geo-size',type:'geoguesser',category:'SIZING',points:100,prompt:'Where are we?',answer:'Bergen',answered:false,mapEmbedUrl:'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=60.39,5.32',geoExplorationMode:'look'},
      {id:'standard-size',type:'standard',category:'SIZING',points:200,prompt:'Which city is known as the city of seven mountains?',answer:'Bergen',answered:false},
      {id:'geo-stage-size',type:'geoguesser',category:'SIZING',points:300,prompt:'Find the place',answer:'Bergen',answered:false,mapEmbedUrl:'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=60.39,5.32',geoExplorationMode:'stage'},
      {id:'timeline-size',type:'timeline',category:'SIZING',points:400,answered:false,
        timelineTitle:'Place the milestones in chronological order',
        timelinePrecision:'date',timelineDateDisplay:'norwegian',timelineCenterDate:'2000-09-05',
        timelineCenterLabel:timelineLabel,timelineRotateOnMiss:false,
        timelineDateEvents:Array.from({length:7}, (_,i)=>({
          id:`event-${i}`,text:`Event ${i+1}`,date:'2000-09-05',timelineText:timelineLabel,
        }))},
    ]};
  await page.goto(baseUrl+'/config/questions');
  await Promise.all([page.waitForEvent('load'),page.locator('.archive-panel input[type=file]').setInputFiles({name:'sizing.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})]);
  await page.goto(baseUrl+'/game');
  for(const viewport of [{width:1280,height:854},{width:1920,height:1080},{width:3440,height:1440},{width:1280,height:640}]) {
    await page.setViewportSize(viewport);
    for(const points of [100,200,300]) {
      await page.getByRole('button',{name:`SIZING, ${points} points`,exact:true}).click();
      const shell=page.locator('.game-modal-shell');
      await shell.waitFor();
      const assertFits=async()=>{
        for(const locator of [shell,shell.locator('.game-modal-close'),shell.locator('.question-modal-actions')]) {
          const b=await locator.boundingBox();
          assert(b && b.x>=-1 && b.y>=-1 && b.x+b.width<=viewport.width+1 && b.y+b.height<=viewport.height+1,`Controls fit ${points}: ${JSON.stringify(b)} in ${JSON.stringify(viewport)}`);
        }
        assert.equal(await shell.evaluate(el=>el.scrollWidth>el.clientWidth+1),false,'No horizontal overflow');
      };
      await assertFits();
      const box=await shell.boundingBox();
      if(points!==200) {
        assert(box.width>=viewport.width*.95,'Geo uses nearly all available width');
        assert(box.height>=viewport.height*.93,'Geo grows with viewport height');
        const map=await shell.locator(points===100?'.geo-question-panorama':'.geo-stage-visual').boundingBox();
        assert(map.height>=viewport.height*.48,'Map receives the extra height');
      } else assert(box.width>=Math.min(viewport.width*.93,1599),'Standard card enlarged');
      if(points===100) {
        if(viewport.width===1920) await shell.screenshot({path:'/tmp/geo-expanded-question.png'});
        await shell.getByRole('button',{name:'Reveal answer',exact:true}).click();
        await assertFits();
        if(viewport.width===1920) await shell.screenshot({path:'/tmp/geo-expanded-answer.png'});
      }
      await shell.locator('.game-modal-close').click();
    }
  }
  await page.setViewportSize({width:1440,height:1100});
  await page.getByRole('button',{name:'SIZING, 400 points',exact:true}).click();
  const timeline = page.locator('.timeline-viewport-fit');
  const anchor = timeline.locator('.timeline-year-card.side-center');
  for (let i=0; i<7; i++) await anchor.dispatchEvent('drop');
  await timeline.getByText('400 points distributed',{exact:true}).waitFor();
  const trackViewport = timeline.locator('.timeline-track-scroll');
  const labelSize = () => anchor.locator('.timeline-year-event').first()
    .evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  const tallSize = await labelSize();
  assert(await trackViewport.evaluate(element => element.scrollHeight <= element.clientHeight),
    'The long same-date stack fits vertically on a tall display');
  await page.setViewportSize({width:1440,height:570});
  await page.waitForFunction(largerSize => {
    const label = document.querySelector('.timeline-viewport-fit .timeline-year-event');
    return label && parseFloat(getComputedStyle(label).fontSize) < largerSize;
  }, tallSize);
  assert(await labelSize() >= 11, 'Long labels retain a readable minimum');
  const close = timeline.getByRole('button',{name:'Close',exact:true});
  const closeBounds = await close.boundingBox();
  assert(closeBounds && closeBounds.y + closeBounds.height <= 570, 'Timeline completion controls stay on screen');
  await page.setViewportSize({width:1440,height:1100});
  await page.waitForFunction(largerSize => {
    const label = document.querySelector('.timeline-viewport-fit .timeline-year-event');
    return label && parseFloat(getComputedStyle(label).fontSize) >= largerSize;
  }, tallSize);
  await close.click();
  console.log('PASS: larger question/Geo cards, panorama space and visible controls on Surface, desktop, ultrawide and short viewports');
  console.log('PASS: Timeline fits long stacks to the available height and grows again after resizing');
};
