import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d') };
}

function buildNormalMapFromHeight(heightCanvas, strength = 1.6) {
  const size = heightCanvas.width;
  const srcCtx = heightCanvas.getContext('2d');
  const src = srcCtx.getImageData(0, 0, size, size).data;
  const { canvas: normCanvas, ctx: normCtx } = makeCanvas(size);
  const dst = normCtx.createImageData(size, size);
  const out = dst.data;

  const sample = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return src[(wy * size + wx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  normCtx.putImageData(dst, 0, 0);
  return normCanvas;
}

/**
 * Generates 1024x1024 seeded asphalt diffuse, roughness, and normal maps.
 * Note: Three.js multiplies material.roughness by roughnessMap value.
 * With material.roughness = 0.85: dry = 255 (~0.85), puddle = 45 (~0.15).
 */
export function createAsphaltTextures(seed = 241106) {
  const rng = mulberry32(seed);
  const size = 1024;
  const { canvas: diffCanvas, ctx: diff } = makeCanvas(size);
  const { canvas: roughCanvas, ctx: rough } = makeCanvas(size);
  const { canvas: heightCanvas, ctx: height } = makeCanvas(size);

  diff.fillStyle = '#242c3b';
  diff.fillRect(0, 0, size, size);

  rough.fillStyle = '#f8f8f8'; // ~0.85 effective roughness with material.roughness = 0.85
  rough.fillRect(0, 0, size, size);

  height.fillStyle = '#808080';
  height.fillRect(0, 0, size, size);

  // Fine aggregate grain
  for (let i = 0; i < 42000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 26 + Math.floor(rng() * 34);
    diff.fillStyle = `rgb(${v}, ${v + 5}, ${v + 12})`;
    diff.fillRect(x, y, 2, 2);

    const rv = 210 + Math.floor(rng() * 45);
    rough.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
    rough.fillRect(x, y, 2, 2);

    const hv = 100 + Math.floor(rng() * 75);
    height.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
    height.fillRect(x, y, 2, 2);
  }

  // 9 organic overlapping wet asphalt patches (smooth ellipses, NO pointy star lobes)
  for (let i = 0; i < 9; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const subCount = 3 + Math.floor(rng() * 3);
    for (let s = 0; s < subCount; s++) {
      const ox = (rng() - 0.5) * 140;
      const oy = (rng() - 0.5) * 110;
      const rx = 70 + rng() * 125;
      const ry = 55 + rng() * 105;
      const rot = rng() * Math.PI;

      const drawSoftEllipse = (ctx, colorInner, colorOuter) => {
        for (const wx of [-size, 0, size]) {
          for (const wy of [-size, 0, size]) {
            const px = cx + ox + wx;
            const py = cy + oy + wy;
            if (px + rx < 0 || px - rx > size || py + ry < 0 || py - ry > size) continue;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(rot);
            ctx.scale(1, ry / rx);
            const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
            g.addColorStop(0, colorInner);
            g.addColorStop(0.55, colorInner);
            g.addColorStop(1, colorOuter);
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(0, 0, rx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      };

      // Subtle wet darkening (keeps slate readable, not black holes)
      drawSoftEllipse(diff, 'rgba(14, 20, 32, 0.30)', 'rgba(14, 20, 32, 0)');
      // Glossy low roughness puddle (~0.13 effective roughness with material.roughness=0.85)
      drawSoftEllipse(rough, 'rgba(38, 38, 38, 0.90)', 'rgba(38, 38, 38, 0)');
      // Flat water surface in heightmap
      drawSoftEllipse(height, 'rgba(128, 128, 128, 0.85)', 'rgba(128, 128, 128, 0)');
    }
  }

  // Subtle asphalt cracks
  diff.strokeStyle = 'rgba(10, 14, 22, 0.55)';
  diff.lineWidth = 1.5;
  height.strokeStyle = 'rgb(60, 60, 60)';
  height.lineWidth = 1.5;
  for (let c = 0; c < 8; c++) {
    let x = rng() * size;
    let y = rng() * size;
    diff.beginPath(); diff.moveTo(x, y);
    height.beginPath(); height.moveTo(x, y);
    for (let s = 0; s < 9; s++) {
      x += (rng() - 0.5) * 70;
      y += (rng() - 0.5) * 70;
      diff.lineTo(x, y);
      height.lineTo(x, y);
    }
    diff.stroke();
    height.stroke();
  }

  // Weathered industrial lane markings & crosswalk dashes
  diff.fillStyle = 'rgba(218, 184, 92, 0.20)';
  diff.fillRect(size / 2 - 5, 36, 10, 160);
  diff.fillRect(size / 2 - 5, 290, 10, 160);
  diff.fillRect(size / 2 - 5, 550, 10, 160);
  diff.fillRect(size / 2 - 5, 810, 10, 160);
  diff.fillStyle = 'rgba(180, 195, 215, 0.08)';
  for (let x = 96; x < size - 96; x += 64) {
    diff.fillRect(x, 22, 34, 48);
  }

  const normalCanvas = buildNormalMapFromHeight(heightCanvas, 1.15);

  const configure = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    tex.anisotropy = 8;
    return tex;
  };

  return {
    map: configure(diffCanvas, true),
    roughnessMap: configure(roughCanvas, false),
    normalMap: configure(normalCanvas, false)
  };
}

export function createProceduralEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1220);

  const domeLights = [
    { pos: [-10, 6, -10], color: 0x00dfff, size: 6 },
    { pos: [10, 6, -10], color: 0xff286c, size: 6 },
    { pos: [10, 6, 10], color: 0x00dfff, size: 6 },
    { pos: [-10, 6, 10], color: 0xffb52e, size: 5 },
    { pos: [0, 14, 0], color: 0xa8ceff, size: 10 }
  ];
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  for (const dl of domeLights) {
    const mat = new THREE.MeshBasicMaterial({ color: dl.color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(planeGeo, mat);
    mesh.position.set(...dl.pos);
    mesh.scale.set(dl.size, dl.size, 1);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  }
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  planeGeo.dispose();
  return rt.texture;
}

export function createConcreteTexture() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size);

  ctx.fillStyle = '#343c4b';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 42 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 9})`;
    ctx.fillRect(x, y, 2, 2);
  }

  for (let i = 0; i < 24; i++) {
    const x = Math.random() * size;
    const w = 4 + Math.random() * 14;
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, 'rgba(10, 12, 16, 0.45)');
    g.addColorStop(1, 'rgba(10, 12, 16, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, size * 0.65);
  }

  ctx.fillStyle = '#d49a00';
  ctx.fillRect(0, size - 56, size, 42);
  ctx.fillStyle = '#14171c';
  for (let x = -48; x < size + 48; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, size - 56);
    ctx.lineTo(x + 24, size - 56);
    ctx.lineTo(x + 6, size - 14);
    ctx.lineTo(x - 18, size - 14);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

export function createCrateTexture() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size);
  const { canvas: heightCanvas, ctx: hctx } = makeCanvas(size);

  ctx.fillStyle = '#283344';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 34 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v}, ${v + 8}, ${v + 16})`;
    ctx.fillRect(x, y, 4, 1);
  }

  // Outer reinforced frame
  ctx.strokeStyle = '#384b61';
  ctx.lineWidth = 34;
  ctx.strokeRect(17, 17, size - 34, size - 34);
  hctx.strokeStyle = '#d8d8d8';
  hctx.lineWidth = 34;
  hctx.strokeRect(17, 17, size - 34, size - 34);

  // Diagonal brace
  ctx.beginPath();
  ctx.moveTo(34, 34); ctx.lineTo(size - 34, size - 34);
  ctx.moveTo(size - 34, 34); ctx.lineTo(34, size - 34);
  ctx.lineWidth = 18; ctx.strokeStyle = '#28384a'; ctx.stroke();

  // Hazard band along bottom
  ctx.fillStyle = '#c88c00';
  ctx.fillRect(36, size - 82, size - 72, 26);
  ctx.fillStyle = '#14171c';
  for (let x = 24; x < size - 24; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, size - 82); ctx.lineTo(x + 18, size - 82);
    ctx.lineTo(x + 6, size - 56); ctx.lineTo(x - 12, size - 56);
    ctx.closePath(); ctx.fill();
  }

  // Bolts & rivets
  ctx.fillStyle = '#6c849f';
  hctx.fillStyle = '#ffffff';
  const rPos = [48, size / 2, size - 48];
  rPos.forEach((rx) => rPos.forEach((ry) => {
    if (rx === size / 2 && ry === size / 2) return;
    ctx.beginPath(); ctx.arc(rx, ry, 7, 0, Math.PI * 2); ctx.fill();
    hctx.beginPath(); hctx.arc(rx, ry, 7, 0, Math.PI * 2); hctx.fill();
  }));

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(buildNormalMapFromHeight(heightCanvas, 1.4));
  normalMap.anisotropy = 8;

  return { map, normalMap };
}

/**
 * Adds detailed non-collidable exterior trims (reinforced corners, panels, emissive LED)
 * onto each 2.2x2.2x2.2 crate without changing its collision boundaries.
 */
export function decorateCrate(crateMesh) {
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x3b495c, metalness: 0.85, roughness: 0.28 });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x00dfff });
  const cornerGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  const s = 1.02;
  for (const cx of [-s, s]) {
    for (const cy of [-s, s]) {
      for (const cz of [-s, s]) {
        const c = new THREE.Mesh(cornerGeo, metalMat);
        c.position.set(cx, cy, cz);
        crateMesh.add(c);
      }
    }
  }
  // Emissive status bar on top & front faces
  const barGeo = new THREE.BoxGeometry(0.5, 0.08, 0.04);
  const frontLed = new THREE.Mesh(barGeo, ledMat);
  frontLed.position.set(0, 0.25, 1.11);
  const backLed = new THREE.Mesh(barGeo, ledMat);
  backLed.position.set(0, 0.25, -1.11);
  const topLed = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.14), ledMat);
  topLed.position.set(0, 1.11, 0);
  crateMesh.add(frontLed, backLed, topLed);
}

/**
 * Adds non-collidable perimeter industrial props strictly outside combat paths:
 * - 8 electrical conduits
 * - 4 ventilation units
 * - 4 warning signs
 * - 8 industrial support columns
 * - 12 ground cables
 */
export function addPerimeterProps(scene, arenaSize = 44) {
  const half = arenaSize / 2;
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x222b38, metalness: 0.78, roughness: 0.42 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x151b24, metalness: 0.65, roughness: 0.55 });
  const signMat = new THREE.MeshStandardMaterial({ color: 0xffb52e, emissive: 0x805000, emissiveIntensity: 0.7, roughness: 0.45 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.7, metalness: 0.3 });

  // 8 industrial support columns on outer perimeter walls
  const colGeo = new THREE.BoxGeometry(0.85, 4.2, 0.85);
  const colCoords = [
    [-12, -half - 0.1], [12, -half - 0.1],
    [-12, half + 0.1], [12, half + 0.1],
    [-half - 0.1, -12], [-half - 0.1, 12],
    [half + 0.1, -12], [half + 0.1, 12]
  ];
  for (const [x, z] of colCoords) {
    const col = new THREE.Mesh(colGeo, metalMat);
    col.position.set(x, 2.1, z);
    col.receiveShadow = true;
    scene.add(col);
  }

  // 8 electrical conduits running along interior wall faces
  const conduitGeo = new THREE.CylinderGeometry(0.08, 0.08, 9, 6);
  const conduits = [
    [-6, 1.8, -half + 0.68, Math.PI / 2, 0], [6, 1.8, -half + 0.68, Math.PI / 2, 0],
    [-6, 1.8, half - 0.68, Math.PI / 2, 0], [6, 1.8, half - 0.68, Math.PI / 2, 0],
    [-half + 0.68, 1.8, -6, 0, Math.PI / 2], [-half + 0.68, 1.8, 6, 0, Math.PI / 2],
    [half - 0.68, 1.8, -6, 0, Math.PI / 2], [half - 0.68, 1.8, 6, 0, Math.PI / 2]
  ];
  for (const [x, y, z, rz, rx] of conduits) {
    const pipe = new THREE.Mesh(conduitGeo, darkMat);
    pipe.position.set(x, y, z);
    pipe.rotation.set(rx, 0, rz);
    scene.add(pipe);
  }

  // 4 ventilation units mounted on outer wall edges
  const ventGeo = new THREE.BoxGeometry(2.6, 1.2, 0.65);
  [[-15, -half + 0.3], [15, -half + 0.3], [-15, half - 0.3], [15, half - 0.3]].forEach(([x, z]) => {
    const vent = new THREE.Mesh(ventGeo, darkMat);
    vent.position.set(x, 2.8, z);
    scene.add(vent);
  });

  // 4 warning signs near cardinal walls
  const signGeo = new THREE.BoxGeometry(1.4, 0.75, 0.08);
  [[0, -half + 0.68, 0], [0, half - 0.68, 0], [-half + 0.68, 0, Math.PI / 2], [half - 0.68, 0, Math.PI / 2]].forEach(([x, z, ry]) => {
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(x, 2.25, z);
    sign.rotation.y = ry;
    scene.add(sign);
  });

  // 12 ground cables hugging the arena borders
  const cableGeo = new THREE.CylinderGeometry(0.055, 0.055, 4.5, 5);
  for (let i = 0; i < 12; i++) {
    const side = i % 4;
    const t = -14 + Math.floor(i / 4) * 14;
    const cable = new THREE.Mesh(cableGeo, cableMat);
    if (side === 0) { cable.position.set(t, 0.04, -half + 1.0); cable.rotation.z = Math.PI / 2; }
    else if (side === 1) { cable.position.set(t, 0.04, half - 1.0); cable.rotation.z = Math.PI / 2; }
    else if (side === 2) { cable.position.set(-half + 1.0, 0.04, t); cable.rotation.x = Math.PI / 2; }
    else { cable.position.set(half - 1.0, 0.04, t); cable.rotation.x = Math.PI / 2; }
    scene.add(cable);
  }
}
