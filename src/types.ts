export type Hex = string;
export interface Swatch { id:string; name:string; hex:Hex; locked:boolean }
/** `ambient` is the environment colour: the sky/room that fills shadows and the preview backdrop.
 * `keyColor` is the key light's colour. Elevation below 0 puts the key behind the subject. */
export interface LightSettings {
  keyColor:Hex; strength:number; shadow:number; hueShift:number;
  saturation:number; bounce:number; ambient:Hex; direction:number; elevation:number;
}
export interface Ramp { base:Hex; highlight:Hex; halftone:Hex; shadow:Hex; reflected:Hex }
export type Harmony = 'analogous'|'complementary'|'split'|'triadic'|'monochrome';
export type Preview = 'character'|'portrait'|'spheres';
export type Theme = 'system'|'dark'|'light';
export type ShadowStyle = 'anime'|'soft'|'graphic'|'luminous';
export interface Study {
  name:string; colors:Swatch[]; selected:string; light:LightSettings;
  shading:'cel'|'smooth'; shadowStyle:ShadowStyle; preview:Preview; values:boolean; theme:Theme;
  /** Character turn in degrees (3D preview only). */
  turn:number;
}
export interface SavedPalette { id:string; name:string; createdAt:string; study:Study }
