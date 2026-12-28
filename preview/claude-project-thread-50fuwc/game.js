import { DEFAULTS, BOWLERS, PITCHES, PACE_SPREADS, DT, clamp, batBasis, createDelivery, stepDelivery, contactResult } from './physics.js?v=fcda2741bc28035c';
import { playOut, fieldersAt, scoreBall } from './fielding.js?v=fcda2741bc28035c';
import { CHASES, OVER, createChase, chaseConditions, recordBall, equation, starsFor, verdict, wicketsLeft, readRecords, saveResult } from './chase.js?v=fcda2741bc28035c';
import { ON_TIME, MAP, addEntry, entryFor, strokeOffset, summarise, advice, wheelPoint, wheelEnd, mapPoint, timingX } from './innings.js?v=fcda2741bc28035c';
import { NetsAudio } from './audio.js?v=fcda2741bc28035c';
import { createBatControl, resetBatControl, resetBatTrim, setBatIntent, setBatMode, setSwipeLength, setSwingTrigger, setBatTimeScale, restartFlow, SWIPE_LENGTHS, SWING_TRIGGERS, STANDARD_STROKE, FLOW, startStroke, moveBatTarget, releaseStroke, stepBat, shotName, strokeSnapshot, contactPreview, CONTACT_Z } from './bat-control.js?v=fcda2741bc28035c';
import { describeShot, describeMiss, missDiagram, isControlled, isPlayingShot, missTitle } from './shot-feedback.js?v=fcda2741bc28035c';
import { SHORTCUTS, SHORTCUT_GROUPS, keyLabel, createShortcutState, serializeShortcutState, isShortcutEnabled, setShortcutEnabled, matchShortcut, cycleValue } from './shortcuts.js?v=fcda2741bc28035c';
import { normalizeGraphicsMode, qualityProfile, targetRenderFps, createFramePacer, createAdaptiveQuality } from './render-policy.js?v=fcda2741bc28035c';
const $=id=>document.getElementById(id);
const config={...DEFAULTS};
try {const saved=JSON.parse(localStorage.getItem('cricsim-preferences')||'null');if(saved){for(const key of Object.keys(DEFAULTS))if(typeof saved[key]===typeof DEFAULTS[key])config[key]=saved[key];}}
catch { /* Private browsing may disable device-local preferences. */ }
if(!BOWLERS[config.bowler])config.bowler='fast';if(!PITCHES[config.pitch])config.pitch='hard';
for(const key of ['arm','hand'])if(!['left','right'].includes(config[key]))config[key]='right';
if(!['over','around'].includes(config.wicket))config.wicket='over';if(!['nets','set'].includes(config.field))config.field='nets';
if(!['clear','overcast','evening'].includes(config.weather))config.weather='clear';
if(!['yorker','full','good','short','mixed'].includes(config.length))config.length='good';
if(!['leg','middle','off','wide','mixed'].includes(config.line))config.line='off';
if(![1,.75,.5].includes(config.timeScale))config.timeScale=1;
if(!SWIPE_LENGTHS[config.swipe])config.swipe='standard';if(!Object.hasOwn(PACE_SPREADS,config.speedSpread))config.speedSpread='none';if(!Object.hasOwn(SWING_TRIGGERS,config.trigger))config.trigger='normal';
config.speed=clamp(config.speed,BOWLERS[config.bowler].min,BOWLERS[config.bowler].max);config.age=clamp(config.age,0,80);config.wind=clamp(config.wind,-25,25);
let shortcutState=createShortcutState();
try{shortcutState=createShortcutState(JSON.parse(localStorage.getItem('cricsim-shortcuts')||'null'));}catch{}
let records={};
try{records=readRecords(JSON.parse(localStorage.getItem('cricsim-chases')||'null'));}catch{}
let graphicsMode='auto';
try{graphicsMode=normalizeGraphicsMode(localStorage.getItem('cricsim-graphics'));}catch{}
// Flow (push to swing, no click) is the default; Standard and Manual stay available.
const BATTING_MODES=['flow','standard','manual'];
let battingMode='flow';
try{const saved=localStorage.getItem('cricsim-batting-mode');if(BATTING_MODES.includes(saved))battingMode=saved;}catch{}
const adaptiveQuality=createAdaptiveQuality();
let appliedAutoLevel=0,activeQuality=qualityProfile(graphicsMode),requestRender=()=>{},resetFrameClock=()=>{},stopFrames=()=>{};
let view,phase='intro',paused=false,phaseTime=0,delivery=null,deliveryConfig={...config},accumulator=0,lastTime=0,sessionSeconds=0,ready=false;
let resultRealTime=0,resultCounted=false,controlCount=0,cleanCount=0,ballsFaced=0,lastExit=null,ballSerial=0,strideIndex=0,runs=0,wickets=0;
// A run chase lays its own bowling and ground over the player's settings, which stay as they were for afterwards.
let chase=null,chaseBall=null,chaseOver=0;const log=[];
const CHASE_SETS=['bowler','arm','wicket','speed','speedSpread','length','line','weather','wind','age','field','pitch'];
const conditions=()=>chase?{...config,...chaseBall}:config;
// With a set field a struck ball runs on for this long after contact while it is chased, rolls or crosses the rope.
const LIVE_BALL=9;
const batControl=createBatControl(config.hand,battingMode),bat=batControl.pose,target=batControl.target;
const input={held:false,defend:false,pointerId:null,button:0,keys:new Set()};
const TRIM_KEYS={KeyA:'a',KeyD:'d',KeyW:'w',KeyS:'s',KeyQ:'q',KeyE:'e'};
let contactFlash=0;
const audio=new NetsAudio();audio.setEnabled(config.audio);
const viewport=$('viewport'),coarsePointer=matchMedia('(pointer:coarse)').matches;
// The result card and notices are placed from the HUD's measured heights, so they never sit on the scorebug when it wraps or on the stroke panel.
new ResizeObserver(entries=>viewport.style.setProperty('--hud-top',Math.round(entries[0].contentRect.height)+'px')).observe(document.querySelector('.hud-top'));
new ResizeObserver(entries=>viewport.style.setProperty('--hud-bottom',Math.round(entries[0].contentRect.height)+'px')).observe(document.querySelector('.hud-bottom'));
function savePreferences(){try{localStorage.setItem('cricsim-preferences',JSON.stringify(config));}catch{}}
function saveShortcuts(){try{localStorage.setItem('cricsim-shortcuts',JSON.stringify(serializeShortcutState(shortcutState)));}catch{}}
function syncBattingMode(){
  const flow=battingMode==='flow',standard=battingMode==='standard',press=coarsePointer?'tap':'click',push=coarsePointer?'swipe':'push';
  $('batting-mode').value=battingMode;viewport.dataset.battingMode=battingMode;
  $('manual-controls').hidden=battingMode!=='manual';$('swipe').disabled=battingMode!=='manual';
  $('flow-controls').hidden=!flow;$('trigger').disabled=!flow;
  $('batting-description').textContent=flow?(coarsePointer?'Touch the ball’s line, hold still for a moment, then swipe up to swing; lean the swipe left or right to steer the ball. A plain tap does nothing; every swipe plays a complete stroke with the same power.':'Rest the blade outline on the ball’s line, then push the mouse up to swing; lean the push left or right to steer the ball. No click is needed; every push plays a complete stroke with the same power. A click still works.'):standard?'Aim, then click or tap for a complete stroke with repeatable power. You can correct your aim during the early backlift.':'Hold and swipe to control stroke direction and bat speed. Aim before pressing; swipe length sets the required hand travel.';
  $('game').setAttribute('aria-label',`Cricket simulation. ${flow?'Move to aim the blade outline, then push the pointer to play a complete stroke. No click is needed.':standard?'Aim the blade outline and click or tap to play a complete stroke. Releasing does not cancel the shot.':'Aim the blade outline, hold and swipe up to drive or sideways to cut or pull.'} Right click and hold to defend. Keys 1, 2, 3 select grounded, lofted or defence. Space bowls the next ball. Press slash for keyboard shortcuts.`);
  $('help-intro').textContent=flow?`Rest the blade outline where you expect to meet the ball, then ${push} through it to play a complete stroke. There is no click. The outline shows the bat face at contact; the small ring marks its centre. Start the ${push} so the ball arrives at the middle of the stroke meter.`:standard?'Aim the blade outline where you expect to meet the ball, then click or tap to start a complete stroke. The outline shows the bat face at contact; the small ring marks its centre. Time your press so the ball arrives at the middle of the stroke meter.':'Aim the blade outline where you want to meet the ball. Hold to prepare the bat, then swipe. Your aim stays in place while the blade moves through it. The outline shows the bat face at contact; the middle of the stroke meter is the contact zone.';
  $('help-touch').textContent=flow?'Touch the point where you expect to meet the ball, hold still for a moment, then swipe up. The swing starts from where your finger rested; a plain tap does nothing. Select Defend and hold for a block.':standard?'Tap the point where you expect to meet the ball. Each tap starts a complete stroke; lifting your finger does not cancel it. You can slide briefly during the early backlift to correct your aim. Select Defend and hold for a block.':'Place a finger on the contact point, then swipe up for a drive or across for a cut or pull. A quicker swipe gives more bat speed. The swing commits a quarter of the way and carries through on its own. Lift off before that to pull out. Select Defend and hold for a block.';
  $('help-aim').textContent=flow?'Move the blade outline across the crease and up or down. Slow movement aims; the aim locks where your hand rested the moment a push starts.':standard?'Move the blade outline across the crease and up or down. You can correct your aim during the early backlift, then it locks for contact.':'Move the blade outline across the crease and up or down. Place it before you start the stroke.';
  const gesture=$('help-gesture'),key=document.createElement('kbd');key.textContent=flow?'Mouse':'LMB';gesture.replaceChildren(key,flow?' push':standard?' click':' + swipe');
  $('help-attack').textContent=flow?`Push the mouse up, within about sixty degrees of straight up, and the stroke plays; no button is involved. Sideways and downward movement only aims. The bat reaches the contact point about ${Math.round(STANDARD_STROKE.contactTime/config.timeScale*1000)} ms after the push starts at this practice speed, however hard you push. Power is the same every time; the push decides the moment and the line. Straight up plays straight; lean the push left or right and the face turns to send the ball that way. A click plays the straight stroke if you prefer.`:standard?`Click to play a full stroke with repeatable power. The bat reaches the contact point about ${Math.round(STANDARD_STROKE.contactTime/config.timeScale*1000)} ms after your press at this practice speed. You do not need to hold or swipe, and releasing does not cancel the shot.`:'Swipe up for a drive; diagonally to angle it; sideways for a cut, pull or low sweep. A quicker swipe gives more bat speed. The swing commits a quarter of the way and carries through on its own, so a flick works. Let go before that to pull out of the shot.';
  $('help-mode-note').textContent=flow?'Try half speed and middle-stump deliveries while learning. To leave, keep your hand still or move it slowly. A push that misses counts as a shot attempt. If pushes are not noticed, choose a lighter swing trigger in Conditions; if swings start while you are aiming, choose a firmer one.':standard?'Try half speed and middle-stump deliveries while learning. To leave, do not start a stroke. A swing that misses counts as a shot attempt even after you release. Switch to Manual in Conditions for direct swipe control.':'Try half speed and middle-stump deliveries while learning. Release before the ball passes to leave, including after starting a swipe. A safe leave counts as control; holding through a swing that misses does not. The bat keeps its momentum after a committed flick, so any contact still counts as a shot.';
  $('swing-state').textContent=flow?`Aim · ${push} to swing`:standard?`Aim · ${press} to swing`:'Aim · hold · swipe';
  syncMenu();coach();requestRender(true);
}
$('batting-mode').addEventListener('change',event=>{
  clearInput();battingMode=BATTING_MODES.includes(event.target.value)?event.target.value:'flow';setBatMode(batControl,battingMode);
  try{localStorage.setItem('cricsim-batting-mode',battingMode);}catch{}
  syncBattingMode();notice('Batting controls',battingMode==='flow'?(coarsePointer?'Flow · swipe to swing':'Flow · push to swing'):battingMode==='standard'?'Standard · click or tap':'Manual · hold and swipe');
});
function syncGraphics(){
  $('graphics').value=graphicsMode;
  const names={balanced:'balanced quality',adaptive:'reduced resolution',eco:'lower power',high:'high detail'};
  $('graphics-status').textContent=(graphicsMode==='auto'?'Auto · ':'')+names[activeQuality.id]+' · '+activeQuality.fps+' fps maximum';
}
function applyGraphicsQuality(){
  activeQuality=qualityProfile(graphicsMode,appliedAutoLevel);view?.setQuality(activeQuality);syncGraphics();requestRender(true);
}
$('graphics').addEventListener('change',event=>{
  graphicsMode=normalizeGraphicsMode(event.target.value);adaptiveQuality.reset();appliedAutoLevel=0;
  try{localStorage.setItem('cricsim-graphics',graphicsMode);}catch{}
  applyGraphicsQuality();
});
syncGraphics();
function unlockAudio(){audio.setEnabled(config.audio);audio.unlock();}
function sound(type,position=delivery?.p,strength=1,detail={}){audio.play(type,position,strength,detail);}
// The stylesheet choreographs the HUD from these two attributes.
function setPhase(next){phase=next;viewport.dataset.phase=next;if(next!=='intro')view?.setMenuFrame(null);coach();requestRender(true);}
function setState(text){$('delivery-state').textContent=text;}
// Short, phase-aware coaching lines for the first few balls only; the result card carries its own advice.
function coach(){
  let tip='';
  if(ballsFaced<3){
    if(phase==='ready')tip=battingMode==='flow'?(coarsePointer?'Touch the line of the ball, hold still, then swipe up to drive. No tap needed.':'Rest the blade outline on the ball’s line, then push the mouse up to swing. No click. Space bowls.'):battingMode==='standard'?(coarsePointer?'Tap where you expect to meet the ball to play a full stroke.':'Aim the blade outline, then click to swing. Space bowls.'):(coarsePointer?'Touch the line of the ball, then swipe up to drive or sideways to cut or pull.':'Aim the blade outline. Hold and swipe up to drive, sideways to cut or pull. Space bowls.');
    else if(phase==='runup')tip='Watch the hand.';
  }
  $('coach-tip').textContent=tip;
}
// A brief line under the scorebug so a key press has visible effect without opening a drawer.
let noticeTimer=0;
function notice(label,value=''){
  const el=$('notice');el.hidden=true;el.textContent=label;
  if(value){const b=document.createElement('b');b.textContent=value;el.append(b);}
  void el.offsetWidth;el.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{el.hidden=true;},1700);
}
function optionText(id,value){return [...$(id).options].find(option=>option.value===String(value))?.text??String(value);}
function paint(el){const pct=(el.value-el.min)/(el.max-el.min)*100;el.style.setProperty('--pct',pct+'%');}
function syncControls(){
  for(const key of ['bowler','arm','wicket','hand','length','line','weather','timeScale','swipe','speedSpread','trigger','field'])$(key).value=String(config[key]);
  const playing=conditions();
  $('score-metric').hidden=playing.field!=='set';syncChase();
  for(const key of CHASE_SETS)if(key!=='pitch')$(key).disabled=Boolean(chase);
  for(const button of document.querySelectorAll('[data-pitch]'))button.disabled=Boolean(chase);
  $('settings-hint').textContent=chase?'The chase sets the bowling, ground and field':'Delivery settings apply to the next ball';
  for(const key of ['auto','guide'])$(key).checked=config[key];
  const b=BOWLERS[config.bowler];$('speed').min=b.min;$('speed').max=b.max;$('speed-min').textContent=b.min;$('speed-max').textContent=b.max+' km/h';$('bowler-tag').textContent=b.short;$('bowler-description').textContent=b.description;
  for(const key of ['speed','age','wind']){$(key).value=config[key];$(key+'-value').innerHTML=`${config[key]} <span>${key==='age'?'overs':'km/h'}</span>`;paint($(key));}
  for(const button of document.querySelectorAll('[data-pitch]')){const active=button.dataset.pitch===config.pitch;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
  $('pitch-detail').textContent=PITCHES[config.pitch].detail;$('sound-button').setAttribute('aria-label',config.audio?'Mute sound':'Enable sound');$('sound-button').setAttribute('aria-pressed',String(!config.audio));
  if(phase==='intro'||phase==='ready'){applyEnvironment();}
  $('clock-label').textContent=(config.timeScale===1?'Real time':config.timeScale===.75?'Read the ball':'Slow practice')+' · '+config.timeScale+'×';
  viewport.dataset.timescale=String(config.timeScale);
  $('reticle').style.visibility=config.guide?'visible':'hidden';
  $('bat-guide').style.visibility=config.guide?'visible':'hidden';
  setSwipeLength(batControl,SWIPE_LENGTHS[config.swipe]);setSwingTrigger(batControl,config.trigger);setBatTimeScale(batControl,config.timeScale);
  syncBattingMode();
}
function syncMenu(){
  $('menu-bowling').textContent=bowlingStyle();
  $('menu-speed').innerHTML=`${Math.round(config.speed)} <small>km/h</small>`;
  $('menu-surface').textContent=PITCHES[config.pitch].name;
  $('menu-length').textContent=(config.length==='mixed'?'Mixed length':optionText('length',config.length))+' · '+(config.line==='mixed'?'mixed line':optionText('line',config.line).toLowerCase());
  $('menu-wind').textContent=config.wind?(config.wind<0?`← ${-config.wind} km/h`:`${config.wind} km/h →`):'Still air';
  $('menu-age').textContent=config.age?`${config.age} over${config.age===1?'':'s'}`:'New ball';
  $('menu-tempo').textContent=config.timeScale===1?'Real time':config.timeScale===.75?'¾ speed':'½ speed';
  $('menu-weather').textContent=optionText('weather',config.weather);
  $('menu-sound-button').textContent=config.audio?'Sound on':'Sound off';
  $('menu-sound-button').setAttribute('aria-pressed',String(!config.audio));
  $('menu-sound-button').setAttribute('aria-label',config.audio?'Mute sound':'Enable sound');
  $('menu-batting').textContent=battingMode==='flow'?'Flow · '+(coarsePointer?'swipe':'push')+' to swing':battingMode==='standard'?'Standard · '+(coarsePointer?'tap':'click')+' to swing':'Manual · hold and swipe';
  $('menu-gesture').textContent=battingMode==='flow'?(coarsePointer?'Touch to aim. Swipe to swing.':'Move to aim. Push to swing. No click.'):battingMode==='standard'?(coarsePointer?'Tap to aim and swing.':'Move to aim. Click to swing.'):(coarsePointer?'Touch to aim. Hold, then swipe.':'Move to aim. Hold, then swipe.');
}
// The side of the wicket the way a scorer would say it: "Right-arm over · pace", on the title sheet and in the in-play readout.
function bowlingStyle(c=config){return `${c.arm==='left'?'Left':'Right'}-arm ${c.wicket} · ${c.bowler==='fast'?'pace':BOWLERS[c.bowler].name.toLowerCase()}`;}
function applyEnvironment(){const c=conditions();view?.setEnvironment(c);audio.setWind(c.wind);audio.setSurface(c.pitch);$('scene-weather').textContent=optionText('weather',c.weather);$('scene-pitch').textContent=PITCHES[c.pitch].name;$('delivery-speed').textContent=Math.round(c.speed);$('delivery-style').textContent=bowlingStyle(c);}
// One path for every setting change, whether it came from the drawer or a key.
function applySetting(key,value){
  if(chase&&CHASE_SETS.includes(key)){notice('Set by the chase',chase.level.name);return false;}
  config[key]=['auto','guide'].includes(key)?Boolean(value):['timeScale','speed','age','wind'].includes(key)?Number(value):value;
  if(key==='bowler')config.speed=BOWLERS[config.bowler].speed;
  if(key==='hand'&&(phase==='intro'||phase==='ready'))resetBatControl(batControl,config.hand);
  syncControls();savePreferences();
}
for(const key of ['bowler','arm','wicket','hand','length','line','weather','timeScale','swipe','speedSpread','trigger','field','speed','age','wind','auto','guide']){
  $(key).addEventListener(['speed','age','wind'].includes(key)?'input':'change',event=>applySetting(key,['auto','guide'].includes(key)?event.target.checked:event.target.value));
}
for(const button of document.querySelectorAll('[data-pitch]'))button.addEventListener('click',()=>applySetting('pitch',button.dataset.pitch));
function setReticle(){const swinging=battingMode!=='manual'&&batControl.committed&&['load','swing','follow'].includes(batControl.phase);for(const id of ['reticle','bat-guide']){const r=$(id);r.classList.toggle('is-held',input.held||swinging);r.classList.toggle('is-defend',input.defend);}}
function clearInput(){
  const pointerId=input.pointerId;input.pointerId=null;input.held=false;input.defend=false;
  releaseStroke(batControl,true);input.keys.clear();setReticle();
  if(pointerId!==null&&$('game').hasPointerCapture(pointerId))$('game').releasePointerCapture(pointerId);
}
function chooseIntent(intent){clearInput();setBatIntent(batControl,intent);for(const button of document.querySelectorAll('[data-intent]'))button.setAttribute('aria-pressed',String(button.dataset.intent===intent));}
for(const button of document.querySelectorAll('[data-intent]'))button.addEventListener('click',()=>{chooseIntent(button.dataset.intent);$('game').focus({preventScroll:true});});
function setStat(id,html){const el=$(id);if(el.innerHTML===html)return;el.innerHTML=html;el.classList.remove('bump');void el.offsetWidth;el.classList.add('bump');}
function updateStats(){setStat('stat-score',runs+'/'+wickets);setStat('stat-balls',String(ballsFaced));setStat('stat-control',ballsFaced?Math.round(controlCount/ballsFaced*100)+'%':'—');setStat('stat-clean',String(cleanCount));setStat('stat-exit',(lastExit===null?'—':Math.round(lastExit))+' <small>km/h</small>');viewport.dataset.balls=String(ballsFaced);}
function takeGuard(){
  $('intro').classList.add('hidden');viewport.classList.add('playing');closePanel();
  setPhase('ready');setState('Ready when you are');$('next-button').disabled=false;unlockAudio();$('game').focus({preventScroll:true});
}
function nextBall(){
  if(!ready||paused||phase==='runup'||phase==='flight'||(phase==='result'&&resultRealTime<.8))return;
  if(phase==='intro'){takeGuard();return;}
  if(delivery?.play&&!delivery.call)score(scoreBall({hit:true,play:delivery.play}));
  if(chase&&chase.status!=='live'){openSheet();return;}
  phaseTime=0;delivery=null;deliveryConfig={...conditions()};resultRealTime=0;resultCounted=false;ballSerial++;strideIndex=-1;contactFlash=0;
  if(batControl.hand!==(config.hand==='left'?-1:1))resetBatControl(batControl,config.hand);
  batControl.attempted=false;
  $('shot-feedback').classList.add('hidden');$('next-button').disabled=true;setPhase('runup');setState('Bowler approaching');clearInput();view.resetWicket();applyEnvironment();unlockAudio();$('game').focus({preventScroll:true});
}
function pause(force){
  if(phase==='intro'||!ready)return;paused=typeof force==='boolean'?force:!paused;clearInput();
  $('pause-overlay').classList.toggle('hidden',!paused);document.body.classList.toggle('paused',paused);$('pause-button').setAttribute('aria-label',paused?'Resume':'Pause');
  audio.setSuspended(paused||document.hidden);resetFrameClock();requestRender(true);
  if(!paused)$('game').focus({preventScroll:true});
}
function onResult(event){
  if(resultCounted)return;resultCounted=true;ballsFaced++;delivery.result=event.result;
  if(isControlled(delivery,event.result))controlCount++;
  if(delivery.hit){lastExit=delivery.exitSpeed;if(delivery.contact.quality>.7&&!delivery.contact.edge)cleanCount++;}else lastExit=null;
  setPhase('result');resultRealTime=0;
  const bowled=event.result==='Bowled',title=delivery.hit?event.result:missTitle(delivery,event.result);
  const card=$('shot-feedback');card.dataset.outcome=title.toLowerCase();card.classList.remove('hidden');
  $('feedback-label').textContent='Delivery '+String(ballsFaced).padStart(2,'0')+' · '+Math.round(delivery.speed)+' km/h';$('feedback-title').textContent=title;
  const feedback=describeShot(delivery.stroke,delivery.contact,bowled,delivery.miss);
  $('feedback-detail').textContent=feedback.detail;
  const offset=strokeOffset(delivery.stroke);
  $('feedback-timing').textContent=['Early','Late'].includes(feedback.timing)&&offset!==null?`${feedback.timing} · ${Math.abs(offset)} ms`:feedback.timing;
  const played=delivery.hit||isPlayingShot(delivery.stroke);
  $('feedback-shot').textContent=played?delivery.stroke?.name||'Shot':'Leave';
  // Safe leaves never carry a "Missed by" label. A full miss gets its own
  // unclipped diagram, frozen at the ball's closest approach to the blade.
  const miss=!delivery.hit&&(played||bowled)?describeMiss(delivery.miss,deliveryConfig.hand==='left'?-1:1):null;
  $('feedback-exit-label').textContent=delivery.hit?'Exit speed':miss?'Closest gap':'Outcome';
  $('feedback-exit').textContent=delivery.hit?Math.round(delivery.exitSpeed)+' km/h':miss?miss.distance:bowled?'Bowled':played?'Missed':'Safe leave';
  const contact=$('contact-mark');contact.hidden=!delivery.hit;
  if(delivery.hit){contact.style.left=clamp(50+delivery.contact.x/.108*100,0,100)+'%';contact.style.top=clamp(50-delivery.contact.y/.62*100,0,100)+'%';}
  $('contact-map').classList.toggle('has-contact',delivery.hit);
  $('contact-map').classList.toggle('hidden',!delivery.hit);
  $('contact-review').classList.toggle('no-contact',!delivery.hit);
  $('contact-review').hidden=!delivery.hit&&!played&&!bowled;
  $('contact-map').setAttribute('aria-label',delivery.hit?`Bat contact: ${delivery.contact.edge?'edge':delivery.contact.quality>.7?'middle':'off centre'}.`:'No bat contact.');
  $('miss-review').hidden=!miss;
  if(miss){
    const diagram=missDiagram(delivery.miss);
    const point=p=>`${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    $('miss-blade').setAttribute('points',diagram.blade.map(point).join(' '));
    $('miss-handle').setAttribute('points',diagram.handle.map(point).join(' '));
    $('miss-gap').setAttribute('points',[diagram.nearest,diagram.ball].map(point).join(' '));
    $('miss-ball').setAttribute('cx',diagram.ball.x);$('miss-ball').setAttribute('cy',diagram.ball.y);$('miss-ball').setAttribute('r',diagram.radius);
    $('miss-direction').textContent=miss.direction;
    $('miss-distance').textContent=`${miss.distance} from the blade`;
    $('miss-map').setAttribute('aria-label',`Ball ${miss.direction} of the bat, ${miss.distance} from the blade at closest approach. ${miss.sentence}`);
  }
  if(bowled){view.hitWicket();sound('wicket');}
  if(deliveryConfig.field==='set'&&(bowled||!delivery.hit))score(scoreBall({bowled}));
  fieldCall();setState('Delivery complete');updateStats();logBall();
}
// A set field: a struck ball is played out at contact (fielding.js) and is dead when a fielder
// takes it or it reaches the rope; a miss is a dot and being bowled a wicket. Each ball scores once.
function score(call){if(!delivery||delivery.call)return;delivery.call=call;delivery.inPlay=false;runs+=call.runs;if(call.wicket)wickets++;
  if(call.kind==='four'||call.kind==='six')sound('applause',undefined,call.kind==='six'?1.3:1);
  if(chase&&chase.status==='live'){
    recordBall(chase,call,config.timeScale);chaseOver=0;
    if(chase.status==='live'){const over=chase.balls%OVER===0;chaseBall=chaseConditions(chase);if(over)notice(`Over ${chase.balls/OVER+1}`,bowlingStyle(chaseBall));}
    else{records=saveResult(records,chase);try{localStorage.setItem('cricsim-chases',JSON.stringify(records));}catch{}if(chase.status==='won')sound('applause',undefined,1.4);}
    syncChase();
  }
  fieldCall();updateStats();logBall();
}
// Every finished ball goes on the session sheet once: when it is both past the bat and, with a set field, dead.
function logBall(){
  if(!delivery||delivery.logged||!resultCounted||deliveryConfig.field==='set'&&!delivery.call)return;delivery.logged=true;
  const play=delivery.play??delivery.projection??null,call=delivery.call??scoreBall(delivery.hit?{hit:true,play}:{bowled:delivery.result==='Bowled'});
  addEntry(log,entryFor(ballsFaced,delivery,deliveryConfig,call,play,delivery.hit||isPlayingShot(delivery.stroke)));
}
function syncChase(){
  viewport.dataset.chase=String(Boolean(chase));$('chase-metric').hidden=!chase;$('chase-chip').hidden=!chase;$('leave-chase-button').hidden=!chase;
  if(!chase)return;
  setStat('stat-need',equation(chase));$('stat-need-label').textContent=chase.status==='live'?`Need · ${wicketsLeft(chase)} wkt${wicketsLeft(chase)===1?'':'s'}`:'Result';
  const over=chase.overs.at(-1);$('chase-chip').textContent=chase.level.name+(over.length?' · '+over.map(b=>b==='0'?'•':b).join(' '):` · over ${chase.overs.length}`);
}
function fieldCall(){
  // In the nets a hit is still worth something: the same ball played into the set field.
  const el=$('feedback-call'),projected=deliveryConfig.field!=='set'&&delivery?.projection?scoreBall({hit:true,play:delivery.projection}):null;
  el.hidden=!delivery||deliveryConfig.field!=='set'&&!projected;if(el.hidden)return;
  if(projected){el.textContent='In a match: '+projected.call;el.dataset.kind=projected.kind;return;}
  el.textContent=delivery.call?delivery.call.call:'In play';el.dataset.kind=delivery.call?delivery.call.kind:'live';
}
function tick(dt){
  const previous=stepBat(batControl,dt,input.keys);
  if(phase==='runup'){
    phaseTime+=dt;
    // Footfalls follow the bowler's run-up curve (through the view, so this entry point never loads Three.js); the gather before delivery lands harder.
    const falls=view.footfalls(deliveryConfig,phaseTime);
    if(falls.count!==strideIndex){strideIndex=falls.count;sound('step',view.runupPosition(deliveryConfig,phaseTime),falls.heavy?1.7:.8);}
    if(phaseTime>=view.runupDuration(deliveryConfig)){view.animateBowler('runup',phaseTime,deliveryConfig);delivery=createDelivery(deliveryConfig,(Date.now()+ballSerial*4723)>>>0,view.getReleasePosition());setPhase('flight');phaseTime=0;setState('Ball in flight');$('delivery-speed').textContent=Math.round(delivery.speed);}
  }else if((phase==='flight'||phase==='result')&&delivery&&delivery.time<(delivery.play?delivery.play.start+LIVE_BALL:5)){
    phaseTime+=dt;
    const play=delivery.play;
    if(play&&!delivery.call&&delivery.time>=play.t){score(scoreBall({hit:true,play}));delivery.dead=play.kind==='caught'||play.kind==='fielded';}
    if(delivery.dead){
      // Caught or fielded: the ball stays in the fielder's hands.
      const f=fieldersAt(play,play.t,deliveryConfig.hand)[play.fielder];delivery.p.x=f.x;delivery.p.y=1.05;delivery.p.z=f.z;
      if(!resultCounted)onResult({result:contactResult(delivery,deliveryConfig)});
      return;
    }
    const beforeZ=delivery.p.z;
    const events=stepDelivery(delivery,deliveryConfig,dt,bat,previous);
    if(deliveryConfig.field==='set'&&delivery.hit&&!play){delivery.play=playOut(delivery,deliveryConfig);delivery.inPlay=true;}
    else if(delivery.hit&&!delivery.projection&&deliveryConfig.field!=='set')delivery.projection=playOut(delivery,{...deliveryConfig,field:'set'});
    if(events.some(event=>event.type==='contact')||!delivery.stroke&&beforeZ<CONTACT_Z&&delivery.p.z>=CONTACT_Z){
      delivery.stroke=strokeSnapshot(batControl);
      if(delivery.hit){
        delivery.stroke.progress=previous.progress+(bat.progress-previous.progress)*delivery.contact.t;
        if(delivery.stroke.mode!=='manual')delivery.stroke.elapsed=previous.strokeTime+(bat.strokeTime-previous.strokeTime)*delivery.contact.t;
      }
    }
    for(const event of events){
      if(event.type==='bounce'&&event.impactSpeed>.8)sound('bounce',event,event.impactSpeed/9);
      if(event.type==='contact'){contactFlash=.28;sound('contact',delivery.p,1,{quality:event.quality,edge:event.edge,exitSpeed:event.exitSpeed,defending:bat.defending});}
      if(event.type==='result')onResult(event);
      if(event.type==='net'&&delivery.time<2.5)sound('net',delivery.p,Math.hypot(delivery.v.x,delivery.v.y,delivery.v.z)/22);
    }
    if(delivery.time>3&&!resultCounted)onResult({result:delivery.hit?'Bat contact':'Missed'});
  }
}
const canvas=$('game');
function feedPointer(event){
  const r=canvas.getBoundingClientRect();const x=(event.clientX-r.left)/r.width*2-1,y=1-(event.clientY-r.top)/r.height*2;const p=view.pointerWorld(x,y);if(!p)return;
  const scale=1.6/Math.min(r.width,r.height);
  moveBatTarget(batControl,p.x,p.y,{x:(event.clientX-r.left)*scale,y:-(event.clientY-r.top)*scale},(event.timeStamp>0?event.timeStamp:performance.now())/1000);
}
let lastPointerType='';
function updatePointer(event){
  if(!canBat()||event.isPrimary===false||input.pointerId!==null&&event.pointerId!==input.pointerId)return;
  if(input.pointerId!==null&&event.pointerType==='mouse'&&!(event.buttons&(input.button===2?2:1))){finishPointer(event);return;}
  // A touchscreen laptop switching from finger to trackpad is a new hand.
  if(battingMode==='flow'&&event.pointerType!==lastPointerType){if(lastPointerType)restartFlow(batControl);lastPointerType=event.pointerType;}
  // Flow reads the hand's speed, so every coalesced sample counts, each with its own time.
  const samples=battingMode==='flow'&&typeof event.getCoalescedEvents==='function'?event.getCoalescedEvents():null;
  if(samples&&samples.length)for(const sample of samples)feedPointer(sample);else feedPointer(event);
}
function canBat(){return view&&ready&&!paused&&phase!=='intro'&&!openPanelName&&!dialogOpen();}
function dialogOpen(){return ['help-dialog','chase-dialog','sheet-dialog'].some(id=>$(id).open);}
canvas.addEventListener('pointermove',updatePointer);
// A finger put down somewhere new, or a mouse back from off the canvas, starts a fresh hand: its distance from the last position is not a push.
canvas.addEventListener('pointerenter',()=>{if(battingMode==='flow')restartFlow(batControl);});
canvas.addEventListener('pointerdown',event=>{
  if(!canBat()||event.isPrimary===false||input.pointerId!==null||![0,2].includes(event.button))return;
  event.preventDefault();canvas.focus({preventScroll:true});
  if(battingMode==='flow'&&event.pointerType!=='mouse')restartFlow(batControl);
  updatePointer(event);unlockAudio();
  const block=event.button===2||batControl.intent==='defend';
  // Flow needs no click. A mouse click still plays the stroke; a touch must rest and then swipe, so a finger going down starts nothing.
  if(battingMode==='flow'&&!block&&event.pointerType==='touch')return;
  input.pointerId=event.pointerId;input.button=event.button;canvas.setPointerCapture(event.pointerId);
  startStroke(batControl,block);input.defend=batControl.defending;input.held=batControl.held;setReticle();
});
function finishPointer(event){if(event.pointerId!==input.pointerId)return;input.pointerId=null;input.defend=false;input.held=false;releaseStroke(batControl);setReticle();if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);}
canvas.addEventListener('pointerup',finishPointer);
canvas.addEventListener('lostpointercapture',event=>{if(event.pointerId===input.pointerId)clearInput();});
canvas.addEventListener('pointercancel',event=>{if(event.pointerId===input.pointerId)clearInput();});canvas.addEventListener('contextmenu',event=>event.preventDefault());

// ---------------------------------------------------------------- side panels: conditions and shortcuts
// Closing a panel on the title screen lands on Take guard, so Space then does what its label says.
const PANELS={setup:{buttons:['settings-button','menu-conditions-button']},shortcuts:{buttons:['shortcuts-button','menu-shortcuts-button']}};
let openPanelName=null,panelPausedGame=false;
function openPanel(name){
  if(openPanelName===name)return;
  if(openPanelName)closePanel(true);
  openPanelName=name;document.body.classList.add(name+'-open');
  for(const id of PANELS[name].buttons)$(id).setAttribute('aria-expanded','true');
  if(!panelPausedGame){panelPausedGame=!paused&&phase!=='intro';if(panelPausedGame)pause(true);}
  clearInput();$(name).querySelector('select,button,input')?.focus({preventScroll:true});
}
function closePanel(switching=false){
  if(!openPanelName)return;
  const name=openPanelName;openPanelName=null;document.body.classList.remove(name+'-open');
  for(const id of PANELS[name].buttons)$(id).setAttribute('aria-expanded','false');
  if(switching)return;
  if(panelPausedGame)pause(false);panelPausedGame=false;
  $(phase==='intro'?'start-button':'game').focus({preventScroll:true});
}
function togglePanel(name){if(openPanelName===name)closePanel();else openPanel(name);}
for(const id of ['settings-button','menu-conditions-button'])$(id).addEventListener('click',()=>togglePanel('setup'));
for(const id of ['shortcuts-button','menu-shortcuts-button'])$(id).addEventListener('click',()=>togglePanel('shortcuts'));
$('close-setup').addEventListener('click',()=>closePanel());$('close-shortcuts').addEventListener('click',()=>closePanel());$('drawer-scrim').addEventListener('click',()=>closePanel());

function renderShortcuts(){
  const list=$('shortcut-list');list.replaceChildren();
  for(const group of SHORTCUT_GROUPS){
    const section=document.createElement('section');section.className='shortcut-group';
    const heading=document.createElement('h3');heading.textContent=group;section.append(heading);
    for(const shortcut of SHORTCUTS.filter(s=>s.group===group)){
      const row=document.createElement('label');row.className='switch-row shortcut-row';row.htmlFor='shortcut-'+shortcut.id;
      const keys=document.createElement('span');keys.className='keys';
      for(const code of shortcut.keys){const kbd=document.createElement('kbd');kbd.textContent=keyLabel(code);keys.append(kbd);}
      const what=document.createElement('span');what.className='what';what.textContent=shortcut.label;
      const toggle=document.createElement('input');toggle.type='checkbox';toggle.id='shortcut-'+shortcut.id;toggle.checked=!shortcutState.off.has(shortcut.id);
      toggle.addEventListener('change',()=>{setShortcutEnabled(shortcutState,shortcut.id,toggle.checked);row.classList.toggle('off',!toggle.checked);saveShortcuts();});
      const knob=document.createElement('span');knob.className='switch';
      row.classList.toggle('off',!toggle.checked);row.append(keys,what,toggle,knob);section.append(row);
    }
    list.append(section);
  }
  $('shortcuts-all').checked=shortcutState.all;document.body.classList.toggle('shortcuts-off',!shortcutState.all);
}
$('shortcuts-all').addEventListener('change',event=>{shortcutState.all=event.target.checked;document.body.classList.toggle('shortcuts-off',!shortcutState.all);saveShortcuts();});
$('reset-shortcuts').addEventListener('click',()=>{shortcutState=createShortcutState();renderShortcuts();saveShortcuts();});
renderShortcuts();

// ---------------------------------------------------------------- keyboard
const stepSetting=(key,delta,min,max,label,unit)=>{if(applySetting(key,clamp(config[key]+delta,min,max))===false)return;notice(label,config[key]+' '+unit);};
const cycleSetting=(key,label)=>{if(applySetting(key,cycleValue([...$(key).options].map(option=>option.value),String(config[key])))===false)return;notice(label,optionText(key,config[key]));};
const toggleSetting=(key,label)=>{applySetting(key,!config[key]);notice(label,config[key]?'On':'Off');};
const shortcutActions={
  bowl:()=>nextBall(),
  grounded:()=>{if(canBat())chooseIntent('grounded');},lofted:()=>{if(canBat())chooseIntent('lofted');},defend:()=>{if(canBat())chooseIntent('defend');},
  pause:()=>pause(),
  trimClear:()=>{resetBatTrim(batControl);if(phase!=='intro')notice('Fine adjustments cleared');},
  bowler:()=>{cycleSetting('bowler','Bowling');},arm:()=>cycleSetting('arm','Bowling arm'),wicket:()=>cycleSetting('wicket','Bowling side'),hand:()=>cycleSetting('hand','Your stance'),
  speedDown:()=>stepSetting('speed',-5,BOWLERS[config.bowler].min,BOWLERS[config.bowler].max,'Release speed','km/h'),
  speedUp:()=>stepSetting('speed',5,BOWLERS[config.bowler].min,BOWLERS[config.bowler].max,'Release speed','km/h'),
  speedSpread:()=>cycleSetting('speedSpread','Pace variation'),
  length:()=>cycleSetting('length','Length'),line:()=>cycleSetting('line','Line'),
  pitch:()=>{if(applySetting('pitch',cycleValue(Object.keys(PITCHES),config.pitch))===false)return;notice('Surface',PITCHES[config.pitch].name);},
  weather:()=>cycleSetting('weather','Sky & light'),
  windDown:()=>stepSetting('wind',-5,-25,25,'Crosswind','km/h'),windUp:()=>stepSetting('wind',5,-25,25,'Crosswind','km/h'),
  ageDown:()=>stepSetting('age',-10,0,80,'Ball age','overs'),ageUp:()=>stepSetting('age',10,0,80,'Ball age','overs'),
  timeScale:()=>cycleSetting('timeScale','Simulation speed'),swipe:()=>{if(battingMode==='flow')cycleSetting('trigger','Swing trigger');else if(battingMode==='manual')cycleSetting('swipe','Swipe length');else notice('Swing trigger · swipe length','Available in Flow or Manual batting');},
  guide:()=>toggleSetting('guide','Bat guide & ball trail'),auto:()=>toggleSetting('auto','Continuous deliveries'),
  sound:()=>{toggleSound();notice('Sound',config.audio?'On':'Off');},fullscreen:()=>toggleFullscreen(),
  sheet:()=>{if(phase!=='intro')openSheet();},chases:()=>openChases(),conditions:()=>togglePanel('setup'),shortcuts:()=>togglePanel('shortcuts'),help:()=>showHelp(),
};
document.addEventListener('keydown',event=>{
  if(dialogOpen())return;
  if(event.code==='Escape'&&openPanelName){closePanel();return;}
  // Typing into a control is never a shortcut; a focused button keeps only the keys that press it.
  const tag=document.activeElement?.tagName;
  if(['SELECT','INPUT','TEXTAREA'].includes(tag)&&event.code!=='Escape')return;
  if(tag==='BUTTON'&&['Space','Enter','NumpadEnter'].includes(event.code))return;
  const shortcut=matchShortcut(event,shortcutState);
  if(!shortcut)return;
  event.preventDefault();
  if(shortcut.held){input.keys.add(TRIM_KEYS[event.code]);return;}
  if(event.repeat&&!shortcut.repeat)return;
  shortcutActions[shortcut.id]?.();
});
document.addEventListener('keyup',event=>{input.keys.delete(TRIM_KEYS[event.code]);input.keys.delete(event.key.toLowerCase());});
window.addEventListener('blur',()=>{clearInput();if(phase!=='intro')pause(true);});
document.addEventListener('visibilitychange',()=>{
  clearInput();
  if(document.hidden){if(phase!=='intro')pause(true);stopFrames();}
  audio.setSuspended(paused||document.hidden);resetFrameClock();
  if(!document.hidden)requestRender(true);
});
$('start-button').addEventListener('click',nextBall);$('next-button').addEventListener('click',nextBall);$('pause-button').addEventListener('click',()=>pause());$('resume-button').addEventListener('click',()=>pause(false));
$('start-slow-button').addEventListener('click',()=>{if(!ready)return;config.timeScale=.5;config.line='middle';syncControls();savePreferences();nextBall();});
function resetSession(){phaseTime=0;delivery=null;ballsFaced=controlCount=cleanCount=ballSerial=runs=wickets=0;log.length=0;lastExit=null;sessionSeconds=0;resultCounted=false;resultRealTime=0;contactFlash=0;clearInput();resetBatControl(batControl,config.hand);$('intro').classList.add('hidden');$('shot-feedback').classList.add('hidden');viewport.classList.add('playing');setPhase('ready');setState('Ready when you are');$('next-button').disabled=false;pause(false);closePanel();view?.resetWicket();syncControls();applyEnvironment();updateStats();}
$('reset-session').addEventListener('click',()=>{if(chase)startChase(chase.level);else resetSession();});

// ---------------------------------------------------------------- run chases and the session sheet
// Both dialogs hold the game still while they are up, and give back whatever pause state they found.
const dialogWasPaused=new Map();
function openDialog(id){if(dialogOpen()||!ready)return false;if(openPanelName)closePanel();dialogWasPaused.set(id,paused);pause(true);$(id).showModal();return true;}
// The browser sends `close` a moment after the call, by when another dialog may be up, so closing here settles the pause state at once.
function settleDialog(id){const was=dialogWasPaused.get(id);if(was===undefined)return;dialogWasPaused.delete(id);if(!was)pause(false);}
function closeDialog(id){if(!$(id).open)return;$(id).close();settleDialog(id);}
for(const id of ['chase-dialog','sheet-dialog'])$(id).addEventListener('close',()=>settleDialog(id));
const starText=n=>'★'.repeat(n)+'☆'.repeat(3-n);
function openChases(){
  if(dialogOpen()||!ready)return;
  const list=$('chase-list');list.replaceChildren();
  for(const level of CHASES){
    const record=records[level.id],row=document.createElement('button');row.className='chase-row';row.type='button';
    const part=(tag,className,text)=>{const el=document.createElement(tag);el.className=className;el.textContent=text;row.append(el);return el;};
    part('strong','chase-name',level.name);part('span','chase-target',`${level.target} off ${level.balls}`);
    part('span','chase-note',`${level.note} ${level.wickets} wickets.`);
    part('span','chase-stars',record?.stars?starText(record.stars):record?.played?`Best ${record.best}`:'Not played').setAttribute('aria-label',record?.stars?`${record.stars} of 3 stars`:record?.played?`Best score ${record.best}`:'Not played');
    row.addEventListener('click',()=>startChase(level));list.append(row);
  }
  openDialog('chase-dialog');
}
function startChase(level){
  if(!ready)return;
  closeDialog('chase-dialog');closeDialog('sheet-dialog');
  chase=createChase(level,Date.now());chaseBall=chaseConditions(chase);chaseOver=0;
  resetSession();unlockAudio();notice(level.name,`${level.target} off ${level.balls} · ${bowlingStyle(chaseBall)}`);$('game').focus({preventScroll:true});
}
function leaveChase(){chase=null;chaseBall=null;resetSession();$('game').focus({preventScroll:true});}
const KEYS={dot:'dot',runs:'runs',four:'four',six:'four',out:'out'};
const timingText=ms=>ms===null?'—':ms===0?'On the dot':`${Math.abs(ms)} ms ${ms>0?'early':'late'}`;
const ballText=e=>`Ball ${e.number} · ${e.speed} km/h · ${e.shot}${e.offset===null?'':' · '+timingText(e.offset)} · ${e.call}`;
// One mark per ball. Wickets are crosses and dots hollow, so the outcome never rests on colour alone.
function mark(e,p,index){
  const x=p.x.toFixed(1),y=p.y.toFixed(1),kind=KEYS[e.kind];
  const shape=kind==='out'?`<path class="mark out" d="M${p.x-3.4} ${p.y-3.4}l6.8 6.8m0-6.8l-6.8 6.8"/>`:`<circle class="mark ${kind}" cx="${x}" cy="${y}" r="${kind==='dot'?2.8:3.6}"/>`;
  return `<g class="ball" data-ball="${index}" tabindex="0" role="img" aria-label="${ballText(e)}"><circle class="hit" cx="${x}" cy="${y}" r="8"/>${shape}</g>`;
}
function drawSheet(){
  const s=summarise(log),final=chase&&chase.status!=='live',v=chase?verdict(chase):null,set=conditions().field==='set',stars=final?starsFor(chase):0;
  $('sheet-eyebrow').textContent=chase?chase.level.name+(stars?' · '+starText(stars):''):'Session sheet';
  $('sheet-title').textContent=v?v.title:'Your session';
  $('sheet-detail').textContent=v?v.detail:set?'Every ball since you took guard.':'Runs here are what each hit would have brought with the field set.';
  const figures=[[`${s.runs}/${s.wickets}`,set?'Score':'Match score'],[s.balls,'Balls'],[s.balls?s.strikeRate:'—','Strike rate'],[s.boundaries,'Boundaries'],[s.onTime===null?'—':s.onTime+'%','On time']];
  $('sheet-figures').innerHTML=figures.map(([value,label])=>`<div><dd>${value}</dd><dt>${label}</dt></div>`).join('');
  $('sheet-advice').textContent=advice(log,battingMode);
  const bat=wheelPoint({x:0,z:0}),middle=wheelPoint({x:0,z:-8.84}),strip=wheelPoint({x:-1.5,z:-18.9});
  $('sheet-wheel').innerHTML=`<circle class="ground" cx="${middle.x}" cy="${middle.y}" r="94"/><rect class="strip" x="${strip.x.toFixed(1)}" y="${strip.y.toFixed(1)}" width="${((bat.x-strip.x)*2).toFixed(1)}" height="${(bat.y-strip.y+3).toFixed(1)}" rx="1"/>`+
    log.map((e,i)=>{const end=wheelEnd(e);if(!e.hit||!end)return '';return `<g class="ball" data-ball="${i}" tabindex="0" role="img" aria-label="${ballText(e)}"><line class="hit" x1="${bat.x}" y1="${bat.y}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}"/><line class="spoke ${KEYS[e.kind]}" x1="${bat.x}" y1="${bat.y}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}"/>${mark(e,end,i).replace(/<g[^>]*>|<\/g>/g,'')}</g>`;}).join('');
  const crease=mapPoint({x:0,z:0}).y,stumps=[-.1,0,.1].map(x=>`<line class="stump" x1="${mapPoint({x,z:0}).x}" x2="${mapPoint({x,z:0}).x}" y1="${MAP.height-9}" y2="${MAP.height-2}"/>`).join('');
  const bands=[['Short',-7],['Good',-4],['Full',-2.1],['Yorker',-.65]].map(([name,z])=>`<text x="4" y="${(mapPoint({x:0,z}).y+3).toFixed(1)}">${name}</text>`).join('');
  $('sheet-map').innerHTML=`<rect class="strip" width="${MAP.width}" height="${MAP.height}" rx="3"/>${bands}<line class="crease" x1="0" x2="${MAP.width}" y1="${crease}" y2="${crease}"/>${stumps}`+log.map((e,i)=>e.bounce?mark(e,mapPoint(e.bounce),i):'').join('');
  // Strokes that share a moment stack upward instead of hiding each other.
  const lanes=[],row=x=>{let n=0;while(lanes.some(l=>l.n===n&&Math.abs(l.x-x)<7.5))n++;lanes.push({x,n});return Math.min(n,18);};
  $('sheet-timing').innerHTML=`<rect class="window" x="${timingX(-ON_TIME)}" y="4" width="${timingX(ON_TIME)-timingX(-ON_TIME)}" height="152" rx="3"/><line class="axis" x1="4" x2="296" y1="156" y2="156"/>`+
    [[-100,'100 ms late','start'],[0,'On time','middle'],[100,'100 ms early','end']].map(([ms,text,anchor])=>`<text x="${anchor==='start'?4:anchor==='end'?296:timingX(ms)}" y="171" text-anchor="${anchor}">${text}</text>`).join('')+
    log.map((e,i)=>{if(e.offset===null)return '';const x=timingX(e.offset);return mark(e,{x,y:150-row(x)*7.6},i);}).join('');
  const rows=$('sheet-rows');rows.replaceChildren();
  for(const e of log){const tr=document.createElement('tr');for(const text of [e.number,e.speed,e.shot,timingText(e.offset),e.call]){const td=document.createElement('td');td.textContent=String(text);tr.append(td);}rows.append(tr);}
  $('sheet-charts').hidden=$('sheet-legend').hidden=$('sheet-balls').hidden=!log.length;$('sheet-readout').textContent='';
  const next=final&&chase.status==='won'?CHASES[CHASES.indexOf(chase.level)+1]:null;
  $('sheet-first').textContent=final?(next?`Next: ${next.name}`:'Play it again'):'Back to the crease';
  $('sheet-second').textContent=chase?final?'All chases':'Leave the chase':'Chase a target';
}
function openSheet(){if(phase==='intro'||!openDialog('sheet-dialog'))return;drawSheet();}
for(const type of ['pointerover','focusin'])$('sheet-charts').addEventListener(type,event=>{
  const ball=event.target.closest?.('[data-ball]'),e=ball&&log[Number(ball.dataset.ball)];if(e)$('sheet-readout').textContent=ballText(e);
});
$('sheet-first').addEventListener('click',()=>{
  if(!chase||chase.status==='live'){dialogWasPaused.set('sheet-dialog',false);closeDialog('sheet-dialog');return;}
  startChase(chase.status==='won'&&CHASES[CHASES.indexOf(chase.level)+1]||chase.level);
});
$('sheet-second').addEventListener('click',()=>{const over=chase&&chase.status!=='live';closeDialog('sheet-dialog');if(chase&&!over)leaveChase();else openChases();});
$('close-sheet').addEventListener('click',()=>closeDialog('sheet-dialog'));$('close-chases').addEventListener('click',()=>closeDialog('chase-dialog'));
for(const id of ['sheet-button','pause-sheet-button'])$(id).addEventListener('click',openSheet);
for(const id of ['chase-button','pause-chases-button'])$(id).addEventListener('click',openChases);
$('leave-chase-button').addEventListener('click',leaveChase);
function toggleSound(){config.audio=!config.audio;audio.setEnabled(config.audio);if(config.audio)unlockAudio();syncControls();savePreferences();}
for(const id of ['sound-button','menu-sound-button'])$(id).addEventListener('click',toggleSound);
async function toggleFullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{for(const id of ['fullscreen-button','menu-fullscreen-button'])$(id).title='Fullscreen is unavailable in this browser';}}
for(const id of ['fullscreen-button','menu-fullscreen-button'])$(id).addEventListener('click',toggleFullscreen);
document.addEventListener('fullscreenchange',()=>{const label=document.fullscreenElement?'Exit fullscreen':'Enter fullscreen';for(const id of ['fullscreen-button','menu-fullscreen-button'])$(id).setAttribute('aria-label',label);$('menu-fullscreen-button').textContent=document.fullscreenElement?'Exit fullscreen':'Fullscreen';});
let helpWasPaused=false;
function showHelp(){if(dialogOpen())return;helpWasPaused=paused;pause(true);$('help-dialog').showModal();}
for(const id of ['help-button','menu-help-button'])$(id).addEventListener('click',showHelp);for(const id of ['close-help','help-done'])$(id).addEventListener('click',()=>$('help-dialog').close());$('help-dialog').addEventListener('close',()=>{if(!helpWasPaused)pause(false);if(phase==='intro')$('menu-help-button').focus({preventScroll:true});});
function showError(error){console.error(error);$('error-message').textContent='The 3D scene or its assets could not load. Check your connection and WebGL 2 support, then try again.';$('error-overlay').classList.remove('hidden');$('start-button').disabled=true;$('start-slow-button').disabled=$('chase-button').disabled=true;$('next-button').disabled=true;ready=false;}
syncControls();updateStats();
// Preview builds carry their branch and commit; production builds carry no label.
const buildLabel=document.querySelector('meta[name="cricsim-build"]')?.content;
if(buildLabel){$('build-label').textContent=buildLabel;$('build-label').hidden=false;}
$('start-button').disabled=true;$('start-slow-button').disabled=$('chase-button').disabled=true;$('next-button').disabled=true;
try{
  $('asset-status').textContent='Preparing the nets…';
  const {createScene}=await import('./scene.js?v=fcda2741bc28035c');view=await createScene(canvas,status=>{$('asset-status').textContent=status;},activeQuality);applyGraphicsQuality();applyEnvironment();ready=true;$('start-button').disabled=false;$('start-slow-button').disabled=$('chase-button').disabled=false;$('next-button').disabled=false;
  $('asset-status').textContent='Ready to play';
  function updateMenuFrame(){
    if(phase!=='intro'){view.setMenuFrame(null);return;}
    const ground=$('menu-ground').getBoundingClientRect(),frame=canvas.getBoundingClientRect();
    view.setMenuFrame({x:ground.left-frame.left,y:ground.top-frame.top,width:ground.width,height:ground.height});
    requestRender(true);
  }
  new ResizeObserver(updateMenuFrame).observe($('menu-ground'));
  $('intro').addEventListener('scroll',updateMenuFrame,{passive:true});updateMenuFrame();
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();pause(true);$('error-message').textContent='The graphics connection was interrupted. Reload to return to the nets.';showError(new Error('WebGL context lost'));});
  // Read-only inspection hook for browser checks and reproducible GPU budgets.
  Object.defineProperty(window,'cricsim',{value:Object.freeze({get phase(){return phase;},get ball(){return delivery?{x:delivery.p.x,y:delivery.p.y,z:delivery.p.z,time:delivery.time,hit:delivery.hit}:null;},get stroke(){return {...strokeSnapshot(batControl),mode:battingMode,target:{...target},cancelled:batControl.cancelled,trigger:batControl.trigger,armed:batControl.armed,pointerSpeed:batControl.pointerSpeed};},get score(){return {runs,wickets,call:delivery?.call?.call??null,play:delivery?.play?.kind??null};},get chase(){return chase?{id:chase.level.id,status:chase.status,runs:chase.runs,wickets:chase.wickets,balls:chase.balls,equation:equation(chase)}:null;},get performance(){return {mode:graphicsMode,autoLevel:appliedAutoLevel,targetFps:targetRenderFps({phase,paused,hidden:document.hidden,mode:graphicsMode,autoLevel:appliedAutoLevel}),...view.getPerformanceInfo()};},project(p){return {...view.project(p)};}})});
  const reticle=$('reticle'),batGuide=$('bat-guide'),guideFace=$('bat-guide-face'),shotLabel=$('shot-name'),swingLabel=$('swing-state'),strokeMeter=$('stroke-meter'),trimLabel=$('bat-trim'),sessionClock=$('session-time'),nextButton=$('next-button');
  const swingNames={guard:'Aim · hold · swipe',load:'Backlift · swipe through',swing:'Committed · through the ring',follow:'Follow-through',recover:'Returning to guard'};
  const standardSwingNames={guard:coarsePointer?'Aim · tap to swing':'Aim · click to swing',load:'Backlift · aim can adjust',swing:'Swing · aim locked',follow:'Follow-through',recover:'Returning to guard'};
  const flowSwingNames={guard:coarsePointer?'Aim · swipe to swing':'Aim · push to swing',load:'Swing · aim locked',swing:'Swing · aim locked',follow:'Follow-through',recover:'Returning to guard'};
  const pacer=createFramePacer(),guidePoint={x:0,y:0,z:CONTACT_Z},guideCorners=[[-1,-1],[1,-1],[1,1],[-1,1]];
  let animationFrame=0,dirty=true,lastRenderTime=0,canvasWidth=canvas.clientWidth,canvasHeight=canvas.clientHeight;
  const textIfChanged=(element,text)=>{if(element.textContent!==text)element.textContent=text;};
  function updateHud(){
    // The title screen hides this entire HUD. Text only changes when its value
    // does, instead of rewriting the DOM on every monitor refresh.
    if(phase==='intro')return;
    const preview=contactPreview(batControl),point=view.project(preview),rx=clamp(point.x,16,canvasWidth-16),ry=clamp(point.y,16,canvasHeight-16);
    reticle.style.left=rx.toFixed(2)+'px';reticle.style.top=ry.toFixed(2)+'px';reticle.classList.toggle('is-clipped',rx!==point.x||ry!==point.y);
    if(config.guide){
      // Project the same physical blade dimensions and orientation used by
      // collisions. This shows where the face will be, without enlarging it.
      const {w,u}=batBasis(preview);
      guideFace.setAttribute('points',guideCorners.map(([across,along])=>{
        for(const axis of ['x','y','z'])guidePoint[axis]=preview[axis]+w[axis]*across*.054+u[axis]*along*.31;
        const p=view.project(guidePoint);return p.x.toFixed(2)+','+p.y.toFixed(2);
      }).join(' '));
    }
    setReticle();batGuide.classList.toggle('is-contact',contactFlash>0);
    const progress=bat.progress.toFixed(3);reticle.style.setProperty('--travel',progress);reticle.classList.toggle('is-contact',contactFlash>0);strokeMeter.style.setProperty('--stroke',progress);
    let swingState=(battingMode==='standard'?standardSwingNames:battingMode==='flow'?flowSwingNames:swingNames)[batControl.phase];
    if(battingMode==='standard'){
      if(['load','swing','follow'].includes(batControl.phase))swingState=batControl.strokeTime<STANDARD_STROKE.aimLockTime?'Backlift · aim can adjust':batControl.strokeTime<STANDARD_STROKE.activeUntil?'Swing · aim locked':'Follow-through';
      else if(batControl.held)swingState='Release to swing again';
    }else if(battingMode==='flow'){
      if(['swing','follow'].includes(batControl.phase))swingState=batControl.strokeTime<STANDARD_STROKE.activeUntil?'Swing · aim locked':'Follow-through';
      else if(batControl.clock-batControl.softPushAt<FLOW.hintTime)swingState=coarsePointer?'Swipe a little faster to swing':'Push a little harder to swing';
    }
    textIfChanged(shotLabel,shotName(batControl));textIfChanged(swingLabel,batControl.defending?'Hold the line':swingState);
    textIfChanged(trimLabel,`Face ${Math.round(batControl.trim.yaw*180/Math.PI)}° · Loft ${Math.round(batControl.trim.loft*180/Math.PI)}° · Roll ${Math.round(batControl.trim.roll*180/Math.PI)}°`);
    trimLabel.hidden=Math.abs(batControl.trim.yaw)<=.01&&Math.abs(batControl.trim.loft)<=.01&&Math.abs(batControl.trim.roll)<=.01;
    const minutes=Math.floor(sessionSeconds/60),seconds=Math.floor(sessionSeconds%60);
    textIfChanged(sessionClock,String(minutes).padStart(2,'0')+':'+String(seconds).padStart(2,'0'));
  }
  stopFrames=()=>{if(animationFrame)cancelAnimationFrame(animationFrame);animationFrame=0;};
  resetFrameClock=()=>{lastTime=lastRenderTime=0;accumulator=0;pacer.reset();adaptiveQuality.sample(0,false);};
  requestRender=(force=false)=>{
    if(force)dirty=true;
    if(!animationFrame&&!document.hidden&&ready)animationFrame=requestAnimationFrame(frame);
  };
  // A resize changes the screen scale of pointer samples, so the hand starts afresh.
  new ResizeObserver(()=>{canvasWidth=canvas.clientWidth;canvasHeight=canvas.clientHeight;if(battingMode==='flow')restartFlow(batControl);requestRender(true);}).observe(canvas.parentElement);
  function frame(now){
    animationFrame=0;
    if(document.hidden||!ready)return;
    const elapsed=lastTime?(now-lastTime)/1000:0,delta=Math.min(elapsed,.1);lastTime=now;
    const simulating=!paused&&phase!=='intro';
    if(simulating){
      sessionSeconds+=delta;
      // Keep collision and bat integration at 240 Hz even in 30 fps Eco mode.
      accumulator+=delta*config.timeScale;let steps=0;
      while(accumulator>=DT&&steps<30){tick(DT);accumulator-=DT;steps++;}
      if(phase==='result'){resultRealTime+=delta;if(resultRealTime>.8&&nextButton.disabled)nextButton.disabled=false;
        // The sheet comes up by itself, once, after the last ball of a chase has been seen through.
        if(chase&&chase.status!=='live'){if(delivery?.call&&(chaseOver+=delta)>2.2){chaseOver=-Infinity;openSheet();}}
        else if(config.auto&&resultRealTime>3)nextBall();}
      contactFlash=Math.max(0,contactFlash-delta);
    }else accumulator=0;
    if(graphicsMode==='auto'){
      adaptiveQuality.sample(elapsed*1000,simulating);
      // Changes that recreate shadow targets happen between deliveries.
      if(appliedAutoLevel!==adaptiveQuality.level&&phase!=='runup'&&phase!=='flight'){
        appliedAutoLevel=adaptiveQuality.level;applyGraphicsQuality();
      }
    }
    const fps=targetRenderFps({phase,paused,mode:graphicsMode,autoLevel:appliedAutoLevel});
    if(pacer.due(now,fps,dirty)){
      dirty=false;
      const visualDelta=lastRenderTime?Math.min((now-lastRenderTime)/1000,.1):0;lastRenderTime=now;
      if(!paused)view.animateBowler(phase,phase==='runup'?phaseTime:delivery?.time??0,phase==='intro'||phase==='ready'?conditions():deliveryConfig);
      view.updateGaze(delivery,visualDelta,paused);view.updateBat(bat);view.updateBall(delivery,config.guide);
      const field=phase==='intro'||phase==='ready'?conditions():deliveryConfig;if(field.field==='set')view.updateFielders(fieldersAt(delivery?.play,delivery?.time??0,field.hand),phase!=='intro'&&phase!=='ready');view.render();updateHud();
    }
    // A paused canvas is retained. Resize, quality changes, and resume explicitly
    // invalidate it; hidden tabs schedule neither simulation nor graphics work.
    if(!paused)requestRender();
  }
  audio.setSuspended(paused||document.hidden);requestRender(true);
}catch(error){showError(error);}
