import './style.css';
import './styles-ui.css';
import './layout.css';
import type {Study,Swatch,Harmony,LightSettings,Ramp} from './types';
import {normalizeHex,hexToRgb,rgbToHex,rgbToHsv,hsvToRgb,buildRamp,generateHarmony,readableInk,contrastRatio,type HSV} from './color';
import {defaultLight,lightingPresets,loadStudy,saveStudy,loadLibrary,saveLibrary,makeSavedPalette,serializeStudy,MAX_COLORS} from './library';
import {extractImageColors} from './extract';
import {exportPalettePNG,readPaletteFile} from './io';
import {renderPreview} from './preview';
import {preloadPortrait,portraitStatus,inspectPortrait,portraitRenderStats,inspectPortraitLighting} from './portrait';
import {paletteStyles,shadowStyles,applyPaletteStyle,applyShadowStyle} from './styles';
import {getLightVector,lightSpherePoint,lightFromPointer} from './lighting';
import {CharacterView,EYE_WHITE} from './character3d';

const icons:Record<string,string>={sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',palette:'<path d="M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h3a5 5 0 0 0 5-5c0-3-4-5-9-5Z"/><circle cx="7" cy="10" r="1"/><circle cx="10" cy="6" r="1"/><circle cx="16" cy="7" r="1"/>',save:'<path d="M5 3h14v18l-7-4-7 4V3Z"/>',export:'<path d="M12 15V3m-4 4 4-4 4 4M4 14v7h16v-7"/>',import:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 5 5 3-3 4 4"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',unlock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7-2"/>',plus:'<path d="M12 4v16M4 12h16"/>',close:'<path d="m5 5 14 14M5 19 19 5"/>',undo:'<path d="M3 10h11a6 6 0 1 1 0 12M3 10l6-6M3 10l6 6"/>',redo:'<path d="M21 10H10a6 6 0 1 0 0 12m11-12-6-6m6 6-6 6"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',reset:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9 8a3 3 0 0 1 6 0c0 3-3 2-3 6m0 3v1"/>',check:'<path d="m5 12 4 4L19 6"/>',chevron:'<path d="m7 10 5 5 5-5"/>',moon:'<path d="M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z"/>',cloud:'<path d="M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5.5 5.5 0 0 1 0 11H6Z"/>',trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'};
const extraIcons:Record<string,string>={user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',sphere:'<circle cx="12" cy="12" r="8"/><path d="M4 12c3 3 13 3 16 0"/>',frame:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m4 17 5-5 4 4 2-2 5 5"/>',swatch:'<rect x="4" y="4" width="16" height="16" rx="3"/>'};
Object.assign(icons,extraIcons);
const icon=(name:string,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]||icons.palette}</svg>`;
const esc=(value:string)=>value.replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
const q=<T extends HTMLElement=HTMLElement>(selector:string)=>document.querySelector<T>(selector)!;
type NumericLight=Exclude<keyof LightSettings,'ambient'|'keyColor'>;
const range=(key:NumericLight,label:string,min:number,max:number,step:number,hint='')=>`<label class="range-label" for="light-${key}"><span>${label}</span><output data-light-output="${key}"></output></label><input id="light-${key}" data-light="${key}" type="range" min="${min}" max="${max}" step="${step}"/>${hint?`<div class="range-ends">${hint.split('|').map(h=>`<span>${h}</span>`).join('')}</div>`:''}`;
const roles:Array<keyof Ramp>=['highlight','halftone','base','shadow','reflected'];
const roleLabels={highlight:'Highlight',halftone:'Halftone',base:'Base',shadow:'Shadow',reflected:'Reflected light'};
const roleHints={highlight:'Where the key light hits squarely',halftone:'The lit side, turning away',base:'Your colour, exactly',shadow:'Lit only by the environment',reflected:'Environment bounce inside the shadow'};
/** Quick picks for the two colours that define a lighting environment. */
const environmentChips=[['#7FA3D4','Blue sky'],['#94A2B1','Overcast'],['#3F332F','Dim room'],['#1B2142','Night'],['#1E1646','Neon city'],['#3D5A3C','Forest'],['#5F5A9C','Dusk'],['#141218','Black']];
const keyChips=[['#FFF1DC','Sun'],['#FFFFFF','White'],['#FFAE5E','Golden'],['#FFC07A','Lamp'],['#A9C2FF','Moon'],['#FF5FC8','Neon pink'],['#62E6FF','Neon cyan'],['#F2FFD6','Leaf light']];

let s:Study=loadStudy(),library=loadLibrary();
let lightInteracting=false,previewDraws=0,previewLastMs=0,previewQuality:'interactive'|'final'='final',lastDrawSignature='',pendingFinalDraw=false;
let lastLitStrength=s.light.strength>0?s.light.strength:defaultLight.strength;
let history:Study[]=[],future:Study[]=[],editing=false,saveTimer:ReturnType<typeof setTimeout>,toastTimer:ReturnType<typeof setTimeout>,drawQueued=false,storageNotice=false;
let tab:'colors'|'light'='colors';
const hsvCache=new Map<string,{hex:string;hsv:HSV}>();
const selected=()=>s.colors.find(c=>c.id===s.selected)||s.colors[0];
const cleanName=(value:string,fallback:string)=>value.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,40)||fallback;
const currentHSV=()=>{const c=selected(),cached=hsvCache.get(c.id);return cached?.hex===c.hex?{...cached.hsv}:rgbToHsv(hexToRgb(c.hex));};
const clone=()=>structuredClone(s);
function checkpoint(){const last=history.at(-1);if(!last||JSON.stringify(last)!==JSON.stringify(s))history.push(clone());history=history.slice(-40);future=[];}
function act(fn:()=>void){checkpoint();editing=false;fn();render();}
function beginEdit(){if(!editing){checkpoint();editing=true;}}
function toast(message:string){q('#toast').textContent=message;q('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>q('#toast').classList.remove('visible'),3200);}
function persist(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>{try{saveStudy(s);q('#save-status').textContent='Study saved on this device';}catch{q('#save-status').textContent='Session only · storage unavailable';if(!storageNotice){storageNotice=true;toast('Browser storage is unavailable. Export JSON to keep your palette.');}}},350);}
const narrow=()=>matchMedia('(max-width:1050px)').matches;
function setTab(next:'colors'|'light'){tab=next;document.body.dataset.activeTab=next;document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>{const on=b.dataset.tab===next;b.classList.toggle('selected',on);b.setAttribute('aria-selected',String(on));});}
/** On narrow screens the studio panel is a drawer; `null` closes it. */
function setPanel(panel:'colors'|'light'|null){if(panel)setTab(panel);document.body.classList.toggle('panel-open',!!panel);q('#colors-open').setAttribute('aria-expanded',String(panel==='colors'));q('#lighting-open').setAttribute('aria-expanded',String(panel==='light'));}
function selectColor(id:string,open=false){if(!s.colors.some(c=>c.id===id))return;s.selected=id;setTab('colors');render();if(open&&narrow())setPanel('colors');}
function setColor(hex:string,hsv?:HSV){const color=selected();color.hex=hex;if(hsv)hsvCache.set(color.id,{hex,hsv:{...hsv}});else hsvCache.delete(color.id);render();}
function syncInput(selector:string,value:string){const el=q<HTMLInputElement>(selector);if(document.activeElement!==el)el.value=value;}
const chip=(hex:string,name:string,key:string)=>`<button class="mini-chip" data-${key}="${hex}" title="${esc(name)} ${hex}" aria-label="${esc(name)} ${hex}"><i style="background:${hex}"></i></button>`;

q('#app').innerHTML=`
<header class="app-header"><a class="brand" href="./" aria-label="ArtLab home"><span class="brand-symbol"><i></i><i></i><i></i></span><span>Art<span class="brand-light">Lab</span><small>A STUDY IN COLOR & LIGHT</small></span><b>3.0</b></a><span class="workspace-title">Your palette. A different light.</span><div class="header-actions"><label class="theme-picker">${icon('sun')}<select id="theme" aria-label="Interface theme"><option value="system">Device theme</option><option value="dark">Dark</option><option value="light">Light</option></select></label><button id="import-open" class="text-button" title="Import JSON, palette PNG, or an image">${icon('import')}<span>Import</span></button><button id="library-open" class="text-button">${icon('save')}<span>Library</span><b id="library-count">0</b></button><details class="export-menu"><summary class="primary">${icon('export')}<span>Export</span>${icon('chevron',14)}</summary><div class="export-popover"><button data-export="json">Palette JSON<small>Editable study backup</small></button><button data-export="png">Palette PNG<small>Color table with editable data</small></button><button data-export="preview">Illustration PNG<small>The preview at 1800 × 1800</small></button></div></details></div></header>
<nav class="mobile-tools" aria-label="Studio panels"><button id="colors-open" aria-controls="studio-panel" aria-expanded="false">${icon('palette')}Colours</button><span>COLOR & LIGHT STUDIO</span><button id="lighting-open" aria-controls="studio-panel" aria-expanded="false">${icon('sun')}Light</button></nav>
<div class="workspace"><button id="scrim" aria-label="Close studio panel"></button>
<main class="main">
<div class="study-toolbar"><div class="study-name"><span class="eyebrow">PALETTE STUDY</span><input id="study-name" aria-label="Study name" maxlength="40"/></div><div class="history-tools"><button id="undo" class="icon-button" title="Undo" aria-label="Undo">${icon('undo',16)}</button><button id="redo" class="icon-button" title="Redo" aria-label="Redo">${icon('redo',16)}</button><button id="save-open" class="subtle-button">${icon('save',16)}Save</button></div></div>
<section class="preview-section">
<div class="preview-toolbar"><div class="segmented subject-tabs" aria-label="Preview subject"><button data-preview="character" title="3D anime character · correct light and cast shadows from any angle">${icon('user',15)}3D character</button><button data-preview="portrait" title="The original flat illustration with approximate 2.5D lighting">${icon('frame',15)}2D painting</button><button data-preview="spheres" title="Every material as a sphere">${icon('sphere',15)}Materials</button></div><div class="segmented shading-tabs" aria-label="Shading style"><button data-shading="cel" title="赛璐璐 · crisp light and shadow shapes">Cel</button><button data-shading="smooth" title="半厚涂 · soft painted transitions">Painted</button></div><label class="values-toggle" title="Remove hue to study values"><input id="values" type="checkbox"/><span>Values</span></label><button id="base-colors" class="subtle-button base-colors-button" aria-pressed="false" title="Switch the key light off to check flat base colors. Press again to restore it.">Base colors</button></div>
<div class="art-stage"><div class="art-caption"><span class="eyebrow">LIGHTING</span><span id="preset-label">CLEAR DAYLIGHT</span></div><canvas id="preview" aria-label="2D illustration and directional lighting preview"></canvas><canvas id="preview3d" aria-label="3D anime character lit by your palette and light"></canvas><div id="stage-status" class="stage-status" role="status" hidden></div><svg class="light-guide" aria-hidden="true"><circle id="light-orbit"/><line id="light-ray"/></svg><button id="key-light" class="key-light" aria-label="Key light" title="Drag the sun. It stays under your finger or Pencil: toward the centre lights from the front, the circle is a side light.">${icon('sun',20)}<span>KEY</span></button><div class="art-bottom"><span id="light-description"></span><span id="turn-control" class="turn-control"><label for="turn">Turn</label><input id="turn" type="range" min="-90" max="90" step="1"/></span><button id="help-open" class="icon-button" aria-label="Help and color workflow">${icon('help',16)}</button></div></div>
<p class="stage-hint" id="stage-hint">Drag the sun to move the light · drag the character to turn it · tap a colour below to edit it</p>
</section>
<section class="materials-strip" aria-label="Character colours"><div class="section-heading compact"><div><span class="eyebrow">CHARACTER COLOURS</span><h2>Tap a part to change its base colour</h2></div></div><div class="quick-palette" id="quick-palette"></div></section>
<section class="ramp-section"><div class="section-heading"><div><span class="eyebrow">SUGGESTED COLOURS IN THIS LIGHT</span><h2><span id="selected-name">Skin</span><span class="soft"> / lighting ramp</span></h2></div><div class="contrast-note"><span id="contrast-value">2.0:1</span><small>base / shadow contrast</small></div></div><div id="ramp-cards" class="ramp-cards"></div><p class="ramp-hint">Tap a swatch to copy its HEX. Base is your colour; the others are what it becomes in this light and environment.</p></section>
<details class="palette-overview"><summary><span class="eyebrow">ALL MATERIALS</span><span id="material-count">7 COLORS × 5 ROLES</span>${icon('chevron',14)}</summary><div id="palette-matrix"></div></details>
<footer class="main-footer"><span id="save-status">Saved on this device</span><button id="offline-open">Offline ready after first visit</button><a href="https://zzxc-w.github.io/FoldLight/" target="_blank" rel="noopener">A companion to <strong>FoldLight ↗</strong></a></footer>
</main>
<aside id="studio-panel" class="side-panel studio-panel" aria-label="Studio controls">
<div class="panel-tabs" role="tablist"><button role="tab" data-tab="colors" aria-controls="colors-tab">${icon('palette',16)}Colours</button><button role="tab" data-tab="light" aria-controls="light-tab">${icon('sun',16)}Light</button><button class="icon-button panel-close" data-close-panel aria-label="Close studio panel">${icon('close')}</button></div>
<div class="panel-scroll">
<div id="colors-tab" class="tab-page colors-page" role="tabpanel">
<div class="tab-heading"><div><span class="eyebrow">YOUR MATERIALS</span><h2>Base colours</h2></div><button id="add-color" class="icon-button" title="Add a colour" aria-label="Add a colour">${icon('plus')}</button></div>
<div id="color-list" class="color-list"></div>
<div class="editor-card"><div class="editor-heading"><i id="editor-swatch"></i><input id="color-name" aria-label="Color name" maxlength="40"/><button id="delete-color" class="icon-button" aria-label="Remove selected color" title="Remove selected colour">${icon('trash',16)}</button></div>
<div id="sv-picker" class="sv-picker" role="slider" tabindex="0" aria-label="Saturation and value" aria-valuemin="0" aria-valuemax="100"><span id="sv-handle"></span></div>
<label class="visually-hidden" for="hue">Hue</label><input id="hue" class="hue-slider" type="range" min="0" max="360" step="1"/>
<div class="hex-row"><label><span>HEX</span><input id="hex" aria-label="HEX color" maxlength="7" spellcheck="false"/></label><input id="native-color" type="color" aria-label="Native color picker"/><button id="copy-base" class="icon-button" aria-label="Copy base HEX">${icon('copy',16)}</button></div>
<details class="numeric-details"><summary>HSV / RGB values ${icon('chevron',12)}</summary><div class="number-grid hsv-grid"><label>H<input id="hsv-h" type="number" aria-label="Hue degrees" min="0" max="360"/></label><label>S<input id="hsv-s" type="number" aria-label="Saturation percent" min="0" max="100"/></label><label>V<input id="hsv-v" type="number" aria-label="Value percent" min="0" max="100"/></label></div><div class="number-grid rgb-grid"><label>R<input id="rgb-r" type="number" aria-label="Red" min="0" max="255"/></label><label>G<input id="rgb-g" type="number" aria-label="Green" min="0" max="255"/></label><label>B<input id="rgb-b" type="number" aria-label="Blue" min="0" max="255"/></label></div></details></div>
<div class="section-title"><h3>Palette looks</h3><span id="palette-style-name">8 color stories</span></div><div id="palette-style-list" class="palette-style-grid"></div><p class="muted small">Replaces unlocked base colours only; your light stays.</p>
<div class="section-title"><h3>Find a harmony</h3></div><div class="harmony-row"><select id="harmony" aria-label="Color harmony"><option value="analogous">Analogous</option><option value="complementary">Complementary</option><option value="split">Split complementary</option><option value="triadic">Triadic</option><option value="monochrome">Monochromatic</option></select><button id="generate" class="subtle-button">Generate</button></div><p class="muted small">Builds around the selected colour. Locked colours stay.</p>
<button id="extract-open" class="image-button">${icon('image',21)}<span>Colours from an image<small>A reference, a still, a little inspiration.</small></span>${icon('chevron',14)}</button>
</div>
<div id="light-tab" class="tab-page light-page" role="tabpanel">
<div class="tab-heading"><div><span class="eyebrow">LIGHT & ENVIRONMENT</span><h2>Set the scene</h2></div><button id="reset-light" class="icon-button" aria-label="Reset lighting" title="Reset lighting">${icon('reset',17)}</button></div>
<div class="section-title"><h3>Scenes</h3><span>场景预设</span></div><div id="preset-list" class="preset-grid"></div>
<div class="section-title"><h3>Environment colour</h3><span>环境色</span></div>
<div class="env-card"><label class="color-field big"><input id="ambient" type="color" aria-label="Environment colour"/><span><strong>Surroundings</strong><small>Fills every shadow and is the backdrop. Dark surroundings deepen shadows.</small></span><output id="ambient-hex"></output></label><div class="chip-row" id="env-chips">${environmentChips.map(([h,n])=>chip(h,n,'env')).join('')}</div></div>
<div class="section-title"><h3>Key light</h3><span>主光</span></div>
<div class="env-card"><label class="color-field"><input id="key-color" type="color" aria-label="Key light colour"/><span><strong>Light colour</strong><small>Tints highlights and the lit side.</small></span><output id="key-color-hex"></output></label><div class="chip-row" id="key-chips">${keyChips.map(([h,n])=>chip(h,n,'key')).join('')}</div>
${range('direction','Angle',-180,180,.1)}${range('elevation','Front / back',-80,85,.1,'Behind|Side|Front')}${range('strength','Strength',0,1,.01)}</div>
<div class="section-title"><h3>Shadow & finish</h3><span>阴影风格</span></div><div id="shadow-style-list" class="shadow-style-grid"></div>
<details class="advanced-light"><summary>Fine-tune the colours ${icon('chevron',12)}</summary>${range('shadow','Shadow depth',0,1,.01)}${range('hueShift','Shadow hue drift',-45,45,1,'Cooler|Warmer')}${range('saturation','Saturation',0,1.5,.01)}${range('bounce','Environment bounce',0,1,.01)}</details>
</div>
</div></aside>
</div>
<dialog id="library-dialog"><div class="dialog-heading"><div><span class="eyebrow">SAVED ON THIS DEVICE</span><h2>Palette library</h2></div><button data-close="library-dialog" class="icon-button" aria-label="Close library">${icon('close')}</button></div><div class="dialog-actions"><button id="library-save" class="primary">${icon('plus')}Save this study</button><button id="library-import" class="subtle-button">${icon('import')}Import palette</button></div><div id="library-list"></div></dialog>
<dialog id="save-dialog"><form id="save-form"><div class="dialog-heading"><div><span class="eyebrow">LIBRARY</span><h2>Save your palette</h2></div><button type="button" data-close="save-dialog" class="icon-button" aria-label="Close save palette">${icon('close')}</button></div><label class="field-label" for="save-name">Name</label><input id="save-name" required maxlength="40" autocomplete="off"/><button class="primary wide" type="submit">Save to library</button></form></dialog>
<dialog id="extract-dialog"><div class="dialog-heading"><div><span class="eyebrow">LOCAL IMAGE</span><h2>Colours from an image</h2></div><button data-close="extract-dialog" class="icon-button" aria-label="Close image extraction">${icon('close')}</button></div><label class="drop-zone">${icon('image',26)}<span>Choose an image<small>PNG, JPEG, WebP · stays on this device</small></span><input id="image-file" type="file" accept="image/*"/></label><img id="extracted-preview" alt="Your reference image" hidden/><div id="extracted-colors" class="extracted-colors"></div><p id="extract-status" class="muted small" role="status">Extracted colours replace unlocked materials. Locked colours stay as they are.</p><button id="use-extracted" class="primary wide" disabled>Use these colours</button></dialog>
<dialog id="help-dialog"><div class="dialog-heading"><div><span class="eyebrow">WELCOME TO ARTLAB</span><h2>Find the colour. Then find its light.</h2></div><button data-close="help-dialog" class="icon-button" aria-label="Close help">${icon('close')}</button></div><div class="help-grid"><strong>Colours</strong><p>Tap a part of the character (skin, hair, eyes, jacket…) and set its base colour. Lock colours you want to keep when trying palette looks, harmonies or image colours.</p><strong>Light</strong><p>Pick a scene, then set the environment colour (the surroundings) and the light colour. Drag the sun on the preview: it follows your finger or Pencil. Toward the centre lights the front; past the circle is a side light; start a drag on a dimmed sun to move a back light.</p><strong>Read</strong><p>The five swatches under the preview are what the selected colour becomes in this light: highlight, halftone, your base, shadow (lit only by the environment) and reflected light. The 3D character is painted with exactly these colours.</p><strong>Compare</strong><p>3D character shows correct form and cast shadows from any angle. 2D painting keeps the original flat illustration (approximate lighting). Materials shows every colour as a sphere. Values removes hue; Base colors turns the key off.</p><strong>Keep</strong><p>Save studies to the local library. Export JSON or a palette PNG as a portable backup; ArtLab palette PNGs keep the editable study.</p><strong>Offline</strong><p id="offline-status">Offline installation is available in the production build.</p></div><p class="offline-note">On iPad Safari: Share → Add to Home Screen. Open the app once online and wait for offline-ready status. Palettes are stored in this browser; export a backup to move them.</p><p class="small muted">Artist-oriented colour studies, not calibrated spectral simulations.</p></dialog>
<dialog id="copy-dialog"><div class="dialog-heading"><h2>Copy color</h2><button data-close="copy-dialog" class="icon-button" aria-label="Close copy color">${icon('close')}</button></div><input id="copy-value" readonly aria-label="Color HEX to copy"/></dialog>
<input id="palette-file" type="file" accept=".json,.png,image/*" hidden/>
<div id="toast" role="status" aria-live="polite"></div>`;

const canvas=q<HTMLCanvasElement>('#preview'),canvas3d=q<HTMLCanvasElement>('#preview3d'),stage=q('.art-stage');
let view3d:CharacterView|null=null;
try{view3d=new CharacterView(canvas3d);view3d.onReady=()=>{scheduleDraw();const e=view3d!.status().error;if(e)toast(e);};}catch{view3d=null;}
const eyeWhiteRamp=()=>buildRamp(EYE_WHITE,s.light);
const rampMap=(study:Study)=>new Map(study.colors.map(c=>[c.id,buildRamp(c.hex,study.light)] as const));
/** The 2D painting keeps its five regions: skin, hair, jacket, metal/irises, backdrop (= environment). */
function portraitRamps(study:Study):Ramp[]{
 const byId=rampMap(study),order=['skin','hair','jacket','metal'];
 const list=order.map((id,i)=>byId.get(id)??buildRamp(study.colors[i%study.colors.length].hex,study.light));
 const inner=byId.get('inner');
 return [...list,buildRamp(study.light.ambient,{...study.light,strength:0}),...(inner?[inner]:[])];
}

function render(){
 const color=selected();s.selected=color.id;const ramps=s.colors.map(c=>buildRamp(c.hex,s.light)),ramp=ramps[s.colors.indexOf(color)],hsv=currentHSV(),rgb=hexToRgb(color.hex);
 q('#color-list').innerHTML=s.colors.map(c=>`<div class="color-item ${c.id===s.selected?'selected':''}"><button data-select="${esc(c.id)}" class="color-select" aria-pressed="${c.id===s.selected}" aria-label="Edit ${esc(c.name)}"><i style="background:${c.hex}"></i><span><strong>${esc(c.name)}</strong><small>${c.hex}</small></span></button><button class="lock-button ${c.locked?'locked':''}" data-lock="${esc(c.id)}" aria-pressed="${c.locked}" aria-label="${c.locked?'Unlock':'Lock'} ${esc(c.name)}" title="${c.locked?'Unlock base color':'Keep this colour when trying looks, harmonies or image colours'}">${icon(c.locked?'lock':'unlock',15)}</button></div>`).join('');
 q('#quick-palette').innerHTML=s.colors.map((c,i)=>`<button data-select="${esc(c.id)}" class="quick-color ${c.id===s.selected?'selected':''}" aria-pressed="${c.id===s.selected}" aria-label="Edit ${esc(c.name)}"><span class="quick-ramp">${roles.map(r=>`<i style="background:${ramps[i][r]}"></i>`).join('')}</span><span class="quick-name">${esc(c.name)}${c.locked?icon('lock',11):''}</span><small>${c.hex}</small></button>`).join('');
 q('#editor-swatch').style.background=color.hex;
 q('#sv-picker').style.background=`linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${hsv.h} 100% 50%))`;q('#sv-picker').setAttribute('aria-valuenow',String(Math.round(hsv.s)));q('#sv-picker').setAttribute('aria-valuetext',`Saturation ${Math.round(hsv.s)}%, value ${Math.round(hsv.v)}%`);q('#sv-handle').style.left=hsv.s+'%';q('#sv-handle').style.top=100-hsv.v+'%';
 syncInput('#hue',String(hsv.h));syncInput('#hex',color.hex);syncInput('#native-color',color.hex);syncInput('#color-name',color.name);syncInput('#study-name',s.name);syncInput('#turn',String(s.turn));
 for(const key of ['h','s','v'] as const)syncInput('#hsv-'+key,String(Math.round(hsv[key])));for(const key of ['r','g','b'] as const)syncInput('#rgb-'+key,String(Math.round(rgb[key])));
 q('#add-color').toggleAttribute('disabled',s.colors.length>=MAX_COLORS);q('#delete-color').toggleAttribute('disabled',s.colors.length<=1);q('#undo').toggleAttribute('disabled',!history.length);q('#redo').toggleAttribute('disabled',!future.length);
 q('#ramp-cards').innerHTML=roles.map((role,i)=>`<button class="ramp-card ${role==='base'?'base-card':''}" data-copy="${ramp[role]}" aria-label="Copy ${roleLabels[role]} ${ramp[role]}" title="${roleHints[role]}"><div class="ramp-chip" style="background:${ramp[role]};color:${readableInk(ramp[role])}"><span>${String(i+1).padStart(2,'0')}</span>${role==='base'?'<b>YOURS</b>':icon('copy',14)}</div><strong>${roleLabels[role]}</strong><span>${ramp[role]}</span></button>`).join('');
 q('#selected-name').textContent=color.name;q('#contrast-value').textContent=contrastRatio(ramp.base,ramp.shadow).toFixed(2)+':1';q('#material-count').textContent=`${s.colors.length} COLORS × 5 ROLES`;
 q('#palette-matrix').innerHTML=s.colors.map((c,i)=>`<div class="matrix-row ${c.id===s.selected?'selected':''}"><button data-select="${esc(c.id)}" class="matrix-name">${esc(c.name)}${c.locked?icon('lock',11):''}</button>${roles.map(role=>`<button data-copy="${ramps[i][role]}" style="background:${ramps[i][role]};color:${readableInk(ramps[i][role])}" title="${esc(c.name)} / ${roleLabels[role]}: ${ramps[i][role]}" aria-label="Copy ${esc(c.name)} ${roleLabels[role]} ${ramps[i][role]}"><span>${ramps[i][role]}</span></button>`).join('')}</div>`).join('');
 document.querySelectorAll<HTMLButtonElement>('[data-preview]').forEach(b=>{b.classList.toggle('selected',b.dataset.preview===s.preview);b.setAttribute('aria-pressed',String(b.dataset.preview===s.preview));});document.querySelectorAll<HTMLButtonElement>('[data-shading]').forEach(b=>{b.classList.toggle('selected',b.dataset.shading===s.shading);b.setAttribute('aria-pressed',String(b.dataset.shading===s.shading));});q<HTMLInputElement>('#values').checked=s.values;
 document.body.dataset.subject=s.preview;
 renderLightingControls();
 q('#library-count').textContent=String(library.length);
 const paletteStyle=paletteStyles.find(p=>s.colors.every((c,index)=>c.hex.toUpperCase()===p.colors[index%p.colors.length].toUpperCase()));q('#palette-style-name').textContent=paletteStyle?paletteStyle.name:'8 color stories';
 document.querySelectorAll<HTMLButtonElement>('[data-palette-style]').forEach(b=>{const active=b.dataset.paletteStyle===paletteStyle?.id;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));});
 document.querySelectorAll<HTMLButtonElement>('[data-shadow-style]').forEach(b=>{const active=b.dataset.shadowStyle===s.shadowStyle;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));});
 applyTheme();scheduleDraw(lightInteracting);persist();
}
const lightFormat=(key:NumericLight,value:number)=>key==='elevation'?(value<-2?`${Math.round(-value)}° behind`:value<3?'Side':`${Math.round(value)}° front`):key==='direction'?`${value>0?'+':''}${Math.round(value)}°`:key==='hueShift'?`${value>0?'+':''}${Math.round(value)}°`:`${Math.round(value*100)}%`;
const activePreset=()=>lightingPresets.find(p=>(Object.keys(defaultLight) as (keyof LightSettings)[]).every(key=>p.light[key]===s.light[key]));
function renderLightingControls(){
 const light=s.light;
 document.querySelectorAll<HTMLInputElement>('[data-light]').forEach(el=>{const key=el.dataset.light as NumericLight;syncInput('#'+el.id,String(light[key]));q(`[data-light-output="${key}"]`).textContent=lightFormat(key,Number(light[key]));});
 syncInput('#ambient',light.ambient);q('#ambient-hex').textContent=light.ambient;syncInput('#key-color',light.keyColor);q('#key-color-hex').textContent=light.keyColor;
 document.querySelectorAll<HTMLButtonElement>('[data-env]').forEach(b=>b.classList.toggle('selected',b.dataset.env===light.ambient));
 document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach(b=>b.classList.toggle('selected',b.dataset.key===light.keyColor));
 const preset=activePreset();
 document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach(b=>{const on=b.dataset.preset===preset?.id;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});
 q('#preset-label').textContent=light.strength===0?'BASE COLORS · KEY OFF':preset?preset.name.toUpperCase():'YOUR OWN LIGHT';
 q('#base-colors').setAttribute('aria-pressed',String(light.strength===0));q('#base-colors').classList.toggle('selected',light.strength===0);
}
/** Light edits are always live. Drags render a lighter 2D preview and refine on release. */
function setLightSettings(patch:Partial<LightSettings>,instant=false){
 beginEdit();Object.assign(s.light,patch);lightInteracting=!instant;
 if(instant){editing=false;lightInteracting=false;}
 render();
}
function finishLightInteraction(){lightInteracting=false;editing=false;scheduleDraw(false);}

const lightSource=q<HTMLButtonElement>('#key-light');
const lightFrame=()=>{const w=stage.clientWidth,h=stage.clientHeight;return s.preview==='character'&&view3d?view3d.frame(w,h):{x:w/2,y:h*.54,radius:Math.min(w*.46,h*.5)};};
const directionName=(direction:number)=>['Above','Upper right','Right','Lower right','Below','Lower left','Left','Upper left'][Math.round(((direction%360+360)%360)/45)%8];
function updateLightGuide(){
 const width=stage.clientWidth,height=stage.clientHeight;if(!width||!height)return;
 const f=lightFrame(),point=lightSpherePoint(s.light.direction,s.light.elevation,f.x,f.y,f.radius),guide=q<SVGSVGElement&HTMLElement>('.light-guide');
 guide.setAttribute('viewBox',`0 0 ${width} ${height}`);lightSource.style.left=point.x+'px';lightSource.style.top=point.y+'px';
 lightSource.classList.toggle('behind',point.behind);lightSource.classList.toggle('off',s.light.strength===0);
 const orbit=q('#light-orbit');for(const [key,value] of Object.entries({cx:f.x,cy:f.y,r:f.radius}))orbit.setAttribute(key,String(value));
 const dx=f.x-point.x,dy=f.y-point.y,length=Math.hypot(dx,dy),ray=q('#light-ray');
 const visible=length>30&&s.light.strength>0;
 for(const [key,value] of Object.entries({x1:point.x+dx/Math.max(1,length)*24,y1:point.y+dy/Math.max(1,length)*24,x2:point.x+dx/Math.max(1,length)*Math.min(70,length*.55),y2:point.y+dy/Math.max(1,length)*Math.min(70,length*.55)}))ray.setAttribute(key,String(value));
 ray.style.opacity=visible?String(.35+s.light.strength*.45):'0';
 const text=s.light.strength===0?'Key off · exact base colors':`${directionName(s.light.direction)} · ${lightFormat('elevation',s.light.elevation).toLowerCase()} · ${Math.round(s.light.strength*100)}%`;
 q('#light-description').textContent=text;
 if(s.light.strength>0)lastLitStrength=s.light.strength;
 lightSource.setAttribute('aria-label',`Key light: ${text}. Drag to move it, or use the arrow keys; Page Up and Page Down move it toward the front or back.`);
}
// FoldLight-style dragging: the sun stays under the pointer, on a sphere around the subject.
let lightDrag:{id:number;offsetX:number;offsetY:number;front:boolean}|null=null;
lightSource.onpointerdown=event=>{if(event.button!==0||lightDrag)return;event.preventDefault();event.stopPropagation();beginEdit();
 const box=stage.getBoundingClientRect(),f=lightFrame(),p=lightSpherePoint(s.light.direction,s.light.elevation,f.x,f.y,f.radius);
 lightDrag={id:event.pointerId,offsetX:event.clientX-box.left-p.x,offsetY:event.clientY-box.top-p.y,front:!p.behind};
 lightSource.setPointerCapture(event.pointerId);lightSource.classList.add('dragging');lightSource.focus({preventScroll:true});lightInteracting=true;};
lightSource.onpointermove=event=>{if(!lightDrag||event.pointerId!==lightDrag.id)return;event.preventDefault();
 const events=event.getCoalescedEvents?.()??[],last=events.length?events[events.length-1]:event;
 const box=stage.getBoundingClientRect(),f=lightFrame();
 const next=lightFromPointer(last.clientX-box.left-lightDrag.offsetX-f.x,last.clientY-box.top-lightDrag.offsetY-f.y,f.radius,lightDrag.front);
 Object.assign(s.light,next);lightInteracting=true;renderLightingControls();scheduleDraw(true);};
lightSource.onpointerup=lightSource.onpointercancel=lightSource.onlostpointercapture=event=>{if(lightDrag?.id!==event.pointerId)return;lightDrag=null;lightSource.classList.remove('dragging');if(lightSource.hasPointerCapture(event.pointerId))lightSource.releasePointerCapture(event.pointerId);finishLightInteraction();render();};
lightSource.onkeydown=event=>{const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home'];if(!keys.includes(event.key))return;event.preventDefault();const l=s.light;
 const turn=event.key==='ArrowRight'||event.key==='ArrowDown'?5:event.key==='ArrowLeft'||event.key==='ArrowUp'?-5:0;
 setLightSettings(event.key==='Home'?{direction:defaultLight.direction,elevation:defaultLight.elevation}:event.key==='PageUp'||event.key==='PageDown'?{elevation:Math.round(Math.max(-80,Math.min(85,l.elevation+(event.key==='PageUp'?5:-5)))*10)/10}:{direction:Math.round((((l.direction+turn+180+360)%360)-180)*10)/10},true);};
// Dragging the 3D character (not the sun) turns it.
let turnDrag:{id:number;x:number;turn:number}|null=null;
stage.addEventListener('pointerdown',event=>{if(s.preview!=='character'||event.target!==canvas3d||event.button!==0)return;turnDrag={id:event.pointerId,x:event.clientX,turn:s.turn};beginEdit();canvas3d.setPointerCapture(event.pointerId);canvas3d.classList.add('turning');});
canvas3d.addEventListener('pointermove',event=>{if(!turnDrag||event.pointerId!==turnDrag.id)return;s.turn=Math.max(-90,Math.min(90,Math.round(turnDrag.turn+(event.clientX-turnDrag.x)*.45)));syncInput('#turn',String(s.turn));scheduleDraw(true);});
const endTurn=(event:PointerEvent)=>{if(!turnDrag||event.pointerId!==turnDrag.id)return;turnDrag=null;canvas3d.classList.remove('turning');editing=false;render();};
canvas3d.addEventListener('pointerup',endTurn);canvas3d.addEventListener('pointercancel',endTurn);
canvas3d.addEventListener('dblclick',()=>act(()=>s.turn=-18));
q<HTMLInputElement>('#turn').oninput=event=>{beginEdit();s.turn=Number((event.target as HTMLInputElement).value);scheduleDraw(true);};q('#turn').onchange=()=>{editing=false;render();};

function scheduleDraw(interactive=false){pendingFinalDraw||=!interactive;if(drawQueued)return;drawQueued=true;requestAnimationFrame(()=>{
 drawQueued=false;const quality=pendingFinalDraw||s.light.strength===0?'final':'interactive';pendingFinalDraw=false;
 const visibleLight=s.light.strength===0?{strength:0}:s.light,w=stage.clientWidth,h=stage.clientHeight;
 const status=s.preview==='character'?(view3d?view3d.status():{ready:false,error:'3D preview needs WebGL, which this browser has turned off. Use 2D painting instead.'}):s.preview==='portrait'?portraitStatus():{ready:true,error:null};
 q('#stage-status').hidden=status.ready;q('#stage-status').textContent=status.error??'Loading the character…';
 if(s.preview==='character'){
  if(view3d){const start=performance.now();view3d.render(s,rampMap(s),eyeWhiteRamp(),w,h);previewLastMs=performance.now()-start;previewDraws++;previewQuality='final';lastDrawSignature='';}
 }else{
  const signature=JSON.stringify([s.colors.map(c=>c.hex),s.preview==='spheres'?s.selected:null,visibleLight,s.preview,s.shading,s.shadowStyle,s.values,s.theme,w,h,devicePixelRatio,quality,portraitStatus().ready,portraitStatus().error]);
  if(signature!==lastDrawSignature){const start=performance.now();const ramps=s.preview==='portrait'?portraitRamps(s):s.colors.map(c=>buildRamp(c.hex,s.light));renderPreview(canvas,{...s,colors:s.preview==='portrait'?portraitColors(s):s.colors},ramps,{interactive:quality==='interactive'});previewLastMs=performance.now()-start;previewQuality=quality;previewDraws++;lastDrawSignature=signature;}
 }
 updateLightGuide();
});}
/** Swatches in the 2D painting's region order, so its renderer picks the right ramp. */
function portraitColors(study:Study):Swatch[]{const byId=new Map(study.colors.map(c=>[c.id,c]));return [...['skin','hair','jacket','metal'].map((id,i)=>byId.get(id)??study.colors[i%study.colors.length]),{id:'environment',name:'Environment',hex:study.light.ambient,locked:true}];}
q('#base-colors').onclick=()=>act(()=>{s.light.strength=s.light.strength===0?lastLitStrength:0;});
const deviceTheme=matchMedia('(prefers-color-scheme:light)');
function applyTheme(){const light=s.theme==='light'||s.theme==='system'&&deviceTheme.matches,next=light?'light':'dark',changed=document.documentElement.dataset.theme!==next;document.documentElement.dataset.theme=next;document.querySelector('meta[name="theme-color"]')!.setAttribute('content',light?'#f8f7f2':'#1d2123');syncInput('#theme',s.theme);if(changed)scheduleDraw();}
deviceTheme.addEventListener('change',applyTheme);new ResizeObserver(()=>scheduleDraw(false)).observe(stage);
q('#preset-list').innerHTML=lightingPresets.map(p=>`<button data-preset="${p.id}" title="${esc(p.description)}" aria-pressed="false"><span class="preset-swatch" style="--key:${p.light.keyColor};--env:${p.light.ambient}"><i></i></span><span><strong>${esc(p.name)}</strong><small>${esc(p.subtitle)}</small></span></button>`).join('');
q('#palette-style-list').innerHTML=paletteStyles.map(p=>`<button data-palette-style="${p.id}" title="${esc(p.description)}" aria-pressed="false"><span class="style-swatches">${p.colors.map(hex=>`<i style="background:${hex}"></i>`).join('')}</span><strong>${esc(p.name)}</strong><small>${esc(p.subtitle)}</small></button>`).join('');
q('#shadow-style-list').innerHTML=shadowStyles.map(p=>`<button data-shadow-style="${p.id}" title="${esc(p.description)}" aria-pressed="false"><span class="shadow-sample ${p.id}"></span><strong>${esc(p.name)}</strong><small>${esc(p.subtitle)}</small></button>`).join('');
q('#colors-open').onclick=()=>setPanel(document.body.classList.contains('panel-open')&&tab==='colors'?null:'colors');q('#lighting-open').onclick=()=>setPanel(document.body.classList.contains('panel-open')&&tab==='light'?null:'light');q('#scrim').onclick=()=>setPanel(null);document.querySelectorAll<HTMLElement>('[data-close-panel]').forEach(b=>b.onclick=()=>setPanel(null));
document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab as 'colors'|'light'));
document.addEventListener('click',event=>{const el=(event.target as Element).closest<HTMLElement>('[data-select],[data-lock],[data-copy],[data-preset],[data-preview],[data-shading],[data-close],[data-palette-style],[data-shadow-style],[data-env],[data-key]');if(!el)return;
 if(el.dataset.select)selectColor(el.dataset.select,!!el.closest('#quick-palette,#palette-matrix'));
 if(el.dataset.lock)act(()=>{const c=s.colors.find(c=>c.id===el.dataset.lock);if(c)c.locked=!c.locked;});
 if(el.dataset.copy)void copy(el.dataset.copy);
 if(el.dataset.preset){const preset=lightingPresets.find(p=>p.id===el.dataset.preset);if(preset)setLightSettings({...preset.light},true);}
 if(el.dataset.env)setLightSettings({ambient:el.dataset.env},true);
 if(el.dataset.key)setLightSettings({keyColor:el.dataset.key},true);
 if(el.dataset.paletteStyle){if(s.colors.every(c=>c.locked)){toast('Unlock a material before applying a palette look.');return;}const p=paletteStyles.find(p=>p.id===el.dataset.paletteStyle);act(()=>{s.colors=applyPaletteStyle(s.colors,el.dataset.paletteStyle!);hsvCache.clear();});toast(`${p?.name||'Palette'} applied to unlocked materials.`);}
 if(el.dataset.shadowStyle)act(()=>s=applyShadowStyle(s,el.dataset.shadowStyle as Study['shadowStyle']));
 if(el.dataset.preview){act(()=>s.preview=el.dataset.preview as Study['preview']);const failed=s.preview==='portrait'?portraitStatus().error:s.preview==='character'?view3d?.status().error:null;if(failed)toast(failed);}if(el.dataset.shading)act(()=>s.shading=el.dataset.shading as Study['shading']);
 if(el.dataset.close)q<HTMLDialogElement>('#'+el.dataset.close).close();
});
q<HTMLSelectElement>('#theme').onchange=event=>{s.theme=(event.target as HTMLSelectElement).value as Study['theme'];render();};
q<HTMLInputElement>('#values').onchange=event=>act(()=>s.values=(event.target as HTMLInputElement).checked);
q('#reset-light').onclick=()=>setLightSettings({...defaultLight},true);
document.querySelectorAll<HTMLInputElement>('[data-light]').forEach(input=>{input.oninput=()=>setLightSettings({[input.dataset.light!]:Number(input.value)});input.onchange=input.onblur=()=>finishLightInteraction();});
for(const [id,key] of [['#ambient','ambient'],['#key-color','keyColor']] as const){const input=q<HTMLInputElement>(id);input.oninput=()=>setLightSettings({[key]:input.value.toUpperCase()});input.onchange=()=>finishLightInteraction();}
q<HTMLInputElement>('#hex').oninput=event=>{const hex=normalizeHex((event.target as HTMLInputElement).value);if(hex){beginEdit();setColor(hex);}};q<HTMLInputElement>('#hex').onchange=()=>{editing=false;const hex=normalizeHex(q<HTMLInputElement>('#hex').value);q<HTMLInputElement>('#hex').value=hex||selected().hex;if(!hex)toast('Use a 3- or 6-digit HEX color.');};
q<HTMLInputElement>('#native-color').oninput=event=>{beginEdit();setColor((event.target as HTMLInputElement).value.toUpperCase());};q('#native-color').onchange=()=>editing=false;
const changeHSV=(hsv:HSV)=>{beginEdit();setColor(rgbToHex(hsvToRgb(hsv)),hsv);};
q<HTMLInputElement>('#hue').oninput=event=>changeHSV({...currentHSV(),h:Number((event.target as HTMLInputElement).value)});q('#hue').onchange=()=>editing=false;
for(const channel of ['h','s','v'] as const){const input=q<HTMLInputElement>('#hsv-'+channel);input.oninput=()=>{if(input.value==='')return;const n=Number(input.value),max=channel==='h'?360:100;if(Number.isFinite(n)&&n>=0&&n<=max)changeHSV({...currentHSV(),[channel]:n});};input.onchange=()=>{editing=false;input.value=String(Math.round(currentHSV()[channel]));};}
for(const channel of ['r','g','b'] as const){const input=q<HTMLInputElement>('#rgb-'+channel);input.oninput=()=>{if(input.value==='')return;const n=Number(input.value);if(Number.isFinite(n)&&n>=0&&n<=255){beginEdit();setColor(rgbToHex({...hexToRgb(selected().hex),[channel]:n}));}};input.onchange=()=>{editing=false;input.value=String(Math.round(hexToRgb(selected().hex)[channel]));};}
const sv=q('#sv-picker');let svPointer:number|null=null;
function moveSV(event:PointerEvent){if(svPointer!==event.pointerId)return;const rect=sv.getBoundingClientRect();changeHSV({...currentHSV(),s:Math.max(0,Math.min(100,(event.clientX-rect.x)/rect.width*100)),v:Math.max(0,Math.min(100,100-(event.clientY-rect.y)/rect.height*100))});}
sv.onpointerdown=e=>{if(e.button!==0||svPointer!==null)return;e.preventDefault();svPointer=e.pointerId;sv.setPointerCapture(e.pointerId);moveSV(e);};sv.onpointermove=moveSV;sv.onpointerup=sv.onpointercancel=sv.onlostpointercapture=e=>{if(e.pointerId===svPointer){svPointer=null;editing=false;}};
sv.onkeydown=e=>{if(!e.key.startsWith('Arrow'))return;e.preventDefault();const hsv=currentHSV(),step=e.shiftKey?10:1;hsv.s=Math.max(0,Math.min(100,hsv.s+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0)));hsv.v=Math.max(0,Math.min(100,hsv.v+(e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0)));changeHSV(hsv);editing=false;};
q<HTMLInputElement>('#color-name').oninput=event=>{beginEdit();selected().name=cleanName((event.target as HTMLInputElement).value,'Color');render();};q<HTMLInputElement>('#color-name').onchange=event=>{editing=false;(event.target as HTMLInputElement).value=selected().name;};
q<HTMLInputElement>('#study-name').oninput=event=>{beginEdit();s.name=cleanName((event.target as HTMLInputElement).value,'Untitled palette');persist();};q<HTMLInputElement>('#study-name').onchange=event=>{editing=false;(event.target as HTMLInputElement).value=s.name;};
q('#add-color').onclick=()=>act(()=>{if(s.colors.length>=MAX_COLORS)return;const hsv=currentHSV(),id=crypto.randomUUID();s.colors.push({id,name:`Color ${s.colors.length+1}`,hex:rgbToHex(hsvToRgb({...hsv,h:(hsv.h+45)%360})),locked:false});s.selected=id;});
q('#delete-color').onclick=()=>{if(s.colors.length<2)return;act(()=>{const i=s.colors.findIndex(c=>c.id===s.selected);s.colors.splice(i,1);s.selected=s.colors[Math.min(i,s.colors.length-1)].id;});};
q('#generate').onclick=()=>{if(!s.colors.some(c=>!c.locked&&c.id!==s.selected)){toast('Unlock another color to generate a harmony.');return;}act(()=>s.colors=generateHarmony(s.colors,s.selected,q<HTMLSelectElement>('#harmony').value as Harmony));toast('Harmony generated. Your selected and locked colors are kept.');};
function undo(){while(history.length){const previous=history.pop()!;if(JSON.stringify(previous)===JSON.stringify(s))continue;future.push(clone());s=previous;editing=false;render();return;}}
function redo(){const next=future.pop();if(!next)return;history.push(clone());s=next;editing=false;render();}
q('#undo').onclick=undo;q('#redo').onclick=redo;document.addEventListener('keydown',e=>{if(e.key==='Escape')setPanel(null);if((e.target as Element).matches('input,textarea,select,[contenteditable]'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo();}});
async function copy(hex:string){try{await navigator.clipboard.writeText(hex);toast(`${hex} copied`);}catch{q<HTMLInputElement>('#copy-value').value=hex;q<HTMLDialogElement>('#copy-dialog').showModal();q<HTMLInputElement>('#copy-value').select();}}
q('#copy-base').onclick=()=>void copy(selected().hex);
function openSave(){q<HTMLInputElement>('#save-name').value=s.name;q<HTMLDialogElement>('#save-dialog').showModal();q<HTMLInputElement>('#save-name').select();}
q('#save-open').onclick=openSave;q('#library-save').onclick=()=>{q<HTMLDialogElement>('#library-dialog').close();openSave();};
q<HTMLFormElement>('#save-form').onsubmit=e=>{e.preventDefault();if(library.length>=30){toast('Your library holds 30 palettes. Export or remove one first.');return;}const name=cleanName(q<HTMLInputElement>('#save-name').value,'Untitled palette'),study={...clone(),name};try{const entry=makeSavedPalette(study),next=[entry,...library];saveLibrary(next);library=next;s.name=name;q<HTMLDialogElement>('#save-dialog').close();renderLibrary();render();toast('Palette saved to your library.');}catch{toast('Unable to save locally. Export JSON to keep your palette.');}};
function renderLibrary(){q('#library-list').innerHTML=library.length?library.map(p=>`<article class="saved-palette"><div class="saved-strip">${p.study.colors.map(c=>`<i style="background:${c.hex}"></i>`).join('')}<i class="env" style="background:${p.study.light.ambient}"></i></div><div><h3>${esc(p.name)}</h3><small>${p.study.colors.length} materials · ${new Date(p.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</small></div><button data-load="${esc(p.id)}" class="subtle-button">Load</button><button data-remove="${esc(p.id)}" class="icon-button" aria-label="Remove ${esc(p.name)}">${icon('trash',16)}</button></article>`).join(''):`<div class="empty-library">${icon('palette',36)}<h3>A collection starts with one color.</h3><p>Save a palette to return to its colors and light.</p></div>`;}
q('#library-open').onclick=()=>{renderLibrary();q<HTMLDialogElement>('#library-dialog').showModal();};q('#library-list').onclick=e=>{const target=(e.target as Element).closest<HTMLElement>('[data-load],[data-remove]');if(!target)return;if(target.dataset.load){const palette=library.find(p=>p.id===target.dataset.load);if(palette){importEpoch++;extractEpoch++;act(()=>{s=structuredClone(palette.study);});}q<HTMLDialogElement>('#library-dialog').close();toast('Palette loaded.');}else{const next=library.filter(p=>p.id!==target.dataset.remove);try{saveLibrary(next);library=next;renderLibrary();render();toast('Palette removed.');}catch{toast('Could not update the library.');}}};
let importEpoch=0;
const paletteFile=q<HTMLInputElement>('#palette-file');q('#import-open').onclick=()=>paletteFile.click();q('#library-import').onclick=()=>paletteFile.click();
paletteFile.onchange=async()=>{const file=paletteFile.files?.[0];paletteFile.value='';if(!file)return;const epoch=++importEpoch;extractEpoch++;extracted=[];q<HTMLButtonElement>('#use-extracted').disabled=true;try{const study=await readPaletteFile(file);if(epoch!==importEpoch)return;if(study){act(()=>{s=study;});q<HTMLDialogElement>('#library-dialog').close();toast('Editable palette imported.');}else{q<HTMLDialogElement>('#library-dialog').close();q<HTMLDialogElement>('#extract-dialog').showModal();await extract(file);}}catch(error){if(epoch===importEpoch)toast(error instanceof Error?error.message:'Could not import this file.');}};
let extracted:string[]=[],extractEpoch=0,previewUrl='';
q('#extract-open').onclick=()=>q<HTMLDialogElement>('#extract-dialog').showModal();q<HTMLInputElement>('#image-file').onchange=async()=>{const file=q<HTMLInputElement>('#image-file').files?.[0];q<HTMLInputElement>('#image-file').value='';if(file){importEpoch++;await extract(file);}};
async function extract(file:File){const epoch=++extractEpoch;extracted=[];q<HTMLButtonElement>('#use-extracted').disabled=true;q('#extract-status').textContent='Finding the colors…';try{const result=await extractImageColors(file,Math.max(1,s.colors.filter(c=>!c.locked).length));if(epoch!==extractEpoch){if(result.preview.startsWith('blob:'))URL.revokeObjectURL(result.preview);return;}if(previewUrl.startsWith('blob:'))URL.revokeObjectURL(previewUrl);previewUrl=result.preview;extracted=result.colors;q<HTMLImageElement>('#extracted-preview').src=previewUrl;q('#extracted-preview').hidden=false;q('#extracted-colors').innerHTML=extracted.map(hex=>`<span style="background:${hex};color:${readableInk(hex)}">${hex}</span>`).join('');q('#extract-status').textContent=`Found ${extracted.length} colors. They replace unlocked materials; locked colors stay unchanged.`;q<HTMLButtonElement>('#use-extracted').disabled=!extracted.length;}catch(error){if(epoch!==extractEpoch)return;q('#extract-status').textContent=error instanceof Error?error.message:'Could not decode this image.';q('#extracted-colors').innerHTML='';}}
q('#use-extracted').onclick=()=>{if(!extracted.length)return;if(s.colors.every(c=>c.locked)){toast('Unlock a material before applying extracted colors.');return;}act(()=>{let index=0;s.colors.forEach(c=>{if(!c.locked){c.hex=extracted[index%extracted.length];hsvCache.delete(c.id);index++;}});});q<HTMLDialogElement>('#extract-dialog').close();toast('Image colors applied to unlocked materials.');};
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
const filename=()=>s.name.replace(/[^a-z0-9_-]+/gi,'-').replace(/^-|-$/g,'').slice(0,60)||'artlab-palette';
document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach(button=>button.onclick=async()=>{
 q<HTMLDetailsElement>('.export-menu').open=false;button.disabled=true;
 try{
  const name=filename(),study=clone(),ramps=study.colors.map(c=>buildRamp(c.hex,study.light));
  if(button.dataset.export==='json')download(new Blob([serializeStudy(study)],{type:'application/json'}),name+'.json');
  else if(button.dataset.export==='png')download(await exportPalettePNG(study,ramps),name+'-palette.png');
  else{
   let out:HTMLCanvasElement;
   if(study.preview==='character'){
    if(!view3d)throw new Error('3D export needs WebGL. Switch to 2D painting to export.');
    await view3d.load();if(!view3d.status().ready)throw new Error(view3d.status().error||'The character is still loading. Try again in a moment.');
    out=view3d.exportCanvas(study,rampMap(study),eyeWhiteRamp(),1800);scheduleDraw();
   }else{
    if(study.preview==='portrait'){await preloadPortrait();if(!portraitStatus().ready)throw new Error(portraitStatus().error||'The portrait is still loading. Try again in a moment.');}
    out=document.createElement('canvas');
    renderPreview(out,{...study,colors:study.preview==='portrait'?portraitColors(study):study.colors},study.preview==='portrait'?portraitRamps(study):ramps,{width:1800,height:1800,export:true});
   }
   const blob=await new Promise<Blob>((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(new Error('Could not create image.')),'image/png'));download(blob,name+'-illustration.png');
  }
  toast('Export ready.');
 }catch(error){toast(error instanceof Error?error.message:'Export failed.');}finally{button.disabled=false;}
});
q('#help-open').onclick=q('#offline-open').onclick=()=>q<HTMLDialogElement>('#help-dialog').showModal();
if('serviceWorker' in navigator&&import.meta.env.PROD){navigator.serviceWorker.register('./sw.js').then(async reg=>{await navigator.serviceWorker.ready;q('#offline-status').textContent='App ready for offline use. All tools and local image extraction work without a connection.';q('#offline-open').textContent='App ready for offline use';if(reg.waiting)toast('An update is ready. Close and reopen ArtLab to use it.');}).catch(()=>{q('#offline-status').textContent='Offline cache unavailable. ArtLab still works online.';q('#offline-open').textContent='Offline help';});}
window.addEventListener('pagehide',()=>{try{saveStudy(s);}catch{}});
Object.assign(window,{artlabDiagnostics:()=>({study:clone(),ramps:s.colors.map(c=>buildRamp(c.hex,s.light)),lightVector:getLightVector(s.light),portrait:portraitStatus(),character:view3d?.status()??{ready:false,error:'no webgl'},liveLighting:true,pendingLighting:false,draftLight:{...s.light},appliedLight:{...s.light},previewDraws,previewLastMs,previewQuality,portraitRender:portraitRenderStats(),libraryCount:library.length,history:history.length,theme:document.documentElement.dataset.theme,lightHandle:(()=>{const f=lightFrame(),p=lightSpherePoint(s.light.direction,s.light.elevation,f.x,f.y,f.radius);return {...p,radius:f.radius,cx:f.x,cy:f.y};})()}),artlabCharacterProbe:(x:number|number[][],y?:number)=>{if(!view3d)return null;const w=stage.clientWidth,h=stage.clientHeight;view3d.render(s,rampMap(s),eyeWhiteRamp(),w,h);return Array.isArray(x)?x.map(([px,py])=>view3d!.probe(px,py,w,h)):view3d.probe(x,y!,w,h);},artlabPortraitProbe:(u:number,v:number)=>inspectPortrait(u,v,canvas.clientWidth,canvas.clientHeight),artlabPortraitLightProbe:(u:number,v:number)=>inspectPortraitLighting(u,v,s.light)});
setTab('colors');render();
void view3d?.load();
void preloadPortrait().then(()=>{scheduleDraw();if(portraitStatus().error&&s.preview==='portrait')toast(portraitStatus().error!);});
