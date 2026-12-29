import * as THREE from 'three';

function makeCanvas(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d') };
}

export function createAsphaltTextures() {
  const size = 1024;
  const { canvas: diffCanvas, ctx: diff } = makeCanvas(size);
  const { canvas: roughCanvas, ctx: rough } = makeCanvas(size);

  // Base dark wet asphalt
  diff.fillStyle = '#12161f';
  diff.fillRect(0, 0, size, size);

  rough.fillStyle = '#b0b0b0'; // fairly rough dry areas
  rough.fillRect(0, 0, size, size);

  // Fine aggregate grain
  for (let i = 0; i < 42000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 14 + Math.floor(Math.random() * 28);
    diff.fillStyle = `rgb(${v}, ${v + 3}, ${v + 8})`;
    diff.fillRect(x, y, 2, 2);

    const rv = 130 + Math.floor(Math.random() * 90);
    rough.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
    rough.fillRect(x, y, 2, 2);
  }

  // Realistic wet puddles (darker diffuse, glossy low roughness)
  for (let i = 0; i < 16; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 40 + Math.random() * 110;
    const gd = diff.createRadialGradient(x, y, 6, x, y, r);
    gd.addColorStop(0, 'rgba(5, 8, 14, 0.72)');
    gd.addColorStop(1, 'rgba(5, 8, 14, 0)');
    diff.fillStyle = gd;
    diff.beginPath();
    diff.arc(x, y, r, 0, Math.PI * 2);
    diff.fill();

    const gr = rough.createRadialGradient(x, y, 6, x, y, r);
    gr.addColorStop(0, 'rgba(20, 20, 20, 0.92)');
    gr.addColorStop(1, 'rgba(20, 20, 20, 0)');
    rough.fillStyle = gr;
    rough.beginPath();
    rough.arc(x, y, r, 0, Math.PI * 2);
    rough.fill();
  }

  // Cracks
  diff.strokeStyle = 'rgba(3, 5, 9, 0.85)';
  diff.lineWidth = 2;
  for (let c = 0; c < 10; c++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    diff.beginPath();
    diff.moveTo(x, y);
    for (let s = 0; s < 10; s++) {
      x += (Math.random() - 0.5) * 65;
      y += (Math.random() - 0.5) * 65;
      diff.lineTo(x, y);
    }
    diff.stroke();
  }

  // Subtle weathered road lane markings
  diff.fillStyle = 'rgba(210, 175, 70, 0.16)';
  diff.fillRect(size / 2 - 6, 40, 12, 140);
  diff.fillRect(size / 2 - 6, 260, 12, 140);
  diff.fillRect(size / 2 - 6, 480, 12, 140);
  diff.fillRect(size / 2 - 6, 700, 12, 140);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(10, 10);
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(10, 10);
  roughnessMap.anisotropy = 8;

  return { map, roughnessMap };
}

export function createConcreteTexture() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size);

  ctx.fillStyle = '#2d333d';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 32 + Math.floor(Math.random() * 36);
    ctx.fillStyle = `rgb(${v}, ${v + 3}, ${v + 7})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Grime streaks
  for (let i = 0; i < 24; i++) {
    const x = Math.random() * size;
    const w = 4 + Math.random() * 14;
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, 'rgba(10, 12, 16, 0.45)');
    g.addColorStop(1, 'rgba(10, 12, 16, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, size * 0.65);
  }

  // Hazard stripe along bottom
  ctx.fillStyle = '#c88c00';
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

  ctx.fillStyle = '#1e2733';
  ctx.fillRect(0, 0, size, size);

  // Brushed metal noise
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 26 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v}, ${v + 8}, ${v + 16})`;
    ctx.fillRect(x, y, 4, 1);
  }

  // Outer frame
  ctx.strokeStyle = '#384b61';
  ctx.lineWidth = 34;
  ctx.strokeRect(17, 17, size - 34, size - 34);

  // Diagonal brace
  ctx.beginPath();
  ctx.moveTo(34, 34);
  ctx.lineTo(size - 34, size - 34);
  ctx.moveTo(size - 34, 34);
  ctx.lineTo(34, size - 34);
  ctx.lineWidth = 18;
  ctx.strokeStyle = '#28384a';
  ctx.stroke();

  // Rivets
  ctx.fillStyle = '#5f768f';
  const rPos = [48, size - 48];
  rPos.forEach((rx) => rPos.forEach((ry) => {
    ctx.beginPath();
    ctx.arc(rx, ry, 6, 0, Math.PI * 2);
    ctx.fill();
  }));

  // Glowing bio-tag center
  ctx.fillStyle = '#00f0ff';
  ctx.fillRect(size / 2 - 44, size / 2 - 14, 88, 28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
