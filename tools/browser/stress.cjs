const fs=require('node:fs');
const {open}=require('./session.cjs');
(async()=>{
 const {browser,page,errors}=await open();
 const duration = Number(process.argv[2] ?? 600);
 const seconds = duration + 6;
 const dest = process.argv[3] ?? 'performance.json';
 await page.locator('#start-btn').click();
 const now=Date.now();
 const info=await page.evaluate(()=>{
  const {qa}=window;
  qa.disableSpawns();
  qa.player.dashInvulnTimer=100000;
  const updateEffects=qa.effects.update.bind(qa.effects);
  qa.effects.update=(dt)=>{
    updateEffects(dt);
    const particles=qa.effects.particles;
    if(particles.length<1024){
      qa.effects.spawnParticles(Math.sin(performance.now()*.001)*6,1.2,Math.cos(performance.now()*.001)*6,
        0x00dfff,1024-particles.length,1,0,6,true);
      updateEffects(0);
    }
  };
  const types=['shambler','runner','brute','spitter','exploder','phantom'];
  const arranged=[];
  for(let i=0;i<50;i++){
   const a=i/50*Math.PI*2,r=7.5+(i%5)*2.25;
   arranged.push({type:types[i%types.length],x:r*Math.cos(a),z:r*Math.sin(a)});
  }
  for (const {type,x,z} of arranged) qa.add(type,x,z);
  const gl=qa.renderer.getContext();
  const info={gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
   width:innerWidth,height:innerHeight,preset:qa.settings.preset,dpr:devicePixelRatio,pixelRatio:qa.renderer.getPixelRatio()};
  let last=0, started=0, frames=0;
  window.stress={delta:[],simulation:[],submit:[],samples:[],gpu:info};
  window.qaFrame=(now,sim,submit,enemies,particles,state,gpuMemory)=>{
   if(state!=='PLAYING')return;
   if(!started) started=now;
   if(now-started>5500 && last){
    const rec=window.stress;
    rec.delta.push(now-last);rec.simulation.push(sim);rec.submit.push(submit);
    if(++frames%300===0)rec.samples.push({t:now-started,enemies,particles,geometry:gpuMemory.geometries,textures:gpuMemory.textures,
      jsHeap:performance.memory?.usedJSHeapSize});
   }
   last=now;
   while(qa.zombies.filter(z=>!z.dying).length<50){
    const p=arranged[frames%50];qa.add(p.type,p.x,p.z);
   }
   if(frames%60===1)qa.effects.spawnLayeredExplosion(5*Math.sin(now*.003),4*Math.cos(now*.003),2.2,qa.player.x,qa.player.z);
  };
  return info;
 });
 console.log(JSON.stringify(info));
 const summary=async()=>{
   const data=await page.evaluate(()=>window.stress);
   const metrics=a=>{const b=a.toSorted((x,y)=>x-y); return {
     mean:a.reduce((x,y)=>x+y,0)/a.length,p95:b[Math.floor(a.length*.95)],p99:b[Math.floor(a.length*.99)]};};
   const frame=metrics(data.delta);
   return {seconds:(Date.now()-now)/1000,measuredSeconds:data.delta.reduce((sum,ms)=>sum+ms,0)/1000,frameSamples:data.delta.length,fps:1000/frame.mean,frameMs:frame,
     simulationMs:metrics(data.simulation),submitMs:metrics(data.submit),hardware:data.gpu,
     loadSamples:data.samples,errors};
 };
 for(let i=0;i<seconds;i+=Math.min(30,seconds-i)){
  await page.waitForTimeout(Math.min(30,seconds-i)*1000);
  const result=await summary(); fs.writeFileSync(dest,JSON.stringify(result,null,2));
  console.log(JSON.stringify({...result,loadSamples:result.loadSamples.slice(-1)}));
 }
 await page.screenshot({path:dest.replace(/\.json$/,'.png')});
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
