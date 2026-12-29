const fs=require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.NEON_PLAYWRIGHT || 'playwright');
const base = process.env.NEON_QA_URL || 'http://127.0.0.1:8000';
const gamePath = path.resolve(__dirname, '../../game.js');
const suffix=`
import {model} from './models.js';
window.qa={
 THREE,model,scene,renderer,presentationCamera,playerMesh,menuOperative,obstacles,WEAPONS,effects,postFX,cameraCtrl,settings,
 get state(){return gameState},get wave(){return wave},get zombies(){return zombies},get kills(){return kills},
 get perkStacks(){return perkStacks},get buffs(){return activeBuffChoices},get perf(){return perfMetrics},
 add(type,x,z){materializeZombie(type,x,z);return zombies.at(-1)},createActor,startGame,showBuffSelection,selectWeapon,pauseGame,resumeGame,
 disableSpawns(){zombiesToSpawn=0;for(const p of pendingSpawns)releasePooledMesh(pools.rings,p.ringMesh);pendingSpawns.length=0;},
 clearAllEntities,damageZombie,damagePlayer,spawnPickup,attack,tryDash,applySettings,stepSimulation,player,buffPool:BUFF_POOL,
 setScore(n){score=n},setChoices(fn){ const old=Math.random; Math.random=fn;showBuffSelection(); Math.random=old; }
};`;
async function open({instrument=true}={}){
 const browser=await chromium.launch({channel:process.env.NEON_BROWSER || 'chrome',args:['--enable-webgl','--ignore-gpu-blocklist','--enable-precise-memory-info','--mute-audio']});
 const page=await browser.newPage({viewport:{width:1920,height:1080}});
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
 page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type(),m.text())});
 if(instrument)await page.route(base+'/game.js',route=>{
   const source=fs.readFileSync(gamePath,'utf8').replace('animationFrame = requestAnimationFrame(animate);\n  const frameDt', 'animationFrame = requestAnimationFrame(animate); if (window.qaHold) return;\n  const frameDt')
   .replace('const submitMs = performance.now() - r0;',`const submitMs = performance.now() - r0;
     window.qaFrame?.(now,simMs,submitMs,aliveZombieCount(),effects.particles.length, gameState, renderer.info.memory);`);
   return route.fulfill({contentType:'text/javascript',body:source+suffix});
 });
 await page.goto(base);
 await page.locator('#loading-screen').waitFor({state:'hidden',timeout:30000});
 return {browser,page,errors};
}
module.exports={open};
