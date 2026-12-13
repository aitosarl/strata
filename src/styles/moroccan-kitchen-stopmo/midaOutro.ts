import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clamp, mulberry32 } from '../../ink_engine/prng';
import { buildTagineConicalLid } from './environment';
import { buildMoroccanKitchenMaterials } from './materials';
import { MOROCCAN_STOPMO_FPS } from './timeline';

/**
 * Built-in 4-Second "MIDA express Outro" Module (100% watermark-free, 12fps stop-motion, 9:16).
 *
 * Choreography:
 *  - 0.0s–1.2s (Corner Wipe Transition): Reuses the exact `LatheGeometry` terracotta tagine lid
 *    sliding diagonally from the bottom-left corner across the frame in stepped 12fps frames,
 *    wiping cleanly from the kitchen counter into a warm cream studio background (#F6F0E4)
 *    with soft directional lighting.
 *  - 1.2s–2.2s (Logo Snap): Centers the 3D ceramic plate logo (custom PNG/JPEG or procedural
 *    red-and-black Amazigh geometric ceramic plate CanvasTexture fallback) in the upper-middle
 *    frame, popping in across 3 stepped frames (scale 0.7 -> 1.08 -> 1.0) with soft contact
 *    shadow and a crisp `clay_clink` SFX hit at 1.20s.
 *  - 2.2s–4.0s (Brand Typography): Reveals bold dark-espresso (#2B1A12) editorial text directly
 *    below the plate reading "MIDA express" and "@midaexpress" underneath via a clean
 *    stepped horizontal mask wipe.
 */

export const MIDA_OUTRO_DURATION_SEC = 4.0;
export const MIDA_OUTRO_WIPE_END_SEC = 1.2;
export const MIDA_OUTRO_LOGO_SNAP_SEC = 1.2;
export const MIDA_OUTRO_TYPO_START_SEC = 2.2;
export const MIDA_OUTRO_CREAM_BG = '#F6F0E4';
export const MIDA_OUTRO_ESPRESSO_INK = '#2B1A12';

export interface MidaOutroRenderOptions {
  stepSnapEnabled?: boolean;
  stepSnapFps?: number;
  microJitterEnabled?: boolean;
  microJitterMm?: number;
}

export interface MidaOutroRendererHandle {
  readonly width: number;
  readonly height: number;
  setCustomLogoDataUrl(dataUrl: string | null): Promise<void>;
  compositeFrame(
    ctx2d: CanvasRenderingContext2D,
    kitchenSource: CanvasImageSource | null,
    outroTimeSec: number,
    options?: MidaOutroRenderOptions
  ): void;
  dispose(): void;
}

let cachedAmazighPreviewUrl: string | null = null;

/**
 * Generates a 512×512 procedural red-and-black Amazigh geometric ceramic plate CanvasTexture
 * fallback on warm glazed Moroccan ivory stoneware.
 */
export function createAmazighPlateCanvas(size = 512, seed = 104729): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rand = mulberry32(seed ^ 0x62a91f4d);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const R = size * 0.495;

  const CRIMSON = '#B4261E';
  const DEEP_RED = '#8F1C16';
  const CHARCOAL = '#1B1412';
  const IVORY_CENTER = '#FAF4E8';
  const IVORY_RIM = '#EFE4D0';

  // 1. Glazed ivory stoneware base with subtle concentric wheel-turned radial sheen
  const baseGrad = ctx.createRadialGradient(
    cx - size * 0.08,
    cy - size * 0.09,
    size * 0.04,
    cx,
    cy,
    R
  );
  baseGrad.addColorStop(0, IVORY_CENTER);
  baseGrad.addColorStop(0.66, '#F5ECDC');
  baseGrad.addColorStop(0.88, IVORY_RIM);
  baseGrad.addColorStop(1, '#DFCBB1');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle hand-thrown stoneware wheel rings & fine ceramic clay flecks
  ctx.save();
  for (let r = 18; r < R; r += 7) {
    ctx.strokeStyle = `rgba(128, 96, 68, ${0.025 + rand() * 0.025})`;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 420; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * R * 0.96;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad;
    ctx.fillStyle =
      rand() > 0.5 ? `rgba(45, 30, 22, ${0.04 + rand() * 0.06})` : `rgba(176, 48, 36, ${0.03 + rand() * 0.04})`;
    ctx.fillRect(px, py, 1.3, 1.3);
  }
  ctx.restore();

  const strokeCircle = (radius: number, color: string, lineWidth: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  };

  // 2. Hand-painted red & charcoal outer ceramic rim framing bands
  strokeCircle(R * 0.962, CHARCOAL, size * 0.017);
  strokeCircle(R * 0.922, CRIMSON, size * 0.021);
  strokeCircle(R * 0.878, CHARCOAL, size * 0.009);
  strokeCircle(R * 0.728, CHARCOAL, size * 0.011);
  strokeCircle(R * 0.696, CRIMSON, size * 0.014);
  strokeCircle(R * 0.664, CHARCOAL, size * 0.007);

  // 3. Outer Amazigh geometric sawtooth / triangular chequered border (24 segments)
  const borderSteps = 24;
  const rInner = R * 0.735;
  const rOuter = R * 0.872;
  const rMid = (rInner + rOuter) * 0.5;
  for (let i = 0; i < borderSteps; i++) {
    const a0 = (i / borderSteps) * Math.PI * 2;
    const a1 = ((i + 1) / borderSteps) * Math.PI * 2;
    const aMid = (a0 + a1) * 0.5;

    // Outward-pointing crimson/charcoal alternating triangle
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a0) * rInner, cy + Math.sin(a0) * rInner);
    ctx.lineTo(cx + Math.cos(aMid) * rOuter, cy + Math.sin(aMid) * rOuter);
    ctx.lineTo(cx + Math.cos(a1) * rInner, cy + Math.sin(a1) * rInner);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? CRIMSON : CHARCOAL;
    ctx.fill();
    ctx.strokeStyle = CHARCOAL;
    ctx.lineWidth = size * 0.0045;
    ctx.stroke();

    // Inner diamond dot inside each alternating triangle
    ctx.beginPath();
    ctx.arc(cx + Math.cos(aMid) * (rInner + (rOuter - rInner) * 0.34), cy + Math.sin(aMid) * (rInner + (rOuter - rInner) * 0.34), size * 0.0075, 0, Math.PI * 2);
    ctx.fillStyle = IVORY_CENTER;
    ctx.fill();

    // Inverted mini triangle in the upper valley
    const aNextMid = a1 + (a1 - a0) * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(aMid) * rOuter, cy + Math.sin(aMid) * rOuter);
    ctx.lineTo(cx + Math.cos(a1) * rMid, cy + Math.sin(a1) * rMid);
    ctx.lineTo(cx + Math.cos(aNextMid) * rOuter, cy + Math.sin(aNextMid) * rOuter);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? CHARCOAL : DEEP_RED;
    ctx.fill();
  }

  // 4. Eight-pointed Berber star & Amazigh diamond lozenge medallion in the center well
  const drawDiamond = (angle: number, dist: number, len: number, wid: number, fill: string, stroke: string) => {
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * dist, cy + Math.sin(angle) * dist);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(len * 0.5, 0);
    ctx.lineTo(0, wid * 0.5);
    ctx.lineTo(-len * 0.5, 0);
    ctx.lineTo(0, -wid * 0.5);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = size * 0.0055;
    ctx.stroke();
    ctx.restore();
  };

  // Radiating 8-fold Amazigh lozenge petals
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    const isCardinal = k % 2 === 0;
    drawDiamond(
      ang,
      R * 0.44,
      R * (isCardinal ? 0.36 : 0.29),
      R * (isCardinal ? 0.145 : 0.115),
      isCardinal ? CRIMSON : CHARCOAL,
      CHARCOAL
    );

    // Fine cross-hatch interior diamond
    drawDiamond(
      ang,
      R * 0.44,
      R * (isCardinal ? 0.16 : 0.12),
      R * (isCardinal ? 0.062 : 0.048),
      IVORY_CENTER,
      CHARCOAL
    );

    // Crisp Amazigh chevron fork & triple dots between petals
    const midAng = ang + Math.PI / 8;
    const dotR = R * 0.56;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(midAng) * dotR, cy + Math.sin(midAng) * dotR, size * 0.011, 0, Math.PI * 2);
    ctx.fillStyle = CRIMSON;
    ctx.fill();
    ctx.strokeStyle = CHARCOAL;
    ctx.lineWidth = size * 0.0035;
    ctx.stroke();
  }

  // Central concentric Amazigh diamond & geometric rosette (bold clean focal mark)
  ctx.save();
  ctx.translate(cx, cy);
  for (let layer = 0; layer < 2; layer++) {
    ctx.rotate(layer === 0 ? 0 : Math.PI / 4);
    const s = R * (layer === 0 ? 0.255 : 0.215);
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s, 0);
    ctx.lineTo(0, s);
    ctx.lineTo(-s, 0);
    ctx.closePath();
    ctx.fillStyle = layer === 0 ? CHARCOAL : CRIMSON;
    ctx.fill();
    ctx.strokeStyle = IVORY_CENTER;
    ctx.lineWidth = size * 0.006;
    ctx.stroke();
  }
  // Innermost ivory + charcoal geometric eye
  const innerS = R * 0.115;
  ctx.beginPath();
  ctx.moveTo(0, -innerS);
  ctx.lineTo(innerS, 0);
  ctx.lineTo(0, innerS);
  ctx.lineTo(-innerS, 0);
  ctx.closePath();
  ctx.fillStyle = IVORY_CENTER;
  ctx.fill();
  ctx.strokeStyle = CHARCOAL;
  ctx.lineWidth = size * 0.007;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, R * 0.042, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON;
  ctx.fill();
  ctx.strokeStyle = CHARCOAL;
  ctx.lineWidth = size * 0.005;
  ctx.stroke();
  ctx.restore();

  return canvas;
}

/**
 * Returns a cached PNG data URL of the procedural Amazigh geometric ceramic plate
 * for previewing inside the Moroccan Style tab UI.
 */
export function getAmazighPlatePreviewDataUrl(): string {
  if (cachedAmazighPreviewUrl) return cachedAmazighPreviewUrl;
  const c = createAmazighPlateCanvas(256, 104729);
  cachedAmazighPreviewUrl = c.toDataURL('image/png');
  return cachedAmazighPreviewUrl;
}

/**
 * Draws an uploaded PNG/JPEG logo cleanly centered onto a glazed circular ceramic plate texture
 * so user logos blend seamlessly onto the 3D LatheGeometry ceramic plate mesh.
 */
function createCustomPlateLogoCanvas(img: HTMLImageElement, size = 512): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const cx = size * 0.5;
  const cy = size * 0.5;
  const R = size * 0.495;

  // Warm glazed ivory ceramic backing so transparent PNGs sit naturally on stoneware
  const grad = ctx.createRadialGradient(cx - size * 0.08, cy - size * 0.08, size * 0.04, cx, cy, R);
  grad.addColorStop(0, '#FAF4E8');
  grad.addColorStop(0.85, '#F2E7D4');
  grad.addColorStop(1, '#E2D0B7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fit uploaded image cleanly inside the circular ceramic plate face
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
  ctx.clip();

  const iw = Math.max(1, img.naturalWidth || img.width);
  const ih = Math.max(1, img.naturalHeight || img.height);
  const targetDiameter = R * 1.92;
  const scale = Math.max(targetDiameter / iw, targetDiameter / ih);
  const drawW = iw * scale;
  const drawH = ih * scale;
  ctx.drawImage(img, cx - drawW * 0.5, cy - drawH * 0.5, drawW, drawH);
  ctx.restore();

  return canvas;
}

/**
 * Builds a hand-thrown 3D glazed ceramic display plate (`LatheGeometry` rim + flat UV-mapped face
 * + soft directional contact shadow disc) oriented toward the camera.
 */
function buildMidaCeramicPlate(
  faceTexture: THREE.Texture
): {
  group: THREE.Group;
  faceMaterial: THREE.MeshPhysicalMaterial;
  shadowMaterial: THREE.MeshBasicMaterial;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'mida_express_ceramic_plate';

  // 1. Hand-thrown stoneware ceramic plate rim & body (revolved around Y, then rotated to face +Z)
  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.002, -0.022),
    new THREE.Vector2(0.085, -0.022), // Foot ring back
    new THREE.Vector2(0.115, -0.017),
    new THREE.Vector2(0.148, -0.006),
    new THREE.Vector2(0.164, 0.006), // Rolled glazed outer rim
    new THREE.Vector2(0.162, 0.013),
    new THREE.Vector2(0.153, 0.012), // Inner lip edge
    new THREE.Vector2(0.142, 0.004),
    new THREE.Vector2(0.002, 0.002),
  ];
  const rimGeo = new THREE.LatheGeometry(rimProfile, 64);
  rimGeo.rotateX(Math.PI / 2); // Face +Z toward camera
  rimGeo.computeVertexNormals();

  const rimMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4ead8,
    roughness: 0.34,
    metalness: 0.0,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
  });
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.name = 'mida_plate_ceramic_rim';
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  group.add(rimMesh);

  // 2. Planar UV-mapped glazed ceramic face disc (exact 1:1 circular projection for Amazigh art or uploaded PNG/JPEG)
  const faceGeo = new THREE.CircleGeometry(0.157, 64);
  const faceMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: faceTexture,
    roughness: 0.26,
    metalness: 0.0,
    clearcoat: 0.62,
    clearcoatRoughness: 0.18,
  });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.name = 'mida_plate_logo_face';
  faceMesh.position.z = 0.0115;
  faceMesh.receiveShadow = true;
  group.add(faceMesh);

  // 3. Soft radial studio contact shadow right behind/beneath the plate on the cream backdrop
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sCtx = shadowCanvas.getContext('2d');
  if (sCtx) {
    const sg = sCtx.createRadialGradient(128, 128, 18, 128, 128, 124);
    sg.addColorStop(0, 'rgba(43, 26, 18, 0.30)');
    sg.addColorStop(0.52, 'rgba(43, 26, 18, 0.16)');
    sg.addColorStop(0.78, 'rgba(43, 26, 18, 0.05)');
    sg.addColorStop(1, 'rgba(43, 26, 18, 0.0)');
    sCtx.fillStyle = sg;
    sCtx.fillRect(0, 0, 256, 256);
  }
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  const shadowGeo = new THREE.PlaneGeometry(0.42, 0.42);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.name = 'mida_plate_contact_shadow';
  // Slight lower-right offset matching soft upper-left directional studio key light
  shadowMesh.position.set(0.016, -0.022, -0.026);
  group.add(shadowMesh);

  return {
    group,
    faceMaterial: faceMat,
    shadowMaterial: shadowMat,
    dispose() {
      rimGeo.dispose();
      rimMat.dispose();
      faceGeo.dispose();
      faceMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
    },
  };
}

/**
 * Draws the warm cream studio background (#F6F0E4) with subtle soft directional studio falloff.
 */
function fillWarmCreamStudioBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  ctx.fillStyle = MIDA_OUTRO_CREAM_BG;
  ctx.fillRect(0, 0, w, h);

  // Soft upper-left directional warm studio glow & delicate lower-right studio falloff
  const studioGrad = ctx.createRadialGradient(
    w * 0.34,
    h * 0.28,
    w * 0.06,
    w * 0.52,
    h * 0.56,
    Math.max(w, h) * 0.82
  );
  studioGrad.addColorStop(0, 'rgba(255, 252, 245, 0.62)');
  studioGrad.addColorStop(0.55, 'rgba(246, 240, 228, 0.0)');
  studioGrad.addColorStop(1, 'rgba(214, 198, 174, 0.36)');
  ctx.fillStyle = studioGrad;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Renders the 2.2s–4.0s MIDA express brand typography directly below the ceramic plate
 * via a crisp stepped 12fps horizontal mask wipe (zero watermarks, dark-espresso #2B1A12).
 */
function drawMidaBrandTypography(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stepT: number
): void {
  if (stepT < MIDA_OUTRO_TYPO_START_SEC - 0.001) return;

  const isVertical = h >= w;
  const cx = w * 0.5;
  // Positioned directly below the upper-middle plate, well above the 28% Shorts bottom safe margin
  const titleY = isVertical ? h * 0.595 : h * 0.675;
  const dividerY = titleY + (isVertical ? h * 0.032 : h * 0.044);
  const handleY = dividerY + (isVertical ? h * 0.036 : h * 0.052);

  // Stepped horizontal mask-wipe progress
  const titleWipeRaw = clamp((stepT - 2.2) / 0.68, 0, 1);
  const titleWipe = titleWipeRaw * titleWipeRaw * (3 - 2 * titleWipeRaw);

  const handleWipeRaw = clamp((stepT - 2.55) / 0.62, 0, 1);
  const handleWipe = handleWipeRaw * handleWipeRaw * (3 - 2 * handleWipeRaw);

  const dividerWipe = clamp((stepT - 2.42) / 0.42, 0, 1);

  const titleFontSize = Math.round(isVertical ? w * 0.094 : h * 0.095);
  const expressFontSize = Math.round(titleFontSize * 0.88);
  const handleFontSize = Math.round(isVertical ? w * 0.041 : h * 0.042);

  // Measure combined "MIDA express" wordmark for pixel-exact centering
  const midaText = 'MIDA';
  const expressText = 'express';
  const midaFont = `800 ${titleFontSize}px "Georgia", "Times New Roman", serif`;
  const expressFont = `italic 600 ${expressFontSize}px "Georgia", "Times New Roman", serif`;

  ctx.save();
  ctx.textBaseline = 'middle';

  ctx.font = midaFont;
  const midaW = ctx.measureText(midaText).width;
  const gapW = titleFontSize * 0.22;
  ctx.font = expressFont;
  const expressW = ctx.measureText(expressText).width;
  const totalWordmarkW = midaW + gapW + expressW;
  const wordmarkLeft = cx - totalWordmarkW * 0.5;

  // 1. Horizontal mask-wipe reveal for "MIDA express"
  if (titleWipe > 0.001) {
    const pad = Math.round(titleFontSize * 0.35);
    const clipW = (totalWordmarkW + pad * 2) * titleWipe;

    ctx.save();
    ctx.beginPath();
    ctx.rect(wordmarkLeft - pad, titleY - titleFontSize * 0.85, clipW, titleFontSize * 1.7);
    ctx.clip();

    ctx.fillStyle = MIDA_OUTRO_ESPRESSO_INK;
    ctx.textAlign = 'left';
    ctx.font = midaFont;
    ctx.fillText(midaText, wordmarkLeft, titleY);

    ctx.font = expressFont;
    ctx.fillText(expressText, wordmarkLeft + midaW + gapW, titleY + titleFontSize * 0.03);
    ctx.restore();
  }

  // 2. Crisp editorial hairline divider expanding from left under the wordmark
  if (dividerWipe > 0.001) {
    const lineW = Math.round(totalWordmarkW * 0.34);
    const lineLeft = cx - lineW * 0.5;
    ctx.fillStyle = 'rgba(43, 26, 18, 0.32)';
    ctx.fillRect(lineLeft, dividerY, lineW * dividerWipe, Math.max(1.5, w * 0.0028));
  }

  // 3. Horizontal mask-wipe reveal for "@midaexpress"
  if (handleWipe > 0.001) {
    const handleText = '@midaexpress';
    const handleFont = `600 ${handleFontSize}px "Inter", "Helvetica Neue", system-ui, sans-serif`;
    ctx.font = handleFont;
    const tracking = Math.round(handleFontSize * 0.11);

    // Compute exact tracked width
    let trackedW = 0;
    for (let i = 0; i < handleText.length; i++) {
      trackedW += ctx.measureText(handleText[i]).width + (i < handleText.length - 1 ? tracking : 0);
    }
    const handleLeft = cx - trackedW * 0.5;
    const pad = Math.round(handleFontSize * 0.4);
    const clipW = (trackedW + pad * 2) * handleWipe;

    ctx.save();
    ctx.beginPath();
    ctx.rect(handleLeft - pad, handleY - handleFontSize * 0.9, clipW, handleFontSize * 1.8);
    ctx.clip();

    ctx.fillStyle = 'rgba(43, 26, 18, 0.84)';
    ctx.textAlign = 'left';
    let cursorX = handleLeft;
    for (let i = 0; i < handleText.length; i++) {
      const ch = handleText[i];
      ctx.fillText(ch, cursorX, handleY);
      cursorX += ctx.measureText(ch).width + tracking;
    }
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Creates a self-contained Three.js + 2D Canvas compositor for the 4-second MIDA express Outro.
 * Reuses the existing `LatheGeometry` terracotta tagine lid and renders the 3D ceramic plate
 * logo with soft directional studio lighting, transparent alpha compositing, and clean disposal.
 */
export function createMidaOutroRenderer(config?: {
  width?: number;
  height?: number;
  seed?: number;
  logoDataUrl?: string | null;
}): MidaOutroRendererHandle {
  const width = Math.max(180, Math.round(config?.width ?? 720));
  const height = Math.max(180, Math.round(config?.height ?? 1280));
  const seed = config?.seed ?? 104729;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();

  // Soft studio environment map for subtle glazed ceramic clearcoat highlights
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.22;
  pmrem.dispose();

  // Warm minimalistic directional studio lighting
  const hemiLight = new THREE.HemisphereLight(0xfff9f0, 0xd8c8b4, 1.05);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff3e0, 1.55);
  keyLight.position.set(-0.85, 1.15, 1.45);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xffe7c8, 0.55);
  rimLight.position.set(1.05, 0.45, 0.75);
  scene.add(rimLight);

  const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 10);
  camera.position.set(0, 0, 1.38);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  // Reuse the EXACT existing LatheGeometry terracotta tagine lid & procedural terracotta materials!
  const moroccanMats = buildMoroccanKitchenMaterials(undefined, seed);
  const terracottaLidMat = (moroccanMats.slots.terracottaClay as THREE.MeshStandardMaterial).clone();
  const tagineLidMesh = buildTagineConicalLid(terracottaLidMat);
  tagineLidMesh.name = 'mida_outro_wipe_tagine_lid';
  const lidGroup = new THREE.Group();
  // Shift lid pivot to its vertical center so diagonal corner sweeps read balanced
  tagineLidMesh.position.y = -0.105;
  lidGroup.add(tagineLidMesh);
  lidGroup.visible = false;
  scene.add(lidGroup);

  // Procedural Amazigh red-and-black geometric ceramic plate fallback texture
  const fallbackCanvas = createAmazighPlateCanvas(512, seed);
  const fallbackTex = new THREE.CanvasTexture(fallbackCanvas);
  fallbackTex.colorSpace = THREE.SRGBColorSpace;
  fallbackTex.anisotropy = 4;
  fallbackTex.needsUpdate = true;

  let customLogoTex: THREE.Texture | null = null;
  let activeLogoDataUrl: string | null = null;

  const plateRig = buildMidaCeramicPlate(fallbackTex);
  plateRig.group.visible = false;
  scene.add(plateRig.group);

  const applyLogoTexture = (tex: THREE.Texture) => {
    plateRig.faceMaterial.map = tex;
    plateRig.faceMaterial.needsUpdate = true;
  };

  const setCustomLogoDataUrl = async (dataUrl: string | null): Promise<void> => {
    const normalized = dataUrl && dataUrl.trim().length > 0 ? dataUrl.trim() : null;
    if (normalized === activeLogoDataUrl) return;
    activeLogoDataUrl = normalized;

    if (!normalized) {
      if (customLogoTex) {
        customLogoTex.dispose();
        customLogoTex = null;
      }
      applyLogoTexture(fallbackTex);
      return;
    }

    await new Promise<void>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const plateCanvas = createCustomPlateLogoCanvas(img, 512);
        const nextTex = new THREE.CanvasTexture(plateCanvas);
        nextTex.colorSpace = THREE.SRGBColorSpace;
        nextTex.anisotropy = 4;
        nextTex.needsUpdate = true;

        if (customLogoTex) {
          customLogoTex.dispose();
        }
        customLogoTex = nextTex;
        applyLogoTexture(nextTex);
        resolve();
      };
      img.onerror = () => {
        applyLogoTexture(fallbackTex);
        resolve();
      };
      img.src = normalized;
    });
  };

  if (config?.logoDataUrl) {
    void setCustomLogoDataUrl(config.logoDataUrl);
  }

  const isVertical = height >= width;
  // Upper-middle frame placement for the ceramic plate logo
  const plateBaseY = isVertical ? 0.118 : 0.072;
  const plateBaseScale = isVertical ? 0.96 : 0.86;

  const compositeFrame = (
    ctx2d: CanvasRenderingContext2D,
    kitchenSource: CanvasImageSource | null,
    outroTimeSec: number,
    options?: MidaOutroRenderOptions
  ): void => {
    const clampedT = clamp(outroTimeSec, 0, MIDA_OUTRO_DURATION_SEC);
    const stepSnapEnabled = options?.stepSnapEnabled ?? true;
    const effFps = stepSnapEnabled
      ? Math.max(8, Math.min(24, Math.round(options?.stepSnapFps ?? MOROCCAN_STOPMO_FPS)))
      : 30;
    const stepIdx = Math.floor(clampedT * effFps);
    const stepT = stepIdx / effFps;
    const jitterAmp =
      (options?.microJitterEnabled ?? true)
        ? clamp(options?.microJitterMm ?? 1.5, 0, 3) * 0.00055
        : 0;

    // ------------------------------------------------------------------
    // PHASE 1: 0.0s–1.2s — Diagonal Corner Wipe with LatheGeometry Tagine Lid
    // ------------------------------------------------------------------
    if (clampedT < MIDA_OUTRO_WIPE_END_SEC) {
      const uWipe = clamp(stepT / MIDA_OUTRO_WIPE_END_SEC, 0, 1);
      // Crisp stepped ease-in-out
      const eWipe = uWipe * uWipe * (3 - 2 * uWipe);

      // Base layer: live / frozen Moroccan kitchen counter frame
      if (kitchenSource) {
        ctx2d.drawImage(kitchenSource, 0, 0, width, height);
      } else {
        ctx2d.fillStyle = '#2A1D15';
        ctx2d.fillRect(0, 0, width, height);
      }

      // Diagonal wipe curtain revealing the minimalistic warm cream studio (#F6F0E4)
      // Sweeps from bottom-left (0, H) diagonally across to top-right (W, 0)
      const diagLen = width + height;
      const sweepOffset = -diagLen * 0.14 + eWipe * diagLen * 1.28;
      // Line equation: x + (height - y) <= sweepOffset  ==>  y >= height + x - sweepOffset
      ctx2d.save();
      ctx2d.beginPath();
      ctx2d.moveTo(0, height);
      ctx2d.lineTo(0, height - sweepOffset);
      ctx2d.lineTo(sweepOffset, height);
      ctx2d.closePath();
      ctx2d.clip();
      fillWarmCreamStudioBackground(ctx2d, width, height);
      ctx2d.restore();

      // Subtle soft warm shadow cast just ahead of the terracotta lid's wipe edge
      ctx2d.save();
      ctx2d.beginPath();
      ctx2d.moveTo(0, height - sweepOffset);
      ctx2d.lineTo(sweepOffset, height);
      ctx2d.strokeStyle = 'rgba(43, 26, 18, 0.22)';
      ctx2d.lineWidth = Math.max(18, width * 0.045);
      ctx2d.stroke();
      ctx2d.restore();

      // Position & step-rotate the 3D LatheGeometry terracotta tagine lid across the diagonal
      plateRig.group.visible = false;
      lidGroup.visible = true;

      const xSpan = isVertical ? 0.56 : 0.88;
      const ySpan = isVertical ? 0.72 : 0.56;
      const lidX = -xSpan + eWipe * (xSpan * 2.04);
      const lidY = -ySpan + eWipe * (ySpan * 2.04);

      const jRand = mulberry32((seed ^ (stepIdx * 2654435761)) >>> 0);
      const jx = (jRand() - 0.5) * 2 * jitterAmp;
      const jy = (jRand() - 0.5) * 2 * jitterAmp;

      const lidScale = isVertical ? 2.55 : 2.25;
      lidGroup.position.set(lidX + jx, lidY + jy, 0.22);
      lidGroup.scale.setScalar(lidScale);
      // Diagonal sweeping tilt showing conical profile, throwing rings, notched clay band & finial knob
      lidGroup.rotation.set(
        0.38 - eWipe * 0.12,
        0.55 + eWipe * 0.72,
        -0.74 + eWipe * 0.14
      );

      renderer.clear();
      renderer.render(scene, camera);
      ctx2d.drawImage(renderer.domElement, 0, 0, width, height);
      return;
    }

    // ------------------------------------------------------------------
    // PHASE 2 & 3: 1.2s–4.0s — Warm Cream Studio + 3-Frame Ceramic Plate Snap + Brand Typography
    // ------------------------------------------------------------------
    fillWarmCreamStudioBackground(ctx2d, width, height);

    lidGroup.visible = false;
    plateRig.group.visible = true;

    // Exact 3-stepped-frame pop-in at 1.2s: scale 0.7 -> 1.08 -> 1.0
    const snapLocalSec = Math.max(0, clampedT - MIDA_OUTRO_LOGO_SNAP_SEC);
    const snapStep = Math.floor(snapLocalSec * effFps);
    const snapScale = snapStep <= 0 ? 0.7 : snapStep === 1 ? 1.08 : 1.0;
    const snapTiltZ = snapStep <= 0 ? -0.06 : snapStep === 1 ? 0.025 : 0.0;

    // Gentle tactile 12fps handmade settle jitter during the pop-in (still crisp and steady afterward)
    let jx = 0;
    let jy = 0;
    if (snapStep <= 4 && jitterAmp > 0) {
      const jRand = mulberry32((seed ^ ((stepIdx + 97) * 1597334677)) >>> 0);
      jx = (jRand() - 0.5) * jitterAmp * 1.1;
      jy = (jRand() - 0.5) * jitterAmp * 1.1;
    }

    const finalScale = plateBaseScale * snapScale;
    plateRig.group.position.set(jx, plateBaseY + jy, 0);
    plateRig.group.scale.setScalar(finalScale);
    plateRig.group.rotation.set(-0.04, 0.025, snapTiltZ);

    // Shadow deepens as the plate snaps into place
    plateRig.shadowMaterial.opacity = snapStep <= 0 ? 0.45 : snapStep === 1 ? 0.96 : 0.88;

    renderer.clear();
    renderer.render(scene, camera);
    ctx2d.drawImage(renderer.domElement, 0, 0, width, height);

    // Phase 3 (2.2s–4.0s): Dark-espresso (#2B1A12) editorial typography via horizontal mask wipe
    drawMidaBrandTypography(ctx2d, width, height, stepT);
  };

  return {
    width,
    height,
    setCustomLogoDataUrl,
    compositeFrame,
    dispose() {
      if (customLogoTex) {
        customLogoTex.dispose();
        customLogoTex = null;
      }
      fallbackTex.dispose();
      plateRig.dispose();
      tagineLidMesh.geometry.dispose();
      terracottaLidMat.dispose();
      moroccanMats.dispose();
      envTex.dispose();
      renderer.dispose();
    },
  };
}
