import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {measurePortraitGeometry,measurePortraitRaster} from './portrait-visual.mjs';
const url=process.env.TEST_URL||'http://127.0.0.1:4180/';
const out=new URL('../test-results/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const checks=[],errors=[],check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name);};
const hash=b=>createHash('sha256').update(b).digest('hex');
try{
 const context=await browser.newContext({viewport:{width:1440,height:1050},acceptDownloads:true});
 // Pixel comparisons repeatedly read the preview. Keep its Canvas2D backend
 // stable instead of letting Chrome switch GPU/CPU after several readbacks.
 await context.addInitScript(()=>{const getContext=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,options){return getContext.call(this,kind,kind==='2d'&&this.id==='preview'?{...options,willReadFrequently:true}:options);};});
 const page=await context.newPage();
 const portraitResponses=[],paintedPortraitResponses=[];
 page.on('response',response=>{const path=new URL(response.url()).pathname;if(/\/portrait-flats(?:-[^/]+)?\.png$/.test(path))portraitResponses.push({url:response.url(),status:response.status()});if(/\/game-portrait(?:-[^/]+)?\.png$/.test(path))paintedPortraitResponses.push(response.url());});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 const waitForStudy=async()=>{await page.waitForFunction(()=>window.artlabDiagnostics);await page.waitForFunction(()=>{const d=window.artlabDiagnostics?.();return (d.portrait?.ready||d.portrait?.error)&&(d.character?.ready||d.character?.error);});const d=await page.evaluate(()=>window.artlabDiagnostics());assert.ok(d.portrait.ready,d.portrait.error||'portrait');assert.ok(d.character.ready,d.character.error||'character');};
 await page.goto(url);await waitForStudy();
 const state=()=>page.evaluate(()=>window.artlabDiagnostics());const art=async()=>page.locator((await state()).study.preview==='character'?'#preview3d':'#preview').screenshot();
 const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const tab=async name=>{const b=page.locator(`[data-tab="${name}"]`);if(await b.isVisible()&&await b.getAttribute('aria-selected')!=='true')await b.click();};
 const probe=(x,y)=>page.evaluate(([x,y])=>window.artlabCharacterProbe(x,y),[x,y]);
 const settlePreview=async()=>{await page.waitForFunction(()=>window.artlabDiagnostics?.().portrait?.ready);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
 /** The ArtLab 2 starting study: five colours shown on the 2D painting (used by the 2D portrait checks). */
 const legacyPortraitStudy=study=>({...study,preview:'portrait',selected:'skin',colors:[{id:'skin',name:'Skin',hex:'#EFB898',locked:false},{id:'hair',name:'Hair',hex:'#64577E',locked:false},{id:'cloth',name:'Cloth',hex:'#6E9A9F',locked:false},{id:'accent',name:'Accent',hex:'#DCAC62',locked:false},{id:'backdrop',name:'Backdrop',hex:'#394957',locked:false}],light:{...study.light,ambient:'#394957',keyColor:'#FFE9D4',strength:.5,shadow:.55,hueShift:8,saturation:1,bounce:.25,direction:-35,elevation:45},shading:'cel',shadowStyle:'anime',values:false});
 const setLight=async(key,value)=>{await page.locator('#light-'+key).evaluate((input,value)=>{input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));},value);await settlePreview();};
 const rawArtHash=()=>page.locator('#preview').evaluate(async canvas=>{const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;const digest=await crypto.subtle.digest('SHA-256',pixels);return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');});
 const saveArt=async name=>{const png=await page.locator('#preview').evaluate(canvas=>canvas.toDataURL());await writeFile(new URL(name,out),Buffer.from(png.split(',')[1],'base64'));};
 const restoreStudy=async study=>{await page.locator('#palette-file').setInputFiles({name:'restore-browser-study.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'artlab',version:2,study}))});await page.waitForFunction(expected=>{const actual=window.artlabDiagnostics().study;return Object.entries(expected).every(([key,value])=>key==='light'?Object.entries(value).every(([field,v])=>actual.light[field]===v):key==='colors'?value.length===actual.colors.length&&value.every((color,index)=>Object.entries(color).every(([field,v])=>actual.colors[index][field]===v)):actual[key]===value);},study);await settlePreview();};
 // Fixed source-art landmarks, chosen from visible material interiors rather
 // than searching the renderer's own labels for a convenient matching pixel.
 const materialLandmarks=[
  {name:'cheek',material:0,u:.48,v:.25},
  {name:'forehead',material:0,u:.45,v:.15},
  {name:'neck',material:0,u:.50,v:.34},
  {name:'hair crown',material:1,u:.50,v:.07},
  {name:'front bangs',material:1,u:.35,v:.15},
  {name:'left hair lock',material:1,u:.31,v:.32},
  {name:'back ponytail',material:1,u:.736,v:.152},
  {name:'long right hair',material:1,u:.89,v:.55},
  {name:'coat collar',material:2,u:.38,v:.39},
  {name:'coat sleeve',material:2,u:.82,v:.72},
  {name:'lower coat front',material:2,u:.50,v:.70},
  {name:'gold hair clip',material:3,u:.675,v:.123},
  {name:'gold earring',material:3,u:.594,v:.272},
  {name:'gold side clip',material:3,u:.673,v:.246},
  {name:'gold coat buckle',material:3,u:.58,v:.382},
  {name:'charcoal inner costume',material:4,u:.33,v:.58},
  {name:'gray shoulder armor',material:5,u:.74,v:.46},
 ];
 const materialSamples=(landmarks=materialLandmarks,alignGeometry=false)=>page.locator('#preview').evaluate((canvas,{landmarks,alignGeometry})=>{
  const context=canvas.getContext('2d'),bounds=canvas.getBoundingClientRect();
  return landmarks.map(landmark=>{
   let probe=window.artlabPortraitProbe?.(landmark.u,landmark.v);
   if(!probe)return {...landmark,probe:null};
   const x=Math.round(probe.x*canvas.width/bounds.width),y=Math.round(probe.y*canvas.height/bounds.height);
   if(x<0||y<0||x>=canvas.width||y>=canvas.height)return {...landmark,probe,pixel:null};
   if(alignGeometry){const origin=window.artlabPortraitProbe(0,0),end=window.artlabPortraitProbe(1,1),u=((x+.5)*bounds.width/canvas.width-origin.x)/(end.x-origin.x),v=((y+.5)*bounds.height/canvas.height-origin.y)/(end.y-origin.y);probe=window.artlabPortraitProbe(u,v);}
   return {...landmark,probe,pixel:Array.from(context.getImageData(x,y,1,1).data)};
  });
 },{landmarks,alignGeometry});
 const rgb=hex=>[1,3,5].map(offset=>parseInt(hex.slice(offset,offset+2),16));
 const assertInterior=(sample,hex)=>{
  assert.ok(sample.probe,`${sample.name} has a decoded material probe`);
  assert.equal(sample.probe.material,sample.material,`${sample.name} belongs to its visible source material`);
  assert.ok(sample.probe.alpha>.99,`${sample.name} is an opaque interior`);
  assert.equal(sample.probe.ink,0,`${sample.name} avoids authored linework`);
  assert.ok(sample.pixel,`${sample.name} remains inside the visible portrait`);
  const expected=rgb(hex),difference=Math.max(...expected.map((value,index)=>Math.abs(value-sample.pixel[index])));
  assert.ok(difference<=1,`${sample.name} is the actual base ${hex}, received ${sample.pixel.slice(0,3)} (maximum channel error ${difference})`);
  assert.equal(sample.pixel[3],255);
 };
 await check('ArtLab 3 opens on the 3D character with seven editable parts and five-role ramps',async()=>{
  const a=await state();assert.equal(a.study.preview,'character');assert.deepEqual(a.study.colors.map(c=>c.id),['skin','hair','eyes','jacket','inner','straps','metal']);
  assert.equal(a.ramps.length,7);assert.ok(a.ramps.every(r=>Object.keys(r).length===5));assert.equal(a.character.ready,true);
  assert.equal(await page.locator('#live-lighting').count(),0,'lighting is always live: no manual Apply mode');assert.equal(await page.locator('#apply-lighting').count(),0);
  await page.screenshot({path:new URL('desktop.png',out).pathname.replace(/^\/([A-Z]:)/,'$1')});
 });
 // Find a screen point on each character part, from the renderer's own picking.
 const partPoints=async()=>{const box=await page.locator('#preview3d').boundingBox(),grid=[],cols=[];
  for(let y=.04;y<.98;y+=.008){const row=[];for(let x=.2;x<.8;x+=.008){row.push(grid.length);grid.push([box.width*x,box.height*y]);}cols.push(row);}
  const hits=await page.evaluate(g=>window.artlabCharacterProbe(g),grid),points={};
  // Only interior samples: the point and its four grid neighbours hit the same part (no antialiased edges).
  const byPart={};
  cols.forEach((row,r)=>row.forEach((i,c)=>{const part=hits[i].part;if(!part||r===0||c===0||r===cols.length-1||c===row.length-1)return;
   if([cols[r-1][c],cols[r+1][c],row[c-1],row[c+1]].every(j=>hits[j].part===part))(byPart[part]??=[]).push(grid[i]);}));
  for(const [part,list] of Object.entries(byPart)){const [x,y]=list[Math.floor(list.length/2)];points[part]={x,y};}
  return points;};
 const probeAll=async pts=>{const entries=Object.entries(pts),res=await page.evaluate(g=>window.artlabCharacterProbe(g),entries.map(([,p])=>[p.x,p.y]));return Object.fromEntries(entries.map(([k],i)=>[k,res[i].rgb]));};
 let points;
 await check('each base colour paints only its own part of the 3D character',async()=>{
  points=await partPoints();for(const part of ['skin','hair','jacket','inner','straps'])assert.ok(points[part],`${part} is visible`);
  const before=await probeAll(points);
  for(const [id,part] of [['skin','skin'],['hair','hair'],['jacket','jacket'],['inner','inner'],['eyes','iris']]){
   if(!points[part])continue;
   await tab('colors');await page.locator(`#color-list [data-select="${id}"]`).click();await tab('colors');await page.locator('#hex').fill('#12E6B4');await page.locator('#hex').press('Tab');await frame();
   const now=await probeAll(points);assert.notDeepEqual(now[part],before[part],`${id} recolours the ${part}`);
   for(const other of Object.keys(points))if(other!==part&&!(id==='eyes'&&other==='pupil'))assert.deepEqual(now[other],before[other],`${id} leaves ${other} unchanged`);
   await page.locator('#undo').click();await frame();
  }
 });
 await check('with the key off every part shows exactly its base colour',async()=>{
  await page.locator('#base-colors').click();await frame();const d=await state();assert.equal(d.study.light.strength,0);
  const hex=c=>'#'+c.map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase(),near=(a,b)=>a.every((v,i)=>Math.abs(v-parseInt(b.slice(1+i*2,3+i*2),16))<=2);
  for(const [id,part] of [['skin','skin'],['hair','hair'],['jacket','jacket'],['inner','inner']]){const rgb=(await probe(points[part].x,points[part].y)).rgb,base=d.study.colors.find(c=>c.id===id).hex;assert.ok(near(rgb,base),`${part} shows ${base}, got ${hex(rgb)}`);}
  await page.locator('#base-colors').click();await frame();assert.ok((await state()).study.light.strength>0);
 });
 await check('dragging the sun is always live and the handle stays under the pointer',async()=>{
  const before=(await state()).study;
  try{
   await page.locator('.art-stage').scrollIntoViewIfNeeded();const handle=page.locator('#key-light'),box=await handle.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
   const start=(await state()).study.light;await page.mouse.move(x,y);await page.mouse.down();assert.deepEqual((await state()).study.light,start,'grabbing does not jump the light');
   const image=hash(await art());
   for(const [dx,dy] of [[40,20],[90,70],[150,30]]){await page.mouse.move(x+dx,y+dy,{steps:5});await frame();
    const h=await handle.boundingBox();assert.ok(Math.hypot(h.x+h.width/2-x-dx,h.y+h.height/2-y-dy)<2,`handle under the pointer at ${dx},${dy}`);}
   assert.notEqual(hash(await art()),image,'the preview updates during the drag');
   const moved=(await state()).study.light;assert.notEqual(moved.direction,start.direction);
   await page.mouse.up();await frame();assert.equal(Number(await page.locator('#light-direction').inputValue()),moved.direction);
   // Keyboard: arrows turn the light, Page Up/Down move it toward the front or back, Home resets.
   await handle.focus();await handle.press('ArrowLeft');assert.equal((await state()).study.light.direction,Math.round((moved.direction-5)*10)/10);
   const e=(await state()).study.light.elevation;await handle.press('PageDown');assert.equal((await state()).study.light.elevation,Math.max(-80,e-5));
   await handle.press('Home');const home=(await state()).study.light;assert.equal(home.direction,-40);assert.equal(home.elevation,45);
   // A back light shows the handle as behind, and lights the far side.
   await page.locator('#light-elevation').evaluate(el=>{el.value='-50';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});await frame();
   assert.ok(await handle.evaluate(el=>el.classList.contains('behind')));assert.ok((await state()).lightVector.z<0);assert.match(await page.locator('#light-description').textContent(),/behind/);
  }finally{await restoreStudy(before);}
 });
 await check('the environment colour drives the backdrop and every shadow; the light colour drives highlights',async()=>{
  const before=(await state()).study;
  try{
   await page.locator('[data-tab="light"]').click();
   await page.locator('#ambient').evaluate(el=>{el.value='#1e1840';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});await frame();
   const night=await state();assert.equal(night.study.light.ambient,'#1E1840');
   const box=await page.locator('#preview3d').boundingBox(),corner=(await probe(8,box.height*.5)).rgb;assert.deepEqual(corner,[0x1e,0x18,0x40],'the backdrop is the exact environment colour');
   await page.locator('[data-env="#7FA3D4"]').click();const day=await state();
   const lum=h=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
   for(let i=0;i<day.ramps.length;i++)assert.ok(lum(night.ramps[i].shadow)<=lum(day.ramps[i].shadow)+1e-9,`${day.study.colors[i].name}: a dark environment gives a deeper shadow`);
   const warm=(await state()).ramps[0].highlight;await page.locator('[data-key="#A9C2FF"]').click();assert.notEqual((await state()).ramps[0].highlight,warm,'light colour changes the highlight');
   assert.deepEqual((await state()).study.colors,before.colors,'base colours never change');
  }finally{await restoreStudy(before);await page.locator('[data-tab="colors"]').click();}
 });
 await check('scene presets set complete environments with distinct results and a readable label',async()=>{
  const before=(await state()).study;
  try{
   await page.locator('[data-tab="light"]').click();const ids=await page.locator('[data-preset]').evaluateAll(els=>els.map(e=>e.dataset.preset));assert.ok(ids.length>=8);
   const images=new Set();
   for(const id of ids){await tab('light');await page.locator(`[data-preset="${id}"]`).click();await frame();const d=await state();assert.equal(await page.locator(`[data-preset="${id}"]`).getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#preset-label').textContent(),(await page.locator(`[data-preset="${id}"] strong`).textContent()).toUpperCase());images.add(hash(await art()));assert.deepEqual(d.study.colors,before.colors);}
   assert.equal(images.size,ids.length,'every scene renders differently');
   await page.locator('#light-strength').evaluate(el=>{el.value='.4';el.dispatchEvent(new Event('input',{bubbles:true}));});assert.equal(await page.locator('#preset-label').textContent(),'YOUR OWN LIGHT');
  }finally{await restoreStudy(before);await page.locator('[data-tab="colors"]').click();}
 });
 await check('dragging the character turns it, double-click resets, and the light stays fixed to the view',async()=>{
  const before=(await state()).study;
  try{
   const box=await page.locator('#preview3d').boundingBox(),image=hash(await art());
   await page.mouse.move(box.x+box.width*.5,box.y+box.height*.75);await page.mouse.down();await page.mouse.move(box.x+box.width*.5+120,box.y+box.height*.75,{steps:6});await page.mouse.up();await frame();
   const turned=await state();assert.ok(turned.study.turn>before.turn+30,'turned right');assert.deepEqual(turned.study.light,before.light);assert.notEqual(hash(await art()),image);
   await page.locator('#preview3d').dblclick({position:{x:box.width*.5,y:box.height*.75}});assert.equal((await state()).study.turn,-18);
  }finally{await restoreStudy(before);}
 });
 await check('3D cel, painted, finishes and values all render; values is grayscale',async()=>{
  const before=(await state()).study,images=new Set();
  try{
   for(const id of ['anime','soft','graphic','luminous']){await page.locator('[data-tab="light"]').click();await tab('light');await page.locator(`[data-shadow-style="${id}"]`).click();await frame();images.add(hash(await art()));}
   assert.equal(images.size,4);await page.locator('#values').check();await frame();
   const box=await page.locator('#preview3d').boundingBox();
   for(const [r,g,b] of Object.values(await probeAll(points)))assert.ok(Math.max(r,g,b)-Math.min(r,g,b)<=2,'gray');
   await page.locator('#values').uncheck();
  }finally{await restoreStudy(before);await page.locator('[data-tab="colors"]').click();}
 });
 await check('ArtLab 2 palettes import and open with their colours and a migrated key light',async()=>{
  const before=(await state()).study,old=legacyPortraitStudy(before);delete old.turn;delete old.light.keyColor;old.light.temperature=-.8;old.light.elevation=30;
  await page.locator('#palette-file').setInputFiles({name:'artlab2.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'artlab',version:2,study:old}))});
  await page.waitForFunction(()=>window.artlabDiagnostics().study.colors.length===5);const d=(await state()).study;
  assert.deepEqual(d.colors,old.colors);assert.match(d.light.keyColor,/^#[0-9A-F]{6}$/);const k=d.light.keyColor;assert.ok(parseInt(k.slice(5,7),16)>parseInt(k.slice(1,3),16),'a cool v2 temperature becomes a bluish key light');
  await restoreStudy(before);
 });
 const defaultStudy=(await state()).study;
 await restoreStudy(legacyPortraitStudy(defaultStudy));
 await check('the unlit flat-color portrait is bundled and fully decoded without loading the painted source',async()=>{
  const bytes=await readFile(new URL('../src/assets/portrait-flats.png',import.meta.url));assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');assert.equal(bytes.readUInt32BE(16),1024);assert.equal(bytes.readUInt32BE(20),1536);
  const portrait=(await state()).portrait;assert.equal(portrait.ready,true);assert.ok(!portrait.error);assert.ok(portraitResponses.some(response=>response.status===200),'The local unlit portrait asset loaded successfully');assert.deepEqual(paintedPortraitResponses,[],'The obsolete painted artwork is not a runtime dependency');await saveArt('flat-portrait-default.png');
 });
 await check('base-colors toggle restores key strength and every material interior displays its exact editable base without region leakage',async()=>{
  const before=(await state()).study,flatColors=['#FF8A47','#FFFFFF','#000000','#00FFFF'],edits=['#58C5FF','#FF4B82','#A3EE68','#824DFF'],fixedColors={4:'#413C46',5:'#9F989D'},materialReport={flats:{},edits:[]};
  try{
   await setLight('strength',.73);await page.locator('#base-colors').click();await settlePreview();assert.equal((await state()).study.light.strength,0);assert.equal(await page.locator('#base-colors').getAttribute('aria-pressed'),'true');assert.match(await page.locator('#light-description').textContent(),/exact base colors/i);await page.locator('#base-colors').click();await settlePreview();assert.equal((await state()).study.light.strength,.73);assert.equal(await page.locator('#base-colors').getAttribute('aria-pressed'),'false');
   const flat={...before,preview:'portrait',values:false,colors:before.colors.map((color,index)=>({...color,hex:flatColors[index]||color.hex})),light:{...before.light,strength:0}};
   for(const finish of ['cel','smooth']){
    await restoreStudy({...flat,shading:finish});const samples=await materialSamples();for(const sample of samples)assertInterior(sample,flatColors[sample.material]||fixedColors[sample.material]);materialReport.flats[finish]=samples;await saveArt(`flat-base-${finish}.png`);
   }
   for(let index=0;index<4;index++){
    await restoreStudy(flat);const color=before.colors[index];await tab('colors');await page.locator(`#color-list [data-select="${color.id}"]`).click();await settlePreview();const previousSamples=await materialSamples();
    const previous=await rawArtHash();await page.locator('#preview').evaluate(canvas=>{window.artlabMaterialPixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;});
    await tab('colors');await page.locator('#hex').fill(edits[index]);await page.locator('#hex').press('Tab');await settlePreview();assert.notEqual(await rawArtHash(),previous,`${color.name} changes the portrait itself`);
    const changedPixels=await page.locator('#preview').evaluate(canvas=>{const current=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data,previous=window.artlabMaterialPixels;let changed=0;for(let i=0;i<current.length;i+=4)if(Math.max(Math.abs(current[i]-previous[i]),Math.abs(current[i+1]-previous[i+1]),Math.abs(current[i+2]-previous[i+2]))>8)changed++;return changed;});assert.ok(changedPixels>=40,`${color.name} visibly affects a material region (${changedPixels} pixels)`);
    const samples=await materialSamples();for(let point=0;point<samples.length;point++){const sample=samples[point];assertInterior(sample,sample.material===index?edits[index]:flatColors[sample.material]||fixedColors[sample.material]);if(sample.material!==index)assert.deepEqual(sample.pixel,previousSamples[point].pixel,`Editing ${color.name} does not recolor ${sample.name}`);}materialReport.edits.push({material:color.name,hex:edits[index],samples});
    const after=(await state()).study;assert.equal(after.colors[index].hex,edits[index]);for(let other=0;other<before.colors.length;other++)if(other!==index)assert.deepEqual(after.colors[other],flat.colors[other],'Other base materials remain intact');
   }
   await restoreStudy(flat);await setLight('direction',-90);const left=await rawArtHash(),leftSamples=await materialSamples();await setLight('direction',90);assert.equal(await rawArtHash(),left,'Flat portrait pixels are independent of the disabled source direction');assert.deepEqual(await materialSamples(),leftSamples,'Material base colors do not retain directional painted shading');
   await writeFile(new URL('flat-material-report.json',out),JSON.stringify(materialReport,null,2));
   await restoreStudy(before);await setLight('strength',1);await setLight('direction',-55);await saveArt('flat-cel-left.png');await setLight('direction',55);await saveArt('flat-cel-right.png');await tab('light');await page.locator('[data-shadow-style="soft"]').click();await settlePreview();await saveArt('flat-painted.png');
  }finally{await restoreStudy(before);}
 });
 await check('neighboring faces of one hair lock have local opposing normals and reverse their actual shading with the key',async()=>{
  const before=(await state()).study,pair=[{name:'left face of front fringe',material:1,u:.345,v:.17},{name:'right face of front fringe',material:1,u:.3725,v:.17}],brightness=sample=>sample.pixel[0]*.2126+sample.pixel[1]*.7152+sample.pixel[2]*.0722;
  try{
   await restoreStudy({...before,preview:'portrait',values:false,shading:'smooth',shadowStyle:'soft',colors:before.colors.map((color,index)=>index===1?{...color,hex:'#A0A0A0'}:color),light:{...before.light,keyColor:'#FFFFFF',hueShift:0,saturation:1,bounce:0,ambient:'#808080',shadow:.8,strength:1,elevation:25,direction:-90}});
   const normals=await materialSamples(pair,true);for(const sample of normals){assert.equal(sample.probe.material,1);assert.equal(sample.probe.ink,0);assert.equal(sample.probe.alpha,1);assert.ok(Math.abs(Math.hypot(...Object.values(sample.probe.normal))-1)<1e-5,'The local surface normal is normalized');}
   assert.ok(normals[0].probe.normal.x<0&&normals[1].probe.normal.x>0,'Two nearby faces of the same drawn fringe point in opposite horizontal directions');
   const left=await materialSamples(pair,true);await saveArt('hair-lock-left.png');await setLight('direction',90);const right=await materialSamples(pair,true);await saveArt('hair-lock-right.png');
   await writeFile(new URL('hair-lock-report.json',out),JSON.stringify({left,right},null,2));
   assert.ok(brightness(left[0])>brightness(right[0])+10,'The left-facing lock is visibly brighter under the left source');assert.ok(brightness(right[1])>brightness(left[1])+10,'The right-facing lock is visibly brighter under the right source');
   for(const direction of [-90,90]){await setLight('direction',direction);const hairCasts=await page.evaluate(points=>points.map(point=>({name:point.name,...window.artlabPortraitLightProbe(point.u,point.v)})),materialLandmarks.filter(point=>point.material===1));for(const point of hairCasts)assert.equal(point.occlusion,0,`${point.name} receives its form shading without a contradictory terrain self-shadow`);}
  }finally{await restoreStudy(before);}
 });
 await check('collar ownership and chest shoulder and sleeve shading stay coherent across thirty lighting views',async()=>{
  const before=(await state()).study,colors=['#FFDAC4','#A58FD1','#EBEBEB','#AFAFAF','#949CEA'];
  const analyzeBody=()=>page.locator('#preview').evaluate(canvas=>{
   const context=canvas.getContext('2d'),image=context.getImageData(0,0,canvas.width,canvas.height),bounds=canvas.getBoundingClientRect(),grid=[],owners={},body={},width=66,height=31;
   const pixel=(u,v)=>{const probe=window.artlabPortraitProbe(u,v),x=Math.round(probe.x*canvas.width/bounds.width),y=Math.round(probe.y*canvas.height/bounds.height);if(x<0||y<0||x>=canvas.width||y>=canvas.height)return null;const offset=(y*canvas.width+x)*4,r=image.data[offset],g=image.data[offset+1],b=image.data[offset+2];return r*.2126+g*.7152+b*.0722;};
   // This is the visible outer collar, independently located in the flat
   // drawing. A former head ellipse incorrectly claimed most of its pixels.
   for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=.56+x*.002,v=.34+y*.002,probe=window.artlabPortraitProbe(u,v);
    if(probe.alpha<.99||probe.ink>.02||probe.material!==2){grid.push(null);continue;}
    owners[probe.surface]=(owners[probe.surface]||0)+1;const light=window.artlabPortraitLightProbe(u,v);grid.push({dot:light.normalDot,cast:light.occlusion,luma:pixel(u,v)});
   }
   const saddles={dot:0,cast:0},islands={dot:0,cast:0,luma:0},thresholds={dot:.25,cast:.25,luma:25};
   for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
    const index=y*width+x,a=grid[index],b=grid[index+1],c=grid[index+width],d=grid[index+width+1];
    if(a&&b&&c&&d)for(const key of ['dot','cast'])if(Math.min(a[key],d[key])>Math.max(b[key],c[key])+thresholds[key]||Math.min(b[key],c[key])>Math.max(a[key],d[key])+thresholds[key])saddles[key]++;
    const neighbors=[grid[index-1],grid[index+1],grid[index-width],grid[index+width]];
    if(a&&neighbors.every(Boolean))for(const key of ['dot','cast','luma'])if(neighbors.every(value=>value[key]>a[key]+thresholds[key])||neighbors.every(value=>value[key]<a[key]-thresholds[key]))islands[key]++;
   }
   // Sample broad, line-free parts of the actual inner garment, shoulder
   // armor and sleeve; source-facing body volume must extend beyond the hair.
   for(const row of [{name:'chest',u0:.27,u1:.43,v:.56,material:4},{name:'shoulder',u0:.65,u1:.82,v:.46,material:5},{name:'sleeve',u0:.75,u1:.88,v:.65,material:2}]){
    const samples=[];
    for(let u=row.u0;u<=row.u1;u+=.003){
     const probe=window.artlabPortraitProbe(u,row.v);if(probe.alpha<.99||probe.ink>0||probe.material!==row.material||probe.surface!==2)continue;
     let clean=true;for(const du of [-.002,0,.002])for(const dv of [-.002,0,.002]){const neighbor=window.artlabPortraitProbe(u+du,row.v+dv);if(neighbor.material!==row.material||neighbor.ink>.04||neighbor.alpha<.99)clean=false;}
     if(!clean)continue;const light=window.artlabPortraitLightProbe(u,row.v);if(light.occlusion>.05)continue;const luma=pixel(u,row.v);if(luma!==null)samples.push({dot:light.normalDot,luma});
    }
    body[row.name]={count:samples.length,levels:new Set(samples.map(sample=>Math.round(sample.luma))).size,dotRange:samples.length?Math.max(...samples.map(sample=>sample.dot))-Math.min(...samples.map(sample=>sample.dot)):0};
   }
   return {owners,saddles,islands,body};
  });
  const assertCoherent=(result,label)=>{
   assert.ok(result.owners[2]>1000,`${label} samples the actual collar interior`);assert.deepEqual(Object.keys(result.owners),['2'],`${label} never deforms cloth as a head or hair surface`);
   for(const metric of ['dot','cast']){assert.equal(result.saddles[metric],0,`${label} has no alternating ${metric} checkerboard`);assert.equal(result.islands[metric],0,`${label} has no isolated ${metric} holes`);}
   assert.ok(result.islands.luma<=1,`${label} has no repeated isolated light/dark pixels in clean collar paint`);
  };
  try{
   const study={...before,preview:'portrait',values:false,shading:'cel',shadowStyle:'anime',colors:before.colors.map((color,index)=>({...color,hex:colors[index]||color.hex})),light:{...before.light,strength:1,direction:4,elevation:33}};
   await restoreStudy(study);const reproduction=await analyzeBody();assertCoherent(reproduction,'The reported collar case');await saveArt('collar-reported-case.png');const cases=[];
   for(const shading of ['cel','smooth']){
    await page.locator(`[data-shading="${shading}"]`).click();await settlePreview();
    for(const elevation of [20,45,70])for(const direction of [-120,-60,0,60,120]){
     await page.evaluate(({direction,elevation})=>{for(const [field,value] of Object.entries({direction,elevation})){const input=document.querySelector('#light-'+field);input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));}},{direction,elevation});await settlePreview();
     const result=await analyzeBody();assertCoherent(result,`${shading}/${direction}/${elevation}`);cases.push({shading,direction,elevation,...result});
    }
    for(const part of ['chest','shoulder','sleeve']){const relevant=cases.filter(view=>view.shading===shading&&view.body[part].count>=8);assert.ok(relevant.some(view=>view.body[part].dotRange>.1),`${part} has its own local source-facing volume in ${shading}`);assert.ok(relevant.some(view=>view.body[part].levels>=8),`${part} retains broad visible shading transitions in ${shading}`);}
   }
   await writeFile(new URL('body-lighting-matrix.json',out),JSON.stringify({reproduction,cases},null,2));
  }finally{await restoreStudy(before);}
 });
 await check('the whole portrait depth and normals describe one surface without clean-paint body seams',async()=>{
  const geometry=await measurePortraitGeometry(page);
  await writeFile(new URL('portrait-geometry-continuity.json',out),JSON.stringify(geometry,null,2));
  assert.ok(geometry.gradientSamples>100000,'The invariant covers actual line-free interiors throughout the full decoded portrait');
  assert.ok(geometry.maxUnitError<1e-5,'Every sampled surface normal is normalized');
  assert.ok(geometry.maxGradientError<5e-5,`Normals agree with the actual depth field on all clean interiors; worst ${JSON.stringify(geometry.worstGradient)}`);
  assert.ok(geometry.bySurface[2].pairs>150000,'The body check includes both axes throughout the garment rather than a few selected helper points');
  assert.equal(geometry.bySurface[2].over20,0,`One continuous garment has no unexplained >20° one-texel normal flips; worst ${JSON.stringify(geometry.bySurface[2].worst)}`);
  for(const surface of [1,4,5]){
   assert.ok(geometry.bySurface[surface].pairs>1000,'Hair coverage includes the crown, front locks and ponytail');
   assert.ok(geometry.bySurface[surface].maxNormalJump<30,`Hair may curve tightly but must not regain the nearest-lock normal reversals; worst ${JSON.stringify(geometry.bySurface[surface].worst)}`);
  }
  for(const [name,result] of Object.entries(geometry.byRegion)){
   assert.ok(result.pairs>8000,`${name} has dense coverage in independently located source-art interiors`);
   assert.ok(result.maxNormalJump<15,`${name} stays continuous away from ink, material and object edges; worst ${JSON.stringify(result.worst)}`);
  }
 });
 await check('actual clean body pixels keep smooth form transitions under below side and overhead keys',async()=>{
  const before=(await state()).study,cases=[];
  try{
   const study={...before,preview:'portrait',values:false,shading:'smooth',shadowStyle:'anime',light:{...before.light,strength:0}};
   await restoreStudy(study);const flat=await measurePortraitRaster(page);
   for(const [part,result] of Object.entries(flat)){
    assert.ok(result.pairs>3000,`${part} has enough actual Canvas pixel pairs`);
    assert.equal(result.maxLumaJump,0,`${part}'s unlit paint validates the source-to-Canvas footprint and excludes resampling of ink or adjacent materials`);
   }
   for(const direction of [-180,-90,0,90])for(const elevation of [20,45,70]){
    await restoreStudy({...study,light:{...study.light,direction,elevation,strength:1}});
    const diagnostics=await state();assert.equal(diagnostics.study.shading,'smooth');assert.equal(diagnostics.previewQuality,'final');
    const result=await measurePortraitRaster(page);cases.push({shading:'smooth',direction,elevation,...result});
   }
   // Cel can retain intentional lighting bands. Its broad chest must still
   // have the continuous form treatment promised by the UI.
   for(const direction of [-180,-90,0,90]){
    await restoreStudy({...study,shading:'cel',light:{...study.light,direction,elevation:45,strength:1}});
    const result=await measurePortraitRaster(page);cases.push({shading:'cel',direction,elevation:45,shirt:result.shirt});
   }
   await writeFile(new URL('portrait-raster-continuity.json',out),JSON.stringify({flat,cases},null,2));
   for(const view of cases)for(const [part,result] of Object.entries(view))if(result&&typeof result==='object'){
    assert.equal(result.over20Form,0,`${view.shading} ${view.direction}°/${view.elevation}° ${part} has no >20-luma jump inside one cast-free paint surface; worst ${JSON.stringify(result.worstForm)}`);
   }
  }finally{await restoreStudy(before);}
 });
 await check('HEX RGB HSV and saturation/value gestures update the same color',async()=>{
  await tab('colors');if(!await page.locator('.numeric-details').evaluate(d=>d.open))await page.locator('.numeric-details summary').click();
  await page.locator('#hex').fill('#336699');await page.locator('#hex').press('Tab');assert.equal((await state()).study.colors[0].hex,'#336699');assert.equal(await page.locator('#rgb-r').inputValue(),'51');
  await page.locator('#rgb-r').fill('150');await page.locator('#rgb-r').press('Tab');assert.equal((await state()).study.colors[0].hex,'#966699');
  const r=await page.locator('#sv-picker').boundingBox();await page.mouse.move(r.x+30,r.y+30);await page.mouse.down();await page.mouse.move(r.x+r.width*.7,r.y+r.height*.3,{steps:6});await page.mouse.up();assert.ok(Math.abs(Number(await page.locator('#hsv-s').inputValue())-70)<2);
  await tab('colors');await page.locator('#hex').fill('nothex');await page.locator('#hex').press('Tab');assert.equal(await page.locator('#hex').inputValue(),(await state()).study.colors[0].hex);
 });
 await check('harmony generation keeps selected and locked anchors while changing unlocked colors',async()=>{
  await tab('colors');await page.getByRole('button',{name:'Lock Hair',exact:true}).click();const before=(await state()).study;await tab('colors');await page.locator('#generate').click();const after=(await state()).study;assert.equal(after.colors[0].hex,before.colors[0].hex);assert.equal(after.colors[1].hex,before.colors[1].hex);assert.notEqual(after.colors[2].hex,before.colors[2].hex);await page.locator('#undo').click();assert.deepEqual((await state()).study.colors,before.colors);await page.locator('#redo').click();assert.deepEqual((await state()).study.colors,after.colors);
 });
 await check('lighting presets and every control alter derived colors without changing base anchors',async()=>{
  const base=(await state()).study.colors.map(c=>c.hex),images=new Set();await page.locator('[data-tab="light"]').click();for(const id of ['daylight','moonlight','golden','overcast']){await tab('light');await page.locator(`[data-preset="${id}"]`).click();await page.waitForTimeout(50);images.add(hash(await art()));assert.deepEqual((await state()).study.colors.map(c=>c.hex),base);}assert.equal(images.size,4);
  const before=(await state()).ramps;await page.locator('.advanced-light summary').click();await page.locator('#light-shadow').evaluate(el=>{el.value='.9';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});assert.notDeepEqual((await state()).ramps,before);
 });
 await check('all eight palette looks are distinct and preserve locked colors and the complete lighting setup',async()=>{
  const before=(await state()).study;await page.locator('[data-tab="colors"]').click();
  try{
   const buttons=page.locator('[data-palette-style]'),ids=await buttons.evaluateAll(elements=>elements.map(element=>element.dataset.paletteStyle));assert.equal(ids.length,8);assert.equal(new Set(ids).size,8);
   const palettes=new Set();assert.equal(before.colors.find(color=>color.id==='hair').locked,true);
   for(const id of ids){
    await tab('colors');await page.locator(`[data-palette-style="${id}"]`).click();const after=(await state()).study;palettes.add(JSON.stringify(after.colors.map(color=>color.hex)));
    assert.deepEqual(after.light,before.light,`${id} leaves all light controls alone`);assert.equal(after.shadowStyle,before.shadowStyle);assert.equal(after.shading,before.shading);assert.equal(after.selected,before.selected);
    for(let i=0;i<before.colors.length;i++){assert.equal(after.colors[i].id,before.colors[i].id);assert.equal(after.colors[i].name,before.colors[i].name);assert.equal(after.colors[i].locked,before.colors[i].locked);if(before.colors[i].locked)assert.equal(after.colors[i].hex,before.colors[i].hex);}
   }
   assert.equal(palettes.size,8);
  }finally{await restoreStudy(before);}
 });
 await check('four shadow finishes retain base colors and source position and persist after reload',async()=>{
  const before=(await state()).study,expectedShading={anime:'cel',soft:'smooth',graphic:'cel',luminous:'smooth'},ramps=new Set();
  try{
   for(const id of ['anime','soft','graphic','luminous']){
    await page.locator('[data-tab="light"]').click();await tab('light');await page.locator(`[data-shadow-style="${id}"]`).click();const applied=await state();assert.deepEqual(applied.study.colors,before.colors);assert.equal(applied.study.shadowStyle,id);assert.equal(applied.study.shading,expectedShading[id]);ramps.add(JSON.stringify(applied.ramps));
    for(const field of ['keyColor','ambient','direction','elevation'])assert.equal(applied.study.light[field],before.light[field],`${id} preserves ${field}`);
    await page.waitForFunction(id=>JSON.parse(localStorage.getItem('artlab.study.v3')||'null')?.shadowStyle===id,id);await page.reload();await waitForStudy();
    const restored=(await state()).study;assert.equal(restored.shadowStyle,id);assert.equal(restored.shading,expectedShading[id]);assert.deepEqual(restored.colors,before.colors);assert.deepEqual(restored.light,applied.study.light);
   }
   assert.equal(ramps.size,4,'Each finish produces its own lighting ramp');
  }finally{await restoreStudy(before);}
 });
 await check('visible source drag keyboard and depth control share one light vector and a disabled key leaves no directional shadows',async()=>{
  const before=(await state()).study;
  try{
   await setLight('direction',-35);await setLight('elevation',40);await setLight('strength',1);await page.locator('.art-stage').scrollIntoViewIfNeeded();await settlePreview();
   const handle=page.locator('#key-light'),box=await handle.boundingBox(),canvas=await page.locator('#preview').boundingBox();assert.ok(box&&canvas);
   const start=(await state()).study.light.direction;await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();assert.equal((await state()).study.light.direction,start,'Grabbing the guide does not move the light');
   // Drag to the right edge of the light circle: a pure side light from the right.
   const g=(await state()).lightHandle;await page.mouse.move(canvas.x+g.cx+g.radius+40,canvas.y+g.cy,{steps:8});await page.waitForFunction(()=>window.artlabDiagnostics().previewQuality==='interactive');assert.equal((await state()).previewQuality,'interactive','Dragging the 2D painting uses the lightweight preview');await page.mouse.up();await settlePreview();const dragged=await state();assert.equal(dragged.previewQuality,'final','Releasing the source restores full preview quality');assert.ok(Math.abs(dragged.study.light.direction-90)<=1);assert.ok(dragged.lightVector.x>.99);assert.equal(dragged.study.light.elevation,0);assert.equal(Number(await page.locator('#light-direction').inputValue()),dragged.study.light.direction);
   await handle.press('ArrowLeft');assert.equal((await state()).study.light.direction,dragged.study.light.direction-5);const z=(await state()).lightVector.z;await handle.press('PageUp');assert.equal((await state()).study.light.elevation,5);assert.ok((await state()).lightVector.z>z);
   await setLight('elevation',70);const depth=await state();assert.equal(depth.study.light.elevation,70);assert.ok(Math.abs(depth.lightVector.z-Math.sin(70*Math.PI/180))<1e-8);assert.match(await page.locator('#light-description').textContent(),/70° front/);
   for(const subject of ['portrait','spheres'])for(const finish of ['cel','smooth']){
    await page.locator(`[data-preview="${subject}"]`).click();await page.locator(`[data-shading="${finish}"]`).click();await setLight('elevation',35);
    await setLight('strength',1);await setLight('direction',-90);const litLeft=await rawArtHash();await setLight('direction',90);assert.notEqual(await rawArtHash(),litLeft,`${subject}/${finish} shades toward the actual key`);
    await setLight('strength',0);await setLight('direction',-90);const keyOffLeft=await rawArtHash(),keyOffDraws=(await state()).previewDraws;const leftDebug=await page.locator('#preview').evaluate(canvas=>{window.artlabKeyOffPixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);return {png:canvas.toDataURL(),light:window.artlabDiagnostics().study.light};});await setLight('direction',90);const keyOffRight=await rawArtHash();
    if(keyOffRight!==keyOffLeft){const rightDebug=await page.locator('#preview').evaluate(canvas=>{const a=window.artlabKeyOffPixels,b=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);let count=0,maximum=0,significant=0,left=canvas.width,top=canvas.height,right=-1,bottom=-1;for(let i=0;i<b.data.length;i+=4){const difference=Math.max(...[0,1,2,3].map(channel=>Math.abs(a.data[i+channel]-b.data[i+channel])));maximum=Math.max(maximum,difference);if(difference>0)count++;if(difference>2){significant++;const p=i/4,x=p%canvas.width,y=Math.floor(p/canvas.width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}return {png:canvas.toDataURL(),light:window.artlabDiagnostics().study.light,diff:{count,maximum,significant,left,right,top,bottom,width:canvas.width,height:canvas.height}};});await writeFile(new URL('key-off-left.png',out),Buffer.from(leftDebug.png.split(',')[1],'base64'));await writeFile(new URL('key-off-right.png',out),Buffer.from(rightDebug.png.split(',')[1],'base64'));console.log(JSON.stringify({subject,finish,leftLight:leftDebug.light,rightLight:rightDebug.light,diff:rightDebug.diff}));}
    assert.equal(keyOffRight,keyOffLeft,`${subject}/${finish} has no unexplained left/right shading at zero key strength`);assert.match(await page.locator('#light-description').textContent(),/Key off/);if(subject==='portrait'){const keyOffCast=await page.evaluate(()=>window.artlabPortraitLightProbe(.48,.25));assert.equal(keyOffCast.occlusion,0,'A disabled source cannot retain a cached cast shadow');}
   }
  }finally{await restoreStudy(before);}
 });
 await check('cel smooth portrait and materials previews all render distinct artwork and values mode is grayscale',async()=>{
  const cel=hash(await art());await page.locator('[data-shading="smooth"]').click();await settlePreview();assert.notEqual(hash(await art()),cel);await page.locator('[data-preview="spheres"]').click();await settlePreview();const spheres=hash(await art());assert.notEqual(spheres,cel);await page.locator('#values').check();await settlePreview();
  const gray=await page.locator('#preview').evaluate(canvas=>{const p=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let colored=0;for(let i=0;i<p.length;i+=4)if(Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2])>1)colored++;return colored;});assert.equal(gray,0);await page.locator('#values').uncheck();await page.locator('[data-preview="portrait"]').click();await page.locator('[data-shading="cel"]').click();
 });
 await check('library saves and reloads complete studies and survives browser reload',async()=>{
  await page.locator('#save-open').click();await page.locator('#save-name').fill('Anime dusk');await page.locator('#save-form button[type=submit]').click();assert.equal((await state()).libraryCount,1);await page.reload();await waitForStudy();assert.equal((await state()).study.name,'Anime dusk');await page.locator('#library-open').click();await page.getByRole('button',{name:'Load',exact:true}).click();assert.equal((await state()).study.name,'Anime dusk');
 });
 let palettePNG;
 await check('palette PNG JSON and illustration exports download valid portable files',async()=>{
  for(const type of ['json','png','preview']){await page.locator('.export-menu summary').click();const promise=page.waitForEvent('download');await page.locator(`[data-export="${type}"]`).click();const d=await promise,p=new URL(type==='png'?'palette.png':type==='json'?'palette.json':'illustration.png',out).pathname.replace(/^\/([A-Z]:)/,'$1');await d.saveAs(p);const bytes=await readFile(p);if(type==='json')assert.equal(JSON.parse(bytes.toString()).format,'artlab');else{assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');assert.ok(bytes.length>1000);}if(type==='png')palettePNG=p;}
 });
 await check('ArtLab PNG restores exact editable colors locks and lighting',async()=>{
  const before=(await state()).study;await tab('colors');await page.locator('#hex').fill('#112233');await page.locator('#hex').press('Tab');await page.locator('#palette-file').setInputFiles(palettePNG);await page.waitForTimeout(150);assert.deepEqual((await state()).study,before);
 });
 await check('whitespace-only names remain saveable exportable and usable after autosave',async()=>{
  const before=(await state()).study,count=(await state()).libraryCount;
  await tab('colors');await page.locator('#color-name').fill('   ');await page.locator('#color-name').press('Tab');await page.locator('#study-name').fill('   ');await page.locator('#study-name').press('Tab');
  const repaired=(await state()).study;assert.ok(repaired.name.trim().length);assert.ok(repaired.colors.find(c=>c.id===repaired.selected).name.trim().length);
  await page.waitForFunction(()=>{const saved=JSON.parse(localStorage.getItem('artlab.study.v3')||'null');return saved&&saved.name.trim().length&&saved.colors.every(c=>c.name.trim().length);});
  assert.match(await page.locator('#save-status').textContent(),/saved/i);
  await page.locator('.export-menu summary').click();const pending=page.waitForEvent('download');await page.locator('[data-export="json"]').click();const download=await pending,path=new URL('valid-names.json',out).pathname.replace(/^\/([A-Z]:)/,'$1');await download.saveAs(path);const exported=JSON.parse(await readFile(path,'utf8'));assert.ok(exported.study.name.trim().length);assert.ok(exported.study.colors.every(c=>c.name.trim().length));
  await page.locator('#save-open').click();await page.locator('#save-name').fill('Whitespace repaired');await page.locator('#save-form button[type=submit]').click();assert.equal((await state()).libraryCount,count+1);
  await page.locator('#library-open').click();await page.getByRole('button',{name:'Remove Whitespace repaired',exact:true}).click();assert.equal((await state()).libraryCount,count);await page.locator('[data-close="library-dialog"]').click();
  await page.locator('#palette-file').setInputFiles({name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'artlab',version:2,study:before}))});await page.waitForFunction(name=>window.artlabDiagnostics().study.name===name,before.name);
 });
 await check('a slower earlier palette import cannot overwrite the latest chosen file',async()=>{
  const before=(await state()).study,latest=structuredClone(before);latest.name='Latest file wins';latest.colors[0].hex='#102938';
  await page.evaluate(()=>{const original=File.prototype.arrayBuffer;window.artlabRestoreFileReader=()=>{File.prototype.arrayBuffer=original;delete window.artlabReleaseSlow;};File.prototype.arrayBuffer=function(){if(this.name==='delayed-artlab.png')return new Promise((resolve,reject)=>{window.artlabReleaseSlow=()=>original.call(this).then(resolve,reject);});return original.call(this);};});
  try{
   await page.locator('#palette-file').setInputFiles({name:'delayed-artlab.png',mimeType:'image/png',buffer:await readFile(palettePNG)});await page.waitForFunction(()=>typeof window.artlabReleaseSlow==='function');
   await page.locator('#palette-file').setInputFiles({name:'latest.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'artlab',version:2,study:latest}))});await page.waitForFunction(()=>window.artlabDiagnostics().study.name==='Latest file wins');
   await page.evaluate(()=>window.artlabReleaseSlow());await page.waitForTimeout(150);assert.deepEqual((await state()).study,latest);assert.equal(await page.locator('#extract-dialog').evaluate(dialog=>dialog.open),false);
  }finally{await page.evaluate(()=>window.artlabRestoreFileReader());}
  await page.locator('#palette-file').setInputFiles({name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'artlab',version:2,study:before}))});await page.waitForFunction(name=>window.artlabDiagnostics().study.name===name,before.name);
 });
 await check('local image extraction keeps locked materials and never requires upload',async()=>{
  const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=120;c.height=60;const x=c.getContext('2d');x.fillStyle='#e44b4b';x.fillRect(0,0,60,60);x.fillStyle='#497bbd';x.fillRect(60,0,60,60);return c.toDataURL();});
  const before=(await state()).study.colors;await tab('colors');await page.locator('#extract-open').click();await page.locator('#image-file').setInputFiles({name:'reference.png',mimeType:'image/png',buffer:Buffer.from(image.split(',')[1],'base64')});await page.locator('#use-extracted').waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('#use-extracted').disabled);await page.locator('#use-extracted').click();const after=(await state()).study.colors;assert.equal(after[1].hex,before[1].hex);assert.notEqual(after[0].hex,before[0].hex);
 });
 await check('dark light and device themes remain usable and remembered',async()=>{
  await page.locator('#theme').selectOption('light');await page.screenshot({path:new URL('light.png',out).pathname.replace(/^\/([A-Z]:)/,'$1')});assert.equal((await state()).theme,'light');await page.reload();await waitForStudy();assert.equal((await state()).theme,'light');await page.locator('#theme').selectOption('system');await page.emulateMedia({colorScheme:'dark'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');assert.equal((await state()).theme,'dark');
 });
 await check('tablet portrait and phone drawers respect safe areas and fit without horizontal overflow',async()=>{
  for(const viewport of [{width:1180,height:820},{width:820,height:1180},{width:390,height:844}]){await page.setViewportSize(viewport);await page.waitForTimeout(70);if(viewport.width<=1050){await page.locator('#colors-open').click();assert.ok(await page.locator('#hex').isVisible());await page.locator('#studio-panel [data-close-panel]').click();await page.locator('#lighting-open').click();assert.ok(await page.locator('#ambient').isVisible());assert.ok(await page.locator('[data-preset="golden"]').isVisible());await page.locator('#studio-panel [data-close-panel]').click();}assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:new URL(`layout-${viewport.width}.png`,out).pathname.replace(/^\/([A-Z]:)/,'$1')});}
 });
 await check('offline service worker caches only ArtLab and supports a disconnected reload',async()=>{
  await page.waitForFunction(()=>navigator.serviceWorker.controller);await page.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('ready'));
  const portraitURL=portraitResponses.find(response=>response.status===200)?.url;assert.ok(portraitURL);assert.ok(await page.evaluate(async portraitURL=>{for(const key of await caches.keys())if(key.startsWith('artlab:')&&await(await caches.open(key)).match(portraitURL))return true;return false;},portraitURL),'The unlit flat-color portrait asset is included in the offline cache');
  assert.ok(await page.evaluate(async()=>{for(const key of await caches.keys())if(key.startsWith('artlab:')){const c=await caches.open(key);for(const r of await c.keys())if(r.url.endsWith('character.flmp'))return true;}return false;}),'The 3D character model is in the offline cache');
  await context.setOffline(true);await page.reload();await waitForStudy();assert.equal((await state()).character.ready,true);assert.ok((await state()).study.colors.length);assert.equal((await state()).portrait.ready,true);const keys=await page.evaluate(()=>caches.keys());assert.ok(keys.some(k=>k.startsWith('artlab:')));assert.ok(keys.every(k=>k.startsWith('artlab:')));await context.setOffline(false);
 });
 await check('a missing flat portrait has a clear error while editing and Materials work and blank illustration exports are refused',async()=>{
  // Deliberately bypass the worker so a prior successful offline cache cannot
  // hide a failed illustration request in this isolated failure-path check.
  const failureContext=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block',acceptDownloads:true});
  try{
   await failureContext.addInitScript(()=>{window.artlabDrawnMessages=[];const fillText=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(text,...args){if(this.canvas.id==='preview')window.artlabDrawnMessages.push(String(text));return fillText.call(this,text,...args);};});
   const failurePage=await failureContext.newPage(),uncaught=[],downloads=[];let aborted=0;
   failurePage.on('pageerror',error=>uncaught.push(error.message));failurePage.on('download',download=>downloads.push(download));
   await failurePage.route('**/*portrait-flats*.png',route=>{aborted++;return route.abort('failed');});
   await failurePage.goto(url);await failurePage.locator('[data-preview="portrait"]').click();await failurePage.waitForFunction(()=>window.artlabDiagnostics?.().portrait?.error);await failurePage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const failed=await failurePage.evaluate(()=>({portrait:window.artlabDiagnostics().portrait,messages:window.artlabDrawnMessages,toast:document.querySelector('#toast').textContent}));
   assert.ok(aborted>0,'The actual runtime flat asset request was intercepted');assert.equal(failed.portrait.ready,false);assert.match(failed.portrait.error,/could not be loaded/i);assert.ok(failed.messages.some(text=>/could not be loaded/i.test(text)));assert.ok(failed.messages.some(text=>/Reload ArtLab/i.test(text)));assert.match(failed.toast,/could not be loaded/i);
   await failurePage.locator('#hex').fill('#3579C1');await failurePage.locator('#hex').press('Tab');assert.equal(await failurePage.evaluate(()=>window.artlabDiagnostics().study.colors[0].hex),'#3579C1');
   await failurePage.locator('[data-preview="spheres"]').click();await failurePage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await failurePage.evaluate(()=>window.artlabDiagnostics().study.preview),'spheres');
   const chromatic=await failurePage.locator('#preview').evaluate(canvas=>{const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let count=0;for(let i=0;i<pixels.length;i+=4)if(Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2])>24)count++;return count;});assert.ok(chromatic>1000,'The independent Materials renderer still draws colored shapes');
   await failurePage.locator('.export-menu summary').click();const pending=failurePage.waitForEvent('download');await failurePage.locator('[data-export="preview"]').click();const download=await pending,path=new URL('portrait-failure-materials.png',out).pathname.replace(/^\/([A-Z]:)/,'$1');await download.saveAs(path);const bytes=await readFile(path);assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');assert.equal(bytes.readUInt32BE(16),1800);assert.equal(bytes.readUInt32BE(20),1800);
   await failurePage.locator('[data-preview="portrait"]').click();await failurePage.locator('.export-menu summary').click();const previousDownloads=downloads.length;await failurePage.locator('[data-export="preview"]').click();await failurePage.waitForFunction(()=>!document.querySelector('[data-export="preview"]').disabled&&/could not be loaded/i.test(document.querySelector('#toast').textContent));await failurePage.waitForTimeout(150);assert.equal(downloads.length,previousDownloads,'A missing portrait never downloads blank artwork');assert.deepEqual(uncaught,[]);
   await failurePage.screenshot({path:new URL('portrait-failure.png',out).pathname.replace(/^\/([A-Z]:)/,'$1')});
  }finally{await failureContext.close();}
 });
 await check('a missing 3D character explains itself while the 2D painting, Materials and editing still work',async()=>{
  const failureContext=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
  try{
   const failurePage=await failureContext.newPage(),uncaught=[];failurePage.on('pageerror',error=>uncaught.push(error.message));
   await failurePage.route('**/character.flmp',route=>route.abort('failed'));await failurePage.goto(url);
   await failurePage.waitForFunction(()=>window.artlabDiagnostics?.().character?.error);
   assert.ok(await failurePage.locator('#stage-status').isVisible());assert.match(await failurePage.locator('#stage-status').textContent(),/could not be loaded|connection/i);
   await failurePage.locator('#hex').fill('#3579C1');await failurePage.locator('#hex').press('Tab');assert.equal(await failurePage.evaluate(()=>window.artlabDiagnostics().study.colors[0].hex),'#3579C1');
   await failurePage.locator('[data-preview="portrait"]').click();await failurePage.waitForFunction(()=>window.artlabDiagnostics().portrait.ready);await failurePage.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.ok(await failurePage.locator('#stage-status').isHidden());
   assert.deepEqual(uncaught,[]);
  }finally{await failureContext.close();}
 });
 assert.deepEqual(errors,[]);checks.push('no JavaScript or asset errors');await writeFile(new URL('browser-report.json',out),JSON.stringify({url,checks,errors},null,2));console.log(`PASS ${checks.length} browser checks`);
}finally{await browser.close();}
