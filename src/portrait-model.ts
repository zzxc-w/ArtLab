import {buildRamp,mixLinear,normalizeHex} from './color';
import {getLightVector,sampleRamp,shadeValue,type Vector3} from './lighting';
import type {LightSettings,Ramp,ShadowStyle} from './types';

export type PortraitRGB=readonly [number,number,number];
/** Asset color keys identify surfaces; they never tint the user's paint. */
export const FLAT_SOURCE_COLORS:readonly PortraitRGB[]=[
 [251,185,159],[145,96,187],[79,183,180],[243,189,71],
 [65,60,70],[159,152,157],[255,254,248]
];
export const FIXED_PORTRAIT_COLORS=['#413C46','#9F989D','#FFFEF8'] as const;
export const PORTRAIT_INK='#17131D';
const DEFAULT_BASES=['#EFB898','#64577E','#6E9A9F','#DCAC62'];
const clamp=(value:number,min=0,max=1)=>Math.max(min,Math.min(max,Number.isFinite(value)?value:min));
const inkRGB:PortraitRGB=[23,19,29];
const brightness=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b;

function nearestFill(r:number,g:number,b:number):number {
 let id=0,best=Infinity;
 for(let i=0;i<FLAT_SOURCE_COLORS.length;i++){
  const c=FLAT_SOURCE_COLORS[i],distance=(r-c[0])**2+(g-c[1])**2+(b-c[2])**2;
  if(distance<best){id=i;best=distance;}
 }
 return id;
}

/** Decode one flat illustration, with hard material ownership and a separate
 * line layer. Small generated fill variations are deliberately discarded.
 * Only a local dark stroke may become ink; broad painted values are not read
 * back into the albedo or lighting. No material mask is blurred into another.
 */
export function decodePortraitImage(source:Uint8ClampedArray,width:number,height:number):{materials:Uint8Array;ink:Uint8Array;alpha:Uint8Array} {
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||source.length!==width*height*4)throw new Error('Portrait pixels do not match their dimensions.');
 const count=width*height,materials=new Uint8Array(count),ink=new Uint8Array(count),alpha=new Uint8Array(count);
 const lightness=new Float32Array(count),initial=new Uint8Array(count);
 for(let i=0;i<count;i++){
  const p=i*4,a=source[p+3];alpha[i]=a>=250?255:a<8?0:a;
  initial[i]=a===0?255:nearestFill(source[p],source[p+1],source[p+2]);
  lightness[i]=brightness(source[p],source[p+1],source[p+2]);
 }
 const radius=Math.max(2,Math.min(5,Math.round(height/400)));
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*width+x,p=i*4;if(alpha[i]===0){materials[i]=255;continue;}
  const r=source[p],g=source[p+1],b=source[p+2],current=initial[i];
  let localMaximum=lightness[i],candidateBits=1<<current;
  for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
   const xx=x+dx,yy=y+dy;if(xx<0||xx>=width||yy<0||yy>=height)continue;
   const j=yy*width+xx;if(alpha[j]<96)continue;
   localMaximum=Math.max(localMaximum,lightness[j]);candidateBits|=1<<initial[j];
  }
  materials[i]=current;
  // Uniform charcoal panels and flat-fill variations are not linework.
  if(localMaximum-lightness[i]<22)continue;
  let best=Infinity,bestId=current,bestInk=0;
  for(let id=0;id<7;id++){
   if(!(candidateBits&(1<<id)))continue;
   const base=FLAT_SOURCE_COLORS[id],dr=inkRGB[0]-base[0],dg=inkRGB[1]-base[1],db=inkRGB[2]-base[2];
   const amount=clamp(((r-base[0])*dr+(g-base[1])*dg+(b-base[2])*db)/(dr*dr+dg*dg+db*db));
   const residual=((base[0]+amount*dr-r)**2+(base[1]+amount*dg-g)**2+(base[2]+amount*db-b)**2)/3;
   const score=residual+amount*30;
   if(score<best){best=score;bestId=id;bestInk=amount;}
  }
  if(bestInk>.16&&best-bestInk*30<180){materials[i]=bestId;ink[i]=Math.round(clamp(bestInk)*255);}
 }
 return {materials,ink,alpha};
}

/** Painting material IDs: skin 0, hair 1, jacket 2, metal 3, inner top 4,
 * armour 5, eye whites 6, irises 7, straps/trim 8, lashes/brows 9 and small
 * silver accessories on the head 10. The flat
 * key colors only provide 0–6; the rest are separated by location below. */
export const PORTRAIT_MATERIALS=['skin','hair','jacket','metal','inner','armor','whites','eyes','straps','lashes','silver'] as const;
export const PORTRAIT_EYES=7,PORTRAIT_STRAPS=8,PORTRAIT_LASHES=9,PORTRAIT_SILVER=10;

/** Split shared flat keys into separately paintable parts: gold irises from gold
 * metal, and the dark inner top from the dark straps, belts, ribbon and trim.
 * Dark lash and brow shapes on the face keep a fixed dark tone. Specks a few
 * pixels wide (antialiasing along line art) join their surrounding paint. */
export function splitPortraitMaterials(materials:Uint8Array,width:number,height:number):Uint8Array {
 const count=width*height,result=materials.slice(),label=new Int32Array(count).fill(-1),stack:number[]=[],scale=(height/820)**2,speck=Math.max(4,Math.round(24*scale));
 for(let start=0;start<count;start++){
  const material=materials[start];if(label[start]>=0||(material!==3&&material!==4&&material!==5))continue;
  const members:number[]=[],around=new Map<number,number>();label[start]=start;stack.push(start);let su=0,sv=0;
  const visit=(j:number)=>{const other=materials[j];if(other===material){if(label[j]<0){label[j]=start;stack.push(j);}}else if(other!==255)around.set(other,(around.get(other)||0)+1);};
  while(stack.length){
   const i=stack.pop()!,x=i%width,y=(i-x)/width;members.push(i);su+=(x+.5)/width;sv+=(y+.5)/height;
   if(x>0)visit(i-1);if(x+1<width)visit(i+1);if(y>0)visit(i-width);if(y+1<height)visit(i+width);
  }
  const u=su/members.length,v=sv/members.length,face=((u-.447)/.18)**2+((v-.229)/.116)**2;
  let target=-1;
  if(members.length<speck&&around.size){let best=0;for(const [other,n] of around)if(n>best){best=n;target=other;}}
  else if(material===5){if(v<.33)target=PORTRAIT_SILVER;}
  else if(material===3){if(u>.3&&u<.56&&v>.17&&v<.27&&face<.8&&members.length<900*scale)target=PORTRAIT_EYES;}
  else if(v<.32&&face<1.15)target=PORTRAIT_LASHES;
  else if(!(u>.22&&u<.52&&v>.38&&v<.8&&members.length>=300*scale))target=PORTRAIT_STRAPS;
  if(target>=0)for(const i of members)result[i]=target;
 }
 return result;
}

/** Ramps in painting-material order. `editable` is the preview's list: skin,
 * hair, jacket, metal, backdrop (4, drawn by the preview), inner top, armour,
 * eye whites, irises and straps. Missing parts fall back to sensible neighbours. */
export function buildPortraitRamps(editable:readonly Ramp[],light:LightSettings):Ramp[] {
 const colors=DEFAULT_BASES.map((base,id)=>editable[id]||editable[0]||buildRamp(base,light));
 const inner=editable[5]||buildRamp(FIXED_PORTRAIT_COLORS[0],light);
 return [...colors,inner,editable[6]||buildRamp(FIXED_PORTRAIT_COLORS[1],light),editable[7]||buildRamp(FIXED_PORTRAIT_COLORS[2],light),editable[8]||colors[3],editable[9]||inner,buildRamp(FIXED_PORTRAIT_COLORS[0],light),buildRamp(FIXED_PORTRAIT_COLORS[1],light)];
}

/** Paint an albedo directly from its semantic color. In particular, black and
 * white need no division by a source color and a disabled key returns the exact
 * chosen base, regardless of normal, cast shadow, bounce or finish. */
export function samplePortraitSurface(materialId:number,ramps:readonly Ramp[],light:LightSettings,shading:'cel'|'smooth',shadowStyle:ShadowStyle,normal:Vector3,occlusion=0):string {
 const ramp=ramps[materialId]||ramps[0];if(!ramp)return '#808080';
 if(light.strength<=0)return normalizeHex(ramp.base)||'#808080';
 const response=shadeValue(normal,light),shadow=clamp(occlusion)*clamp(light.strength);
 const amount=response*(1-shadow*.9);
 let result=sampleRamp(ramp,amount,shading,shadowStyle);
 const bounce=clamp(light.bounce)*clamp(light.strength)*clamp((.35-amount)/.35)*.45*(1-shadow*.6);
 if(bounce>0)result=mixLinear(result,ramp.reflected,bounce);
 return result;
}

/** Heights use image-pixel units; positive z points toward the viewer. */
export function normalFromHeight(depth:Float32Array,width:number,height:number,x:number,y:number):Vector3 {
 if(width<1||height<1||depth.length!==width*height||x<0||x>=width||y<0||y>=height)return {x:0,y:0,z:1};
 const left=Math.max(0,x-1),right=Math.min(width-1,x+1),top=Math.max(0,y-1),bottom=Math.min(height-1,y+1);
 const gx=(depth[y*width+right]-depth[y*width+left])/Math.max(1,right-left),gy=(depth[bottom*width+x]-depth[top*width+x])/Math.max(1,bottom-top);
 if(!Number.isFinite(gx)||!Number.isFinite(gy))return {x:0,y:0,z:1};
 const length=Math.hypot(gx,gy,1);return {x:-gx/length,y:-gy/length,z:1/length};
}

let previousWidth=-1,previousHeight=-1,previousDirection=NaN,previousElevation=NaN;
let previousRay:Array<{dx:number;dy:number;dz:number}>=[];
function shadowRay(width:number,height:number,light:LightSettings):typeof previousRay {
 if(width===previousWidth&&height===previousHeight&&light.direction===previousDirection&&light.elevation===previousElevation)return previousRay;
 const source=getLightVector(light),projection=Math.hypot(source.x,source.y),distance=Math.max(4,Math.min(96,height*.06));
 const steps=Math.max(8,Math.min(72,Math.ceil(distance/1.4)));
 previousRay=projection<1e-6?[]:Array.from({length:steps},(_,i)=>{
  const length=(i+1)*distance/steps;return {dx:source.x/projection*length,dy:source.y/projection*length,dz:source.z/projection*length};
 });previousWidth=width;previousHeight=height;previousDirection=light.direction;previousElevation=light.elevation;return previousRay;
}

/** Geometry surface IDs are independent of paint/material IDs: face 0, hair 1,
 * body 2, neck 3, front hair 4 and back hair 5. Hair slopes shade locally but
 * never receive terrain casts. Only the fringe lying over the face oval may
 * shade the face; side and back hair sit behind the face edge. */
export function receivesPortraitShadow(receiver:number):boolean {return receiver===0||receiver===2||receiver===3;}
export function canCastPortraitShadow(receiver:number,caster:number):boolean {
 if(receiver===0)return caster===4;
 if(receiver===2)return caster===1||caster===4;
 if(receiver===3)return caster===0||caster===1||caster===4;
 return false;
}

/** Trace toward the source, so a raised object on the right casts to its left.
 * A small bounded ray set keeps the portrait practical on tablet CPUs. An
 * optional geometry surface map limits casts to meaningful foreground overlaps. */
export function portraitOcclusion(depth:Float32Array,coverage:Uint8Array,width:number,height:number,x:number,y:number,light:LightSettings,surface?:Uint8Array,casters:Uint8Array|undefined=surface):number {
 if(light.strength<=0||x<0||x>=width||y<0||y>=height||depth.length!==width*height||coverage.length!==width*height||(surface&&surface.length!==width*height))return 0;
 const index=y*width+x;if(coverage[index]<96)return 0;
 const receiver=surface?.[index];if(surface&&receiver!==0&&receiver!==2&&receiver!==3)return 0;
 const origin=depth[index];let result=0;
 for(const step of shadowRay(width,height,light)){
  const xx=Math.round(x+step.dx),yy=Math.round(y+step.dy);if(xx<0||xx>=width||yy<0||yy>=height)break;
  const sample=yy*width+xx;if(sample===index||coverage[sample]<96)continue;
  if(surface&&!canCastPortraitShadow(receiver!,casters![sample]))continue;
  result=Math.max(result,clamp((depth[sample]-origin-step.dz-.35)/1.5));if(result===1)return 1;
 }
 return result;
}
