import type { LightSettings, SavedPalette, Study, Swatch } from './types';

/** Key-light colour for the older temperature slider (-1 cool … 1 warm). Used to migrate v2 studies. */
export function temperatureColor(temperature:number):string {
  const t=Math.max(-1,Math.min(1,Number.isFinite(temperature)?temperature:0));
  const mix=(a:number[],b:number[],k:number)=>a.map((v,i)=>Math.round(v+(b[i]-v)*k));
  const rgb=t<0?mix([255,255,255],[169,200,255],-t*.8):mix([255,255,255],[255,208,160],t*.8);
  return '#'+rgb.map(c=>c.toString(16).padStart(2,'0')).join('').toUpperCase();
}

// The default is the 'Clear daylight' scene below.
export const defaultLight:LightSettings={keyColor:'#FFF1DC',ambient:'#7FA3D4',direction:-40,elevation:45,strength:.66,shadow:.55,hueShift:8,saturation:1,bounce:.3};

export interface LightingPreset { id:string; name:string; subtitle:string; description:string; light:LightSettings }
/** Complete lighting environments: key colour, environment colour, direction and response. */
export const lightingPresets:LightingPreset[]=[
  {id:'daylight',name:'Clear daylight',subtitle:'晴天日光',description:'Warm-white sun from above, cool blue sky in the shadows.',light:{keyColor:'#FFF1DC',ambient:'#7FA3D4',direction:-40,elevation:45,strength:.66,shadow:.55,hueShift:8,saturation:1,bounce:.3}},
  {id:'golden',name:'Golden hour',subtitle:'黄昏金光',description:'Low amber sun, violet shadows, strong warm–cool contrast.',light:{keyColor:'#FFAE5E',ambient:'#5F5A9C',direction:-72,elevation:18,strength:.78,shadow:.66,hueShift:16,saturation:1.1,bounce:.36}},
  {id:'overcast',name:'Overcast',subtitle:'阴天柔光',description:'Soft, nearly shadowless light with a narrow value range.',light:{keyColor:'#E9EDF1',ambient:'#94A2B1',direction:-20,elevation:62,strength:.32,shadow:.34,hueShift:3,saturation:.9,bounce:.32}},
  {id:'lamp',name:'Indoor lamp',subtitle:'室内暖灯',description:'A warm lamp beside the subject in a dim, brown room.',light:{keyColor:'#FFC07A',ambient:'#3F332F',direction:62,elevation:28,strength:.72,shadow:.72,hueShift:10,saturation:1.05,bounce:.2}},
  {id:'moonlight',name:'Moonlit night',subtitle:'月光夜景',description:'Cool moonlight and deep blue-violet shadows.',light:{keyColor:'#A9C2FF',ambient:'#1B2142',direction:35,elevation:40,strength:.46,shadow:.8,hueShift:-12,saturation:.86,bounce:.18}},
  {id:'neon',name:'Neon night',subtitle:'霓虹都市',description:'Magenta sign light from the side against a deep indigo city.',light:{keyColor:'#FF5FC8',ambient:'#1E1646',direction:74,elevation:12,strength:.72,shadow:.76,hueShift:-10,saturation:1.2,bounce:.46}},
  {id:'forest',name:'Forest shade',subtitle:'林间散射',description:'Green-filtered light under leaves; shadows pick up moss green.',light:{keyColor:'#F2FFD6',ambient:'#3D5A3C',direction:-28,elevation:55,strength:.5,shadow:.6,hueShift:6,saturation:1,bounce:.36}},
  {id:'backlit',name:'Backlit rim',subtitle:'逆光轮廓',description:'The sun behind the subject: a bright rim, the front in soft shadow.',light:{keyColor:'#FFF2DE',ambient:'#6A7DA6',direction:-25,elevation:-50,strength:.82,shadow:.5,hueShift:6,saturation:1,bounce:.42}},
  {id:'snow',name:'Snowfield',subtitle:'雪地反光',description:'Bright white light with strong, cool bounce from the ground.',light:{keyColor:'#FFFFFF',ambient:'#C6D5EB',direction:-35,elevation:40,strength:.56,shadow:.34,hueShift:-4,saturation:.9,bounce:.56}},
  {id:'stage',name:'Stage spotlight',subtitle:'舞台聚光',description:'A hard white spot from above; the surroundings fall to black.',light:{keyColor:'#FFF6E8',ambient:'#141218',direction:0,elevation:58,strength:.92,shadow:.92,hueShift:0,saturation:1,bounce:.06}},
];

/** The character's materials, in the order the 3D model and palette looks use. */
export const characterMaterials=[
  {id:'skin',name:'Skin',hex:'#F2C3A6'},
  {id:'hair',name:'Hair',hex:'#6B4FA3'},
  {id:'eyes',name:'Eyes',hex:'#E2A43A'},
  {id:'jacket',name:'Jacket',hex:'#4FA7A3'},
  {id:'inner',name:'Inner top',hex:'#2E2B35'},
  {id:'straps',name:'Straps',hex:'#1F1C23'},
  {id:'metal',name:'Metal',hex:'#E2B04A'},
] as const;
export const MAX_COLORS=12;

export function createDefaultStudy():Study {
  return {name:'Untitled color study',colors:characterMaterials.map(c=>({...c,locked:false})),
    selected:'skin',light:{...defaultLight},shading:'cel',shadowStyle:'anime',preview:'character',values:false,theme:'system',turn:-18};
}
const studyKey='artlab.study.v3',legacyStudyKey='artlab.study.v2',libraryKey='artlab.library.v3',legacyLibraryKey='artlab.library.v2';
const ranges:Record<Exclude<keyof LightSettings,'ambient'|'keyColor'>,[number,number]>={strength:[0,1],shadow:[0,1],hueShift:[-45,45],saturation:[0,1.5],bounce:[0,1],direction:[-180,180],elevation:[-80,85]};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9_-]{1,64}$/i.test(v);
const validName=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=40&&!/[\u0000-\u001f\u007f]/.test(v);
const hex=(v:unknown):string|null=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v.toUpperCase():null;
const inRange=(v:unknown,[min,max]:[number,number])=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const previews=['character','portrait','spheres'];

/** Version 2 lights used a temperature slider, a 10–80° front depth and could omit elevation. */
function readLight(v:Record<string,unknown>,strict:boolean):LightSettings|null {
  const keyColor=hex(v.keyColor)??(inRange(v.temperature,[-1,1])?temperatureColor(v.temperature as number):null);
  if(!hex(v.ambient)||!keyColor)return null;
  const light={...defaultLight,keyColor,ambient:hex(v.ambient)!};
  for(const [key,range] of Object.entries(ranges)){
    if(key==='elevation'&&!Object.hasOwn(v,key)){light.elevation=45;continue;}
    if(!inRange(v[key],range))return strict?null:light;
    (light as unknown as Record<string,number>)[key]=v[key] as number;
  }
  return light;
}
function validColors(v:unknown):v is Swatch[] {
  if(!Array.isArray(v)||v.length<1||v.length>MAX_COLORS)return false;
  const ids=new Set<string>();
  for(const color of v){if(!object(color)||!validId(color.id)||ids.has(color.id)||!validName(color.name)||!hex(color.hex)||typeof color.locked!=='boolean')return false;ids.add(color.id);}
  return true;
}
/** Strictly validate and normalize a study from a file or storage, migrating version 2. */
function readStudy(v:unknown):Study|null {
  if(!object(v)||!validName(v.name)||!validColors(v.colors)||!object(v.light))return null;
  const light=readLight(v.light,true);if(!light)return null;
  if(!['cel','smooth'].includes(String(v.shading))||!previews.includes(String(v.preview))||!['system','light','dark'].includes(String(v.theme))||typeof v.values!=='boolean')return null;
  if(Object.hasOwn(v,'shadowStyle')&&!['anime','soft','graphic','luminous'].includes(String(v.shadowStyle)))return null;
  const colors=(v.colors as Swatch[]).map(c=>({id:c.id,name:c.name.trim(),hex:hex(c.hex)!,locked:c.locked}));
  if(typeof v.selected!=='string'||!colors.some(c=>c.id===v.selected))return null;
  return {name:(v.name as string).trim(),colors,selected:v.selected,light,shading:v.shading as Study['shading'],
    shadowStyle:(v.shadowStyle as Study['shadowStyle'])??(v.shading==='smooth'?'soft':'anime'),preview:v.preview as Study['preview'],
    values:v.values,theme:v.theme as Study['theme'],turn:inRange(v.turn,[-180,180])?v.turn as number:-18};
}
function validStudy(v:unknown):v is Study {return readStudy(v)!==null;}

/** Repair local preferences field by field; strict file imports use parseStudyJSON. */
export function validateStudy(value:unknown):Study {
  const result=createDefaultStudy();if(!object(value))return result;
  if(validName(value.name))result.name=value.name.trim();
  if(Array.isArray(value.colors)){
    const ids=new Set<string>(),colors:Swatch[]=[];
    for(const candidate of value.colors.slice(0,MAX_COLORS)){
      if(!object(candidate)||!hex(candidate.hex))continue;
      let id=validId(candidate.id)?candidate.id:`color-${colors.length+1}`;
      let suffix=1;while(ids.has(id))id=`color-${colors.length+1}-${suffix++}`;
      ids.add(id);colors.push({id,name:validName(candidate.name)?candidate.name.trim():`Color ${colors.length+1}`,hex:hex(candidate.hex)!,locked:candidate.locked===true});
    }
    if(colors.length)result.colors=colors;
  }
  if(typeof value.selected==='string'&&result.colors.some(c=>c.id===value.selected))result.selected=value.selected;else result.selected=result.colors[0].id;
  if(object(value.light)){
    const merged:Record<string,unknown>={...defaultLight,...value.light,...(hex(value.light.ambient)?{}:{ambient:defaultLight.ambient})};
    if(!hex(value.light.keyColor)&&inRange(value.light.temperature,[-1,1]))delete merged.keyColor;   // migrate a v2 temperature
    const light=readLight(merged,false);
    if(light){for(const [key,range] of Object.entries(ranges))if(!inRange(value.light[key],range)&&!(key==='elevation'&&!Object.hasOwn(value.light,key)))(light as unknown as Record<string,number>)[key]=defaultLight[key as keyof typeof ranges];result.light=light;}
  }
  if(value.shading==='cel'||value.shading==='smooth')result.shading=value.shading;
  result.shadowStyle=result.shading==='smooth'?'soft':'anime';
  if(['anime','soft','graphic','luminous'].includes(String(value.shadowStyle)))result.shadowStyle=value.shadowStyle as Study['shadowStyle'];
  if(previews.includes(String(value.preview)))result.preview=value.preview as Study['preview'];
  if(value.theme==='system'||value.theme==='light'||value.theme==='dark')result.theme=value.theme;
  if(typeof value.values==='boolean')result.values=value.values;
  if(inRange(value.turn,[-180,180]))result.turn=value.turn as number;
  return result;
}
export function serializeStudy(study:Study):string {
  const clean=readStudy(study);
  if(!clean)throw new Error('This palette contains invalid values. Check the colors and lighting controls.');
  return JSON.stringify({format:'artlab',version:3,study:clean},null,2);
}
export function parseStudyJSON(text:string):Study {
  if(text.length>200_000)throw new Error('Palette metadata is too large. Use an ArtLab JSON file under 200 KB.');
  let value:unknown;try{value=JSON.parse(text);}catch{throw new Error('This is not valid JSON. Choose an ArtLab palette file.');}
  const study=object(value)&&value.format==='artlab'&&(value.version===2||value.version===3)?readStudy(value.study):null;
  if(!study)throw new Error(`This is not a valid ArtLab palette. It needs 1–${MAX_COLORS} colors and valid lighting settings.`);
  return study;
}
export function loadStudy():Study {
  try{
    const current=localStorage.getItem(studyKey);
    if(current)return validateStudy(JSON.parse(current));
    // A study saved by ArtLab 2 keeps its colours and light; it opens on the new 3D character.
    const legacy=localStorage.getItem(legacyStudyKey);
    if(legacy){const study=validateStudy(JSON.parse(legacy));study.preview='character';return study;}
  }catch{}
  return createDefaultStudy();
}
export function saveStudy(study:Study):void {
  const clean=readStudy(study);
  if(!clean)throw new Error('Check the palette values before saving. Export a valid JSON copy to keep your work.');
  try{localStorage.setItem(studyKey,JSON.stringify(clean));}catch{throw new Error('This browser could not save the study. Export JSON to keep a copy.');}
}
export function makeSavedPalette(study:Study):SavedPalette {
  const id=typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():`palette-${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
  return {id,name:study.name.trim(),createdAt:new Date().toISOString(),study:parseStudyJSON(serializeStudy(study))};
}
export function loadLibrary():SavedPalette[] {
  try{
    const stored=localStorage.getItem(libraryKey)??localStorage.getItem(legacyLibraryKey)??'[]';
    const values:unknown=JSON.parse(stored);if(!Array.isArray(values))return [];
    const ids=new Set<string>(),entries:SavedPalette[]=[];
    for(const v of values.slice(0,30)){
      if(!object(v)||!validId(v.id)||ids.has(v.id)||!validName(v.name)||typeof v.createdAt!=='string'||!Number.isFinite(Date.parse(v.createdAt)))continue;
      const study=readStudy(v.study);if(!study)continue;
      ids.add(v.id);entries.push({id:v.id,name:v.name.trim(),createdAt:v.createdAt,study});
    }
    return entries;
  }catch{return [];}
}
export function saveLibrary(library:SavedPalette[]):void {
  if(library.length>30)throw new Error('Your library holds 30 palettes. Export or remove one before saving another.');
  const ids=new Set<string>();
  const entries=library.map(entry=>{
    if(!validId(entry.id)||ids.has(entry.id)||!validName(entry.name)||!Number.isFinite(Date.parse(entry.createdAt)))throw new Error('A library entry is invalid. Export a copy of your current palette.');
    ids.add(entry.id);return {id:entry.id,name:entry.name.trim(),createdAt:entry.createdAt,study:parseStudyJSON(serializeStudy(entry.study))};
  });
  try{localStorage.setItem(libraryKey,JSON.stringify(entries));}catch{throw new Error('The palette library could not be saved. Browser storage may be full or disabled; export JSON instead.');}
}
export {validStudy};
