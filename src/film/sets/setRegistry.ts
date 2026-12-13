import * as THREE from 'three';
import {
  clamp,
  mulberry32,
  type FilmSetBuilder,
  type FilmSetId,
  type FilmSetParams,
} from '../types';
import {
  loadHeroGlbOrFallback,
  type LoadedHeroAsset,
} from '../assets/heroGlbLoader';
import { PbrTextureFactory } from '../materials/pbrTextureFactory';
import {
  buildArchivalClock,
  buildArticulatedSilhouette,
  buildBaikonurN1Pad,
  buildBankersDeskLamp,
  buildCheatCardsSet,
  buildCrtTerminal,
  buildPodstakannikTeaGlass,
  buildRotaryTelephone,
  buildWallPhotoBoard,
  buildWalnutArchitectDesk,
  createGeometryRegistry,
  makeBeveledExtrude,
  makeVolumetricBeamCone,
  type GeometryRegistry,
} from '../geometry/proceduralKit';

// ============================================================================
// SIX PARAMETERIZED CINEMA-GRADE DOCUMENTARY SETS (`src/film/sets/setRegistry.ts`)
// Look-Dev Architecture:
//  1. Separated procedural sub-assemblies via `proceduralKit.ts` (zero bare boxes)
//  2. Deterministic 4K (--master) / 1K (--draft) PBR maps via `pbrTextureFactory.ts`
//     (zero flat solid-color materials; >=0.25 roughness separation; rule 11 compliant)
//  3. Motivated real Three.js lights (decay = 2, 2048x2048 PCFSoftShadowMap,
//     3200K warm tungsten vs 6500K cold cyan/slate fill, dedicated rim kickers,
//     custom Fresnel depth-faded volumetric light cones + seeded dust/mist)
//  4. Guardrail 2: environmentIntensity strictly 0.08..0.15 dark interiors, 0.0 Orbit
//  5. Strict GPU disposal on every set switch (flat renderer.info.memory)
// ============================================================================

interface SetResourceScope {
  reg: GeometryRegistry;
  pbr: PbrTextureFactory;
  heroes: LoadedHeroAsset[];
  dispose: (root: THREE.Group) => void;
}

function createSetScope(
  renderer: THREE.WebGLRenderer,
  seed: number,
  textureResolution: 1024 | 2048 | 4096
): SetResourceScope {
  const reg = createGeometryRegistry();
  const pbr = new PbrTextureFactory(renderer, seed, textureResolution);
  const heroes: LoadedHeroAsset[] = [];
  return {
    reg,
    pbr,
    heroes,
    dispose(root: THREE.Group) {
      for (const h of heroes) h.dispose();
      heroes.length = 0;
      reg.dispose();
      pbr.disposeAll();
      root.clear();
    },
  };
}

function configureSoftShadow(
  light: THREE.DirectionalLight | THREE.SpotLight,
  mapSize = 2048,
  bias = -0.00035,
  normalBias = 0.022
): void {
  light.castShadow = true;
  light.shadow.mapSize.set(mapSize, mapSize);
  light.shadow.bias = bias;
  light.shadow.normalBias = normalBias;
  light.shadow.radius = 2.5;
}

/** Deterministic high-contrast archival Baikonur night recon plate for Shot 0.7 thread dive. */
function createBaikonurReconTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const rc = document.createElement('canvas');
  rc.width = 1024;
  rc.height = 640;
  const rctx = rc.getContext('2d')!;

  const g = rctx.createLinearGradient(0, 0, 0, 640);
  g.addColorStop(0, '#07151A');
  g.addColorStop(0.68, '#14333A');
  g.addColorStop(1, '#09100D');
  rctx.fillStyle = g;
  rctx.fillRect(0, 0, 1024, 640);

  // Dual floodlight cones inside recon photo
  const beamL = rctx.createLinearGradient(192, 216, 512, 500);
  beamL.addColorStop(0, 'rgba(242,167,0,0.68)');
  beamL.addColorStop(1, 'rgba(242,167,0,0.0)');
  rctx.fillStyle = beamL;
  rctx.beginPath();
  rctx.moveTo(192, 216);
  rctx.lineTo(620, 440);
  rctx.lineTo(360, 550);
  rctx.closePath();
  rctx.fill();

  const beamR = rctx.createLinearGradient(832, 216, 512, 500);
  beamR.addColorStop(0, 'rgba(255,200,104,0.62)');
  beamR.addColorStop(1, 'rgba(242,167,0,0.0)');
  rctx.fillStyle = beamR;
  rctx.beginPath();
  rctx.moveTo(832, 216);
  rctx.lineTo(664, 550);
  rctx.lineTo(410, 430);
  rctx.closePath();
  rctx.fill();

  // Twin gantry lattice towers
  rctx.strokeStyle = '#4A5D56';
  rctx.lineWidth = 4;
  for (const gx of [350, 630]) {
    rctx.strokeRect(gx, 124, 44, 412);
    for (let y = 156; y < 520; y += 52) {
      rctx.beginPath();
      rctx.moveTo(gx, y);
      rctx.lineTo(gx + 44, y + 40);
      rctx.moveTo(gx + 44, y);
      rctx.lineTo(gx, y + 40);
      rctx.stroke();
    }
  }

  // Full-height N1-L3 conical silhouette + lit golden rim
  rctx.fillStyle = '#1E2A26';
  rctx.beginPath();
  rctx.moveTo(512, 56);
  rctx.lineTo(526, 144);
  rctx.lineTo(588, 532);
  rctx.lineTo(436, 532);
  rctx.lineTo(498, 144);
  rctx.closePath();
  rctx.fill();
  rctx.strokeStyle = '#F2A700';
  rctx.lineWidth = 3;
  rctx.stroke();

  // Ground haze + archival classification footer
  rctx.fillStyle = 'rgba(210,224,220,0.22)';
  rctx.fillRect(0, 504, 1024, 68);
  rctx.fillStyle = '#F2A700';
  rctx.font = 'bold 28px monospace';
  rctx.fillText('BAIKONUR SITE 110 // N1-L3 NIGHT RECON', 36, 608);
  rctx.fillStyle = '#D92B2B';
  rctx.fillText('03:00', 892, 608);

  const tex = new THREE.CanvasTexture(rc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// SET A — ARCHIVAL DESK (`set_a_desk`)
// Guardrail 2: environmentIntensity = 0.11 (predawn chiaroscuro preserved)
// ============================================================================

const SET_A_DESK: FilmSetBuilder = {
  id: 'set_a_desk',
  label: 'Set A · Archival Desk',
  defaultEnvIntensity: 0.11,
  async build(params, ctx) {
    const scope = createSetScope(ctx.renderer, ctx.seed ^ 0xa01, ctx.textureResolution);
    const { reg, pbr } = scope;
    const root = new THREE.Group();
    root.name = 'set_a_desk';

    const era = params.era ?? '1969';
    const isModern = era === '2010' || era === '2026';
    const blindsState = params.blindsState ?? 'predawn';
    const monitorType = params.monitorType ?? (isModern ? 'slim' : 'crt');
    const lampOn = params.lampOn !== false;
    const lampIntensity = params.lampIntensity ?? (blindsState === 'predawn' ? 4.4 : 2.6);
    const propSet = new Set(params.props ?? ['tea_glass', 'second_phone']);
    const deskY = 0.76;

    // 1. Architectural room enclosure with 4K/1K PBR parquet floor, plaster walls, wainscot trim & slatted blinds
    const floorMat = pbr.createMaterial('dark_parquet_floor', { bumpScale: 0.015, repeat: [4, 4] });
    const wallMat = pbr.createMaterial('plaster_wall', { bumpScale: 0.020, repeat: [3, 2] });
    const wainscotMat = pbr.createMaterial('walnut_desk', { bumpScale: 0.012, repeat: [4, 1] });
    const slatMat = pbr.createMaterial('painted_steel_olive', { bumpScale: 0.008 });

    const floor = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(11, 11)), floorMat);
    floor.name = 'room_parquet_floor';
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    root.add(floor);

    const backWall = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(10, 4.8)), wallMat);
    backWall.name = 'room_plaster_back_wall';
    backWall.position.set(0, 2.4, -1.76);
    backWall.receiveShadow = true;
    root.add(backWall);

    // Architectural walnut dado chair-rail + baseboard molding along back wall
    const chairRail = new THREE.Mesh(
      makeBeveledExtrude(reg, 9.6, 0.075, 0.045, 0.006, 0.006, 0.006, 2),
      wainscotMat
    );
    chairRail.position.set(0, 1.02, -1.73);
    chairRail.receiveShadow = true;
    root.add(chairRail);

    const baseboard = new THREE.Mesh(
      makeBeveledExtrude(reg, 9.6, 0.14, 0.036, 0.004, 0.005, 0.005, 1),
      wainscotMat
    );
    baseboard.position.set(0, 0.07, -1.735);
    root.add(baseboard);

    // Recessed left window frame + bevelled Venetian blind slats + backlit cold dawn pane
    const winFrame = new THREE.Group();
    winFrame.name = 'room_venetian_window';
    winFrame.position.set(-2.58, 1.98, -0.45);
    const frameH = 2.12;
    const frameW = 1.92;
    for (const sy of [-frameH * 0.5, frameH * 0.5]) {
      const sill = new THREE.Mesh(
        makeBeveledExtrude(reg, 0.12, 0.08, frameW + 0.14, 0.008, 0.006, 0.006, 2),
        wainscotMat
      );
      sill.position.set(0, sy, 0);
      winFrame.add(sill);
    }
    for (const sz of [-frameW * 0.5, frameW * 0.5]) {
      const jamb = new THREE.Mesh(
        makeBeveledExtrude(reg, 0.12, frameH, 0.08, 0.008, 0.006, 0.006, 2),
        wainscotMat
      );
      jamb.position.set(0, 0, sz);
      winFrame.add(jamb);
    }
    root.add(winFrame);

    const slatGeo = makeBeveledExtrude(reg, 0.028, 0.056, 1.84, 0.002, 0.002, 0.002, 1);
    const blindsInst = new THREE.InstancedMesh(slatGeo, slatMat, 16);
    blindsInst.name = 'window_venetian_slats';
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 16; i++) {
      dummy.position.set(-2.54, 1.04 + i * 0.122, -0.45);
      dummy.rotation.set(0, 0, blindsState === 'predawn' ? 0.36 : 0.16);
      dummy.updateMatrix();
      blindsInst.setMatrixAt(i, dummy.matrix);
    }
    blindsInst.instanceMatrix.needsUpdate = true;
    blindsInst.computeBoundingSphere();
    blindsInst.castShadow = true;
    root.add(blindsInst);

    const winSkyHex =
      blindsState === 'golden' ? 0x8a4e1c : blindsState === 'dawn' ? 0x3b6e72 : 0x16444b;
    const windowBackPane = new THREE.Mesh(
      reg.trackGeo(new THREE.PlaneGeometry(1.88, 2.08)),
      reg.trackMat(new THREE.MeshBasicMaterial({ color: winSkyHex }))
    );
    windowBackPane.rotation.y = Math.PI / 2;
    windowBackPane.position.set(-2.66, 1.98, -0.45);
    root.add(windowBackPane);

    // 2. Separated Bevelled Walnut Architect Desk (grounded at y = 0)
    const desk = buildWalnutArchitectDesk(reg, pbr, deskY);
    root.add(desk);

    // 3. Separated 11-Part Banker's Desk Lamp (grounded flush on deskY)
    const lamp = buildBankersDeskLamp(reg, pbr, lampOn);
    lamp.position.set(-0.76, deskY, -0.24);
    lamp.rotation.y = 0.52;
    root.add(lamp);

    // 4. Separated Archival Desk Clock (03:00 + ticking sweep hand) & Wall Clock on back wall
    const deskClock = buildArchivalClock(reg, pbr, 'desk');
    deskClock.group.position.set(-0.36, deskY, -0.32);
    deskClock.group.rotation.y = 0.28;
    root.add(deskClock.group);

    const wallClock = buildArchivalClock(reg, pbr, 'wall');
    wallClock.group.position.set(-1.68, 2.05, -1.70);
    root.add(wallClock.group);

    // 5. Separated CRT Terminal (or slim modern panel) displaying live deterministic ctx.screenTexture
    const terminal = buildCrtTerminal(reg, pbr, ctx.screenTexture, monitorType);
    terminal.position.set(0.47, deskY, -0.22);
    terminal.rotation.y = -0.34;
    root.add(terminal);

    // 6. Three Separated Slightly Curled Cheat Cards (I, II, III) with red pencil Roman numerals
    const cardMeshes = buildCheatCardsSet(reg, pbr, deskY, ctx.seed);
    const flipTargets = params.cardsFlipped ?? [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      cardMeshes[c].rotation.z = (1 - clamp(flipTargets[c] ?? 0, 0, 1)) * Math.PI;
      root.add(cardMeshes[c]);
    }

    // 7. Photo-border pullback card resting on desk blotter
    const paperMat = pbr.createMaterial('archival_paper', { bumpScale: 0.008 });
    const pullbackMat = pbr.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: ctx.pullbackTexture ?? ctx.screenTexture,
        roughness: 0.44,
        metalness: 0.04,
      })
    );
    const photoCardGroup = new THREE.Group();
    photoCardGroup.name = 'desk_pullback_photo_card';
    photoCardGroup.position.set(-0.08, deskY + 0.008, 0.02);
    photoCardGroup.rotation.y = 0.06;
    const photoBorder = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.32, 0.21, 0.004, 0.003, 0.001, 0.001, 1),
      paperMat
    );
    photoBorder.rotation.x = -Math.PI / 2;
    photoBorder.receiveShadow = true;
    const photoPrint = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(0.28, 0.165)), pullbackMat);
    photoPrint.rotation.x = -Math.PI / 2;
    photoPrint.position.y = 0.004;
    photoCardGroup.add(photoBorder, photoPrint);
    root.add(photoCardGroup);

    // 8. Separated Podstakannik Steaming Tea Glass + Deterministic Steam
    let steamPoints: THREE.Points | null = null;
    let steamBasePos: Float32Array | null = null;
    if (propSet.has('tea_glass')) {
      const tea = buildPodstakannikTeaGlass(reg, pbr);
      tea.position.set(-0.56, deskY, 0.14);
      tea.rotation.y = -0.45;
      root.add(tea);

      const steamCount = 28;
      steamBasePos = new Float32Array(steamCount * 3);
      const steamRng = mulberry32(196977);
      for (let i = 0; i < steamCount; i++) {
        steamBasePos[i * 3] = (steamRng() - 0.5) * 0.036;
        steamBasePos[i * 3 + 1] = steamRng() * 0.28;
        steamBasePos[i * 3 + 2] = (steamRng() - 0.5) * 0.036;
      }
      const steamGeo = reg.trackGeo(new THREE.BufferGeometry());
      steamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(steamBasePos), 3));
      const steamMat = reg.trackMat(
        new THREE.PointsMaterial({
          color: 0xe6dfd0,
          size: 0.028,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        })
      );
      steamPoints = new THREE.Points(steamGeo, steamMat);
      steamPoints.userData.isVolumetricFx = true;
      steamPoints.position.set(-0.56, deskY + 0.115, 0.14);
      root.add(steamPoints);
    }

    // 9. Separated Bakelite Rotary Telephone (with 10-hole wheel + coiled cord)
    if (propSet.has('second_phone')) {
      const phone = buildRotaryTelephone(reg, pbr);
      phone.position.set(0.75, deskY, 0.22);
      phone.rotation.y = -0.62;
      root.add(phone);
    }

    // Optional Geiger Dosimeter hero prop
    if (propSet.has('dosimeter')) {
      const geiger = await loadHeroGlbOrFallback(
        'geiger_counter',
        params.glbAssets?.geiger_counter ? `${ctx.glbBaseUrl}${params.glbAssets.geiger_counter}` : undefined
      );
      scope.heroes.push(geiger);
      geiger.group.position.set(-0.22, deskY, -0.14);
      geiger.group.rotation.y = 0.42;
      root.add(geiger.group);
    }

    // 10. Framed Cork Wall-Photo Board with White-Bordered Curled Photos & Brass Pushpins
    const photoCount = clamp(params.wallPhotoCount ?? (era === '1969' ? 4 : era === '1991' ? 9 : 12), 0, 12);
    let tautThreadMesh: THREE.Mesh | null = null;
    if (photoCount > 0) {
      const board = buildWallPhotoBoard(reg, pbr, photoCount, era, ctx.seed);
      board.position.set(0.08, 1.72, -1.72);
      root.add(board);
    }

    // Shot 0.7 Baikonur Thread Dive: hero pinned Baikonur night recon plate + taut crimson string
    const crimsonMat = pbr.createMaterial('crimson_enamel', { bumpScale: 0.004 });
    if (params.variant === 'baikonur_thread_dive') {
      const heroFrame = new THREE.Mesh(
        makeBeveledExtrude(reg, 0.68, 0.44, 0.014, 0.004, 0.003, 0.003, 1),
        paperMat
      );
      heroFrame.position.set(0.04, 1.62, -1.66);
      heroFrame.castShadow = true;
      root.add(heroFrame);

      const reconTex = pbr.trackExtraTexture(createBaikonurReconTexture(pbr.maxAnisotropy));
      const nightPlate = new THREE.Mesh(
        reg.trackGeo(new THREE.PlaneGeometry(0.62, 0.38)),
        pbr.trackMaterial(
          new THREE.MeshStandardMaterial({
            map: reconTex,
            emissiveMap: reconTex,
            emissive: 0xffffff,
            emissiveIntensity: 0.72,
            roughness: 0.28,
          })
        )
      );
      nightPlate.position.set(0.04, 1.62, -1.648);
      root.add(nightPlate);

      const pinHead = new THREE.Mesh(reg.trackGeo(new THREE.SphereGeometry(0.016, 12, 10)), crimsonMat);
      pinHead.position.set(0.04, 1.78, -1.64);
      root.add(pinHead);

      const threadCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-0.34, deskY + 0.03, 0.14),
          new THREE.Vector3(-0.15, 1.24, -0.76),
          new THREE.Vector3(0.04, 1.76, -1.64),
        ],
        false,
        'catmullrom',
        0.25
      );
      tautThreadMesh = new THREE.Mesh(
        reg.trackGeo(new THREE.TubeGeometry(threadCurve, 28, 0.0052, 8, false)),
        pbr.createMaterial('crimson_enamel', { emissive: 0x6a1111, emissiveIntensity: 0.45 })
      );
      root.add(tautThreadMesh);

      const boardSpot = new THREE.SpotLight(0xffbe6b, 14.0, 5.5, Math.PI * 0.26, 0.54, 2.0);
      boardSpot.position.set(-0.35, 2.25, -0.45);
      boardSpot.target.position.set(0.04, 1.62, -1.66);
      root.add(boardSpot, boardSpot.target);
    }

    // 11. CINEMATIC MOTIVATED LIGHTING (Real Three.js Light Objects Only, decay = 2, 2048x2048 PCFSoft)
    // A. Warm 3200K Tungsten Practical Key SpotLight inside banker's lamp hood
    const deskSpot = new THREE.SpotLight(
      0xffbe6b,
      lampOn ? lampIntensity * 1.45 : 0,
      5.2,
      Math.PI * 0.38,
      0.62,
      2.0
    );
    deskSpot.position.set(-0.69, deskY + 0.38, -0.19);
    deskSpot.target.position.set(0.06, deskY, 0.08);
    configureSoftShadow(deskSpot, 2048, -0.0003, 0.016);
    deskSpot.shadow.camera.near = 0.15;
    deskSpot.shadow.camera.far = 5.0;
    root.add(deskSpot, deskSpot.target);

    // B. Warm local filament PointLight inside shade so emerald hood, clock dial & tea brass catch speculars
    const bulbFill = new THREE.PointLight(0xf2a700, lampOn ? 1.85 : 0, 2.2, 2.0);
    bulbFill.position.set(-0.68, deskY + 0.35, -0.18);
    root.add(bulbFill);

    // C. Cold 6500K Predawn / Dawn Window DirectionalLight slicing Venetian-blind shadow bands across desk
    const blindsColorMap: Record<NonNullable<FilmSetParams['blindsState']>, [number, number]> = {
      predawn: [0x3b7d8c, 1.65],
      night_rain: [0x2a6678, 1.35],
      dawn: [0xd48842, 2.05],
      golden: [0xf2a700, 2.65],
      day: [0xb4cad0, 2.2],
    };
    const [winHex, winInt] = blindsColorMap[blindsState] ?? [0x3b7d8c, 1.65];
    const windowLight = new THREE.DirectionalLight(winHex, winInt);
    windowLight.position.set(-4.2, 2.65, -0.45);
    windowLight.target.position.set(0.25, deskY, 0.12);
    configureSoftShadow(windowLight, 2048, -0.0004, 0.02);
    windowLight.shadow.camera.left = -2.6;
    windowLight.shadow.camera.right = 2.6;
    windowLight.shadow.camera.top = 2.6;
    windowLight.shadow.camera.bottom = -2.6;
    windowLight.shadow.camera.near = 0.5;
    windowLight.shadow.camera.far = 10.5;
    root.add(windowLight, windowLight.target);

    // D. Dedicated Cool-Slate Rim / Kicker SpotLight carving crisp specular separation off #071109 background
    const rimKicker = new THREE.SpotLight(0x3b6e8c, 6.2, 6.8, Math.PI * 0.42, 0.72, 2.0);
    rimKicker.position.set(1.65, 2.25, -1.35);
    rimKicker.target.position.set(-0.12, deskY + 0.16, 0.0);
    root.add(rimKicker, rimKicker.target);

    // E. Real CRT screen phosphor bounce PointLight (decay = 2)
    const crtGlow = new THREE.PointLight(
      era === '1991' ? 0xd9922b : 0x2a7680,
      monitorType === 'off' ? 0 : 1.05,
      2.1,
      2.0
    );
    crtGlow.position.set(0.36, deskY + 0.25, 0.04);
    root.add(crtGlow);

    // F. Restrained predawn hemisphere fill so shadows stay anchored at #071109
    const hemi = new THREE.HemisphereLight(0x285c64, 0x071109, 0.44);
    root.add(hemi);

    // G. Volumetric atmosphere: depth-faded tungsten lamp shaft + cold blinds shaft + seeded floating dust motes
    if (lampOn) {
      const lampShaft = makeVolumetricBeamCone(reg, 0xffbe6b, 0.62, 0.95, 0.085);
      lampShaft.position.set(-0.69, deskY + 0.37, -0.19);
      lampShaft.lookAt(0.06, deskY, 0.08);
      lampShaft.rotateX(-Math.PI / 2);
      root.add(lampShaft);
    }
    const blindsShaft = makeVolumetricBeamCone(reg, winHex, 0.95, 3.6, 0.065);
    blindsShaft.position.set(-2.45, 2.05, -0.45);
    blindsShaft.lookAt(0.15, deskY + 0.1, 0.1);
    blindsShaft.rotateX(-Math.PI / 2);
    root.add(blindsShaft);

    const dustCount = 56;
    const dustBase = new Float32Array(dustCount * 3);
    const dustRng = mulberry32(ctx.seed ^ 0x7719);
    for (let i = 0; i < dustCount; i++) {
      dustBase[i * 3] = (dustRng() - 0.5) * 2.4;
      dustBase[i * 3 + 1] = deskY + 0.08 + dustRng() * 1.15;
      dustBase[i * 3 + 2] = (dustRng() - 0.5) * 1.5;
    }
    const dustGeo = reg.trackGeo(new THREE.BufferGeometry());
    dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dustBase), 3));
    const dustPoints = new THREE.Points(
      dustGeo,
      reg.trackMat(
        new THREE.PointsMaterial({
          color: 0xffe4b0,
          size: 0.0085,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        })
      )
    );
    dustPoints.userData.isVolumetricFx = true;
    root.add(dustPoints);

    const baseHour = params.clockHour ?? 3;
    const baseMin = params.clockMinute ?? 0;

    return {
      id: 'set_a_desk',
      root,
      environmentIntensity: 0.11, // Guardrail 2: strictly 0.08..0.15
      backgroundHex: 0x071109,
      fogColorHex: 0x071109,
      fogDensity: 0.036,
      update(localT, globalT, shot) {
        // Deterministic stepped 1Hz mechanical escapement on both desk & wall clocks
        const wholeSec = Math.floor(globalT);
        const sRot = -(wholeSec / 60) * Math.PI * 2;
        const mRot = -((baseMin + wholeSec / 60) / 60) * Math.PI * 2;
        const hRot = -(((baseHour % 12) + baseMin / 60) / 12) * Math.PI * 2;
        deskClock.handPivotS.rotation.z = sRot;
        deskClock.handPivotM.rotation.z = mRot;
        deskClock.handPivotH.rotation.z = hRot;
        wallClock.handPivotS.rotation.z = sRot;
        wallClock.handPivotM.rotation.z = mRot;
        wallClock.handPivotH.rotation.z = hRot;

        if (lampOn) {
          const breathe = 0.985 + 0.015 * Math.sin(globalT * 6.283);
          deskSpot.intensity = lampIntensity * 1.45 * breathe;
          bulbFill.intensity = 1.85 * breathe;
        }

        if (ctx.pullbackTexture && pullbackMat.map !== ctx.pullbackTexture) {
          pullbackMat.map = ctx.pullbackTexture;
          pullbackMat.needsUpdate = true;
        }

        const cf = shot.setParams?.cardsFlipped ?? flipTargets;
        for (let i = 0; i < 3; i++) {
          const targetFlip = clamp(cf[i] ?? 0, 0, 1);
          cardMeshes[i].rotation.z = (1 - targetFlip) * Math.PI;
        }

        if (steamPoints && steamBasePos) {
          const posAttr = steamPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
          const arr = posAttr.array as Float32Array;
          for (let i = 0; i < arr.length / 3; i++) {
            const bx = steamBasePos[i * 3];
            const by = steamBasePos[i * 3 + 1];
            const bz = steamBasePos[i * 3 + 2];
            const y = (by + globalT * 0.082) % 0.28;
            arr[i * 3] = bx + Math.sin(globalT * 1.85 + i * 0.7) * 0.018 * (y / 0.28);
            arr[i * 3 + 1] = y;
            arr[i * 3 + 2] = bz + Math.cos(globalT * 1.45 + i * 0.9) * 0.016 * (y / 0.28);
          }
          posAttr.needsUpdate = true;
        }

        // Gentle deterministic airborne dust drift in light shafts
        const dAttr = dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const dArr = dAttr.array as Float32Array;
        for (let i = 0; i < dustCount; i++) {
          dArr[i * 3] = dustBase[i * 3] + Math.sin(globalT * 0.45 + i * 1.3) * 0.04;
          dArr[i * 3 + 1] = dustBase[i * 3 + 1] + Math.cos(globalT * 0.32 + i * 0.9) * 0.03;
          dArr[i * 3 + 2] = dustBase[i * 3 + 2] + Math.sin(globalT * 0.38 + i * 1.7) * 0.03;
        }
        dAttr.needsUpdate = true;

        if (tautThreadMesh) {
          const pull = clamp(localT / 3.0, 0, 1);
          tautThreadMesh.scale.set(1 + pull * 0.16, 1, 1);
        }
      },
      dispose() {
        scope.dispose(root);
      },
    };
  },
};

// ============================================================================
// SET B — BAIKONUR PAD / CAPE MIRROR / MOON SURFACE (`set_b_pad_moon`)
// Guardrail 2: environmentIntensity = 0.12 (dark steppe chiaroscuro)
// ============================================================================

const SET_B_PAD_MOON: FilmSetBuilder = {
  id: 'set_b_pad_moon',
  label: 'Set B · Baikonur Pad & Moon',
  defaultEnvIntensity: 0.12,
  async build(params, ctx) {
    const scope = createSetScope(ctx.renderer, ctx.seed ^ 0xb02, ctx.textureResolution);
    const { reg, pbr } = scope;
    const root = new THREE.Group();
    root.name = 'set_b_pad_moon';

    const variant = params.variant ?? 'baikonur_n1_wide';
    const isMoon = variant === 'moon' || variant === 'zvezda';

    let animatedRocket: THREE.Group | null = null;

    if (!isMoon) {
      if (variant === 'buran') {
        const pad = buildBaikonurN1Pad(reg, pbr, variant);
        // Replace rocket center with Energia-Buran hero if requested
        pad.root.remove(pad.rocketGroup);
        const buran = await loadHeroGlbOrFallback(
          'energia_buran',
          params.glbAssets?.energia_buran ? `${ctx.glbBaseUrl}${params.glbAssets.energia_buran}` : undefined
        );
        scope.heroes.push(buran);
        buran.group.position.set(0, 0.92, 0);
        pad.root.add(buran.group);
        animatedRocket = buran.group;
        root.add(pad.root);
      } else {
        const pad = buildBaikonurN1Pad(reg, pbr, variant);
        animatedRocket = pad.rocketGroup;
        root.add(pad.root);
      }
    } else {
      // Lunar regolith terrain + Zvezda modular cylindrical base
      const regolithMat = pbr.createMaterial('lunar_regolith', { bumpScale: 0.045, repeat: [10, 10] });
      const ground = new THREE.Mesh(reg.trackGeo(new THREE.CircleGeometry(52, 48)), regolithMat);
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      root.add(ground);

      const hullMat = pbr.createMaterial('rocket_hull_white', { bumpScale: 0.014 });
      const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.012 });
      for (let m = 0; m < 3; m++) {
        const modGroup = new THREE.Group();
        modGroup.position.set(-4.2 + m * 3.8, 0.0, -3.5);
        const cradle = new THREE.Mesh(makeBeveledExtrude(reg, 2.4, 0.45, 1.3, 0.06, 0.04, 0.04, 1), steelMat);
        cradle.position.y = 0.25;
        const shell = new THREE.Mesh(reg.trackGeo(new THREE.CapsuleGeometry(0.85, 2.2, 10, 20)), hullMat);
        shell.rotation.z = Math.PI / 2;
        shell.position.y = 1.15;
        shell.castShadow = true;
        modGroup.add(cradle, shell);
        root.add(modGroup);
      }
    }

    // CINEMATIC MOTIVATED LIGHTING FOR BAIKONUR PAD (decay = 2, 2048x2048 PCFSoftShadowMap)
    // A. Dual real sodium-vapor SpotLights strictly positioned at the floodlight tower lamp banks
    const padSpotL = new THREE.SpotLight(0xf2a700, 340.0, 48, Math.PI * 0.34, 0.58, 2.0);
    padSpotL.position.set(-7.2, 9.5, 3.6);
    padSpotL.target.position.set(0, 5.4, 0);
    configureSoftShadow(padSpotL, 2048, -0.0003, 0.032);
    padSpotL.shadow.camera.near = 1.5;
    padSpotL.shadow.camera.far = 36;

    const padSpotR = new THREE.SpotLight(0xffbe6b, 290.0, 48, Math.PI * 0.34, 0.58, 2.0);
    padSpotR.position.set(7.2, 9.5, 3.6);
    padSpotR.target.position.set(0, 6.8, 0);
    configureSoftShadow(padSpotR, 2048, -0.0003, 0.032);
    padSpotR.shadow.camera.near = 1.5;
    padSpotR.shadow.camera.far = 36;
    root.add(padSpotL, padSpotL.target, padSpotR, padSpotR.target);

    // B. Warm flame-trench bounce PointLight grazing all 30 lathed NK-15 engine nozzles from below
    const trenchLight = new THREE.PointLight(0xe88a1e, isMoon ? 0 : 28.0, 14.0, 2.0);
    trenchLight.position.set(0, 0.65, 2.4);
    root.add(trenchLight);

    // C. Cold 6500K Steppe Moonlight / Sky Rim DirectionalLight carving crisp cyan silhouette on N1 & gantry
    const rimCold = new THREE.DirectionalLight(isMoon ? 0xe8eef0 : 0x3b6e8c, isMoon ? 3.2 : 2.1);
    rimCold.position.set(-14, 12, -11);
    configureSoftShadow(rimCold, 2048, -0.0004, 0.035);
    rimCold.shadow.camera.left = -16;
    rimCold.shadow.camera.right = 16;
    rimCold.shadow.camera.top = 18;
    rimCold.shadow.camera.bottom = -4;
    root.add(rimCold);

    // D. Restrained cold sky / dark steppe hemisphere fill (never washes out #071109 shadows)
    const hemi = new THREE.HemisphereLight(0x225b62, 0x071109, isMoon ? 0.08 : 0.36);
    root.add(hemi);

    // E. Deterministic cryogenic LOX vent mist particles
    const mistCount = 96;
    const mistBase = new Float32Array(mistCount * 3);
    const rng = mulberry32(196988);
    for (let i = 0; i < mistCount; i++) {
      mistBase[i * 3] = (rng() - 0.5) * 9.5;
      mistBase[i * 3 + 1] = rng() * 5.8;
      mistBase[i * 3 + 2] = (rng() - 0.5) * 7.5;
    }
    const mistGeo = reg.trackGeo(new THREE.BufferGeometry());
    mistGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mistBase), 3));
    const mistPoints = new THREE.Points(
      mistGeo,
      reg.trackMat(
        new THREE.PointsMaterial({
          color: 0xd4dfd9,
          size: 0.34,
          transparent: true,
          opacity: isMoon ? 0.0 : 0.28,
          depthWrite: false,
        })
      )
    );
    mistPoints.position.y = 0.65;
    mistPoints.userData.isVolumetricFx = true;
    root.add(mistPoints);

    return {
      id: 'set_b_pad_moon',
      root,
      environmentIntensity: isMoon ? 0.04 : 0.12, // Guardrail 2: strictly <= 0.15
      backgroundHex: isMoon ? 0x040706 : 0x071109,
      fogColorHex: isMoon ? null : 0x0b1f22,
      fogDensity: isMoon ? 0 : variant === 'baikonur_fence_mist' ? 0.024 : 0.017,
      update(localT, globalT) {
        if (!isMoon) {
          const attr = mistPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
          const arr = attr.array as Float32Array;
          for (let i = 0; i < mistCount; i++) {
            const x0 = mistBase[i * 3];
            const y0 = mistBase[i * 3 + 1];
            const z0 = mistBase[i * 3 + 2];
            arr[i * 3] = x0 + Math.sin(globalT * 0.85 + i) * 0.85;
            arr[i * 3 + 1] = (y0 + globalT * 0.55) % 5.8;
            arr[i * 3 + 2] = z0 + Math.cos(globalT * 0.65 + i) * 0.6;
          }
          attr.needsUpdate = true;
          // Subtle sodium ballast hum modulation
          padSpotL.intensity = 340.0 * (0.97 + 0.03 * Math.sin(globalT * 9.2));
        }
        if (animatedRocket) {
          animatedRocket.position.x = Math.sin(globalT * 24.0) * 0.008 * clamp(localT * 0.25, 0, 1);
        }
      },
      dispose() {
        scope.dispose(root);
      },
    };
  },
};

// ============================================================================
// SET C — CONTROL ROOM / OGAS SERVER HALL / T-15 TOKAMAK (`set_c_control_server`)
// Guardrail 2: environmentIntensity = 0.10
// ============================================================================

const SET_C_CONTROL_SERVER: FilmSetBuilder = {
  id: 'set_c_control_server',
  label: 'Set C · Control & Server Hall',
  defaultEnvIntensity: 0.10,
  async build(params, ctx) {
    const scope = createSetScope(ctx.renderer, ctx.seed ^ 0xc03, ctx.textureResolution);
    const { reg, pbr } = scope;
    const root = new THREE.Group();
    root.name = 'set_c_control_server';
    const variant = params.variant ?? 'ogas_server';

    const floorMat = pbr.createMaterial('marble_corridor', { bumpScale: 0.012, repeat: [6, 6] });
    const cabinetMat = pbr.createMaterial('painted_steel_olive', { bumpScale: 0.014, repeat: [2, 2] });
    const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.010 });
    const brassMat = pbr.createMaterial('brushed_brass', { bumpScale: 0.008 });
    const screenMat = pbr.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        map: ctx.screenTexture,
        emissiveMap: ctx.screenTexture,
        emissive: 0xffffff,
        emissiveIntensity: 0.88,
        roughness: 0.12,
        clearcoat: 1.0,
      })
    );

    const floor = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(18, 18)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    root.add(floor);

    if (variant === 'tokamak') {
      const tokamak = await loadHeroGlbOrFallback(
        't15_tokamak',
        params.glbAssets?.t15_tokamak ? `${ctx.glbBaseUrl}${params.glbAssets.t15_tokamak}` : undefined
      );
      scope.heroes.push(tokamak);
      root.add(tokamak.group);
    } else {
      // Twin rows of bevelled OGAS magnetic tape server cabinets + separate tape reels
      const bayGeo = makeBeveledExtrude(reg, 0.82, 2.15, 0.72, 0.03, 0.018, 0.018, 2);
      const bays = new THREE.InstancedMesh(bayGeo, cabinetMat, 12);
      const reelGeo = reg.trackGeo(new THREE.TorusGeometry(0.18, 0.032, 10, 22));
      const reels = new THREE.InstancedMesh(reelGeo, brassMat, 24);
      const dummy = new THREE.Object3D();
      let rIdx = 0;
      for (let i = 0; i < 6; i++) {
        for (const side of [-1, 1]) {
          const x = side * 2.45;
          const z = -1.0 - i * 1.45;
          dummy.position.set(x, 1.08, z);
          dummy.rotation.set(0, side * 0.12, 0);
          dummy.updateMatrix();
          bays.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), dummy.matrix);

          for (const rz of [-0.20, 0.20]) {
            dummy.position.set(x - side * 0.39, 1.56, z + rz);
            dummy.rotation.set(0, Math.PI / 2, 0);
            dummy.updateMatrix();
            reels.setMatrixAt(rIdx++, dummy.matrix);
          }
        }
      }
      bays.instanceMatrix.needsUpdate = true;
      bays.computeBoundingSphere();
      bays.castShadow = true;
      reels.instanceMatrix.needsUpdate = true;
      reels.computeBoundingSphere();
      root.add(bays, reels);
    }

    // Bevelled master console + framed telemetry screen + articulated silhouette operator
    const consoleBody = new THREE.Mesh(
      makeBeveledExtrude(reg, 2.4, 0.86, 0.92, 0.06, 0.02, 0.02, 2),
      cabinetMat
    );
    consoleBody.position.set(0, 0.45, 0.42);
    consoleBody.castShadow = true;
    root.add(consoleBody);

    const crtUnit = buildCrtTerminal(reg, pbr, ctx.screenTexture, 'crt');
    crtUnit.position.set(0.42, 0.90, 0.35);
    crtUnit.rotation.y = -0.18;
    root.add(crtUnit);

    const wallFrame = new THREE.Mesh(
      makeBeveledExtrude(reg, 2.75, 1.58, 0.08, 0.02, 0.015, 0.015, 2),
      steelMat
    );
    wallFrame.position.set(0, 2.1, -3.25);
    root.add(wallFrame);
    const wallMonitor = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(2.58, 1.42)), screenMat);
    wallMonitor.position.set(0, 2.1, -3.19);
    root.add(wallMonitor);

    const operator = buildArticulatedSilhouette(reg, pbr, 1.72);
    operator.position.set(-0.58, 0, 1.28);
    root.add(operator);

    // Motivated real lights (decay = 2, warm console key vs cold cyan overhead + rim kicker)
    const overhead = new THREE.SpotLight(0x3b7d8c, 34.0, 16, Math.PI * 0.42, 0.62, 2.0);
    overhead.position.set(0, 4.5, -0.4);
    overhead.target.position.set(0, 0.8, -0.4);
    configureSoftShadow(overhead, 2048, -0.0003, 0.025);

    const consoleAmber = new THREE.PointLight(0xf2a700, 6.5, 7.5, 2.0);
    consoleAmber.position.set(0, 1.65, 0.48);

    const rimKicker = new THREE.SpotLight(0x3b6e8c, 18.0, 12, Math.PI * 0.36, 0.65, 2.0);
    rimKicker.position.set(0, 2.4, -2.5);
    rimKicker.target.position.set(-0.55, 1.2, 1.25);

    const hemi = new THREE.HemisphereLight(0x16393f, 0x071109, 0.26);
    root.add(overhead, overhead.target, consoleAmber, rimKicker, rimKicker.target, hemi);

    return {
      id: 'set_c_control_server',
      root,
      environmentIntensity: 0.10,
      backgroundHex: 0x071109,
      fogColorHex: 0x071109,
      fogDensity: 0.034,
      update(_localT, globalT) {
        consoleAmber.intensity = 6.2 + Math.sin(globalT * 4.5) * 0.45;
      },
      dispose() {
        scope.dispose(root);
      },
    };
  },
};

// ============================================================================
// SET D — CHAMBER / TREATY ROOM / DUAL-LIGHTING 1-POINT HALLWAY (`set_d_chamber_hallway`)
// Guardrail 2: environmentIntensity = 0.09..0.14
// ============================================================================

const SET_D_CHAMBER_HALLWAY: FilmSetBuilder = {
  id: 'set_d_chamber_hallway',
  label: 'Set D · Chamber & Dual Hallway',
  defaultEnvIntensity: 0.09,
  async build(params, ctx) {
    const scope = createSetScope(ctx.renderer, ctx.seed ^ 0xd04, ctx.textureResolution);
    const { reg, pbr } = scope;
    const root = new THREE.Group();
    root.name = 'set_d_chamber_hallway';
    const lightState = params.lightingState ?? 'rain_night';
    const isSunMorning = lightState === 'sun_morning';

    const floorMat = pbr.createMaterial('marble_corridor', {
      bumpScale: 0.010,
      repeat: [3, 12],
      clearcoat: isSunMorning ? 0.25 : 0.72,
      clearcoatRoughness: isSunMorning ? 0.32 : 0.14,
    });
    const wallMat = pbr.createMaterial('plaster_wall', { bumpScale: 0.022, repeat: [2, 8] });
    const pilasterMat = pbr.createMaterial(isSunMorning ? 'walnut_desk' : 'concrete_apron', {
      bumpScale: 0.018,
      repeat: [1, 3],
    });

    const floor = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(5.6, 24)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -7.5;
    floor.receiveShadow = true;
    root.add(floor);

    const ceiling = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(5.6, 24)), wallMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 4.1, -7.5);
    root.add(ceiling);

    // Symmetrical 1-point corridor arches & fluted pilasters with bevelled capitals
    const pilGeo = reg.trackGeo(new THREE.CylinderGeometry(0.20, 0.24, 4.1, 16));
    const pilInst = new THREE.InstancedMesh(pilGeo, pilasterMat, 16);
    const ribGeo = reg.trackGeo(new THREE.TorusGeometry(2.55, 0.16, 10, 26, Math.PI));
    const ribInst = new THREE.InstancedMesh(ribGeo, pilasterMat, 8);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
      const z = 1.2 - i * 2.4;
      for (const side of [-1, 1]) {
        dummy.position.set(side * 2.55, 2.05, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        pilInst.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), dummy.matrix);
      }
      dummy.position.set(0, 2.4, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ribInst.setMatrixAt(i, dummy.matrix);
    }
    pilInst.instanceMatrix.needsUpdate = true;
    pilInst.computeBoundingSphere();
    pilInst.castShadow = true;
    ribInst.instanceMatrix.needsUpdate = true;
    ribInst.computeBoundingSphere();
    root.add(pilInst, ribInst);

    const walker = buildArticulatedSilhouette(reg, pbr, 1.74);
    walker.position.set(0, 0, -9.2);
    root.add(walker);

    const mainDir = new THREE.DirectionalLight(
      isSunMorning ? 0xffbe6b : 0x3b7d8c,
      isSunMorning ? 3.2 : 1.95
    );
    mainDir.position.set(isSunMorning ? 4.5 : -3.5, 3.6, -4.0);
    configureSoftShadow(mainDir, 2048, -0.0004, 0.025);
    root.add(mainDir);

    const endLight = new THREE.SpotLight(
      isSunMorning ? 0xffcb78 : 0x35828c,
      isSunMorning ? 48.0 : 32.0,
      24,
      Math.PI * 0.35,
      0.62,
      2.0
    );
    endLight.position.set(0, 3.2, -13.5);
    endLight.target.position.set(0, 0.8, -5.0);
    root.add(endLight, endLight.target);

    const hemi = new THREE.HemisphereLight(
      isSunMorning ? 0x806438 : 0x102f36,
      0x071109,
      isSunMorning ? 0.38 : 0.22
    );
    root.add(hemi);

    return {
      id: 'set_d_chamber_hallway',
      root,
      environmentIntensity: isSunMorning ? 0.14 : 0.09,
      backgroundHex: isSunMorning ? 0x1b1710 : 0x071109,
      fogColorHex: isSunMorning ? 0x261f14 : 0x071618,
      fogDensity: 0.030,
      update(_localT, globalT) {
        walker.position.z = -8.2 - ((globalT * 0.35) % 4.5);
      },
      dispose() {
        scope.dispose(root);
      },
    };
  },
};

// ============================================================================
// SET E — MOSCOW SNOW STREET / BAKERY QUEUE / OCEAN EKRANOPLAN (`set_e_world_street`)
// Guardrail 2: environmentIntensity = 0.14
// ============================================================================

const SET_E_WORLD_STREET: FilmSetBuilder = {
  id: 'set_e_world_street',
  label: 'Set E · World Street & Caspian Ocean',
  defaultEnvIntensity: 0.14,
  async build(params, ctx) {
    const scope = createSetScope(ctx.renderer, ctx.seed ^ 0xe05, ctx.textureResolution);
    const { reg, pbr } = scope;
    const root = new THREE.Group();
    root.name = 'set_e_world_street';
    const variant = params.variant ?? 'moscow_snow';
    const isOcean = variant === 'ekranoplan_ocean';

    const groundMat = pbr.createMaterial(isOcean ? 'marble_corridor' : 'concrete_apron', {
      bumpScale: isOcean ? 0.024 : 0.032,
      repeat: [12, 12],
      clearcoat: isOcean ? 0.85 : 0.18,
    });
    const ground = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(64, 64)), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    root.add(ground);

    let craftGroup: THREE.Group | null = null;
    if (isOcean) {
      const ek = await loadHeroGlbOrFallback(
        'ekranoplan',
        params.glbAssets?.ekranoplan ? `${ctx.glbBaseUrl}${params.glbAssets.ekranoplan}` : undefined
      );
      scope.heroes.push(ek);
      ek.group.position.set(0, 0.35, -3.5);
      craftGroup = ek.group;
      root.add(ek.group);
    } else {
      const facadeMat = pbr.createMaterial('plaster_wall', { bumpScale: 0.025, repeat: [2, 3] });
      const winWarmMat = pbr.createMaterial('lamp_liner_white', {
        emissive: 0xf2a700,
        emissiveIntensity: 0.95,
      });
      for (let b = 0; b < 5; b++) {
        const bx = -8 + b * 4.0;
        const pier = new THREE.Mesh(
          makeBeveledExtrude(reg, 3.2, 6.2, 2.8, 0.06, 0.05, 0.05, 2),
          facadeMat
        );
        pier.position.set(bx, 3.1, -6.4);
        pier.castShadow = true;
        root.add(pier);

        const win = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(1.25, 1.65)), winWarmMat);
        win.position.set(bx, 1.65, -4.92);
        root.add(win);
      }

      for (let q = 0; q < 6; q++) {
        const fig = buildArticulatedSilhouette(reg, pbr, 1.66 + (q % 3) * 0.05);
        fig.position.set(-3.2 + q * 1.15, 0, -2.8 + (q % 2) * 0.25);
        root.add(fig);
      }
    }

    const partCount = 120;
    const partBase = new Float32Array(partCount * 3);
    const rng = mulberry32(199155);
    for (let i = 0; i < partCount; i++) {
      partBase[i * 3] = (rng() - 0.5) * 18;
      partBase[i * 3 + 1] = rng() * 6.5;
      partBase[i * 3 + 2] = (rng() - 0.5) * 14 - 2;
    }
    const partGeo = reg.trackGeo(new THREE.BufferGeometry());
    partGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(partBase), 3));
    const particles = new THREE.Points(
      partGeo,
      reg.trackMat(
        new THREE.PointsMaterial({
          color: 0xd9e4e2,
          size: 0.06,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        })
      )
    );
    particles.userData.isVolumetricFx = true;
    root.add(particles);

    const streetKey = new THREE.DirectionalLight(isOcean ? 0x8dbec6 : 0xf2a700, isOcean ? 2.6 : 2.1);
    streetKey.position.set(8, 7, 6);
    configureSoftShadow(streetKey, 2048, -0.0004, 0.03);
    const skyFill = new THREE.HemisphereLight(0x225b62, 0x071109, 0.34);
    root.add(streetKey, skyFill);

    return {
      id: 'set_e_world_street',
      root,
      environmentIntensity: 0.14,
      backgroundHex: isOcean ? 0x0a252a : 0x091615,
      fogColorHex: isOcean ? 0x0d2b30 : 0x0b1817,
      fogDensity: 0.024,
      update(_localT, globalT) {
        if (craftGroup) {
          craftGroup.position.y = 0.38 + Math.sin(globalT * 2.2) * 0.08;
          craftGroup.rotation.z = Math.sin(globalT * 1.4) * 0.025;
        }
        const attr = particles.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < partCount; i++) {
          arr[i * 3] = partBase[i * 3] + Math.sin(globalT * 0.8 + i) * 0.45;
          arr[i * 3 + 1] = ((partBase[i * 3 + 1] - globalT * 0.9) % 6.5 + 6.5) % 6.5;
          arr[i * 3 + 2] = partBase[i * 3 + 2];
        }
        attr.needsUpdate = true;
      },
      dispose() {
        scope.dispose(root);
      },
    };
  },
};

// ============================================================================
// SET F — DEEP ORBIT (`set_f_deep_orbit`)
// Guardrail 2: environmentIntensity = 0.0 STRICTLY! Zero haze, zero fog!
// ============================================================================

const SET_F_DEEP_ORBIT: FilmSetBuilder = {
  id: 'set_f_deep_orbit',
  label: 'Set F · Deep Orbit (Mir-2 & Mars)',
  defaultEnvIntensity: 0.0,
  async build(_params, ctx) {
    const scope = createSetScope(ctx.renderer, ctx.seed ^ 0xf06, ctx.textureResolution);
    const { reg, pbr } = scope;
    const root = new THREE.Group();
    root.name = 'set_f_deep_orbit';

    const marsMat = pbr.createMaterial('mars_surface', { bumpScale: 0.06, repeat: [2, 1] });
    const mars = new THREE.Mesh(reg.trackGeo(new THREE.SphereGeometry(7.2, 48, 36)), marsMat);
    mars.position.set(5.8, -3.4, -14.5);
    root.add(mars);

    const hullMat = pbr.createMaterial('rocket_hull_white', { bumpScale: 0.012, repeat: [2, 2] });
    const goldFoil = pbr.createMaterial('gold_mli_foil', { bumpScale: 0.022, repeat: [2, 2] });
    const solarMat = pbr.createMaterial('solar_array', { bumpScale: 0.008, repeat: [2, 4] });
    const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.010 });

    const station = new THREE.Group();
    station.name = 'mir2_orbital_station';
    station.position.set(-0.6, 0.2, -1.8);
    root.add(station);

    // Stepped lathed core module + docking rings
    const corePts = [
      new THREE.Vector2(0.0, -1.9),
      new THREE.Vector2(0.32, -1.9),
      new THREE.Vector2(0.52, -1.4),
      new THREE.Vector2(0.52, 1.3),
      new THREE.Vector2(0.42, 1.75),
      new THREE.Vector2(0.28, 1.9),
    ];
    const coreMod = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(corePts, 24)), hullMat);
    coreMod.rotation.z = Math.PI / 2;
    station.add(coreMod);

    const hub = new THREE.Mesh(reg.trackGeo(new THREE.SphereGeometry(0.56, 22, 18)), goldFoil);
    hub.position.set(2.05, 0, 0);
    station.add(hub);

    const habRing = new THREE.Mesh(reg.trackGeo(new THREE.TorusGeometry(1.55, 0.22, 16, 36)), hullMat);
    habRing.rotation.y = Math.PI / 2;
    habRing.position.set(-0.6, 0, 0);
    station.add(habRing);

    // 4 spoke struts connecting core to centrifuge habitat ring
    for (let sp = 0; sp < 4; sp++) {
      const a = (sp / 4) * Math.PI * 2;
      const spoke = new THREE.Mesh(reg.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 3.0, 10)), steelMat);
      spoke.position.set(-0.6, 0, 0);
      spoke.rotation.x = a;
      habRing.add(spoke);
    }

    for (const sy of [-1.78, 1.78]) {
      const wing = new THREE.Mesh(
        makeBeveledExtrude(reg, 0.94, 2.38, 0.025, 0.02, 0.006, 0.006, 1),
        solarMat
      );
      wing.position.set(0.85, sy, 0);
      station.add(wing);
    }

    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    const rng = mulberry32(202699);
    for (let i = 0; i < starCount; i++) {
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      const r = 36 + rng() * 14;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = reg.trackGeo(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      reg.trackMat(new THREE.PointsMaterial({ color: 0xf4f1e8, size: 0.14, sizeAttenuation: true }))
    );
    stars.userData.isVolumetricFx = true;
    root.add(stars);

    const sun = new THREE.DirectionalLight(0xfff6e5, 3.6);
    sun.position.set(-14, 7, 10);
    const marsBounce = new THREE.DirectionalLight(0x784319, 0.42);
    marsBounce.position.set(10, -5, -10);
    root.add(sun, marsBounce);

    return {
      id: 'set_f_deep_orbit',
      root,
      environmentIntensity: 0.0, // Guardrail 2: STRICTLY 0.0 in Deep Orbit
      backgroundHex: 0x020403,
      fogColorHex: null,
      fogDensity: 0,
      update(_localT, globalT) {
        habRing.rotation.x = globalT * 0.24;
        station.rotation.y = Math.sin(globalT * 0.18) * 0.08;
        mars.rotation.y = globalT * 0.03;
      },
      dispose() {
        scope.dispose(root);
      },
    };
  },
};

// ============================================================================
// SET G — VOLUMETRIC & ATMOSPHERE COMBINED TEST STAGE (`set_g_volumetric_test`)
// Lightweight vertical-friendly test stage exercising all 8 strata-native
// features together (solid occluders for depth-alpha & god rays, wind-swayable
// reeds + cloth banners for Step 8 unified wind, open sky + ground for helical
// columns, 128^3 3D noise volume, streak particles, and sub-frame motion blur).
// ============================================================================

const SET_G_VOLUMETRIC_TEST: FilmSetBuilder = {
  id: 'set_g_volumetric_test',
  label: 'Set G · Volumetric Benchmark Stage',
  defaultEnvIntensity: 0.12,
  async build(_params, ctx) {
    const scope = createSetScope(ctx.renderer, ctx.seed ^ 0x907, ctx.textureResolution);
    const { reg, pbr } = scope;
    const root = new THREE.Group();
    root.name = 'set_g_volumetric_test';

    const groundMat = pbr.createMaterial('concrete_apron', { bumpScale: 0.028, repeat: [8, 8] });
    const stoneMat = pbr.createMaterial('plaster_wall', { bumpScale: 0.025, repeat: [2, 4] });
    const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.012 });
    const clothMat = pbr.createMaterial('crimson_enamel', { bumpScale: 0.01, side: THREE.DoubleSide });
    const reedMat = pbr.createMaterial('painted_steel_olive', { bumpScale: 0.015 });

    // Ground plane
    const ground = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(36, 36)), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    root.add(ground);

    // 3 solid architectural monolith pillars + lintel arch (occlude volume, god rays & streaks)
    const archGroup = new THREE.Group();
    archGroup.name = 'volumetric_test_arch';
    const pillarGeo = makeBeveledExtrude(reg, 1.15, 7.2, 1.15, 0.08, 0.05, 0.05, 2);
    for (const [px, pz, hScale] of [
      [-2.8, -1.2, 1.0],
      [2.6, -2.4, 1.15],
      [-0.2, -5.2, 0.9],
    ] as const) {
      const p = new THREE.Mesh(pillarGeo, stoneMat);
      p.scale.y = hScale;
      p.position.set(px, 3.6 * hScale, pz);
      p.castShadow = true;
      p.receiveShadow = true;
      archGroup.add(p);
    }
    const lintel = new THREE.Mesh(
      makeBeveledExtrude(reg, 6.8, 0.72, 1.25, 0.06, 0.04, 0.04, 2),
      stoneMat
    );
    lintel.position.set(-0.1, 7.1, -1.8);
    lintel.rotation.y = 0.2;
    lintel.castShadow = true;
    archGroup.add(lintel);
    root.add(archGroup);

    // Two tall poles with hanging cloth banners driven by Step 8 unified wind field
    const poleGeo = reg.trackGeo(new THREE.CylinderGeometry(0.055, 0.075, 5.4, 10));
    const bannerGeo = reg.trackGeo(new THREE.PlaneGeometry(0.68, 2.35, 1, 6));
    bannerGeo.translate(0.34, -1.175, 0); // pivot at top-inner attachment edge
    for (const [idx, bx, bz] of [
      [0, -3.5, 1.8],
      [1, 3.1, 1.1],
    ] as const) {
      const pole = new THREE.Mesh(poleGeo, steelMat);
      pole.position.set(bx, 2.7, bz);
      pole.castShadow = true;
      root.add(pole);

      const banner = new THREE.Mesh(bannerGeo, clothMat);
      banner.name = `wind_cloth_banner_${idx}`;
      banner.position.set(bx, 5.05, bz);
      banner.userData.isWindSwayable = true;
      banner.userData.isClothStrip = true;
      banner.userData.windStiffness = 0.45;
      banner.userData.windPhase = idx * 1.9;
      banner.castShadow = true;
      root.add(banner);
    }

    // Seeded cluster of wind-swayable reeds / foliage fronds in the foreground
    const reedGeo = reg.trackGeo(new THREE.ConeGeometry(0.06, 1.65, 5));
    reedGeo.translate(0, 0.825, 0); // pivot cleanly at ground root
    const rng = mulberry32(ctx.seed ^ 0x5151);
    for (let i = 0; i < 18; i++) {
      const reed = new THREE.Mesh(reedGeo, reedMat);
      const rx = -3.8 + rng() * 7.6;
      const rz = 2.0 + rng() * 4.2;
      const sc = 0.65 + rng() * 0.75;
      reed.scale.set(sc, sc, sc);
      reed.position.set(rx, 0, rz);
      reed.rotation.y = rng() * Math.PI * 2;
      reed.userData.isWindSwayable = true;
      reed.userData.windStiffness = 0.55 + rng() * 0.6;
      reed.userData.windPhase = rng() * Math.PI * 2;
      root.add(reed);
    }

    // Motivated low golden sun + cool slate fill
    const sunLight = new THREE.DirectionalLight(0xffcb80, 3.2);
    sunLight.position.set(8.5, 7.2, -14.0);
    configureSoftShadow(sunLight, 1024, -0.0004, 0.028);
    sunLight.shadow.camera.left = -12;
    sunLight.shadow.camera.right = 12;
    sunLight.shadow.camera.top = 12;
    sunLight.shadow.camera.bottom = -4;
    root.add(sunLight);

    const keyFill = new THREE.SpotLight(0xf2a700, 120, 30, Math.PI * 0.4, 0.65, 2.0);
    keyFill.position.set(-5.5, 6.2, 6.5);
    keyFill.target.position.set(0, 2.8, -1.5);
    root.add(keyFill, keyFill.target);

    const hemi = new THREE.HemisphereLight(0x2d5c66, 0x0b120e, 0.45);
    root.add(hemi);

    return {
      id: 'set_g_volumetric_test',
      root,
      environmentIntensity: 0.12,
      backgroundHex: 0x0a171c,
      fogColorHex: 0x0d1d22,
      fogDensity: 0.012,
      update() {
        // Foliage & cloth are driven purely by Step 8 applyUnifiedWindToScene()
      },
      dispose() {
        scope.dispose(root);
      },
    };
  },
};

export const FILM_SET_REGISTRY: Record<FilmSetId, FilmSetBuilder> = {
  set_a_desk: SET_A_DESK,
  set_b_pad_moon: SET_B_PAD_MOON,
  set_c_control_server: SET_C_CONTROL_SERVER,
  set_d_chamber_hallway: SET_D_CHAMBER_HALLWAY,
  set_e_world_street: SET_E_WORLD_STREET,
  set_f_deep_orbit: SET_F_DEEP_ORBIT,
  set_g_volumetric_test: SET_G_VOLUMETRIC_TEST,
};

export const FILM_SET_LIST: FilmSetBuilder[] = Object.values(FILM_SET_REGISTRY);
