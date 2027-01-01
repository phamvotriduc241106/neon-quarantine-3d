const assert=require('node:assert/strict');
const {open}=require('./session.cjs');
(async()=>{
 const {browser,page,errors}=await open();
 await page.setViewportSize({width:1280,height:720});
 await page.locator('#start-btn').click();
 await page.keyboard.press('3');
 const types = new Set();
 let lastChoice = Date.now(), lastDash = 0;
 const deadline=Date.now()+40000;
 await page.mouse.down();
 try {
   while (Date.now()<deadline){
     const snap=await page.evaluate(()=>{
       const {qa}=window, {player,cameraCtrl}=qa;
       const near=qa.zombies.filter(z=>!z.dying).map(z=>[z,Math.hypot(z.x-player.x,z.z-player.z)]).sort((a,b)=>a[1]-b[1]);
       const closest=near[0];
       if(!closest)return {state:qa.state,kill:qa.kills,hp:player.hp};
       const [z,dist]=closest;
       const dt=Math.max(.03,Math.min(.21,dist/72*.75));
       const p=z.mesh.position.clone().set(z.x+(z.x-z.prevX)*60*dt,0,z.z+(z.z-z.prevZ)*60*dt).project(cameraCtrl.logical);
       return {state:qa.state,kill:qa.kills,hp:player.hp,dist,type:z.type, ammo:qa.WEAPONS[player.weaponIdx].ammo,slot:player.weaponIdx,
         x:(p.x+1)*innerWidth/2,y:(1-p.y)*innerHeight/2,dx:player.x-z.x,dz:player.z-z.z};
     });
     if(snap.type)types.add(snap.type);
     if(snap.state!=='PLAYING')break;
     if(snap.x>1&&snap.x<1279&&snap.y>1&&snap.y<719){
       await page.mouse.move(snap.x,snap.y);
     }
     if(snap.dist<2.55&&snap.slot!==0&&Date.now()-lastChoice>420){
       await page.keyboard.press('1');lastChoice=Date.now();
     }else if(snap.dist>3.4&&snap.slot!==2&&Date.now()-lastChoice>420){
       await page.keyboard.press('3');lastChoice=Date.now();
     }
     if(snap.dist<2.1&&snap.hp<90&&Date.now()-lastDash>2350){
       const key=Math.abs(snap.dx)>Math.abs(snap.dz)?(snap.dx>0?'d':'a'):(snap.dz>0?'s':'w');
       await page.keyboard.down(key);await page.keyboard.press('Space');await page.keyboard.up(key);lastDash=Date.now();
     }
     await page.waitForTimeout(35);
   }
 }finally{await page.mouse.up();}
 const payoff=await page.evaluate(()=>({kills:qa.kills,hp:qa.player.hp,wave:qa.wave,state:qa.state}));
 assert.equal(payoff.state,'BUFF',JSON.stringify(payoff));
 assert.equal(payoff.kills,8);
 const perk=await page.evaluate(()=>qa.buffs[0].id);
 // A dash at the end of a wave must never spend the upgrade, and neither may an instant key press.
 await page.keyboard.press('Space');
 assert.equal(await page.evaluate(()=>qa.state),'BUFF');
 await page.waitForTimeout(500);
 await page.keyboard.press('1');
 await page.waitForFunction(()=>qa.wave===2&&qa.state==='PLAYING');
 assert.equal(await page.evaluate(id=>qa.perkStacks[id],perk),1);
 await page.keyboard.press('Escape');
 await page.locator('#quit-btn').click();
 await page.locator('label[for=hardcore-toggle]').click();
 await page.locator('#start-btn').click();
 assert.match(await page.locator('#enemies-remaining').textContent(),/^19 LEFT$/);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({waveOne:payoff,upgradeAppliedOnce:perk,waveTwo:true,hardcoreEnemies:19,types:[...types]}));
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
