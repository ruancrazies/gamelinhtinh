/**
 * Procedural canvas-generated painterly textures (< 512px) for stylized surfaces.
 */
import * as THREE from 'three';

export interface TextureSet {
  plaster: THREE.CanvasTexture;
  plasterBump: THREE.CanvasTexture;
  roofTiles: THREE.CanvasTexture;
  roofBump: THREE.CanvasTexture;
  cobble: THREE.CanvasTexture;
  cobbleBump: THREE.CanvasTexture;
  plazaStone: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  dirt: THREE.CanvasTexture;
  wheat: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  stoneWall: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  awningGold: THREE.CanvasTexture;
  awningRed: THREE.CanvasTexture;
  sand: THREE.CanvasTexture;
}

function makeCanvas(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function pseudoRand(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function createPainterlyTextures(): TextureSet {
  const plaster = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#f5f2eb';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 420; i++) {
      const x = pseudoRand(i * 3) * s;
      const y = pseudoRand(i * 3 + 1) * s;
      const w = 10 + pseudoRand(i * 3 + 2) * 26;
      const h = 4 + pseudoRand(i * 5) * 10;
      const shade = 232 + Math.floor(pseudoRand(i * 7) * 22);
      ctx.fillStyle = `rgba(${shade}, ${shade - 4}, ${shade - 10}, 0.28)`;
      ctx.fillRect(x, y, w, h);
    }
  }, 2, 2);

  const roofTiles = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#e8e0d8';
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 8;
    const rw = s / cols;
    const rh = s / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (rw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * rw + off;
        const y = r * rh;
        const lum = 212 + Math.floor(pseudoRand(r * 31 + c * 17) * 35);
        ctx.fillStyle = `rgb(${lum}, ${lum - 8}, ${lum - 14})`;
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, rw - 2, rh - 2, 4);
        ctx.fill();
        ctx.strokeStyle = 'rgba(70,45,55,0.22)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }, 3, 3);

  const cobble = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#7e736b';
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 8;
    const cw = s / cols;
    const ch = s / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const v = 186 + Math.floor(pseudoRand(r * 23 + c * 41) * 44);
        const warm = Math.floor(pseudoRand(r * 11 + c * 19) * 20);
        const tint = r % 3 === 0 ? 6 : -4;
        ctx.fillStyle = `rgb(${Math.min(250, v + warm)}, ${Math.min(245, v + Math.floor(warm * 0.55) + tint)}, ${v - 8})`;
        ctx.beginPath();
        ctx.roundRect(c * cw + off + 2.5, r * ch + 2.5, cw - 5, ch - 5, 5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(72, 58, 52, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }, 1, 1);

  const plazaStone = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#b9aa97';
    ctx.fillRect(0, 0, s, s);
    const step = 32;
    for (let y = 0; y < s; y += step) {
      for (let x = 0; x < s; x += step) {
        const lum = 216 + Math.floor(pseudoRand(x * 7 + y * 13) * 26);
        ctx.fillStyle = `rgb(${Math.min(252, lum + 10)}, ${lum}, ${lum - 14})`;
        ctx.fillRect(x + 1.5, y + 1.5, step - 3, step - 3);
      }
    }
  }, 1, 1);

  const grass = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#8ec24f';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 650; i++) {
      const x = pseudoRand(i * 4) * s;
      const y = pseudoRand(i * 4 + 1) * s;
      const r = 4 + pseudoRand(i * 4 + 2) * 12;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(176, 212, 84, 0.32)' : 'rgba(98, 158, 62, 0.25)';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.5, pseudoRand(i) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 1, 1);

  const dirt = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#caa77d';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 450; i++) {
      const x = pseudoRand(i * 5) * s;
      const y = pseudoRand(i * 5 + 1) * s;
      const r = 3 + pseudoRand(i * 5 + 2) * 9;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(165, 126, 86, 0.28)' : 'rgba(225, 195, 154, 0.25)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 1, 1);

  const wheat = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#e5be42';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 600; i++) {
      const x = pseudoRand(i * 3) * s;
      const y = pseudoRand(i * 3 + 1) * s;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 232, 118, 0.5)' : 'rgba(189, 138, 30, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 3, y - 14);
      ctx.stroke();
    }
  }, 1, 1);

  const wood = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#9b673c';
    ctx.fillRect(0, 0, s, s);
    const planks = 6;
    const pw = s / planks;
    for (let p = 0; p < planks; p++) {
      const shade = Math.floor(pseudoRand(p * 19) * 24) - 12;
      ctx.fillStyle = `rgb(${155 + shade}, ${103 + shade}, ${60 + Math.floor(shade * 0.5)})`;
      ctx.fillRect(p * pw + 1, 0, pw - 2, s);
      ctx.strokeStyle = 'rgba(65,36,18,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p * pw, 0);
      ctx.lineTo(p * pw, s);
      ctx.stroke();
    }
  }, 2, 2);

  const stoneWall = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#d4cbbd';
    ctx.fillRect(0, 0, s, s);
    const rows = 6;
    const cols = 4;
    const bw = s / cols;
    const bh = s / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const v = 200 + Math.floor(pseudoRand(r * 13 + c * 29) * 32);
        ctx.fillStyle = `rgb(${v + 6}, ${v + 2}, ${v - 8})`;
        ctx.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
  }, 2, 2);

  const awningGold = makeCanvas(128, (ctx, s) => {
    const stripes = 6;
    const sw = s / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#f4b333' : '#fff0cc';
      ctx.fillRect(i * sw, 0, sw, s);
    }
  }, 2, 1);

  const awningRed = makeCanvas(128, (ctx, s) => {
    const stripes = 6;
    const sw = s / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#d24d3e' : '#faf3e8';
      ctx.fillRect(i * sw, 0, sw, s);
    }
  }, 2, 1);

  const sand = makeCanvas(256, (ctx, s) => {
    ctx.fillStyle = '#e7cf98';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 500; i++) {
      const x = pseudoRand(i * 3) * s;
      const y = pseudoRand(i * 3 + 1) * s;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 244, 204, 0.3)' : 'rgba(195, 165, 108, 0.25)';
      ctx.fillRect(x, y, 4, 3);
    }
  }, 4, 4);

  // Subtle bump/height textures for painterly tactile surface relief
  const toBump = (src: THREE.CanvasTexture, rx: number, ry: number): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(src.image as HTMLCanvasElement);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.anisotropy = 4;
    return tex;
  };

  return {
    plaster,
    plasterBump: toBump(plaster, 2, 2),
    roofTiles,
    roofBump: toBump(roofTiles, 3, 3),
    cobble,
    cobbleBump: toBump(cobble, 1, 1),
    plazaStone,
    grass,
    dirt,
    wheat,
    wood,
    woodBump: toBump(wood, 2, 2),
    stoneWall,
    stoneBump: toBump(stoneWall, 2, 2),
    awningGold,
    awningRed,
    sand,
  };
}
