import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeCharacter,characterParts,partMaterial} from '../src/character3d.ts';
import {lightSpherePoint,lightFromPointer,getLightVector} from '../src/lighting.ts';
import {characterMaterials,lightingPresets,createDefaultStudy,serializeStudy,parseStudyJSON} from '../src/library.ts';
import {buildRamp,luminance} from '../src/color.ts';

const file=readFileSync(new URL('../public/models/character.flmp',import.meta.url));
const buffer=file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength);

test('the shipped 3D character decodes every part with valid, finite geometry',()=>{
  const parts=decodeCharacter(buffer);
  for(const part of characterParts){
    const mesh=parts.get(part);assert.ok(mesh,`${part} is present`);
    assert.ok(mesh.index.length>=3&&mesh.index.length%3===0);assert.ok(mesh.positions.every(Number.isFinite));
    const count=mesh.positions.length/3;for(const i of mesh.index)assert.ok(i<count);
  }
  // Y-up and facing +Z: the face is in front of the back of the hair.
  const skin=parts.get('skin')!.positions;let top=-Infinity;for(let i=1;i<skin.length;i+=3)top=Math.max(top,skin[i]);
  assert.ok(top>1.3&&top<1.8,'about 1.6 m tall');
  assert.throws(()=>decodeCharacter(new TextEncoder().encode('<!doctype html>').buffer),/missing or damaged/);
  assert.throws(()=>decodeCharacter(buffer.slice(0,200)),/Truncated/);
});

test('every editable character part maps to a default material',()=>{
  const ids=new Set(characterMaterials.map(m=>m.id));
  for(const part of characterParts){const id=partMaterial[part];if(id)assert.ok(ids.has(id),`${part} → ${id}`);}
  for(const m of characterMaterials)assert.ok(Object.values(partMaterial).includes(m.id),`${m.id} paints something`);
});

test('the light handle round-trips: a pointer on the handle gives back the same light',()=>{
  for(const direction of [-170,-90,-35,0,40,90,135])for(const elevation of [-75,-30,-5,5,30,60,84]){
    const p=lightSpherePoint(direction,elevation,400,300,200);
    const back=lightFromPointer(p.x-400,p.y-300,200,!p.behind);
    const a=getLightVector({direction,elevation}),b=getLightVector(back);
    assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<.01,`${direction}/${elevation}`);
  }
  // Past the outline the light rests there as a side light, toward the pointer.
  const rim=lightFromPointer(500,0,200,true);assert.equal(rim.elevation,0);assert.equal(rim.direction,90);
  assert.ok(lightFromPointer(0,-50,200,false).elevation<0,'a drag that started behind stays behind');
});

test('scene presets are complete, valid and distinct, and environments drive the shadows',()=>{
  assert.ok(lightingPresets.length>=8);
  assert.equal(new Set(lightingPresets.map(p=>JSON.stringify(p.light))).size,lightingPresets.length);
  for(const preset of lightingPresets){const study=createDefaultStudy();study.light={...preset.light};assert.deepEqual(parseStudyJSON(serializeStudy(study)).light,preset.light);}
  const night=lightingPresets.find(p=>p.id==='moonlight')!.light,snow=lightingPresets.find(p=>p.id==='snow')!.light;
  assert.ok(luminance(buildRamp('#F2C3A6',night).shadow)<luminance(buildRamp('#F2C3A6',snow).shadow),'night shadows are deeper than snowfield shadows');
  assert.ok(lightingPresets.some(p=>p.light.elevation<0),'includes a back-lit scene');
});
