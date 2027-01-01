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
  // Paint is authored in 1024 units but drawn at 2048 so markings stay crisp up close.
  const { canvas: diffCanvas, ctx: diff } = makeCanvas(size * 2);
  diff.scale(2, 2);
  const { canvas: roughCanvas, ctx: rough } = makeCanvas(size);
  const { canvas: heightCanvas, ctx: height } = makeCanvas(size);
  const { canvas: wetCanvas, ctx: wet } = makeCanvas(size);
  const { canvas: metalCanvas, ctx: metal } = makeCanvas(size);
  metal.fillStyle = '#808080';
  metal.fillRect(0, 0, size, size);
  wet.fillStyle = '#000';
  wet.fillRect(0, 0, size, size);

  diff.fillStyle = '#2a3139';
  diff.fillRect(0, 0, size, size);

  rough.fillStyle = '#ffffff';
  rough.fillRect(0, 0, size, size);

  height.fillStyle = '#808080';
  height.fillRect(0, 0, size, size);

  // Fine aggregate grain
  for (let i = 0; i < 42000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 35 + Math.floor(rng() * 32);
    diff.fillStyle = `rgb(${v}, ${v + 4}, ${v + 9})`;
    diff.fillRect(x, y, 1.1, 1.1);

    const rv = 210 + Math.floor(rng() * 45);
    rough.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
    rough.fillRect(x, y, 2, 2);

    const hv = 100 + Math.floor(rng() * 75);
    height.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
    height.fillRect(x, y, 2, 2);
  }

  // Sixteen seeded irregular patches, each built from overlapping lobes.
  for (let i = 0; i < 16; i++) {
    const cx = (i % 4 + .28 + rng() * .44) * size / 4;
    const cy = (Math.floor(i / 4) + .28 + rng() * .44) * size / 4;
    const subCount = 3 + Math.floor(rng() * 3);
    for (let s = 0; s < subCount; s++) {
      const ox = (rng() - 0.5) * 56;
      const oy = (rng() - 0.5) * 49;
      const rx = 34 + rng() * 67;
      const ry = 25 + rng() * 57;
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
      drawSoftEllipse(diff, 'rgba(41, 54, 66, 0.12)', 'rgba(41, 54, 66, 0)');
      // Glossy low roughness puddle (~0.13 effective roughness with material.roughness=0.85)
      drawSoftEllipse(rough, 'rgba(45, 45, 45, 1)', 'rgba(45, 45, 45, 0)');
      drawSoftEllipse(wet, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)');
      drawSoftEllipse(metal, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)');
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

  // A painted staging rectangle and worn safety chevrons leave the central lanes open.
  diff.strokeStyle = 'rgba(186, 193, 195, .46)';
  diff.lineWidth = 5.5;
  diff.strokeRect(376, 377, 272, 270);
  diff.strokeStyle = 'rgba(171, 120, 52, .55)';
  diff.strokeRect(247, 78, 530, 869);
  diff.strokeStyle = 'rgba(190, 198, 202, .50)';
  diff.lineWidth = 9;
  for (const [px, py] of [[388,395],[601,395],[388,622],[601,622]]) {
    for (let i = 0; i < 3; i++) {
      diff.beginPath();
      diff.moveTo(px + i * 11, py + 12);
      diff.lineTo(px + i * 11 + 20, py);
      diff.stroke();
    }
  }
  for (const py of [28, 942]) {
    diff.fillStyle = 'rgba(187, 124, 42, .53)';
    for (let x = 439; x <= 585; x += 16) {
      diff.beginPath();
      diff.moveTo(x, py); diff.lineTo(x+8, py);
      diff.lineTo(x-27, py+53); diff.lineTo(x-35, py+53);
      diff.fill();
    }
  }
  diff.save();
  diff.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 21000; i++) {
    diff.fillStyle = i % 3 === 0 ? 'rgba(35,40,46,.35)' : 'rgba(70,75,80,.18)';
    diff.fillRect(rng()*size, rng()*size, .6+rng()*2, .6+rng()*1.4);
  }
  diff.restore();

  const normalCanvas = buildNormalMapFromHeight(heightCanvas, 1.15);

  const configure = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 1);
    tex.anisotropy = 8;
    return tex;
  };

  return {
    map: configure(diffCanvas, true),
    roughnessMap: configure(roughCanvas, false),
    normalMap: configure(normalCanvas, false),
    wetnessMap: configure(wetCanvas, false),
    metalnessMap: configure(metalCanvas, false)
  };
}

export function createProceduralEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x526170);

  const domeLights = [
    { pos: [-10, 6, -10], color: 0x00dfff, size: 6 },
    { pos: [10, 6, -10], color: 0xff286c, size: 6 },
    { pos: [10, 6, 10], color: 0x00dfff, size: 6 },
    { pos: [-10, 6, 10], color: 0xffb52e, size: 5 },
    { pos: [0, 14, 7], color: 0xb6d6ff, size: 15 }
  ];
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  for (const dl of domeLights) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(dl.color).multiplyScalar(1.65), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(planeGeo, mat);
    mesh.position.set(...dl.pos);
    mesh.scale.set(dl.size, dl.size, 1);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  }
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  for (const mesh of envScene.children) mesh.material.dispose();
  planeGeo.dispose();
  return rt;
}
