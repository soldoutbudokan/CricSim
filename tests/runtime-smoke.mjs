import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {pathToFileURL,fileURLToPath} from 'node:url';
// Run the actual entrypoint with a deterministic frame scheduler and real physics.
// Rendering, audio and the DOM are stand-ins; this does not verify WebGL output.
const root=fileURLToPath(new URL('..',import.meta.url));
const html=await fs.readFile(path.join(root,'dist/index.html'),'utf8');
const code=await fs.readFile(path.join(root,'dist/game.js'),'utf8');
const ids=new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m=>m[1]));
async function boot(saved='eco',battingMode=null,{coarse=false,strike=null}={}){
  const store=new Map(saved===null?[]:[['cricsim-graphics',saved]]),elements=new Map(),raf=new Map(),resizeObservers=[],errors=[];
  if(battingMode!==null)store.set('cricsim-batting-mode',battingMode);
  const stats={renders:0,batSteps:0,physicsSteps:0,batDts:[],physicsDts:[],qualityCalls:[],audioSuspended:null,gazeDeltas:[]};
  let seq=0,now=100,document;
  class Target {
    listeners=new Map();
    addEventListener(type,fn){const list=this.listeners.get(type)||[];list.push(fn);this.listeners.set(type,list);}
    dispatch(type,extra={}){const event={target:this,preventDefault(){},...extra};for(const fn of this.listeners.get(type)||[])fn(event);}
  }
  class Element extends Target{
    constructor(id='',tag='div'){
      super();this.id=id;this.tagName=tag.toUpperCase();this.dataset={};this.style={setProperty(k,v){this[k]=v;}};this.options=[];this.value='';this.min=0;this.max=100;this.textContent='';this.innerHTML='';this.children=[];this.attributes={};this.hidden=false;this.disabled=false;this.open=false;this.clientWidth=1280;this.clientHeight=720;this.offsetWidth=1280;
      const classes=new Set();this.classList={add:(...a)=>a.forEach(v=>classes.add(v)),remove:(...a)=>a.forEach(v=>classes.delete(v)),contains:v=>classes.has(v),toggle:(v,b)=>{b??=!classes.has(v);b?classes.add(v):classes.delete(v);return b;}};
    }
    setAttribute(k,v){this.attributes[k]=String(v);}
    getAttribute(k){return this.attributes[k]??null;}
    append(...els){this.children.push(...els);}
    replaceChildren(...els){this.children=els;}
    focus(){document.activeElement=this;}
    querySelector(){return null;}
    getBoundingClientRect(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight};}
    hasPointerCapture(){return false;}
    releasePointerCapture(){}
    setPointerCapture(){}
    showModal(){this.open=true;}
    close(){this.open=false;if(this.id==='help-dialog')this.dispatch('close');else late.push(()=>this.dispatch('close'));}
    click(){assert.ok(!this.disabled,`${this.id} is enabled`);this.dispatch('click');}
  }
  const late=[]; // a dialog's close event arrives after the call that closed it, as in a browser
  function get(id){assert.ok(ids.has(id),`actual HTML includes #${id}`);if(!elements.has(id))elements.set(id,new Element(id,id==='game'?'canvas':id.includes('button')?'button':'div'));return elements.get(id);}
  const buttons=[...html.matchAll(/<button\b([^>]*)>/g)].flatMap(([,attributes])=>{
    const data=[...attributes.matchAll(/data-(\w+)=["']([^"']+)["']/g)];
    if(!data.length)return [];
    const el=new Element('','button');for(const [,key,value]of data)el.dataset[key]=value;
    return [el];
  });
  document=new Target();document.hidden=false;document.body=new Element('body');document.activeElement=document.body;document.documentElement=new Element('html');document.getElementById=get;document.querySelector=()=>new Element();document.querySelectorAll=selector=>{const key=selector.match(/^\[data-(\w+)\]$/)?.[1];return key?buttons.filter(button=>key in button.dataset):[];};document.createElement=tag=>new Element('',tag);
  const window=new Target();window.devicePixelRatio=2;
  get('game').parentElement=get('viewport');
  const view={
    setQuality(q){this.quality=q;stats.qualityCalls.push(q.id);},setEnvironment(){},setMenuFrame(){},resetWicket(){},hitWicket(){},animateBowler(){},
    getReleasePosition(){return {x:.57,y:2.05,z:-17.65};},runupPosition(c,t){return {x:.44,z:-23.55+Math.min(t/1.45,1)*4.5};},runupDuration(){return 2.2;},footfalls(c,t){return {count:Math.floor(t/.28),heavy:t>1.9};},project(p){return {x:640+p.x*100,y:360-(p.y-1)*100};},pointerWorld(x,y){return {x,y:1+y*.5,z:0};},
    updateGaze(d,dt,paused){stats.gazeDeltas.push({dt,paused});},updateBat(){},updateBall(){},updateFielders(list){stats.fielders=list;},render(){stats.renders++;},
    getPerformanceInfo(){return {frames:stats.renders,quality:this.quality.id};},
  };
  class Audio {setEnabled(){}setWind(){}setSurface(){}unlock(){}play(){}setSuspended(v){stats.audioSuspended=v;}}
  const context=vm.createContext({document,window,console:{...console,error:(...args)=>errors.push(args)},matchMedia:()=>({matches:coarse}),localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))},ResizeObserver:class{constructor(callback){this.callback=callback;resizeObservers.push(this);}observe(element){this.element=element;}},requestAnimationFrame:fn=>{const id=++seq;raf.set(id,fn);return id;},cancelAnimationFrame:id=>raf.delete(id),setTimeout:()=>++seq,clearTimeout:()=>{},Date,Math,Set,Map});
  const modules=new Map();
  async function dependency(specifier){
    if(modules.has(specifier))return modules.get(specifier);
    let exports;
    if(specifier==='./scene.js')exports={createScene:async(canvas,status,q)=>{view.setQuality(q);return view;}};
    else if(specifier==='./audio.js')exports={NetsAudio:Audio};
    else {
      const real=await import(pathToFileURL(path.join(root,'dist',specifier)));exports={...real};
      if(specifier==='./physics.js')exports.stepDelivery=(d,c,dt,...rest)=>{
        stats.physicsSteps++;stats.physicsDts.push(dt);
        // A scripted stroke: the ball leaves the crease with this velocity, as if the bat had met it.
        if(strike&&!d.hit&&d.p.z>-.3){d.hit=true;d.contactTime=d.time;d.contact={x:0,y:0,t:0,edge:false,quality:.9};d.v={...strike};d.exitSpeed=Math.hypot(strike.x,strike.y,strike.z)*3.6;}
        return real.stepDelivery(d,c,dt,...rest);
      };
      if(specifier==='./bat-control.js'){
        exports.createBatControl=(...args)=>{stats.bat=real.createBatControl(...args);return stats.bat;};
        exports.stepBat=(b,dt,...rest)=>{stats.batSteps++;stats.batDts.push(dt);return real.stepBat(b,dt,...rest);};
      }
    }
    const mod=new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v]of Object.entries(exports))this.setExport(k,v);},{context,identifier:specifier});modules.set(specifier,mod);await mod.link(()=>{});await mod.evaluate();return mod;
  }
  const game=new vm.SourceTextModule(code,{context,identifier:path.join(root,'dist/game.js'),importModuleDynamically:dependency});
  await game.link(dependency);await game.evaluate();assert.deepEqual(errors,[],'game boots without caught errors');assert.ok(window.cricsim,'real entrypoint inspection hook exists');
  function pump(count=1,interval=1000/144){for(const send of late.splice(0))send();for(let i=0;i<count;i++){now+=interval;const queued=[...raf.values()];raf.clear();assert.ok(queued.length<=1,'only one RAF callback pending');for(const fn of queued)fn(now);assert.ok(raf.size<=1,'loop does not duplicate RAF callbacks');}assert.deepEqual(errors,[]);}
  function hide(value){document.hidden=value;document.dispatch('visibilitychange');}
  function quality(value){get('graphics').value=value;get('graphics').dispatch('change');}
  function resize(){for(const observer of resizeObservers)observer.callback([{contentRect:{height:80}}]);}
  function setting(id,value){get(id).value=value;get(id).dispatch('change');}
  function intent(value){const button=buttons.find(el=>el.dataset.intent===value);assert.ok(button,`actual HTML includes ${value} intent`);button.click();}
  function choose(key,value){buttons.find(el=>el.dataset[key]===value).click();}
  function pointer(type,extra={}){get('game').dispatch(type,{pointerId:1,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,isPrimary:true,clientX:640,clientY:360,timeStamp:now,...extra});}
  // A hand for Flow: pointer samples every 8 ms of real time, one frame of simulation every 16 ms, as a 60 Hz loop would see a 120 Hz mouse.
  function hand(from,to,seconds,extra={}){const samples=Math.max(1,Math.round(seconds*120));for(let i=1;i<=samples;i++){const t=i/samples;now+=1000/120;pointer('pointermove',{buttons:0,clientX:from.x+(to.x-from.x)*t,clientY:from.y+(to.y-from.y)*t,...extra});if(i%2===0)pump(1,0);}}
  return {stats,window,document,get,store,raf,pump,hide,quality,resize,view,setting,choose,intent,pointer,hand};
}
const results=[];
function passed(name){results.push(name);console.log('PASS '+name);}
const app=await boot('eco');
assert.equal(app.window.cricsim.performance.mode,'eco');assert.equal(app.view.quality.id,'eco');assert.equal(app.get('graphics').value,'eco');assert.equal(app.window.cricsim.performance.targetFps,20);
app.pump();let renders=app.stats.renders;app.pump(144);assert.ok(Math.abs(app.stats.renders-renders-20)<=1);assert.equal(app.stats.batSteps,0);passed('saved Eco restored; intro draws at 20 fps and runs no physics');
app.get('start-button').click();assert.equal(app.window.cricsim.phase,'ready');app.pump();renders=app.stats.renders;let batSteps=app.stats.batSteps;app.pump(144);assert.ok(Math.abs(app.stats.renders-renders-30)<=1);assert.ok(Math.abs(app.stats.batSteps-batSteps-240)<=1);assert.ok(app.stats.batDts.every(dt=>dt===1/240));passed('Eco draws at 30 fps while real bat integration continues at 240 Hz');
app.get('next-button').click();app.pump(330);assert.equal(app.window.cricsim.phase,'flight');assert.ok(app.stats.physicsSteps>0);assert.ok(app.stats.physicsDts.every(dt=>dt===1/240));passed('real run-up transitions to flight and delivery integration uses 1/240-second steps');
app.get('pause-button').click();assert.equal(app.stats.audioSuspended,true);app.pump();renders=app.stats.renders;batSteps=app.stats.batSteps;const ballTime=app.window.cricsim.ball.time;assert.equal(app.raf.size,0);app.pump(144);assert.equal(app.stats.renders,renders);assert.equal(app.stats.batSteps,batSteps);assert.equal(app.window.cricsim.ball.time,ballTime);passed('pause retains the canvas, suspends audio and stops RAF/physics');
app.quality('high');assert.equal(app.store.get('cricsim-graphics'),'high');assert.equal(app.view.quality.id,'high');app.pump();assert.equal(app.stats.renders,renders+1);assert.equal(app.raf.size,0);app.resize();app.pump();assert.equal(app.stats.renders,renders+2);assert.equal(app.raf.size,0);passed('quality changes and resize each redraw a paused canvas once');
app.get('resume-button').click();assert.equal(app.stats.audioSuspended,false);app.pump(1,5000);assert.equal(app.stats.batSteps,batSteps);app.pump(1);assert.ok(app.stats.batSteps>batSteps);assert.equal(app.window.cricsim.performance.targetFps,60);passed('resume resets clocks, avoids catch-up after a long gap and restores active scheduling');
app.hide(true);assert.equal(app.raf.size,0);assert.equal(app.stats.audioSuspended,true);renders=app.stats.renders;batSteps=app.stats.batSteps;app.pump(144);assert.equal(app.stats.renders,renders);assert.equal(app.stats.batSteps,batSteps);app.hide(false);app.pump(1,10000);assert.equal(app.stats.renders,renders+1);assert.equal(app.stats.batSteps,batSteps);assert.equal(app.raf.size,0);assert.equal(app.window.cricsim.performance.targetFps,0);passed('hidden tabs cancel RAF; returning draws once and stays paused without catch-up');
app.get('resume-button').click();app.pump();app.window.dispatch('blur');app.pump();assert.equal(app.raf.size,0);assert.equal(app.stats.audioSuspended,true);passed('window blur also stops rendering and suspends audio');
app.get('resume-button').click();app.pump();app.get('settings-button').click();app.pump();assert.equal(app.raf.size,0);app.get('close-setup').click();app.pump();assert.equal(app.raf.size,1);passed('settings panel pauses the game and closing it resumes the loop');
app.get('pause-button').click();app.pump();app.get('help-button').click();app.get('help-dialog').close();app.pump();assert.equal(app.raf.size,0);passed('help opened from paused state preserves pause when closed');
const restored=await boot(app.store.get('cricsim-graphics'));assert.equal(restored.view.quality.id,'high');assert.equal(restored.get('graphics').value,'high');passed('persisted graphics choice survives a fresh game entrypoint');
const automatic=await boot('invalid');assert.equal(automatic.window.cricsim.performance.mode,'auto');automatic.get('start-button').click();automatic.pump(1);automatic.pump(130,1000/30);assert.equal(automatic.window.cricsim.performance.autoLevel,1);automatic.quality('balanced');assert.equal(automatic.window.cricsim.performance.autoLevel,0);assert.equal(automatic.view.quality.id,'balanced');passed('invalid preference falls back to Auto; sustained overload applies quality reduction; manual mode resets it');

const flow=await boot();
assert.equal(flow.stats.bat.mode,'flow');assert.equal(flow.get('batting-mode').value,'flow');assert.equal(flow.get('manual-controls').hidden,true);assert.equal(flow.get('flow-controls').hidden,false);assert.equal(flow.get('trigger').disabled,false);
const invalidBatting=await boot('eco','invalid');assert.equal(invalidBatting.stats.bat.mode,'flow');
const standard=await boot('eco','standard');
assert.equal(standard.stats.bat.mode,'standard');assert.equal(standard.get('batting-mode').value,'standard');assert.equal(standard.get('manual-controls').hidden,true);assert.equal(standard.get('flow-controls').hidden,true);
standard.setting('batting-mode','manual');assert.equal(standard.store.get('cricsim-batting-mode'),'manual');assert.equal(standard.get('manual-controls').hidden,false);
const manual=await boot('eco',standard.store.get('cricsim-batting-mode'));assert.equal(manual.stats.bat.mode,'manual');assert.equal(manual.get('batting-mode').value,'manual');
standard.setting('batting-mode','standard');assert.equal(standard.store.get('cricsim-batting-mode'),'standard');
const restoredStandard=await boot('eco',standard.store.get('cricsim-batting-mode'));assert.equal(restoredStandard.stats.bat.mode,'standard');
flow.setting('trigger','firm');assert.equal(flow.stats.bat.trigger,'firm');assert.equal(JSON.parse(flow.store.get('cricsim-preferences')).trigger,'firm');
passed('Flow is the default and invalid-preference fallback; all three batting choices and the swing trigger persist and restore');

flow.setting('trigger','normal');flow.get('start-button').click();flow.pump();
flow.pointer('pointerdown');flow.pointer('pointerup');
assert.equal(flow.stats.bat.committed,true,'a mouse click still plays the stroke in Flow');assert.equal(flow.stats.bat.held,false);flow.pump(240);
assert.equal(flow.stats.bat.phase,'guard');
// Rest on the line, then push the mouse up: 360 px in 120 ms on a 720 px window is 6.7 screen units per second.
flow.hand({x:640,y:360},{x:640,y:360},.3);
let flowCrossings=0,flowZ=flow.stats.bat.pose.z,flowActive=false;
const watch=()=>{const p=flow.stats.bat.pose;if(flowZ>-.22&&p.z<=-.22)flowCrossings++;flowZ=p.z;flowActive||=p.active;};
flow.hand({x:640,y:360},{x:640,y:0},.12);watch();
assert.equal(flow.stats.bat.committed,true,'a push starts the stroke without any button');assert.equal(flow.stats.bat.held,false);
assert.ok(Math.abs(flow.stats.bat.target.y-1)<1e-9&&Math.abs(flow.stats.bat.target.x)<1e-9,'the aim is where the hand rested, not where the push ended');
for(let i=0;i<240;i++){flow.pump();watch();}
assert.equal(flowCrossings,1,"one push carries the real blade through the contact plane exactly once");assert.ok(flowActive);assert.equal(flow.stats.bat.phase,"guard");
flow.hand({x:640,y:0},{x:640,y:0},.2);flow.hand({x:640,y:0},{x:900,y:300},.6);flow.hand({x:900,y:300},{x:900,y:300},.2);
assert.equal(flow.stats.bat.phase,'guard');assert.ok(Math.abs(flow.stats.bat.target.x-(900/1280*2-1))<1e-9,'slow movement aims again after the stroke');
assert.deepEqual(Object.keys(flow.window.cricsim.stroke).filter(k=>['trigger','armed','pointerSpeed'].includes(k)).sort(),['armed','pointerSpeed','trigger']);
passed('Flow: a rest-then-push plays one complete stroke aimed at the rest point, with no button');

flow.hand({x:900,y:300},{x:900,y:300},.2);flow.stats.bat.attempted=false;
flow.pointer('pointerdown',{button:2,buttons:2,clientX:900,clientY:300});flow.pump(20);assert.equal(flow.stats.bat.defending,true);assert.equal(flow.stats.bat.pose.active,true);
flow.hand({x:900,y:300},{x:900,y:0},.1,{buttons:2});assert.equal(flow.stats.bat.committed,false,'a fast hand during a block does not swing');
flow.pointer('pointerup',{button:2,clientX:900,clientY:0});flow.pump(2);assert.equal(flow.stats.bat.defending,false);assert.equal(flow.stats.bat.pose.active,false);
flow.hand({x:900,y:0},{x:900,y:0},.3);assert.equal(flow.stats.bat.committed,false,'releasing a block after a fast hand does not swing');
const touchFlow=await boot('eco',null,{coarse:true});touchFlow.get('start-button').click();touchFlow.pump();
touchFlow.pointer('pointerdown',{pointerType:'touch'});touchFlow.pointer('pointerup',{pointerType:'touch',buttons:0});touchFlow.pump(30);
assert.equal(touchFlow.stats.bat.attempted,false,'a tap does not swing in Flow');
touchFlow.pointer('pointerdown',{pointerType:'touch',clientX:640,clientY:400});touchFlow.hand({x:640,y:400},{x:640,y:400},.2,{pointerType:'touch',buttons:1});
touchFlow.hand({x:640,y:400},{x:640,y:60},.12,{pointerType:'touch',buttons:1});
assert.equal(touchFlow.stats.bat.committed,true,'a touch swipe from a rest swings');touchFlow.pointer('pointerup',{pointerType:'touch',buttons:0});touchFlow.pump(240);
assert.equal(touchFlow.stats.bat.phase,'guard');
// A finger put down somewhere new, above where the last one lifted, is not a push; nor is a swipe that starts without resting.
touchFlow.pointer('pointerdown',{pointerType:'touch',clientX:640,clientY:20});touchFlow.hand({x:640,y:20},{x:640,y:20},.05,{pointerType:'touch',buttons:1});
assert.ok(!['load','swing','follow'].includes(touchFlow.stats.bat.phase)&&touchFlow.stats.bat.pose.z>0,'a new touch starts a fresh hand');touchFlow.pointer('pointerup',{pointerType:'touch',buttons:0});touchFlow.pump(30);
touchFlow.pointer('pointerdown',{pointerType:'touch',clientX:640,clientY:400});touchFlow.hand({x:640,y:400},{x:640,y:60},.12,{pointerType:'touch',buttons:1});
assert.ok(!['load','swing','follow'].includes(touchFlow.stats.bat.phase),'a swipe straight from the touch, without resting, does not swing');touchFlow.pointer('pointerup',{pointerType:'touch',buttons:0});
passed('Flow: blocks stay held, taps do nothing, a touch swipe swings, and a new touch never reads as a push');

standard.get('start-button').click();standard.pump();
standard.pointer('pointerdown');standard.pointer('pointerup');
assert.equal(standard.stats.bat.held,false);
let crossings=0,lastZ=standard.stats.bat.pose.z,wasActive=false;
for(let i=0;i<240;i++){standard.pump();const p=standard.stats.bat.pose;if(lastZ>-.22&&p.z<=-.22)crossings++;lastZ=p.z;wasActive||=p.active;}
assert.equal(crossings,1,'a tap carries the real blade through the contact plane exactly once');assert.ok(wasActive,'the released stroke can still hit');assert.equal(standard.stats.bat.pose.active,false);assert.equal(standard.stats.bat.phase,'guard');
passed('a plain click and immediate release execute a complete Standard attack and return safely to guard');

standard.pointer('pointerdown');standard.pointer('pointerup');standard.pump(3);
standard.pointer('pointerdown',{button:2,buttons:2});
assert.equal(standard.stats.bat.defending,false,'a committed attack continues when a subsequent block press is rejected');
assert.equal(standard.get('reticle').classList.contains('is-defend'),false);assert.equal(standard.get('bat-guide').classList.contains('is-defend'),false);
standard.pointer('pointerup',{button:2});standard.pump(240);
passed('a rejected defence press during a committed attack cannot show false block styling');

standard.pointer('pointerdown');crossings=0;lastZ=standard.stats.bat.pose.z;
for(let i=0;i<360;i++){
  if(i===30)standard.pointer('pointerdown');
  standard.pump();const z=standard.stats.bat.pose.z;if(lastZ>-.22&&z<=-.22)crossings++;lastZ=z;
}
assert.equal(crossings,1,'holding or duplicate pointerdown cannot repeat an attack');
standard.pointer('pointerup');
standard.pointer('pointerdown');standard.pointer('pointerup');standard.pump(4);
standard.pointer('pointermove',{buttons:0,clientX:800,clientY:300});
assert.equal(standard.stats.bat.target.x,.25,'early aim corrections still work after release');
standard.pump(30);const lockedTarget={...standard.stats.bat.target};standard.pointer('pointermove',{buttons:0,clientX:400,clientY:500});
assert.deepEqual(standard.stats.bat.target,lockedTarget,'the downswing locks the chosen contact point');
standard.pump(240);passed('Standard accepts early aim corrections, locks the downswing and never repeats while held');

manual.get('start-button').click();manual.pump();manual.pointer('pointerdown');manual.pump(100);
assert.equal(manual.stats.bat.progress,0);assert.equal(manual.stats.bat.committed,false);assert.equal(manual.stats.bat.pose.active,false);
manual.pointer('pointermove',{clientY:90});manual.pump(60);
assert.equal(manual.stats.bat.committed,true);assert.ok(manual.stats.bat.progress>.9);manual.pointer('pointerup');manual.pump(120);
assert.equal(manual.stats.bat.pose.active,false);passed('Manual preserves swipe input: clicking alone does not swing, while a full gesture commits');

for(const cancel of ['pause','blur','pointercancel','mode','intent','settings']){
  standard.intent('grounded');standard.setting('batting-mode','standard');standard.pointer('pointerdown');standard.pump(10);
  if(cancel==='pause')standard.get('pause-button').click();
  else if(cancel==='blur')standard.window.dispatch('blur');
  else if(cancel==='pointercancel')standard.pointer('pointercancel');
  else if(cancel==='mode')standard.setting('batting-mode','manual');
  else if(cancel==='intent')standard.intent('lofted');
  else {standard.get('settings-button').click();standard.setting('hand','left');}
  assert.equal(standard.stats.bat.pose.active,false,`${cancel} immediately disables collision`);
  if(cancel==='pause'||cancel==='blur')standard.get('resume-button').click();
  else if(cancel==='settings')standard.get('close-setup').click();
  for(let i=0;i<150;i++){standard.pump();assert.equal(standard.stats.bat.pose.active,false,`${cancel} cannot resume the old stroke`);}
}
passed('pause, blur, pointer cancellation, mode, intent and settings changes cancel attacks without a ghost hit');

standard.setting('batting-mode','standard');standard.intent('grounded');standard.pointer('pointerdown',{button:2,buttons:2});standard.pump(60);
assert.equal(standard.stats.bat.defending,true);assert.equal(standard.stats.bat.pose.active,true);assert.equal(standard.stats.bat.progress,0);
standard.pointer('pointerup',{button:2});standard.pump(2);assert.equal(standard.stats.bat.defending,false);assert.equal(standard.stats.bat.pose.active,false);
const touch=await boot('eco',null,{coarse:true});touch.get('start-button').click();touch.pump();touch.intent('defend');touch.pointer('pointerdown',{pointerType:'touch'});touch.pump(60);
assert.equal(touch.stats.bat.defending,true);assert.equal(touch.stats.bat.pose.active,true);assert.equal(touch.stats.bat.progress,0);
touch.pointer('pointerdown',{pointerId:2,pointerType:'touch',isPrimary:false});touch.pointer('pointerup',{pointerId:2,pointerType:'touch',isPrimary:false});assert.equal(touch.stats.bat.defending,true,'a secondary touch cannot release the primary block');
touch.pointer('pointerup',{pointerType:'touch'});touch.pump(2);assert.equal(touch.stats.bat.pose.active,false);passed('right-click defence and touch Defend remain held blocks; release and secondary-touch handling are correct');
const field=await boot();
assert.equal(field.get('score-metric').hidden,true,'the nets have no score');
field.setting('field','set');assert.equal(JSON.parse(field.store.get('cricsim-preferences')).field,'set');assert.equal(field.get('score-metric').hidden,false);
field.get('start-button').click();field.pump();assert.equal(field.stats.fielders.length,10,'ten fielders are drawn at their places');
assert.equal(field.get('stat-score').innerHTML,'0/0');
field.get('next-button').click();for(let i=0;i<1500&&field.window.cricsim.phase!=='result';i++)field.pump();
assert.equal(field.window.cricsim.phase,'result');assert.match(field.window.cricsim.score.call,/^(Dot ball|Bowled)$/,'a ball left alone is a dot, or a wicket if it hits the stumps');
assert.equal(field.get('feedback-call').hidden,false);assert.equal(field.get('feedback-call').textContent,field.window.cricsim.score.call);
assert.equal(field.get('stat-score').innerHTML,'0/'+field.window.cricsim.score.wickets);
passed('a set field is saved, shows the score and calls a ball that is left alone');
for(const strike of [{x:0,y:-1.5,z:-16.7},{x:12,y:1.4,z:-28},{x:-1,y:9,z:-24}]){
  const struck=await boot('eco',null,{strike});struck.setting('field','set');struck.get('start-button').click();struck.pump();
  struck.get('next-button').click();for(let i=0;i<1500&&!struck.window.cricsim.ball?.hit;i++)struck.pump();
  assert.ok(struck.window.cricsim.ball.hit);for(let i=0;i<3;i++)struck.pump();
  const score=()=>struck.window.cricsim.score;assert.match(score().play,/^(fielded|caught|four|six)$/);
  let chased=false,live=false;for(let i=0;i<2000&&score().call===null;i++){struck.pump();chased||=struck.stats.fielders.some(f=>f.running);live||=struck.window.cricsim.phase==='result'&&struck.get('feedback-call').textContent==='In play';}
  assert.ok(score().call,'the ball is called once it is dead');assert.ok(chased||score().play==='six','fielders chase the ball');assert.ok(live||score().play!=='fielded','the card reads In play while the ball is chased');
  for(let i=0;i<200;i++)struck.pump();
  const {runs,wickets,call,play}=score();
  assert.equal(struck.get('stat-score').innerHTML,`${runs}/${wickets}`);assert.equal(struck.get('feedback-call').textContent,call);
  assert.equal(wickets,play==='caught'?1:0);assert.equal(runs,play==='four'?4:play==='six'?6:runs);
  if(play==='fielded'||play==='caught'){const held={...struck.window.cricsim.ball};struck.pump(60);assert.deepEqual({...struck.window.cricsim.ball},held,'a dead ball stays in the fielder’s hands');}
  struck.get('next-button').click();struck.pump();assert.equal(score().runs,runs,'the next ball does not score the last one again');
  assert.ok(struck.stats.fielders.every(f=>!f.running),'the field is back in place');
}
passed('a struck ball in a set field is chased, called once it is dead and scored once');
// A run chase from the title screen to the sheet: village green is 8 off 12, and two straight sixes win it.
const chasing=await boot('eco',null,{strike:{x:0,y:15,z:-30}});
chasing.setting('bowler','legspin');chasing.choose('pitch','dry');const before=chasing.store.get('cricsim-preferences');
chasing.get('chase-button').click();assert.equal(chasing.get('chase-dialog').open,true);
chasing.get('chase-list').children[0].click();chasing.pump();
const chase=()=>chasing.window.cricsim.chase;
assert.equal(chasing.get('chase-dialog').open,false);assert.equal(chasing.window.cricsim.phase,'ready');assert.equal(chase().equation,'8 off 12');
assert.equal(chasing.get('chase-metric').hidden,false);assert.equal(chasing.get('stat-need').innerHTML,'8 off 12');assert.equal(chasing.get('scene-pitch').textContent,'Hard & true');
assert.equal(chasing.get('bowler').disabled,true);chasing.setting('bowler','offspin');assert.equal(JSON.parse(chasing.store.get('cricsim-preferences')).bowler,'legspin','the chase sets the bowling and leaves the saved choice alone');
const bowl=()=>{chasing.get('next-button').click();for(let i=0;i<4000&&(chasing.window.cricsim.phase!=='result'||chase()&&chasing.window.cricsim.score.call===null||chasing.get('next-button').disabled);i++)chasing.pump();};
bowl();assert.equal(chasing.window.cricsim.score.call,'Six');assert.equal(chase().equation,'2 off 11');assert.match(chasing.get('chase-chip').textContent,/ 6$/);
chasing.get('sheet-button').click();assert.equal(chasing.get('sheet-dialog').open,true);assert.equal(chasing.get('sheet-title').textContent,'Need 2 off 11');assert.equal(chasing.get('sheet-rows').children.length,1);
chasing.pump(20);assert.equal(chasing.raf.size,0,'the sheet holds the game still');chasing.get('sheet-first').click();chasing.pump();assert.equal(chasing.raf.size,1,'and closing it carries on');
bowl();assert.equal(chase().status,'won');for(let i=0;i<600&&!chasing.get('sheet-dialog').open;i++)chasing.pump();
assert.equal(chasing.get('sheet-dialog').open,true,'the sheet comes up at the end');assert.equal(chasing.get('sheet-title').textContent,'Chased down');assert.match(chasing.get('sheet-first').textContent,/^Next: Sunday/);
assert.deepEqual(JSON.parse(chasing.store.get('cricsim-chases')),{village:{stars:3,best:12,played:1}});
chasing.get('auto').checked=true;chasing.get('auto').dispatch('change');assert.equal(JSON.parse(chasing.store.get('cricsim-preferences')).auto,true);chasing.get('close-sheet').click();chasing.pump(900);assert.equal(chasing.get('sheet-dialog').open,false,'once closed it stays closed, continuous deliveries or not');chasing.get('auto').checked=false;chasing.get('auto').dispatch('change');
chasing.get('next-button').click();assert.equal(chasing.get('sheet-dialog').open,true,'until asked for again');
chasing.get('sheet-second').click();assert.equal(chasing.get('sheet-dialog').open,false);assert.equal(chasing.get('chase-dialog').open,true);chasing.pump(20);assert.equal(chasing.raf.size,0,'the list holds the game still too');
chasing.get('close-chases').click();chasing.pump();assert.equal(chasing.raf.size,1,'and gives it back');chasing.get('sheet-button').click();
chasing.get('sheet-first').click();chasing.pump();assert.equal(chase().equation,'17 off 18');assert.equal(chasing.get('stat-balls').innerHTML,'0');
chasing.get('leave-chase-button').click();chasing.pump();assert.equal(chase(),null);assert.equal(chasing.get('bowler').disabled,false);assert.equal(chasing.get('score-metric').hidden,true);
assert.deepEqual(JSON.parse(chasing.store.get('cricsim-preferences')),{...JSON.parse(before),auto:false});assert.equal(chasing.get('scene-pitch').textContent,'Dry & worn','back to the player’s own nets');
bowl();assert.match(chasing.get('feedback-call').textContent,/^In a match: Six$/,'the nets say what a hit would have been worth');
passed('a run chase is picked, locked to its own conditions, scored, won, saved, followed by the next and left for the nets');
console.log(JSON.stringify({checks:results.length,renderedFrames:app.stats.renders,batSteps:app.stats.batSteps,deliverySteps:app.stats.physicsSteps,errors:0},null,2));
