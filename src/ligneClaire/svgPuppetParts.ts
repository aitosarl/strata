import * as THREE from 'three';
import { mulberry32 } from '../ink_engine/prng';
import type { ChapterSetId } from './painterlyAoMaps';

export type PuppetEyeState = 'open' | 'half' | 'closed';
export type PuppetMouthShape = 'closed' | 'small_o' | 'mid_ah' | 'wide_ee';

/** Historical Ligne Claire 2D SVG puppet cast variants. */
export type PuppetCastId = 'monk' | 'shopkeeper' | 'astronomer';
export type PuppetCastSelection = 'auto' | PuppetCastId;

export const PUPPET_CAST_META: Record<
  PuppetCastId,
  { id: PuppetCastId; label: string; shortLabel: string; eraNote: string }
> = {
  shopkeeper: {
    id: 'shopkeeper',
    label: 'Roman Shopkeeper',
    shortLabel: 'Shopkeeper',
    eraNote: 'Rome 1582 · Terracotta Apron, Ochre Tunic & Velvet Cap',
  },
  monk: {
    id: 'monk',
    label: 'Carolingian Monk',
    shortLabel: 'Monk',
    eraNote: 'Aachen 800 · Charcoal Hooded Cowl & Indigo Mantle',
  },
  astronomer: {
    id: 'astronomer',
    label: 'Baghdad Astronomer',
    shortLabel: 'Astronomer',
    eraNote: 'Baghdad 830 · Lapis Robe, Gold Trim & Ivory Turban',
  },
};

export function resolvePuppetCastForChapter(chapterId: ChapterSetId): PuppetCastId {
  switch (chapterId) {
    case 'rome_1582_piazza':
      return 'shopkeeper';
    case 'aachen_cutaway':
      return 'monk';
    case 'baghdad_observatory':
      return 'astronomer';
    case 'study_room':
    default:
      return 'monk';
  }
}

export type PuppetPartKey =
  | 'torso'
  | 'head'
  | 'nose'
  | 'eyes_open'
  | 'eyes_half'
  | 'eyes_closed'
  | 'mouth_closed'
  | 'mouth_small_o'
  | 'mouth_mid_ah'
  | 'mouth_wide_ee'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'rightUpperArm'
  | 'rightLowerArm';

export interface PuppetSvgTexturePack {
  readonly castId: PuppetCastId;
  readonly svgs: Record<PuppetPartKey, string>;
  readonly textures: Record<PuppetPartKey, THREE.Texture>;
  dispose(): void;
}

const INK = '#151119';

interface CastPalette {
  tunic: string;
  tunicShadow: string;
  mantle: string;
  mantleShadow: string;
  collar: string;
  belt: string;
  buckle: string;
  skin: string;
  skinNeck: string;
  nose: string;
  noseSpec: string;
  cheek: string;
  hair: string;
  upperSleeve: string;
  upperSleeveShadow: string;
  lowerSleeve: string;
  cuff: string;
  stippleSeedOffset: number;
}

const CAST_PALETTES: Record<PuppetCastId, CastPalette> = {
  monk: {
    tunic: '#d48952',
    tunicShadow: '#b4673d',
    mantle: '#343c50',
    mantleShadow: '#252c3d',
    collar: '#efe2c4',
    belt: '#4d3126',
    buckle: '#eab44c',
    skin: '#f0c8a4',
    skinNeck: '#dfb08c',
    nose: '#d97556',
    noseSpec: '#f7be9c',
    cheek: '#dc8666',
    hair: '#3b2c2a',
    upperSleeve: '#343c50',
    upperSleeveShadow: '#232938',
    lowerSleeve: '#d48952',
    cuff: '#efe2c4',
    stippleSeedOffset: 0,
  },
  shopkeeper: {
    tunic: '#e3b366',
    tunicShadow: '#c79246',
    mantle: '#a64132',
    mantleShadow: '#822d22',
    collar: '#f6ebd4',
    belt: '#543525',
    buckle: '#f0be54',
    skin: '#f2caa6',
    skinNeck: '#e0b28e',
    nose: '#d96c4d',
    noseSpec: '#f8c3a2',
    cheek: '#de8062',
    hair: '#4a3228',
    upperSleeve: '#a64132',
    upperSleeveShadow: '#802d22',
    lowerSleeve: '#f2e4c7',
    cuff: '#e3b366',
    stippleSeedOffset: 100,
  },
  astronomer: {
    tunic: '#23597c',
    tunicShadow: '#17405c',
    mantle: '#1c3b59',
    mantleShadow: '#12283e',
    collar: '#f2c763',
    belt: '#8a3a2b',
    buckle: '#f5cc66',
    skin: '#dfb189',
    skinNeck: '#ca986f',
    nose: '#c86a4d',
    noseSpec: '#efb694',
    cheek: '#c87255',
    hair: '#221c22',
    upperSleeve: '#1c3b59',
    upperSleeveShadow: '#12283e',
    lowerSleeve: '#28648a',
    cuff: '#f2c763',
    stippleSeedOffset: 200,
  },
};

/** Generates deterministic SVG stipple-dot shading circles inside a region (zero Math.random). */
function buildSvgStippleDots(
  seed: number,
  count: number,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  color = INK,
  opacity = 0.28,
  rMin = 1.4,
  rMax = 3.0
): string {
  const rng = mulberry32(seed);
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const cx = (xMin + rng() * (xMax - xMin)).toFixed(1);
    const cy = (yMin + rng() * (yMax - yMin)).toFixed(1);
    const r = (rMin + rng() * (rMax - rMin)).toFixed(1);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" fill-opacity="${opacity}" />`);
  }
  return parts.join('');
}

function wrapSvg(content: string, viewBox = '0 0 512 512'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="512" height="512">${content}</svg>`;
}

function buildHeadSvgForCast(castId: PuppetCastId, p: CastPalette, headStipple: string): string {
  if (castId === 'astronomer') {
    // Abbasid Golden-Age Astronomer: sculpted ivory & gold layered turban + trimmed scholars beard
    return wrapSvg(`
      <defs>
        <clipPath id="faceClip">
          <path d="M168 176 Q256 140 344 178 Q360 262 336 346 Q304 406 256 412 Q204 406 174 346 Q154 264 168 176 Z" />
        </clipPath>
      </defs>
      <!-- Neck column -->
      <path d="M214 386 L298 386 L308 450 Q256 464 204 450 Z"
            fill="${p.skinNeck}" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
      <!-- Flowing ivory turban tail scarf -->
      <path d="M126 238 Q112 318 134 394 L182 378 L174 238 Z"
            fill="#f2e6cc" stroke="${INK}" stroke-width="10" stroke-linejoin="round" />
      <!-- Warm sunlit face oval -->
      <path d="M168 176 Q256 140 344 178 Q360 262 336 346 Q304 406 256 412 Q204 406 174 346 Q154 264 168 176 Z"
            fill="${p.skin}" stroke="${INK}" stroke-width="10" stroke-linejoin="round" />
      <g clip-path="url(#faceClip)">
        <ellipse cx="196" cy="296" rx="34" ry="22" fill="${p.cheek}" fill-opacity="0.45" />
        <ellipse cx="316" cy="296" rx="32" ry="20" fill="${p.cheek}" fill-opacity="0.40" />
        <!-- Pointed scholar beard contour -->
        <path d="M170 308 Q208 358 256 364 Q304 358 342 308 L346 420 L166 420 Z" fill="${p.hair}" fill-opacity="0.72" />
        ${headStipple}
      </g>
      <!-- Layered Abbasid Ivory & Gold Turban -->
      <path d="M114 212 Q102 114 172 68 Q256 34 342 70 Q408 118 398 212 Q328 172 256 178 Q184 172 114 212 Z"
            fill="#f5ead2" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <!-- Gold brocade band wrapping turban -->
      <path d="M122 178 Q256 122 390 178 Q326 150 256 156 Q186 150 122 178 Z"
            fill="#eab84b" stroke="${INK}" stroke-width="7" stroke-linejoin="round" />
      <path d="M144 134 Q256 88 368 134" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round" />
      <!-- Emerald/gold astrolabe turban brooch -->
      <circle cx="256" cy="128" r="16" fill="#237a8c" stroke="${INK}" stroke-width="7" />
      <circle cx="256" cy="128" r="6" fill="#f5cc66" />
    `);
  }

  if (castId === 'shopkeeper') {
    // Roman 1582 Renaissance Merchant: crimson velvet beret cap + curly side hair + warm smile
    return wrapSvg(`
      <defs>
        <clipPath id="faceClip">
          <path d="M168 168 Q256 130 344 170 Q362 254 338 340 Q304 402 256 408 Q204 402 174 340 Q152 258 168 168 Z" />
        </clipPath>
      </defs>
      <!-- Neck column -->
      <path d="M214 382 L298 382 L308 446 Q256 462 204 446 Z"
            fill="${p.skinNeck}" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
      <!-- Roman merchant wavy side hair -->
      <path d="M138 228 Q126 302 162 346 L350 346 Q386 302 374 228 Q354 156 256 154 Q158 156 138 228 Z"
            fill="${p.hair}" stroke="${INK}" stroke-width="10" stroke-linejoin="round" />
      <!-- Warm sunlit face oval -->
      <path d="M168 168 Q256 130 344 170 Q362 254 338 340 Q304 402 256 408 Q204 402 174 340 Q152 258 168 168 Z"
            fill="${p.skin}" stroke="${INK}" stroke-width="10" stroke-linejoin="round" />
      <g clip-path="url(#faceClip)">
        <ellipse cx="196" cy="296" rx="34" ry="22" fill="${p.cheek}" fill-opacity="0.52" />
        <ellipse cx="316" cy="296" rx="32" ry="20" fill="${p.cheek}" fill-opacity="0.46" />
        ${headStipple}
      </g>
      <!-- Renaissance Crimson Velvet Merchant Cap (Biretta/Beret) -->
      <path d="M124 192 Q104 124 166 86 Q256 54 352 88 Q404 126 382 192 Q314 156 256 160 Q196 156 124 192 Z"
            fill="#a64132" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <path d="M144 186 Q256 150 368 186" fill="none" stroke="#eab44c" stroke-width="8" stroke-linecap="round" />
      <path d="M236 378 Q256 386 276 378" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round" />
    `);
  }

  // Default: Carolingian Charcoal-Hooded Monk (original Phase 2 Hero silhouette)
  return wrapSvg(`
    <defs>
      <clipPath id="faceClip">
        <path d="M168 164 Q256 124 344 166 Q362 252 338 338 Q304 402 256 408 Q204 402 174 338 Q152 256 168 164 Z" />
      </clipPath>
    </defs>
    <path d="M116 392 Q92 246 132 132 Q190 54 260 54 Q340 56 384 134 Q420 244 396 392 Q328 430 256 426 Q184 430 116 392 Z"
          fill="${p.mantle}" stroke="${INK}" stroke-width="12" stroke-linejoin="round" />
    <path d="M144 374 Q126 248 156 154 Q202 96 258 96 Q318 98 358 154 Q386 248 368 374 Z"
          fill="#222838" stroke="${INK}" stroke-width="8" />
    <path d="M214 382 L298 382 L308 446 Q256 462 204 446 Z"
          fill="${p.skinNeck}" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
    <path d="M168 164 Q256 124 344 166 Q362 252 338 338 Q304 402 256 408 Q204 402 174 338 Q152 256 168 164 Z"
          fill="${p.skin}" stroke="${INK}" stroke-width="10" stroke-linejoin="round" />
    <g clip-path="url(#faceClip)">
      <ellipse cx="196" cy="296" rx="34" ry="22" fill="${p.cheek}" fill-opacity="0.48" />
      <ellipse cx="316" cy="296" rx="32" ry="20" fill="${p.cheek}" fill-opacity="0.42" />
      <path d="M174 318 Q210 382 256 390 Q306 382 338 318 L348 416 L164 416 Z" fill="#3a3338" fill-opacity="0.22" />
      ${headStipple}
    </g>
    <path d="M170 176 Q216 144 268 154 Q314 146 344 178 Q314 128 256 124 Q196 126 170 176 Z"
          fill="${p.hair}" stroke="${INK}" stroke-width="7" stroke-linejoin="round" />
    <path d="M236 378 Q256 386 276 378" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round" />
  `);
}

/**
 * Authors any cast member of the Ligne Claire Puppet Troupe (`monk`, `shopkeeper`, `astronomer`)
 * as clean standalone layered SVG parts with bold black ink contours, iconic terracotta noses,
 * and deterministic stipple-dot fabric shading.
 */
export function buildHeroPuppetSvgMap(castId: PuppetCastId = 'monk'): Record<PuppetPartKey, string> {
  const p = CAST_PALETTES[castId];
  const s = p.stippleSeedOffset;

  const torsoStipple = buildSvgStippleDots(20261 + s, 145, 130, 382, 160, 448, '#26181a', 0.26, 1.5, 3.1);
  const cowlStipple = buildSvgStippleDots(20262 + s, 85, 118, 394, 72, 195, '#0c0d14', 0.34, 1.5, 2.8);
  const headStipple = buildSvgStippleDots(20263 + s, 42, 175, 240, 220, 355, '#9e4c36', 0.22, 1.4, 2.4);
  const armStippleL = buildSvgStippleDots(20264 + s, 52, 196, 310, 95, 395, '#19141d', 0.28, 1.5, 2.8);
  const armStippleR = buildSvgStippleDots(20265 + s, 52, 196, 310, 95, 395, '#19141d', 0.28, 1.5, 2.8);

  const goldTrimOverlay =
    castId === 'astronomer'
      ? `<path d="M242 232 L242 478 M270 232 L270 478" stroke="#f2c763" stroke-width="7" stroke-dasharray="14 10" />`
      : castId === 'shopkeeper'
        ? `<path d="M166 250 L346 250 L364 468 Q256 486 148 468 Z" fill="#efe2c4" fill-opacity="0.88" stroke="${INK}" stroke-width="8" stroke-linejoin="round" />`
        : '';

  return {
    torso: wrapSvg(`
      <defs>
        <clipPath id="tunicClip">
          <path d="M126 112 Q256 78 386 112 L412 468 Q256 492 100 468 Z" />
        </clipPath>
        <clipPath id="cowlClip">
          <path d="M108 118 Q256 58 404 118 L414 218 Q326 254 256 232 Q186 254 98 218 Z" />
        </clipPath>
      </defs>
      <path d="M126 112 Q256 78 386 112 L412 468 Q256 492 100 468 Z"
            fill="${p.tunic}" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <g clip-path="url(#tunicClip)">
        <path d="M278 110 L420 110 L420 486 L296 486 Q266 320 278 110 Z" fill="${p.tunicShadow}" />
        ${torsoStipple}
      </g>
      ${goldTrimOverlay}
      <path d="M224 146 L256 265 L288 146 Z" fill="${p.collar}" stroke="${INK}" stroke-width="8" stroke-linejoin="round" />
      <path d="M108 118 Q256 58 404 118 L414 218 Q326 254 256 232 Q186 254 98 218 Z"
            fill="${p.mantle}" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <g clip-path="url(#cowlClip)">
        <path d="M268 78 L420 100 L420 245 L256 232 Z" fill="${p.mantleShadow}" />
        ${cowlStipple}
      </g>
      <path d="M168 122 Q188 178 172 224" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
      <path d="M342 124 Q324 176 338 220" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
      <path d="M188 265 Q182 360 174 466" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" />
      <path d="M320 265 Q328 360 338 466" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" />
      <path d="M114 344 Q256 364 398 344 L402 386 Q256 406 110 386 Z"
            fill="${p.belt}" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
      <rect x="228" y="346" width="56" height="44" rx="8"
            fill="${p.buckle}" stroke="${INK}" stroke-width="8" />
      <rect x="244" y="358" width="24" height="20" rx="3"
            fill="${p.belt}" stroke="${INK}" stroke-width="6" />
    `),

    head: buildHeadSvgForCast(castId, p, headStipple),

    nose: wrapSvg(`
      <path d="M244 218 Q236 272 224 294 Q220 314 252 316 Q284 314 282 292 Q272 268 268 220 Z"
            fill="${p.nose}" stroke="${INK}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round" />
      <path d="M250 232 Q245 268 242 290" fill="none" stroke="${p.noseSpec}" stroke-width="8" stroke-linecap="round" />
      <path d="M234 306 Q254 314 274 304" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round" />
    `),

    eyes_open: wrapSvg(`
      <path d="M180 214 Q208 196 236 208" fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="round" />
      <path d="M276 208 Q304 196 332 214" fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="round" />
      <ellipse cx="210" cy="242" rx="22" ry="16" fill="#fcf7eb" stroke="${INK}" stroke-width="8" />
      <circle cx="214" cy="242" r="9.5" fill="${INK}" />
      <circle cx="218" cy="238" r="3.4" fill="#ffffff" />
      <ellipse cx="302" cy="242" rx="22" ry="16" fill="#fcf7eb" stroke="${INK}" stroke-width="8" />
      <circle cx="306" cy="242" r="9.5" fill="${INK}" />
      <circle cx="310" cy="238" r="3.4" fill="#ffffff" />
    `),

    eyes_half: wrapSvg(`
      <path d="M180 220 Q208 206 236 216" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round" />
      <path d="M276 216 Q304 206 332 220" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round" />
      <path d="M186 244 Q210 232 234 244 Q210 256 186 244 Z" fill="#fcf7eb" stroke="${INK}" stroke-width="8" stroke-linejoin="round" />
      <circle cx="212" cy="244" r="6.5" fill="${INK}" />
      <path d="M184 238 Q210 242 236 238" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round" />
      <path d="M278 244 Q302 232 326 244 Q302 256 278 244 Z" fill="#fcf7eb" stroke="${INK}" stroke-width="8" stroke-linejoin="round" />
      <circle cx="304" cy="244" r="6.5" fill="${INK}" />
      <path d="M276 238 Q302 242 328 238" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round" />
    `),

    eyes_closed: wrapSvg(`
      <path d="M180 226 Q208 214 236 224" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round" />
      <path d="M276 224 Q304 214 332 226" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round" />
      <path d="M184 246 Q210 262 236 246" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round" />
      <path d="M276 246 Q302 262 328 246" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round" />
    `),

    mouth_closed: wrapSvg(`
      <path d="M214 344 Q256 356 298 342" fill="none" stroke="${INK}" stroke-width="9.5" stroke-linecap="round" />
      <path d="M242 362 Q256 367 270 362" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round" />
    `),

    mouth_small_o: wrapSvg(`
      <ellipse cx="256" cy="348" rx="18" ry="20" fill="#6b262a" stroke="${INK}" stroke-width="9" />
      <path d="M246 358 Q256 352 266 358" fill="none" stroke="#c95b58" stroke-width="7" stroke-linecap="round" />
    `),

    mouth_mid_ah: wrapSvg(`
      <path d="M214 336 Q256 332 298 336 Q296 376 256 378 Q216 376 214 336 Z"
            fill="#6b262a" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
      <path d="M226 340 L286 340 L282 350 L230 350 Z" fill="#f9f2e3" />
      <ellipse cx="256" cy="368" rx="22" ry="9" fill="#c95b58" />
    `),

    mouth_wide_ee: wrapSvg(`
      <path d="M204 340 Q256 330 308 340 Q302 366 256 368 Q210 366 204 340 Z"
            fill="#6b262a" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
      <path d="M216 342 L296 342 L292 352 L220 352 Z" fill="#f9f2e3" />
    `),

    leftUpperArm: wrapSvg(`
      <defs>
        <clipPath id="luaClip">
          <path d="M206 72 Q256 46 306 72 L318 418 Q256 446 194 418 Z" />
        </clipPath>
      </defs>
      <path d="M206 72 Q256 46 306 72 L318 418 Q256 446 194 418 Z"
            fill="${p.upperSleeve}" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <g clip-path="url(#luaClip)">
        <path d="M258 60 L324 60 L324 446 L264 446 Z" fill="${p.upperSleeveShadow}" />
        ${armStippleL}
      </g>
      <path d="M224 190 Q256 206 292 192" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
    `),

    leftLowerArm: wrapSvg(`
      <path d="M212 66 Q256 48 300 66 L306 322 Q256 340 206 322 Z"
            fill="${p.lowerSleeve}" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <path d="M196 296 Q256 312 316 296 L316 342 Q256 358 196 342 Z"
            fill="${p.cuff}" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
      <path d="M218 340 L294 340 Q314 390 292 438 Q256 462 216 436 Q198 394 218 340 Z"
            fill="${p.skin}" stroke="${INK}" stroke-width="10" stroke-linejoin="round" />
      <path d="M240 396 L240 434 M262 400 L262 438 M282 394 L280 428"
            fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" />
    `),

    rightUpperArm: wrapSvg(`
      <defs>
        <clipPath id="ruaClip">
          <path d="M206 72 Q256 46 306 72 L318 418 Q256 446 194 418 Z" />
        </clipPath>
      </defs>
      <path d="M206 72 Q256 46 306 72 L318 418 Q256 446 194 418 Z"
            fill="${p.upperSleeve}" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <g clip-path="url(#ruaClip)">
        <path d="M190 60 L254 60 L254 446 L190 446 Z" fill="${p.upperSleeveShadow}" />
        ${armStippleR}
      </g>
      <path d="M222 210 Q256 226 290 212" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" />
    `),

    rightLowerArm: wrapSvg(`
      <path d="M212 66 Q256 48 300 66 L306 312 Q256 330 206 312 Z"
            fill="${p.lowerSleeve}" stroke="${INK}" stroke-width="11" stroke-linejoin="round" />
      <path d="M196 286 Q256 302 316 286 L316 332 Q256 348 196 332 Z"
            fill="${p.cuff}" stroke="${INK}" stroke-width="9" stroke-linejoin="round" />
      <path d="M214 330 L296 330 L314 388 Q304 426 276 426 L266 476 Q252 486 238 474 L234 426 Q204 422 200 384 Z"
            fill="${p.skin}" stroke="${INK}" stroke-width="10" stroke-linejoin="round" />
      <path d="M266 390 Q284 396 298 390 M238 438 Q252 442 264 438"
            fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" />
    `),
  };
}

function hexToRgbTriplet(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildFallbackDataTexture(key: PuppetPartKey, castId: PuppetCastId): THREE.DataTexture {
  const p = CAST_PALETTES[castId];
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const fillColor = key.includes('nose')
    ? hexToRgbTriplet(p.nose)
    : key.includes('head')
      ? hexToRgbTriplet(p.skin)
      : key.includes('UpperArm')
        ? hexToRgbTriplet(p.upperSleeve)
        : key.includes('eyes') || key.includes('mouth')
          ? [21, 17, 25]
          : hexToRgbTriplet(p.tunic);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const inside = nx * nx * 1.4 + ny * ny * 1.1 < 0.72;
      const idx = (y * size + x) * 4;
      data[idx + 0] = fillColor[0];
      data[idx + 1] = fillColor[1];
      data[idx + 2] = fillColor[2];
      data[idx + 3] = inside ? 255 : 0;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts every authored SVG part string for `castId` into crisp 512x512 Three.js CanvasTextures.
 */
export function createHeroPuppetTexturePack(
  onReady?: () => void,
  castId: PuppetCastId = 'monk'
): PuppetSvgTexturePack {
  const svgs = buildHeroPuppetSvgMap(castId);
  const keys = Object.keys(svgs) as PuppetPartKey[];
  const textures = {} as Record<PuppetPartKey, THREE.Texture>;

  const hasBrowserDom =
    typeof document !== 'undefined' && typeof Image !== 'undefined';

  if (!hasBrowserDom) {
    for (const key of keys) {
      textures[key] = buildFallbackDataTexture(key, castId);
    }
    return {
      castId,
      svgs,
      textures,
      dispose() {
        for (const key of keys) textures[key].dispose();
      },
    };
  }

  let pending = keys.length;
  for (const key of keys) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    textures[key] = tex;

    const svgUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgs[key])}`;
    const img = new Image();
    img.onload = () => {
      if (ctx) {
        ctx.clearRect(0, 0, 512, 512);
        ctx.drawImage(img, 0, 0, 512, 512);
        tex.needsUpdate = true;
      }
      pending--;
      if (pending <= 0) {
        onReady?.();
      }
    };
    img.onerror = () => {
      pending--;
      if (pending <= 0) {
        onReady?.();
      }
    };
    img.src = svgUri;
  }

  return {
    castId,
    svgs,
    textures,
    dispose() {
      for (const key of keys) {
        textures[key].dispose();
      }
    },
  };
}
