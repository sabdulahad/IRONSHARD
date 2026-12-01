import * as THREE from 'three';

export interface ProceduralTextureSet {
  groundColor: THREE.CanvasTexture;
  groundBump: THREE.CanvasTexture;
  asphaltColor: THREE.CanvasTexture;
  concreteColor: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  brickColor: THREE.CanvasTexture;
  woodColor: THREE.CanvasTexture;
  steelColor: THREE.CanvasTexture;
  hazardColor: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Natural Meadow Grass & Earth Soil Texture (desaturated earthy olive-greens, no neon)
  const [gc, gctx] = makeCanvas(512);
  gctx.fillStyle = '#475935';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    if (i % 7 === 0) {
      // Dry earth / soil fleck
      const v = 68 + ((i * 17) % 24);
      gctx.fillStyle = `rgb(${v + 12},${v + 2},${v - 14})`;
      gctx.fillRect(x, y, 5, 4);
    } else {
      const g = 74 + ((i * 29) % 28);
      const r = Math.round(g * 0.78);
      const b = Math.round(g * 0.56);
      gctx.fillStyle = `rgb(${r},${g},${b})`;
      gctx.fillRect(x, y, 3, 5);
    }
  }
  const groundColor = new THREE.CanvasTexture(gc);
  groundColor.colorSpace = THREE.SRGBColorSpace;
  groundColor.wrapS = groundColor.wrapT = THREE.RepeatWrapping;
  groundColor.repeat.set(44, 44);
  groundColor.anisotropy = maxAnisotropy;

  // Ground bump
  const [gbc, gbctx] = makeCanvas(256);
  gbctx.fillStyle = '#808080';
  gbctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const x = (i * 61) % 256;
    const y = (i * 107) % 256;
    const v = 96 + ((i * 37) % 68);
    gbctx.fillStyle = `rgb(${v},${v},${v})`;
    gbctx.fillRect(x, y, 2, 2);
  }
  const groundBump = new THREE.CanvasTexture(gbc);
  groundBump.wrapS = groundBump.wrapT = THREE.RepeatWrapping;
  groundBump.repeat.set(44, 44);

  // 1b. Weathered Asphalt Road Texture
  const [ac, actx] = makeCanvas(256);
  actx.fillStyle = '#333840';
  actx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3800; i++) {
    const x = (i * 59) % 256;
    const y = (i * 113) % 256;
    const v = 42 + ((i * 23) % 26);
    actx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    actx.fillRect(x, y, 2, 2);
  }
  const asphaltColor = new THREE.CanvasTexture(ac);
  asphaltColor.colorSpace = THREE.SRGBColorSpace;
  asphaltColor.wrapS = asphaltColor.wrapT = THREE.RepeatWrapping;
  asphaltColor.repeat.set(4, 32);
  asphaltColor.anisotropy = maxAnisotropy;

  // 2. Weathered Concrete / Stucco
  const [cc, cctx] = makeCanvas(256);
  cc.getContext('2d');
  cctx.fillStyle = '#a4a199';
  cctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97) % 256;
    const v = 148 + ((i * 19) % 26);
    cctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
    cctx.fillRect(x, y, 3, 3);
  }
  cctx.strokeStyle = 'rgba(40, 38, 34, 0.14)';
  cctx.lineWidth = 2;
  cctx.strokeRect(4, 4, 248, 248);

  const concreteColor = new THREE.CanvasTexture(cc);
  concreteColor.colorSpace = THREE.SRGBColorSpace;
  concreteColor.wrapS = concreteColor.wrapT = THREE.RepeatWrapping;
  concreteColor.anisotropy = maxAnisotropy;

  const [cbc, cbctx] = makeCanvas(256);
  cbctx.fillStyle = '#888888';
  cbctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = (i * 41) % 256;
    const y = (i * 89) % 256;
    const v = 90 + ((i * 23) % 75);
    cbctx.fillStyle = `rgb(${v},${v},${v})`;
    cbctx.fillRect(x, y, 2, 2);
  }
  const concreteBump = new THREE.CanvasTexture(cbc);
  concreteBump.wrapS = concreteBump.wrapT = THREE.RepeatWrapping;

  // 3. Natural Masonry Plaster & Stone Brick
  const [bc, bctx] = makeCanvas(256);
  bctx.fillStyle = '#cfc6b8';
  bctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 16; row++) {
    const y = row * 16;
    bctx.fillStyle = 'rgba(72, 62, 52, 0.16)';
    bctx.fillRect(0, y, 256, 2);
    const offset = row % 2 === 0 ? 0 : 16;
    for (let x = offset; x < 256; x += 32) {
      bctx.fillRect(x, y, 2, 16);
    }
  }
  for (let i = 0; i < 1600; i++) {
    const x = (i * 47) % 256;
    const y = (i * 83) % 256;
    bctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,240,0.06)' : 'rgba(40,32,24,0.06)';
    bctx.fillRect(x, y, 4, 3);
  }
  const brickColor = new THREE.CanvasTexture(bc);
  brickColor.colorSpace = THREE.SRGBColorSpace;
  brickColor.wrapS = brickColor.wrapT = THREE.RepeatWrapping;
  brickColor.anisotropy = maxAnisotropy;

  // 4. Timber / Bark Wood Texture
  const [wc, wctx] = makeCanvas(256);
  wctx.fillStyle = '#5c4332';
  wctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 8) {
    wctx.fillStyle = x % 16 === 0 ? 'rgba(20,14,10,0.28)' : 'rgba(235,195,155,0.08)';
    wctx.fillRect(x, 0, 4, 256);
  }
  const woodColor = new THREE.CanvasTexture(wc);
  woodColor.colorSpace = THREE.SRGBColorSpace;
  woodColor.wrapS = woodColor.wrapT = THREE.RepeatWrapping;
  woodColor.anisotropy = maxAnisotropy;

  // 5. Corrugated Brushed Steel
  const [sc, sctx] = makeCanvas(256);
  sctx.fillStyle = '#4d5763';
  sctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    sctx.fillStyle = x % 32 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
    sctx.fillRect(x, 0, 8, 256);
  }
  const steelColor = new THREE.CanvasTexture(sc);
  steelColor.colorSpace = THREE.SRGBColorSpace;
  steelColor.wrapS = steelColor.wrapT = THREE.RepeatWrapping;
  steelColor.anisotropy = maxAnisotropy;

  // 6. Industrial Hazard Stripes
  const [hc, hctx] = makeCanvas(128);
  hctx.fillStyle = '#d99b1e';
  hctx.fillRect(0, 0, 128, 128);
  hctx.fillStyle = '#1c1f24';
  for (let i = -128; i < 256; i += 32) {
    hctx.beginPath();
    hctx.moveTo(i, 0);
    hctx.lineTo(i + 16, 0);
    hctx.lineTo(i + 144, 128);
    hctx.lineTo(i + 128, 128);
    hctx.closePath();
    hctx.fill();
  }
  const hazardColor = new THREE.CanvasTexture(hc);
  hazardColor.colorSpace = THREE.SRGBColorSpace;
  hazardColor.wrapS = hazardColor.wrapT = THREE.RepeatWrapping;
  hazardColor.anisotropy = maxAnisotropy;

  // 7. Soft Radial Contact Shadow Disc
  const [shc, shctx] = makeCanvas(128);
  const grad = shctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  shctx.fillStyle = grad;
  shctx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shc);

  return {
    groundColor,
    groundBump,
    asphaltColor,
    concreteColor,
    concreteBump,
    brickColor,
    woodColor,
    steelColor,
    hazardColor,
    contactShadow,
    dispose: () => {
      groundColor.dispose();
      groundBump.dispose();
      asphaltColor.dispose();
      concreteColor.dispose();
      concreteBump.dispose();
      brickColor.dispose();
      woodColor.dispose();
      steelColor.dispose();
      hazardColor.dispose();
      contactShadow.dispose();
    },
  };
}
