const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v));
const ellipse=(x:number,y:number,cx:number,cy:number,rx:number,ry:number)=>((x-cx)/rx)**2+((y-cy)/ry)**2;
export interface PortraitGeometry {depth:Float32Array;castDepth:Float32Array;castSurfaces:Uint8Array;normals:Float32Array;surfaces:Uint8Array;formBlend:Uint8Array}
/** Geometry surfaces: face 0, hair 1, body 2, neck 3, front hair 4 (the
 * fringe and locks lying over the face oval, the only hair that can shade the
 * face) and back hair 5. Pigment IDs never decide a physical seam. */
export const FACE_OVAL={cx:.447,cy:.229,rx:.18,ry:.116} as const;
export function portraitSurface(material:number,u:number,v:number):number {
 const face=ellipse(u,v,FACE_OVAL.cx,FACE_OVAL.cy,FACE_OVAL.rx,FACE_OVAL.ry);
 if(material===1)return v<.36&&face<1.08&&u<.575?4:u>.73&&v>.39?5:1;
 if(material===0)return v<.333&&face<1.4?0:3;
 // The visible collar starts at v=.328. Its paint, stitching, clasps and
 // neutral inset panels all belong to the garment, never the head ellipse.
 if(v>=.328)return 2;
 if(face<1.4)return 0;
 if(v<.30&&ellipse(u,v,.48,.18,.32,.23)<1.3)return 1;
 return 2;
}

/** The face is an anime head: a broad, gently domed front plane that turns
 * clearly into the side plane toward the ear, with a small nose relief. */
export function sampleFaceHeight(u:number,v:number,aspect:number):number {
 const xx=(u-.425)/.20,yy=(v-.232)/.125,r2=xx*xx+yy*yy*.85,q=Math.sqrt(Math.max(.03,1-.9*r2));
 const px=(u-.388)/.026,py=(v-.258)/.036;
 return .104+.064*q+.02*(u-.447)*aspect+.0028*Math.exp(-px*px-py*py);
}

// Broad anatomical volumes follow the three-quarter pose, including the
// dark inner garment and gray shoulder armor. They do not depend on paint IDs.
// Each tuple is center u/v, radii u/v, depth, rotation in radians.
const bodyVolumes:ReadonlyArray<readonly [number,number,number,number,number,number]>=[
 [.425,.675,.310,.300,.017,-.10],
 [.350,.590,.178,.142,.042,-.24],
 [.505,.608,.155,.155,.028,-.15],
 [.438,.469,.190,.055,.008,-.18],
 [.215,.491,.110,.087,.019,-.22],
 [.750,.488,.145,.104,.034,.30],
 [.812,.640,.109,.190,.028,-.20],
 [.088,.735,.082,.205,.020,.13],
 [.837,.788,.135,.078,.016,.15],
 [.763,.914,.114,.160,.023,.24],
 [.374,.834,.225,.082,-.008,-.12]
];
// The collar/lapel/armor shapes are broad cloth volumes, not raised polygon
// platforms. A feathered polygon height creates a steep wall along every mask
// edge, including edges with no seam in the drawing. Those artificial walls
// used to turn into bright rectangular rims when the key came from below.
type BodyPanel={center:readonly [number,number];radii:readonly [number,number];angle:number;rise:number;tilt:readonly [number,number];blend:number};
const bodyPanels:ReadonlyArray<BodyPanel>=[
 {center:[.380,.403],radii:[.118,.060],angle:-.24,rise:.012,tilt:[.018,-.025],blend:.43},
 {center:[.622,.374],radii:[.087,.062],angle:-.10,rise:.017,tilt:[-.032,-.030],blend:.39},
 {center:[.600,.514],radii:[.098,.057],angle:-.12,rise:.007,tilt:[-.022,.012],blend:.48},
 {center:[.746,.470],radii:[.132,.042],angle:.30,rise:.006,tilt:[.012,-.010],blend:.38}
];
const preparedBodyVolumes=bodyVolumes.map(([cx,cy,rx,ry,rise,angle])=>({cx,cy,ix:1/(rx*rx),iy:1/(ry*ry),rise,c:Math.cos(angle),s:Math.sin(angle)}));
const preparedBodyPanels=bodyPanels.map(panel=>({...panel,ix:1/(panel.radii[0]**2),iy:1/(panel.radii[1]**2),c:Math.cos(panel.angle),s:Math.sin(panel.angle)}));
/** A continuous normalized body-height field and its exact u/v derivatives.
 * Geometry remains the same through jacket/undershirt/armor color boundaries. */
export function samplePortraitBody(u:number,v:number):{height:number;du:number;dv:number;formBlend:number}{
 const x=(u-.445)/.49,raw=1-.48*x*x,q=Math.sqrt(Math.max(.30,raw));
 let height=.059+.021*q-.008*(v-.60),du=raw>.30?-.021*.48*x/(.49*q):0,dv=-.008;
 for(const {cx,cy,ix,iy,rise,c,s} of preparedBodyVolumes){
  const px=u-cx,py=v-cy,lx=c*px+s*py,ly=-s*px+c*py,value=rise*Math.exp(-(lx*lx*ix+ly*ly*iy));
  height+=value;du+=value*(-2*lx*c*ix+2*ly*s*iy);dv+=value*(-2*lx*s*ix-2*ly*c*iy);
 }
 // Broad fabric/anatomy stays continuous in Cel mode too. Mixing a hard
 // palette step into an otherwise smooth chest or sleeve still creates a
 // narrow stripe as its normal crosses a band threshold. Only the authored
 // collar/lapel panels below retain a firmer local treatment; ink and actual
 // cast boundaries stay distinct in the renderer.
 let formBlend=1;
 for(const panel of preparedBodyPanels){
  const px=u-panel.center[0],py=v-panel.center[1],lx=panel.c*px+panel.s*py,ly=-panel.s*px+panel.c*py;
  const mask=Math.exp(-1.4*(lx*lx*panel.ix+ly*ly*panel.iy)),mu=mask*(-2.8*lx*panel.c*panel.ix+2.8*ly*panel.s*panel.iy),mv=mask*(-2.8*lx*panel.s*panel.ix-2.8*ly*panel.c*panel.iy);
  const plane=panel.rise+panel.tilt[0]*px+panel.tilt[1]*py;
  height+=mask*plane;du+=mu*plane+mask*panel.tilt[0];dv+=mv*plane+mask*panel.tilt[1];
  formBlend=formBlend*(1-mask)+panel.blend*mask;
 }
 return {height,du,dv,formBlend};
}

function normal(out:Float32Array,index:number,gx:number,gy:number):void {
 const length=Math.hypot(gx,gy,1),p=index*3;out[p]=-gx/length;out[p+1]=-gy/length;out[p+2]=1/length;
}
const smoothstep=(a:number,b:number,v:number):number=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
// The three hair IDs are cast-layer labels, not geometric seams. In
// particular, v=.39 and u=.73 must not put a step into a continuous lock.
function sameGeometrySurface(a:number,b:number):boolean {
 return a===b||(a===1||a===4||a===5)&&(b===1||b===4||b===5);
}
const INK_SEAM=64;
/** Fill `out` with in-bounds 4- (or 8-) neighbours of pixel i; returns count. */
const neighbours=(i:number,width:number,count:number,out:Int32Array,diagonal=false):number=>{
 const x=i%width;let n=0;
 if(x>0)out[n++]=i-1;if(x+1<width)out[n++]=i+1;if(i>=width)out[n++]=i-width;if(i+width<count)out[n++]=i+width;
 if(diagonal){if(i>=width){if(x>0)out[n++]=i-width-1;if(x+1<width)out[n++]=i-width+1;}if(i+width<count){if(x>0)out[n++]=i+width-1;if(x+1<width)out[n++]=i+width+1;}}
 return n;
};

/** Split skin along the drawn jaw line: the connected skin area holding the
 * face is the face, everything else (neck, collarbone) is neck. Ear and other
 * small enclosed skin areas inside the head oval stay with the face. */
function refineSkin(materials:Uint8Array,alpha:Uint8Array,ink:Uint8Array,surfaces:Uint8Array,width:number,height:number):void {
 const count=width*height,label=new Int32Array(count).fill(-1),stack:number[]=[],nb=new Int32Array(8);
 const skin=(i:number)=>alpha[i]>0&&materials[i]===0&&(surfaces[i]===0||surfaces[i]===3);
 const faceComponents=new Set<number>();let next=0;
 for(let start=0;start<count;start++){
  if(label[start]>=0||!skin(start)||ink[start]>=INK_SEAM)continue;
  const id=next++,members:number[]=[];label[start]=id;stack.push(start);let su=0,sv=0;
  while(stack.length){
   const i=stack.pop()!,x=i%width,y=(i-x)/width;members.push(i);su+=(x+.5)/width;sv+=(y+.5)/height;
   const n=neighbours(i,width,count,nb);for(let k=0;k<n;k++){const j=nb[k];if(label[j]<0&&skin(j)&&ink[j]<INK_SEAM){label[j]=id;stack.push(j);}}
  }
  const cu=su/members.length,cv=sv/members.length;
  if(cv<.305&&ellipse(cu,cv,FACE_OVAL.cx,FACE_OVAL.cy,FACE_OVAL.rx,FACE_OVAL.ry)<1.25)faceComponents.add(id);
 }
 // Lines on skin join the neighbouring area (a few dilation steps).
 for(let pass=0;pass<6;pass++)for(let i=0;i<count;i++){
  if(label[i]>=0||!skin(i))continue;
  const n=neighbours(i,width,count,nb);for(let k=0;k<n;k++){const j=nb[k];if(label[j]>=0){label[i]=label[j];break;}}
 }
 for(let i=0;i<count;i++)if(skin(i)&&label[i]>=0)surfaces[i]=faceComponents.has(label[i])?0:3;
}
/** Fill the narrow skin gaps between fringe locks so the fringe casts one
 * clean mass, like a painted hair shadow, instead of a comb of strands.
 * Morphological closing with a round (chamfer distance) structuring element. */
function chamfer(seed:Uint8Array,width:number,height:number):Float32Array {
 const count=width*height,d=new Float32Array(count),D=Math.SQRT2;
 for(let i=0;i<count;i++)d[i]=seed[i]?0:1e6;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*width+x;if(!d[i])continue;let b=d[i];
  if(x>0)b=Math.min(b,d[i-1]+1);if(y>0){b=Math.min(b,d[i-width]+1);if(x>0)b=Math.min(b,d[i-width-1]+D);if(x+1<width)b=Math.min(b,d[i-width+1]+D);}d[i]=b;}
 for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){const i=y*width+x;if(!d[i])continue;let b=d[i];
  if(x+1<width)b=Math.min(b,d[i+1]+1);if(y+1<height){b=Math.min(b,d[i+width]+1);if(x+1<width)b=Math.min(b,d[i+width+1]+D);if(x>0)b=Math.min(b,d[i+width-1]+D);}d[i]=b;}
 return d;
}
function closeFringe(surfaces:Uint8Array,width:number,height:number,radius:number):Uint8Array {
 const count=width*height,fringe=new Uint8Array(count),result=surfaces.slice();
 for(let i=0;i<count;i++)fringe[i]=surfaces[i]===4?1:0;
 const grow=chamfer(fringe,width,height),outside=new Uint8Array(count);
 for(let i=0;i<count;i++)outside[i]=grow[i]>radius?1:0;
 const shrink=chamfer(outside,width,height);
 for(let i=0;i<count;i++)if(shrink[i]>radius&&surfaces[i]===0)result[i]=4;
 return result;
}
const geometryGroup=(surface:number):number=>surface===4||surface===5?1:surface;
/** One coherent height field supplies form normals. Relief is inflated from
 * the drawing itself: every ink-enclosed hair strand, garment panel and armour
 * plate becomes a rounded cushion whose crest follows its own outline, so the
 * shading reads along the drawn locks and seams instead of invented curves.
 * Pigment boundaries without a drawn line never change the shape. A separate
 * smooth cast-height layer (no strand relief) gives clean shadow outlines. */
export function buildPortraitGeometry(materials:Uint8Array,alpha:Uint8Array,width:number,height:number,ink?:Uint8Array):PortraitGeometry {
 const count=width*height,depth=new Float32Array(count),castDepth=new Float32Array(count),normals=new Float32Array(count*3),surfaces=new Uint8Array(count),formBlend=new Uint8Array(count),aspect=width/height,scale=height/820;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const index=y*width+x;if(alpha[index]===0){surfaces[index]=255;continue;}
  surfaces[index]=portraitSurface(materials[index],(x+.5)/width,(y+.5)/height);
 }
 if(ink)refineSkin(materials,alpha,ink,surfaces,width,height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const index=y*width+x;if(alpha[index]===0)continue;
  const u=(x+.5)/width,v=(y+.5)/height,surface=surfaces[index];
  let z=0,cast=0;
  if(surface===0){z=sampleFaceHeight(u,v,aspect);cast=z;}
  else if(surface===3){
   const xx=clamp((u-.516)/.08,-.94,.94),q=Math.sqrt(1-xx*xx*.6);z=.104+.02*q+.025*(v-.34);cast=z;formBlend[index]=170;
  }else if(surface===1||surface===4||surface===5){
   // Skull: a real dome, so the side away from the key falls into one
   // shadow mass whose edge is then broken up by the drawn locks.
   const xx=(u-.45)/.36,yy=(v-.19)/.26,q=Math.sqrt(Math.max(.06,1-.75*(xx*xx+yy*yy)));
   const long=smoothstep(.30,.46,v),lx=clamp((u-.47)/.42,-1.1,1.1),lq=Math.sqrt(Math.max(.08,1-.85*lx*lx));
   z=(.09+.10*q)*(1-long)+(.09+.08*lq)*long;
   // Hair lies on whatever is beneath it. The fringe floats just above the
   // face; locks over the shoulders rest on the jacket.
   cast=surface===4?sampleFaceHeight(u,v,aspect)+12*scale/height:samplePortraitBody(u,v).height+9*scale/height;
  }else{
   const body=samplePortraitBody(u,v);z=body.height;cast=z;formBlend[index]=Math.round(body.formBlend*255);
  }
  depth[index]=z*height;castDepth[index]=cast*height;
 }
 // Distance from each pixel to the nearest drawn line, silhouette or change
 // of physical surface (two-pass 8-neighbour chamfer transform).
 const distance=new Float32Array(count),group=new Uint8Array(count).fill(255);
 for(let i=0;i<count;i++)if(alpha[i]>0)group[i]=geometryGroup(surfaces[i]);
 // Only real contour lines are seams: short flecks and texture strokes drawn
 // inside a lock would otherwise dent it into a broken row of dark dashes.
 const lines=new Uint8Array(count);
 if(ink){
  const seen=new Uint8Array(count),stack:number[]=[],nb=new Int32Array(8),minimum=Math.round(36*scale*scale);
  for(let start=0;start<count;start++){
   if(seen[start]||ink[start]<INK_SEAM||!alpha[start])continue;
   const members:number[]=[];seen[start]=1;stack.push(start);
   while(stack.length){const i=stack.pop()!,x=i%width;members.push(i);
    const n=neighbours(i,width,count,nb,true);for(let k=0;k<n;k++){const j=nb[k];if(!seen[j]&&ink[j]>=INK_SEAM&&alpha[j]){seen[j]=1;stack.push(j);}}}
   if(members.length>=minimum)for(const i of members)lines[i]=1;
  }
 }
 const seam=(i:number)=>alpha[i]===0||lines[i]===1;
 for(let i=0;i<count;i++)distance[i]=seam(i)?0:1e6;
 const D=Math.SQRT2;
 const step=(i:number,j:number,cost:number,best:number,g:number)=>{const value=group[j]===g?distance[j]+cost:cost-.5;return value<best?value:best;};
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*width+x;if(distance[i]===0)continue;let best=distance[i];const g=group[i];
  if(x>0)best=step(i,i-1,1,best,g);else best=Math.min(best,.5);
  if(y>0){best=step(i,i-width,1,best,g);if(x>0)best=step(i,i-width-1,D,best,g);if(x+1<width)best=step(i,i-width+1,D,best,g);}else best=Math.min(best,.5);
  distance[i]=best;
 }
 for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){
  const i=y*width+x;if(distance[i]===0)continue;let best=distance[i];const g=group[i];
  if(x+1<width)best=step(i,i+1,1,best,g);else best=Math.min(best,.5);
  if(y+1<height){best=step(i,i+width,1,best,g);if(x+1<width)best=step(i,i+width+1,D,best,g);if(x>0)best=step(i,i+width-1,D,best,g);}else best=Math.min(best,.5);
  distance[i]=best;
 }
 // Tiny enclosed areas (gaps between crossing locks, buckle holes) stay
 // nearly flat; a full cushion there reads as a dark speck.
 const area=new Float32Array(count),componentLabel=new Int32Array(count).fill(-1),stack:number[]=[],nb4=new Int32Array(8);
 for(let start=0;start<count;start++){
  if(componentLabel[start]>=0||distance[start]===0||group[start]===255)continue;
  const members:number[]=[],g=group[start];componentLabel[start]=start;stack.push(start);
  while(stack.length){const i=stack.pop()!,x=i%width;members.push(i);
   const n=neighbours(i,width,count,nb4);for(let k=0;k<n;k++){const j=nb4[k];if(componentLabel[j]<0&&distance[j]>0&&group[j]===g){componentLabel[j]=start;stack.push(j);}}}
  for(const i of members)area[i]=members.length;
 }
 // Rounded cushion profile: finite slope at the line, flat crest past cap.
 const relief=new Float32Array(count),fullArea=500*scale*scale;
 for(let i=0;i<count;i++){
  const g=group[i];if(g===255||g===0)continue;
  const cap=(g===1?12:g===2?30:10)*scale,lift=(g===1?.42:g===2?.12:.18)*smoothstep(.1,1,area[i]/fullArea),t=Math.min(distance[i],cap)/cap;
  // Hair locks are round tubes (finite slope at the line); fabric and plates
  // ease in from the seam so a grazing key cannot carve a bright rim.
  relief[i]=lift*cap*(g===1?1-(1-t)*(1-t):t*t*(3-2*t));
 }
 // Soften the medial crease of each cushion without crossing surfaces.
 const scratch=new Float32Array(count);
 const reach=Math.max(1,Math.round(2*scale));
 for(let pass=0;pass<6;pass++){
  const horizontal=pass%2===0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=y*width+x,g=group[i];if(g===255){scratch[i]=0;continue;}
   let sum=relief[i]*2,weight=2;
   for(let step=-reach;step<=reach;step++){if(!step)continue;
    const nx=horizontal?x+step:x,ny=horizontal?y:y+step;if(nx<0||nx>=width||ny<0||ny>=height)continue;
    const j=ny*width+nx;if(group[j]!==g)continue;sum+=relief[j];weight++;
   }
   scratch[i]=sum/weight;
  }
  relief.set(scratch);
 }
 for(let i=0;i<count;i++)depth[i]+=relief[i];
 // Close one-line gaps in the cast layer so ink inside the fringe cannot
 // punch dotted holes into its shadow.
 const filterHeight=(field:Float32Array,horizontal:boolean)=>{
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const index=y*width+x;if(!alpha[index]){scratch[index]=field[index];continue;}
   let sum=field[index]*2,weight=2;
   for(const direction of [-1,1]){
    const nx=horizontal?x+direction:x,ny=horizontal?y:y+direction;
    if(nx<0||nx>=width||ny<0||ny>=height)continue;
    const other=ny*width+nx;if(!alpha[other]||!sameGeometrySurface(surfaces[index],surfaces[other]))continue;
    sum+=field[other];weight++;
   }
   scratch[index]=sum/weight;
  }
  field.set(scratch);
 };
 filterHeight(depth,true);filterHeight(depth,false);filterHeight(depth,true);filterHeight(depth,false);
 const castSurfaces=closeFringe(surfaces,width,height,6*scale);
 for(let i=0;i<count;i++)if(castSurfaces[i]===4&&surfaces[i]===0){const x=i%width,y=(i-x)/width;castDepth[i]=(sampleFaceHeight((x+.5)/width,(y+.5)/height,aspect)*height+12*scale);}
 filterHeight(castDepth,true);filterHeight(castDepth,false);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const index=y*width+x;if(!alpha[index])continue;
  const surface=surfaces[index],left=index-1,right=index+1,up=index-width,down=index+width;
  const hasLeft=x>0&&alpha[left]>0&&sameGeometrySurface(surface,surfaces[left]),hasRight=x+1<width&&alpha[right]>0&&sameGeometrySurface(surface,surfaces[right]);
  const hasUp=y>0&&alpha[up]>0&&sameGeometrySurface(surface,surfaces[up]),hasDown=y+1<height&&alpha[down]>0&&sameGeometrySurface(surface,surfaces[down]);
  const dx=hasLeft&&hasRight?(depth[right]-depth[left])*.5:hasRight?depth[right]-depth[index]:hasLeft?depth[index]-depth[left]:0;
  const dy=hasUp&&hasDown?(depth[down]-depth[up])*.5:hasDown?depth[down]-depth[index]:hasUp?depth[index]-depth[up]:0;
  normal(normals,index,dx,dy);
 }
 return {depth,castDepth,castSurfaces,normals,surfaces,formBlend};
}
