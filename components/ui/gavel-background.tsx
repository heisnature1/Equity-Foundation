"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Volume2, VolumeX } from "lucide-react";

// ---------- Procedural 3D value noise / fBM (deterministic, zero external assets) ----------
function makeHash3D(seed: number) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const val = (x: number, y: number, z: number) =>
    perm[(perm[(perm[x & 255] + (y & 255)) & 255] + (z & 255)) & 255] / 255;

  const noise = (x: number, y: number, z: number) => {
    const X = Math.floor(x);
    const Y = Math.floor(y);
    const Z = Math.floor(z);
    const xf = fade(x - X);
    const yf = fade(y - Y);
    const zf = fade(z - Z);
    return lerp(
      lerp(
        lerp(val(X, Y, Z), val(X + 1, Y, Z), xf),
        lerp(val(X, Y + 1, Z), val(X + 1, Y + 1, Z), xf),
        yf,
      ),
      lerp(
        lerp(val(X, Y, Z + 1), val(X + 1, Y, Z + 1), xf),
        lerp(val(X, Y + 1, Z + 1), val(X + 1, Y + 1, Z + 1), xf),
        yf,
      ),
      zf,
    );
  };

  return (x: number, y: number, z: number, octaves = 4) => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x * freq, y * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.02;
    }
    return sum / norm;
  };
}

function heightToNormalCanvas(
  heightField: Float32Array,
  w: number,
  h: number,
  strength: number,
) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx =
        (heightField[y * w + xp] - heightField[y * w + xm]) * strength;
      const dy =
        (heightField[yp * w + x] - heightField[ym * w + x]) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const i = (y * w + x) * 4;
      img.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

type TextureSet = {
  map?: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
};

/**
 * Rich glossy reddish-espresso mahogany texture set for the turned gavel & sound block.
 */
function createMahoganyTextureSet({
  width = 512,
  height = 512,
  seed = 109,
  ringCount = 9.0,
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = makeHash3D(seed);
  const colorCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = roughCanvas.width = width;
  colorCanvas.height = roughCanvas.height = height;
  const cCtx = colorCanvas.getContext("2d")!;
  const rCtx = roughCanvas.getContext("2d")!;
  const cImg = cCtx.createImageData(width, height);
  const rImg = rCtx.createImageData(width, height);
  const heightField = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const angle = u * Math.PI * 2;
      const cx = Math.cos(angle);
      const cz = Math.sin(angle);

      const warp = fbm(cx * 1.1 + 3.2, v * 2.2, cz * 1.1 + 1.4, 4);
      const fiber = fbm(cx * 3.8 + 8.5, v * 15.0, cz * 3.8 + 5.1, 3);
      const ringPhase = (v * ringCount * 0.45 + warp * 1.85 + fiber * 0.25) * Math.PI * 2;
      const grain = 0.5 + Math.sin(ringPhase) * 0.3 + (fiber - 0.5) * 0.4;
      const pores = fbm(cx * 8.5 + 1.1, v * 46.0, cz * 8.5 + 2.7, 2);
      const poreDip = pores < 0.25 ? (0.25 - pores) * 1.9 : 0;

      const tone = fbm(cx * 0.8 + 12.0, v * 1.4 + 4.0, cz * 0.8, 2);
      const s = Math.max(
        0,
        Math.min(
          1,
          (0.28 + grain * 0.44 + fiber * 0.14 - poreDip * 0.16) *
            (0.84 + tone * 0.28),
        ),
      );

      // Rich lacquered mahogany palette (deep espresso + warm auburn highlights)
      const idx = (y * width + x) * 4;
      cImg.data[idx] = Math.round(38 + s * 98 + s * s * 22);
      cImg.data[idx + 1] = Math.round(16 + s * 46 + s * s * 10);
      cImg.data[idx + 2] = Math.round(9 + s * 22 + s * s * 5);
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.18,
        Math.min(0.56, 0.21 + (1 - grain) * 0.1 + poreDip * 0.26),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * width + x] = grain * 0.26 - poreDip * 0.42;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, width, height, 1.0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = anisotropy;

  return { map, normalMap, roughnessMap };
}

/**
 * Flat-sawn lacquered mahogany plank grain for the top of the sound block
 * (flowing parallel lines — zero bullseye rings).
 */
function createMahoganySlabSet({
  size = 512,
  seed = 311,
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = makeHash3D(seed);
  const colorCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = roughCanvas.width = size;
  colorCanvas.height = roughCanvas.height = size;
  const cCtx = colorCanvas.getContext("2d")!;
  const rCtx = roughCanvas.getContext("2d")!;
  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = fbm(u * 1.4, v * 3.6, 0.9, 4);
      const streak = fbm(u * 2.2 + 4.3, v * 20.0, 1.8, 3);
      const wave = Math.sin(u * Math.PI * 1.4 + warp * 1.3) * 0.035;
      const lines =
        Math.sin((v * 10.5 + wave + warp * 0.95 + streak * 0.14) * Math.PI * 2) *
          0.5 +
        0.5;
      const grain = 0.5 + (lines - 0.5) * 0.55;
      const pores = fbm(u * 6.5, v * 42.0, 2.3, 2);
      const poreDip = pores < 0.25 ? (0.25 - pores) * 1.6 : 0;

      // Subtle glossy center patina where the gavel strikes
      const dx = u - 0.5;
      const dy = v - 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const patina = dist < 0.26 ? (1 - dist / 0.26) * 0.06 : 0;

      const tone = fbm(u * 1.8 + 8.0, v * 1.6 + 2.0, 1.2, 2);
      const s = Math.max(
        0,
        Math.min(
          1,
          (0.32 + grain * 0.4 + streak * 0.12 - poreDip * 0.16 - patina) *
            (0.84 + tone * 0.28),
        ),
      );

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.round(40 + s * 98 + s * s * 20);
      cImg.data[idx + 1] = Math.round(18 + s * 46 + s * s * 9);
      cImg.data[idx + 2] = Math.round(10 + s * 21 + s * s * 4);
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.18,
        Math.min(0.56, 0.2 + (1 - grain) * 0.1 + poreDip * 0.25 + patina * 0.5),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = grain * 0.24 - poreDip * 0.4;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, size, size, 0.9);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.anisotropy = anisotropy;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = anisotropy;
  return { map, normalMap, roughnessMap };
}

/**
 * Full-grain pebbled antique book leather with optional delicate gold-foil border frame.
 */
function createLeatherTextureSet({
  size = 512,
  seed = 401,
  baseRgb = [82, 48, 30] as [number, number, number],
  goldBorder = false,
  spineFoil = false,
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = makeHash3D(seed);
  const colorCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = roughCanvas.width = size;
  colorCanvas.height = roughCanvas.height = size;
  const cCtx = colorCanvas.getContext("2d")!;
  const rCtx = roughCanvas.getContext("2d")!;
  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pebble = fbm(u * 42.0, v * 42.0, 1.3, 3);
      const crease = fbm(u * 5.2, v * 6.5, 3.1, 3);
      const vignette =
        1.0 -
        0.18 *
          Math.pow(Math.max(Math.abs(u - 0.5) * 2, Math.abs(v - 0.5) * 2), 2.4);
      const shade = (0.76 + pebble * 0.24 + (crease - 0.5) * 0.16) * vignette;

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.round(Math.min(255, baseRgb[0] * shade));
      cImg.data[idx + 1] = Math.round(Math.min(255, baseRgb[1] * shade));
      cImg.data[idx + 2] = Math.round(Math.min(255, baseRgb[2] * shade));
      cImg.data[idx + 3] = 255;

      const rough = Math.max(0.46, Math.min(0.84, 0.56 + (1 - pebble) * 0.22));
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = pebble * 0.52 + crease * 0.18;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  if (goldBorder) {
    cCtx.strokeStyle = "rgba(198, 158, 78, 0.72)";
    cCtx.lineWidth = 3;
    cCtx.strokeRect(24, 24, size - 48, size - 48);
    cCtx.strokeStyle = "rgba(182, 142, 64, 0.48)";
    cCtx.lineWidth = 1.5;
    cCtx.strokeRect(34, 34, size - 68, size - 68);
  }

  if (spineFoil) {
    // Embossed gold rules wrapping around the curved spine (v runs along book width X)
    cCtx.fillStyle = "rgba(205, 166, 86, 0.8)";
    for (const py of [0.14, 0.165, 0.835, 0.86]) {
      cCtx.fillRect(0, Math.round(size * py), size, 3);
    }
    // Delicate faux stamped legal title block toward the right half of the spine
    cCtx.fillStyle = "rgba(212, 176, 98, 0.62)";
    cCtx.fillRect(Math.round(size * 0.34), Math.round(size * 0.61), Math.round(size * 0.32), 5);
    cCtx.fillRect(Math.round(size * 0.4), Math.round(size * 0.65), Math.round(size * 0.2), 4);
    cCtx.fillRect(Math.round(size * 0.37), Math.round(size * 0.685), Math.round(size * 0.26), 4);
  }

  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.35);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.anisotropy = anisotropy;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = anisotropy;
  return { map, normalMap, roughnessMap };
}

/**
 * Stacked cream/ivory book pages texture with fine horizontal striations and cover-edge AO shadow.
 */
function createPageEdgeTextureSet({
  width = 512,
  height = 128,
  seed = 509,
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = makeHash3D(seed);
  const colorCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = roughCanvas.width = width;
  colorCanvas.height = roughCanvas.height = height;
  const cCtx = colorCanvas.getContext("2d")!;
  const rCtx = roughCanvas.getContext("2d")!;
  const cImg = cCtx.createImageData(width, height);
  const rImg = rCtx.createImageData(width, height);
  const heightField = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const leaf =
      Math.sin(v * 68.0 * Math.PI) * 0.5 +
      0.5 +
      (fbm(0.5, v * 36.0, 1.1, 2) - 0.5) * 0.45;
    // Slight shadow tucked under the overhanging leather cover boards
    const edgeAo = 0.72 + 0.28 * Math.pow(Math.sin(v * Math.PI), 0.35);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const noise = fbm(u * 4.5, v * 12.0, 0.7, 2);
      const tone = Math.max(
        0.58,
        Math.min(1.0, (0.86 + (leaf - 0.5) * 0.14 + (noise - 0.5) * 0.06) * edgeAo),
      );
      const idx = (y * width + x) * 4;
      cImg.data[idx] = Math.round(238 * tone);
      cImg.data[idx + 1] = Math.round(228 * tone);
      cImg.data[idx + 2] = Math.round(206 * tone);
      cImg.data[idx + 3] = 255;

      const rv = Math.round(Math.max(0.72, Math.min(0.95, 0.84 + (1 - leaf) * 0.08)) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * width + x] = leaf * 0.4;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, width, height, 1.0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.anisotropy = anisotropy;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = anisotropy;
  return { map, normalMap, roughnessMap };
}

function createBrushedBrassSet({
  width = 512,
  height = 256,
  seed = 777,
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = makeHash3D(seed);
  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext("2d")!;
  const rImg = rCtx.createImageData(width, height);
  const heightField = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const band = fbm(0.3, v * 48, 0.7, 3);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const angle = u * Math.PI * 2;
      const streak = fbm(
        Math.cos(angle) * 2.5,
        v * 92,
        Math.sin(angle) * 2.5,
        2,
      );
      const brush = band * 0.52 + streak * 0.48;
      const rough = Math.max(0.12, Math.min(0.34, 0.15 + brush * 0.16));
      const rv = Math.round(rough * 255);
      const idx = (y * width + x) * 4;
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
      heightField[y * width + x] = brush * 0.28;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, width, height, 0.6);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = anisotropy;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = anisotropy;

  return { roughnessMap, normalMap };
}

function createContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, "rgba(30, 18, 8, 0.58)");
  grad.addColorStop(0.55, "rgba(30, 18, 8, 0.22)");
  grad.addColorStop(1, "rgba(30, 18, 8, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDustSpriteTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255, 224, 150, 1)");
  grad.addColorStop(0.4, "rgba(218, 174, 86, 0.65)");
  grad.addColorStop(1, "rgba(218, 174, 86, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-contrast studio PMREM environment so antique brass and piano-lacquered
 * mahogany reflect crisp bright softboxes beside deep studio dark bands.
 */
function createStudioEnvMap(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x281f18);

  const makePanel = (
    color: number,
    intensity: number,
    w: number,
    h: number,
    pos: [number, number, number],
    lookAt: [number, number, number],
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...pos);
    mesh.lookAt(...lookAt);
    envScene.add(mesh);
  };

  // Large overhead warm-white key softbox (gives iconic curved glossy streak on mahogany & brass)
  makePanel(0xfff6e8, 4.8, 13, 6.2, [-3.8, 7.6, 5.2], [0, 0, 0]);
  // Crisp narrow vertical specular kicker on right-rear for brass rim brilliance
  makePanel(0xffd996, 5.4, 3.0, 9.5, [6.8, 4.0, -4.6], [0, 0, 0]);
  // Soft warm golden fill band low front-right
  makePanel(0xeec988, 2.3, 9.5, 4.2, [7.2, 1.8, 6.2], [0, 0, 0]);
  // Cool-ivory silhouette strip left-back
  makePanel(0xf6efe4, 2.6, 7.5, 7.0, [-7.2, 3.2, -4.2], [0, 0, 0]);
  // Dark studio bounce horizon keeps metal rich and deep instead of flat silver
  makePanel(0x16100b, 1.0, 26, 4.5, [0, -2.5, 0], [0, 1, 0]);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  return { texture: rt.texture, disposeTarget: () => rt.dispose() };
}

function hasWebGL() {
  try {
    const test = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (test.getContext("webgl2") ||
          test.getContext("webgl") ||
          test.getContext("experimental-webgl")),
    );
  } catch {
    return false;
  }
}

export default function GavelBackground() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const soundEnabledRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [webglAvailable, setWebglAvailable] = useState(() =>
    typeof window !== "undefined" ? hasWebGL() : true,
  );

  const ensureAudioContext = () => {
    if (!audioCtxRef.current) {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioContextClass) {
        audioCtxRef.current = new AudioContextClass();
      }
    }
    if (audioCtxRef.current?.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  };

  const playKnock = (strength = 1.0) => {
    if (!soundEnabledRef.current) return;
    const audioCtx = audioCtxRef.current;
    if (!audioCtx || audioCtx.state !== "running") return;

    const now = audioCtx.currentTime;
    const master = audioCtx.createGain();
    master.gain.setValueAtTime(Math.min(1.0, 0.72 * strength), now);
    master.connect(audioCtx.destination);

    // Rich wooden body thud
    const bodyOsc = audioCtx.createOscillator();
    bodyOsc.type = "triangle";
    bodyOsc.frequency.setValueAtTime(168, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(52, now + 0.14);
    const bodyGain = audioCtx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.95, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(master);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.25);

    // Dense mahogany resonance harmonic
    const knockOsc = audioCtx.createOscillator();
    knockOsc.type = "sine";
    knockOsc.frequency.setValueAtTime(342, now);
    knockOsc.frequency.exponentialRampToValueAtTime(140, now + 0.09);
    const knockGain = audioCtx.createGain();
    knockGain.gain.setValueAtTime(0.0001, now);
    knockGain.gain.linearRampToValueAtTime(0.42, now + 0.002);
    knockGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    knockOsc.connect(knockGain);
    knockGain.connect(master);
    knockOsc.start(now);
    knockOsc.stop(now + 0.14);

    // Crisp transient wood clack
    const noiseLen = Math.floor(audioCtx.sampleRate * 0.085);
    const noiseBuf = audioCtx.createBuffer(1, noiseLen, audioCtx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (noiseLen * 0.12));
    }
    const noiseSrc = audioCtx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const bp = audioCtx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(980, now);
    bp.Q.setValueAtTime(1.5, now);
    const nGain = audioCtx.createGain();
    nGain.gain.setValueAtTime(0.8, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    noiseSrc.connect(bp);
    bp.connect(nGain);
    nGain.connect(master);
    noiseSrc.start(now);
  };

  const handleToggleSound = () => {
    const next = !soundEnabledRef.current;
    soundEnabledRef.current = next;
    setSoundEnabled(next);
    if (next) {
      const ctx = ensureAudioContext();
      if (ctx) {
        ctx.resume().then(() => playKnock(0.42)).catch(() => {});
      }
    }
  };

  useEffect(() => {
    if (!webglAvailable) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => setWebglAvailable(false));
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 80);

    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const envMap = createStudioEnvMap(renderer);
    scene.environment = envMap.texture;

    // ---------- Procedural Texture Sets ----------
    const mahoganyBodyTex = createMahoganyTextureSet({
      seed: 109,
      ringCount: 8.5,
      anisotropy: maxAniso,
    });
    const mahoganyHandleTex = createMahoganyTextureSet({
      seed: 217,
      ringCount: 5.5,
      anisotropy: maxAniso,
    });
    const mahoganySlabTex = createMahoganySlabSet({
      seed: 311,
      anisotropy: maxAniso,
    });
    const brassTex = createBrushedBrassSet({
      seed: 777,
      anisotropy: maxAniso,
    });
    const leatherTopCoverTex = createLeatherTextureSet({
      seed: 401,
      baseRgb: [104, 62, 38],
      goldBorder: true,
      anisotropy: maxAniso,
    });
    const leatherTopSpineTex = createLeatherTextureSet({
      seed: 402,
      baseRgb: [94, 54, 33],
      spineFoil: true,
      anisotropy: maxAniso,
    });
    const leatherBotCoverTex = createLeatherTextureSet({
      seed: 403,
      baseRgb: [58, 36, 26],
      goldBorder: true,
      anisotropy: maxAniso,
    });
    const leatherBotSpineTex = createLeatherTextureSet({
      seed: 404,
      baseRgb: [48, 29, 21],
      spineFoil: true,
      anisotropy: maxAniso,
    });
    const pageEdgeTex = createPageEdgeTextureSet({
      seed: 509,
      anisotropy: maxAniso,
    });
    const contactShadowTex = createContactShadowTexture();
    const dustSprite = createDustSpriteTexture();

    // ---------- Materials ----------
    const lacquerMahoganyMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: mahoganyBodyTex.map,
      normalMap: mahoganyBodyTex.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: mahoganyBodyTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.04,
      clearcoat: 0.8,
      clearcoatRoughness: 0.13,
      reflectivity: 0.75,
      envMapIntensity: 0.95,
    });

    const lacquerHandleMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: mahoganyHandleTex.map,
      normalMap: mahoganyHandleTex.normalMap,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: mahoganyHandleTex.roughnessMap,
      roughness: 0.7,
      metalness: 0.04,
      clearcoat: 0.8,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.95,
    });

    const lacquerSlabMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: mahoganySlabTex.map,
      normalMap: mahoganySlabTex.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: mahoganySlabTex.roughnessMap,
      roughness: 0.68,
      metalness: 0.04,
      clearcoat: 0.82,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.0,
    });

    const antiqueBrassMat = new THREE.MeshStandardMaterial({
      color: 0xc89a40,
      metalness: 0.94,
      roughness: 1.0,
      roughnessMap: brassTex.roughnessMap,
      normalMap: brassTex.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      envMapIntensity: 1.48,
    });

    const satinBandBrassMat = new THREE.MeshStandardMaterial({
      color: 0xd9b364,
      metalness: 0.95,
      roughness: 0.92,
      roughnessMap: brassTex.roughnessMap,
      normalMap: brassTex.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      envMapIntensity: 1.62,
    });

    const bookTopCoverMat = new THREE.MeshStandardMaterial({
      map: leatherTopCoverTex.map,
      normalMap: leatherTopCoverTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: leatherTopCoverTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.45,
    });

    const bookTopSpineMat = new THREE.MeshStandardMaterial({
      map: leatherTopSpineTex.map,
      normalMap: leatherTopSpineTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: leatherTopSpineTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.05,
      envMapIntensity: 0.5,
    });

    const bookBotCoverMat = new THREE.MeshStandardMaterial({
      map: leatherBotCoverTex.map,
      normalMap: leatherBotCoverTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: leatherBotCoverTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.42,
    });

    const bookBotSpineMat = new THREE.MeshStandardMaterial({
      map: leatherBotSpineTex.map,
      normalMap: leatherBotSpineTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: leatherBotSpineTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.05,
      envMapIntensity: 0.48,
    });

    const pageEdgeMat = new THREE.MeshStandardMaterial({
      map: pageEdgeTex.map,
      normalMap: pageEdgeTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: pageEdgeTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });

    const aoMaterials: THREE.MeshBasicMaterial[] = [];
    const makeAoDisc = (opacity: number) => {
      const m = new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      aoMaterials.push(m);
      return m;
    };

    const geometries: THREE.BufferGeometry[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Grounded soft studio shadow plane beneath the entire legal tableau
    const shadowMat = new THREE.ShadowMaterial({
      opacity: 0.22,
      color: 0x221409,
    });
    const shadowPlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(30, 30)),
      shadowMat,
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0;
    shadowPlane.receiveShadow = true;
    stageGroup.add(shadowPlane);

    // =========================================================================
    // 1. TWO STACKED LEATHER-BOUND LAW BOOKS (midground-center behind gavel)
    // =========================================================================
    const BOOK_W = 4.05;
    const BOOK_D = 2.4;
    const BOOK_H = 0.46;
    const COVER_T = 0.048;
    const BOOKS_X = -0.22;
    const BOOKS_Z = -1.82;
    const BOOK_STACK_TOP_Y = BOOK_H * 2; // 0.92

    const buildLawBook = (
      coverMat: THREE.MeshStandardMaterial,
      spineMat: THREE.MeshStandardMaterial,
    ) => {
      const group = new THREE.Group();
      const pageH = BOOK_H - COVER_T * 2;

      // Top & bottom overhanging leather cover boards
      const boardGeo = trackGeo(new THREE.BoxGeometry(BOOK_W, COVER_T, BOOK_D));
      const topBoard = new THREE.Mesh(boardGeo, coverMat);
      topBoard.position.y = BOOK_H - COVER_T / 2;
      topBoard.castShadow = true;
      topBoard.receiveShadow = true;
      group.add(topBoard);

      const botBoard = new THREE.Mesh(boardGeo, coverMat);
      botBoard.position.y = COVER_T / 2;
      botBoard.castShadow = true;
      botBoard.receiveShadow = true;
      group.add(botBoard);

      // Recessed cream/ivory page block (visible along left/right/back edges)
      const pagesGeo = trackGeo(
        new THREE.BoxGeometry(BOOK_W - 0.14, pageH, BOOK_D - 0.12),
      );
      const pages = new THREE.Mesh(pagesGeo, pageEdgeMat);
      pages.position.set(0, BOOK_H / 2, -0.02);
      pages.castShadow = true;
      pages.receiveShadow = true;
      group.add(pages);

      // Curved rounded leather spine along the front (+Z) facing the viewer
      // thetaStart = -PI/2, thetaLength = PI keeps cos(theta) >= 0 (+Z) after rotateZ(PI/2)
      const spineCylGeo = trackGeo(
        new THREE.CylinderGeometry(
          BOOK_H * 0.505,
          BOOK_H * 0.505,
          BOOK_W,
          28,
          1,
          false,
          -Math.PI / 2,
          Math.PI,
        ),
      );
      spineCylGeo.rotateZ(Math.PI / 2);
      const spine = new THREE.Mesh(spineCylGeo, spineMat);
      spine.position.set(0, BOOK_H / 2, BOOK_D / 2 - 0.04);
      spine.castShadow = true;
      spine.receiveShadow = true;
      group.add(spine);

      // Raised brass binding cords/bands wrapping cleanly across the front (+Z) spine
      const bandGeo = trackGeo(
        new THREE.CylinderGeometry(
          BOOK_H * 0.532,
          BOOK_H * 0.532,
          0.055,
          24,
          1,
          false,
          -Math.PI / 2,
          Math.PI,
        ),
      );
      bandGeo.rotateZ(Math.PI / 2);
      for (const bx of [-1.25, -0.45, 0.45, 1.25]) {
        const cord = new THREE.Mesh(bandGeo, antiqueBrassMat);
        cord.position.set(bx, BOOK_H / 2, BOOK_D / 2 - 0.04);
        group.add(cord);
      }

      return group;
    };

    const booksGroup = new THREE.Group();
    booksGroup.position.set(BOOKS_X, 0, BOOKS_Z);
    booksGroup.rotation.y = 0.06;
    stageGroup.add(booksGroup);

    const lowerBook = buildLawBook(bookBotCoverMat, bookBotSpineMat);
    lowerBook.rotation.y = -0.025;
    booksGroup.add(lowerBook);

    const upperBook = buildLawBook(bookTopCoverMat, bookTopSpineMat);
    upperBook.position.set(0.05, BOOK_H, -0.03);
    upperBook.rotation.y = 0.03;
    booksGroup.add(upperBook);

    // Ground contact AO beneath the lower law book
    const booksAo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(BOOK_W + 1.5, BOOK_D + 1.2)),
      makeAoDisc(0.56),
    );
    booksAo.rotation.x = -Math.PI / 2;
    booksAo.position.set(BOOKS_X, 0.002, BOOKS_Z);
    booksAo.rotation.z = 0.06;
    stageGroup.add(booksAo);

    // =========================================================================
    // 2. ORNATE ANTIQUE BRASS SCALES OF JUSTICE (standing flush on top book)
    // =========================================================================
    const scalesGroup = new THREE.Group();
    scalesGroup.position.set(BOOKS_X + 0.02, BOOK_STACK_TOP_Y, BOOKS_Z - 0.02);
    scalesGroup.rotation.y = 0.05;
    stageGroup.add(scalesGroup);

    // Soft contact AO directly beneath scales pedestal on upper leather cover
    const scalesAo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(2.05, 2.05)),
      makeAoDisc(0.58),
    );
    scalesAo.rotation.x = -Math.PI / 2;
    scalesAo.position.y = 0.003;
    scalesGroup.add(scalesAo);

    // Turned brass pedestal + baluster column + ornate finial
    const standProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.7, 0.0),
      new THREE.Vector2(0.73, 0.03),
      new THREE.Vector2(0.71, 0.08),
      new THREE.Vector2(0.6, 0.13),
      new THREE.Vector2(0.58, 0.18),
      new THREE.Vector2(0.45, 0.24),
      new THREE.Vector2(0.35, 0.29),
      new THREE.Vector2(0.24, 0.34),
      new THREE.Vector2(0.27, 0.39),
      new THREE.Vector2(0.21, 0.45),
      new THREE.Vector2(0.23, 0.56),
      new THREE.Vector2(0.19, 0.68),
      new THREE.Vector2(0.21, 0.8),
      new THREE.Vector2(0.165, 0.94),
      new THREE.Vector2(0.145, 1.38),
      new THREE.Vector2(0.125, 1.72),
      new THREE.Vector2(0.17, 1.78),
      new THREE.Vector2(0.185, 1.85),
      new THREE.Vector2(0.135, 1.92),
      new THREE.Vector2(0.12, 2.04),
      // Fulcrum collar
      new THREE.Vector2(0.22, 2.13),
      new THREE.Vector2(0.22, 2.24),
      new THREE.Vector2(0.135, 2.31),
      // Upper turned acorn finial
      new THREE.Vector2(0.11, 2.42),
      new THREE.Vector2(0.185, 2.53),
      new THREE.Vector2(0.12, 2.63),
      new THREE.Vector2(0.19, 2.82),
      new THREE.Vector2(0.15, 2.97),
      new THREE.Vector2(0.06, 3.07),
      new THREE.Vector2(0.006, 3.11),
    ];
    const scalesStand = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(standProfile, 64)),
      antiqueBrassMat,
    );
    scalesStand.castShadow = true;
    scalesStand.receiveShadow = true;
    scalesGroup.add(scalesStand);

    // Ornate sculpted curved balance beam / yoke pivoted at fulcrum y = 2.18
    const SCALES_FULCRUM_Y = 2.18;
    const BEAM_HALF = 1.44;

    const scalesBeamGroup = new THREE.Group();
    scalesBeamGroup.position.set(0, SCALES_FULCRUM_Y, 0);
    scalesGroup.add(scalesBeamGroup);

    const beamShape = new THREE.Shape();
    beamShape.moveTo(-BEAM_HALF, -0.05);
    beamShape.quadraticCurveTo(-1.12, 0.14, -0.45, 0.14);
    beamShape.quadraticCurveTo(0, 0.28, 0.45, 0.14);
    beamShape.quadraticCurveTo(1.12, 0.14, BEAM_HALF, -0.05);
    beamShape.lineTo(BEAM_HALF - 0.05, -0.11);
    beamShape.quadraticCurveTo(1.06, -0.02, 0.42, -0.02);
    beamShape.quadraticCurveTo(0, -0.12, -0.42, -0.02);
    beamShape.quadraticCurveTo(-1.06, -0.02, -BEAM_HALF + 0.05, -0.11);
    beamShape.closePath();

    const beamGeo = trackGeo(
      new THREE.ExtrudeGeometry(beamShape, {
        depth: 0.1,
        bevelEnabled: true,
        bevelThickness: 0.028,
        bevelSize: 0.022,
        bevelSegments: 4,
        curveSegments: 24,
      }),
    );
    beamGeo.translate(0, 0, -0.05);
    const beamMesh = new THREE.Mesh(beamGeo, antiqueBrassMat);
    beamMesh.castShadow = true;
    beamMesh.receiveShadow = true;
    scalesBeamGroup.add(beamMesh);

    // Decorative fulcrum pivot rosette pin
    const pinGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.22, 24));
    pinGeo.rotateX(Math.PI / 2);
    const pinMesh = new THREE.Mesh(pinGeo, antiqueBrassMat);
    scalesBeamGroup.add(pinMesh);

    // Build suspended weighing pan assembly (3 taut chains + shallow concave brass dish)
    const hookRingGeo = trackGeo(new THREE.TorusGeometry(0.05, 0.014, 12, 24));
    const eyeBeadGeo = trackGeo(new THREE.SphereGeometry(0.024, 10, 8));
    const panProfile = [
      new THREE.Vector2(0.008, -1.69),
      new THREE.Vector2(0.28, -1.67),
      new THREE.Vector2(0.47, -1.6),
      new THREE.Vector2(0.56, -1.5),
      new THREE.Vector2(0.59, -1.45),
      new THREE.Vector2(0.575, -1.425),
      new THREE.Vector2(0.545, -1.44),
      new THREE.Vector2(0.515, -1.49),
      new THREE.Vector2(0.42, -1.57),
      new THREE.Vector2(0.24, -1.625),
      new THREE.Vector2(0.008, -1.635),
    ];
    const panGeo = trackGeo(new THREE.LatheGeometry(panProfile, 48));

    const buildPanAssembly = (offsetX: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(offsetX, -0.09, 0);

      const hook = new THREE.Mesh(hookRingGeo, antiqueBrassMat);
      hook.position.set(0, -0.02, 0);
      pivot.add(hook);

      const pan = new THREE.Mesh(panGeo, antiqueBrassMat);
      pan.castShadow = true;
      pan.receiveShadow = true;
      pivot.add(pan);

      const startPt = new THREE.Vector3(0, -0.05, 0);
      const upVec = new THREE.Vector3(0, 1, 0);
      const rimR = 0.565;
      const rimY = -1.445;

      for (const deg of [30, 150, 270]) {
        const rad = THREE.MathUtils.degToRad(deg);
        const endPt = new THREE.Vector3(
          Math.cos(rad) * rimR,
          rimY,
          Math.sin(rad) * rimR,
        );
        const dir = endPt.clone().sub(startPt);
        const len = dir.length();
        const rodGeo = trackGeo(
          new THREE.CylinderGeometry(0.011, 0.011, len, 10),
        );
        const rod = new THREE.Mesh(rodGeo, antiqueBrassMat);
        rod.position.copy(startPt).addScaledVector(dir, 0.5);
        rod.quaternion.setFromUnitVectors(upVec, dir.normalize());
        rod.castShadow = true;
        pivot.add(rod);

        const bead = new THREE.Mesh(eyeBeadGeo, antiqueBrassMat);
        bead.position.copy(endPt);
        pivot.add(bead);
      }

      scalesBeamGroup.add(pivot);
      return pivot;
    };

    const panPivotL = buildPanAssembly(-BEAM_HALF + 0.03);
    const panPivotR = buildPanAssembly(BEAM_HALF - 0.03);

    // =========================================================================
    // 3. GLOSSY MAHOGANY SOUND BLOCK & UPRIGHT GAVEL (foreground right-center)
    // =========================================================================
    const BLOCK_TOP_Y = 0.72;
    const HEAD_HALF_HEIGHT = 0.78;
    const HANDLE_LEN = 3.65;
    const BLOCK_X = 0.88;
    const BLOCK_Z = 1.42;

    const gavelStationGroup = new THREE.Group();
    gavelStationGroup.position.set(BLOCK_X, 0, BLOCK_Z);
    // Rotate +0.26 rad around Y so the left (-X) handle sweeps forward-left (+Z) like image-3.png
    gavelStationGroup.rotation.y = 0.26;
    stageGroup.add(gavelStationGroup);

    // Soft contact AO directly beneath the glossy sound block base
    const blockAo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(4.15, 4.15)),
      makeAoDisc(0.62),
    );
    blockAo.rotation.x = -Math.PI / 2;
    blockAo.position.y = 0.003;
    gavelStationGroup.add(blockAo);

    // Sound Block (spring-loaded vertical recoil group!)
    const soundBlockGroup = new THREE.Group();
    gavelStationGroup.add(soundBlockGroup);

    const soundBlockProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(1.5, 0.0),
      new THREE.Vector2(1.56, 0.04),
      new THREE.Vector2(1.56, 0.14),
      new THREE.Vector2(1.5, 0.28),
      new THREE.Vector2(1.4, 0.42),
      new THREE.Vector2(1.29, 0.52),
      new THREE.Vector2(1.19, 0.57),
      // Recessed decorative turned groove step
      new THREE.Vector2(1.16, 0.585),
      new THREE.Vector2(1.16, 0.62),
      new THREE.Vector2(1.19, 0.635),
      // Raised flat striking platform
      new THREE.Vector2(1.19, 0.68),
      new THREE.Vector2(1.14, 0.715),
      new THREE.Vector2(1.09, BLOCK_TOP_Y),
    ];
    const soundBlockMesh = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(soundBlockProfile, 96)),
      lacquerMahoganyMat,
    );
    soundBlockMesh.castShadow = true;
    soundBlockMesh.receiveShadow = true;
    soundBlockGroup.add(soundBlockMesh);

    const blockTop = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(1.09, 96)),
      lacquerSlabMat,
    );
    blockTop.rotation.x = -Math.PI / 2;
    blockTop.position.y = BLOCK_TOP_Y;
    blockTop.receiveShadow = true;
    soundBlockGroup.add(blockTop);

    // Subtle brass inlay groove wire around the raised top platform rim
    const rimInlay = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.165, 0.009, 10, 96)),
      antiqueBrassMat,
    );
    rimInlay.rotation.x = Math.PI / 2;
    rimInlay.position.y = 0.602;
    soundBlockGroup.add(rimInlay);

    // Dynamic contact AO disc beneath the upright gavel striking face
    const headAoMat = makeAoDisc(0.55);
    const headAo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.36, 1.36)),
      headAoMat,
    );
    headAo.rotation.x = -Math.PI / 2;
    headAo.position.y = BLOCK_TOP_Y + 0.003;
    soundBlockGroup.add(headAo);

    // Gavel assembly: pivots at left pommel end (-HANDLE_LEN), strikes upright flush at y = BLOCK_TOP_Y
    const gavelPivot = new THREE.Group();
    gavelPivot.position.set(
      -HANDLE_LEN,
      BLOCK_TOP_Y + HEAD_HALF_HEIGHT,
      0,
    );
    gavelStationGroup.add(gavelPivot);

    const headGroup = new THREE.Group();
    headGroup.position.set(HANDLE_LEN, 0, 0);
    gavelPivot.add(headGroup);

    // Ornate turned upright mahogany gavel head (cylinder axis along Y — matches image-3.png!)
    const uprightHeadProfile = [
      new THREE.Vector2(0.01, -HEAD_HALF_HEIGHT),
      new THREE.Vector2(0.4, -HEAD_HALF_HEIGHT),
      new THREE.Vector2(0.455, -0.75),
      new THREE.Vector2(0.46, -0.7),
      // Lower turned bulbous bead
      new THREE.Vector2(0.535, -0.64),
      new THREE.Vector2(0.555, -0.57),
      new THREE.Vector2(0.525, -0.50),
      // Cove groove
      new THREE.Vector2(0.435, -0.43),
      new THREE.Vector2(0.435, -0.37),
      // Collar lip hugging brass center band
      new THREE.Vector2(0.5, -0.33),
      new THREE.Vector2(0.488, -0.29),
      new THREE.Vector2(0.488, 0.29),
      new THREE.Vector2(0.5, 0.33),
      // Upper cove groove & bulbous crown
      new THREE.Vector2(0.435, 0.37),
      new THREE.Vector2(0.435, 0.43),
      new THREE.Vector2(0.525, 0.50),
      new THREE.Vector2(0.555, 0.57),
      new THREE.Vector2(0.535, 0.64),
      new THREE.Vector2(0.46, 0.7),
      new THREE.Vector2(0.455, 0.75),
      new THREE.Vector2(0.4, HEAD_HALF_HEIGHT),
      new THREE.Vector2(0.01, HEAD_HALF_HEIGHT),
    ];
    const headMesh = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(uprightHeadProfile, 72)),
      lacquerMahoganyMat,
    );
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headGroup.add(headMesh);

    // Wide gleaming satin brushed brass waist band around center of upright gavel head
    const centerBandProfile = [
      new THREE.Vector2(0.486, -0.292),
      new THREE.Vector2(0.504, -0.278),
      new THREE.Vector2(0.504, 0.278),
      new THREE.Vector2(0.486, 0.292),
    ];
    const centerBand = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(centerBandProfile, 72)),
      satinBandBrassMat,
    );
    centerBand.castShadow = true;
    centerBand.receiveShadow = true;
    headGroup.add(centerBand);

    // Turned tapered mahogany handle sweeping leftward (-X) out of the brass waist band
    const handleProfile = [
      new THREE.Vector2(0.01, 0.2),
      new THREE.Vector2(0.155, 0.46),
      new THREE.Vector2(0.185, 0.53),
      new THREE.Vector2(0.152, 0.59),
      // Decorative neck turned beads & rings (visible right next to head in image-3.png!)
      new THREE.Vector2(0.215, 0.68),
      new THREE.Vector2(0.195, 0.75),
      new THREE.Vector2(0.145, 0.84),
      new THREE.Vector2(0.198, 0.94),
      new THREE.Vector2(0.198, 1.0),
      new THREE.Vector2(0.15, 1.09),
      new THREE.Vector2(0.138, 1.24),
      // Graceful swelling grip shaft tapering toward pommel
      new THREE.Vector2(0.148, 1.75),
      new THREE.Vector2(0.172, 2.38),
      new THREE.Vector2(0.188, 2.9),
      new THREE.Vector2(0.182, 3.24),
      new THREE.Vector2(0.142, 3.38),
      new THREE.Vector2(0.115, 3.44),
      // Turned button/acorn pommel tip at HANDLE_LEN (3.65)
      new THREE.Vector2(0.168, 3.53),
      new THREE.Vector2(0.155, 3.60),
      new THREE.Vector2(0.085, 3.64),
      new THREE.Vector2(0.008, HANDLE_LEN),
    ];
    const handleGeo = trackGeo(new THREE.LatheGeometry(handleProfile, 48));
    // Lathe +Y rotated +PI/2 around Z aligns shaft cleanly along -X (handle extending left!)
    handleGeo.rotateZ(Math.PI / 2);
    const handleMesh = new THREE.Mesh(handleGeo, lacquerHandleMat);
    handleMesh.castShadow = true;
    handleMesh.receiveShadow = true;
    headGroup.add(handleMesh);

    // Subtle brass socket ring where handle exits the wide gavel band
    const socketRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.17, 0.013, 12, 32)),
      satinBandBrassMat,
    );
    socketRing.rotation.y = Math.PI / 2;
    socketRing.position.set(-0.505, 0, 0);
    headGroup.add(socketRing);

    // ---------- Expanding Burnished Brass Shockwave Ring Pool ----------
    const ringGeo = trackGeo(new THREE.RingGeometry(0.84, 0.91, 72));
    const ringPool = Array.from({ length: 4 }, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xa6781f,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, BLOCK_TOP_Y + 0.016, 0);
      mesh.visible = false;
      soundBlockGroup.add(mesh);
      return { mesh, mat, active: false, age: 0, duration: 0.72, maxScale: 2.35 };
    });

    const spawnShockwaveRing = (strength = 1) => {
      const slot = ringPool.find((r) => !r.active) || ringPool[0];
      slot.active = true;
      slot.age = 0;
      slot.duration = 0.65 + 0.2 * strength;
      slot.maxScale = 2.0 + 0.65 * strength;
      slot.mesh.visible = true;
      slot.mesh.scale.set(0.32, 0.32, 1);
      slot.mat.opacity = 0.78;
    };

    // ---------- Pooled Golden Dust Motes Burst on Impact ----------
    const DUST_COUNT = 30;
    const dustPositions = new Float32Array(DUST_COUNT * 3);
    const dustVel = Array.from({ length: DUST_COUNT }, () => ({
      vx: 0,
      vy: 0,
      vz: 0,
    }));
    const dustAge = new Float32Array(DUST_COUNT);
    const dustLife = new Float32Array(DUST_COUNT);
    for (let i = 0; i < DUST_COUNT; i++) {
      dustPositions[i * 3 + 1] = -999;
      dustAge[i] = 1;
      dustLife[i] = 1;
    }
    const dustGeo = trackGeo(new THREE.BufferGeometry());
    dustGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(dustPositions, 3),
    );
    const dustMat = new THREE.PointsMaterial({
      size: 0.12,
      map: dustSprite,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.NormalBlending,
      color: 0xc29336,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    dustPoints.visible = false;
    gavelStationGroup.add(dustPoints);

    const spawnDustBurst = (strength = 1) => {
      dustPoints.visible = true;
      for (let i = 0; i < DUST_COUNT; i++) {
        const angle =
          (i / DUST_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const speed = (1.0 + Math.random() * 1.2) * strength;
        dustPositions[i * 3] = Math.cos(angle) * 0.48;
        dustPositions[i * 3 + 1] = BLOCK_TOP_Y + 0.04;
        dustPositions[i * 3 + 2] = Math.sin(angle) * 0.48;
        dustVel[i] = {
          vx: Math.cos(angle) * speed,
          vy: 0.42 + Math.random() * 0.78 * strength,
          vz: Math.sin(angle) * speed,
        };
        dustAge[i] = 0;
        dustLife[i] = 0.44 + Math.random() * 0.42;
      }
      (dustGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    };

    // ---------- Lighting (soft grounded shadows directly beneath objects) ----------
    scene.add(new THREE.HemisphereLight(0xfff5e6, 0x4f321b, 0.92));
    scene.add(new THREE.AmbientLight(0xfff0d8, 0.22));

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 3.25);
    keyLight.position.set(-2.4, 11.2, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 28;
    keyLight.shadow.camera.left = -6.8;
    keyLight.shadow.camera.right = 6.8;
    keyLight.shadow.camera.top = 7.2;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.radius = 6;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdca23a, 2.8);
    rimLight.position.set(5.4, 4.4, -6.5);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xf2d9af, 0.9);
    fillLight.position.set(6.4, 2.2, 5.2);
    scene.add(fillLight);

    const flashLight = new THREE.PointLight(0xffb84d, 0, 8.5, 2);
    flashLight.position.set(0, BLOCK_TOP_Y + 0.36, 0.6);
    gavelStationGroup.add(flashLight);

    // ---------- Centered Responsive Framing ----------
    const baseCameraPos = new THREE.Vector3();
    const baseLookAt = new THREE.Vector3();

    const updateLayout = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const aspect = w / Math.max(h, 1);
      const isMobile = w < 768;

      renderer.setSize(w, h, false);
      camera.aspect = aspect;

      // Subtle architectural angle matching image-3.png with full tableau dead center
      stageGroup.rotation.y = isMobile ? -0.08 : -0.11;
      stageGroup.position.set(0.32, 0.0, 0.0);

      if (isMobile) {
        const fov = 36;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const neededDistW = 7.0 / 2 / (0.86 * tanHalf * aspect);
        const neededDistH = 4.9 / 2 / (0.68 * tanHalf);
        const dist = Math.max(11.4, neededDistW, neededDistH);
        camera.fov = fov;
        baseCameraPos.set(0.0, 3.05 + dist * 0.16, dist);
        baseLookAt.set(0.0, 1.82, 0.0);
      } else {
        const fov = 31;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const distH = 2.75 / (0.72 * tanHalf);
        const distW = 3.75 / (0.74 * tanHalf * aspect);
        const dist = Math.max(distH, distW);
        camera.fov = fov;
        baseCameraPos.set(0.0, 3.05 + dist * 0.14, dist);
        baseLookAt.set(0.0, 1.82, 0.0);
      }

      camera.updateProjectionMatrix();
      camera.position.copy(baseCameraPos);
      camera.lookAt(baseLookAt);
    };

    // ---------- Realistic Physics Strike Choreography (~6.5s loop) ----------
    // Positive rotation.z lifts the +X upright gavel head cleanly off the block!
    const LOOP_DURATION = 6.5;
    const REST_ANGLE = 0.19;

    const STRIKES = [
      {
        coilStart: 0.3,
        liftStart: 0.39,
        slamStart: 0.82,
        impact: 1.0,
        bounce1Peak: 1.085,
        bounce1Hit: 1.17,
        bounce2Peak: 1.22,
        bounce2Hit: 1.27,
        bounce1Amp: 0.072,
        bounce2Amp: 0.025,
        liftAngle: 0.46,
        restBefore: REST_ANGLE,
        strength: 0.92,
      },
      {
        coilStart: 1.52,
        liftStart: 1.61,
        slamStart: 2.06,
        impact: 2.25,
        bounce1Peak: 2.34,
        bounce1Hit: 2.43,
        bounce2Peak: 2.485,
        bounce2Hit: 2.54,
        bounce1Amp: 0.082,
        bounce2Amp: 0.028,
        liftAngle: 0.52,
        restBefore: 0.0,
        strength: 1.05,
      },
      {
        coilStart: 2.84,
        liftStart: 2.93,
        slamStart: 3.44,
        impact: 3.64,
        bounce1Peak: 3.74,
        bounce1Hit: 3.84,
        bounce2Peak: 3.9,
        bounce2Hit: 3.96,
        bounce1Amp: 0.095,
        bounce2Amp: 0.032,
        liftAngle: 0.6,
        restBefore: 0.0,
        strength: 1.22,
      },
    ];

    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
    const easeInGravity = (t: number) => Math.pow(t, 2.75);
    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const poiseAt = (time: number) =>
      REST_ANGLE +
      Math.sin((time / LOOP_DURATION) * Math.PI * 2) * 0.014 +
      Math.sin(time * 2.1) * 0.004;

    const sampleGavelAngle = (t: number) => {
      if (t < STRIKES[0].coilStart) return poiseAt(t);

      for (let i = 0; i < STRIKES.length; i++) {
        const s = STRIKES[i];
        const entryAngle = i === 0 ? poiseAt(s.coilStart) : s.restBefore;

        if (t >= s.coilStart && t < s.liftStart) {
          const p = (t - s.coilStart) / (s.liftStart - s.coilStart);
          const coilTarget = s.restBefore + (i === 0 ? -0.028 : 0.022);
          return lerp(entryAngle, coilTarget, Math.sin(p * Math.PI));
        }
        if (t >= s.liftStart && t < s.slamStart) {
          const p = (t - s.liftStart) / (s.slamStart - s.liftStart);
          const eased =
            p < 0.9 ? easeOutCubic(p / 0.9) : 1.0 - (p - 0.9) * 0.08;
          return lerp(entryAngle, s.liftAngle, Math.min(1, eased));
        }
        if (t >= s.slamStart && t < s.impact) {
          const p = (t - s.slamStart) / (s.impact - s.slamStart);
          return lerp(s.liftAngle, 0.0, easeInGravity(p));
        }
        if (t >= s.impact && t < s.bounce1Peak) {
          const p = (t - s.impact) / (s.bounce1Peak - s.impact);
          return s.bounce1Amp * easeOutCubic(p);
        }
        if (t >= s.bounce1Peak && t < s.bounce1Hit) {
          const p = (t - s.bounce1Peak) / (s.bounce1Hit - s.bounce1Peak);
          return s.bounce1Amp * (1 - p * p);
        }
        if (t >= s.bounce1Hit && t < s.bounce2Peak) {
          const p = (t - s.bounce1Hit) / (s.bounce2Peak - s.bounce1Hit);
          return s.bounce2Amp * easeOutCubic(p);
        }
        if (t >= s.bounce2Peak && t < s.bounce2Hit) {
          const p = (t - s.bounce2Peak) / (s.bounce2Hit - s.bounce2Peak);
          return s.bounce2Amp * (1 - p * p);
        }
        const next = STRIKES[i + 1];
        if (next && t >= s.bounce2Hit && t < next.coilStart) {
          return 0.0;
        }
      }

      const holdEnd = 4.38;
      const returnEnd = 5.3;
      if (t < holdEnd) return 0.0;
      if (t < returnEnd) {
        const p = (t - holdEnd) / (returnEnd - holdEnd);
        return lerp(0.0, poiseAt(returnEnd), easeInOutCubic(p));
      }
      return poiseAt(t);
    };

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let loopTime = 0;
    let elapsedTotal = 0;
    let lastFrameTs: number | null = null;
    let shakeEnergy = 0;
    let flashEnergy = 0;
    let blockRecoilY = 0;
    let blockRecoilVel = 0;
    let wristTwist = 0;
    let wristTwistVel = 0;

    // Coupled damped harmonic pendulum state for the brass Scales of Justice
    let beamAngle = 0.032;
    let beamVel = 0;
    let panSwingL = 0;
    let panVelL = 0;
    let panSwingR = 0;
    let panVelR = 0;

    let rafId: number | null = null;
    let disposed = false;

    const didCross = (prevT: number, currT: number, target: number) =>
      prevT <= currT
        ? prevT < target && currT >= target
        : prevT < target || currT >= target;

    const applyHeadAo = (angleRad: number) => {
      // Tighten contact AO directly beneath the gavel head as it nears flush contact
      const proximity = Math.max(0, 1 - Math.abs(angleRad) / 0.45);
      headAoMat.opacity = 0.14 + proximity * 0.48;
      const s = 1.0 + (1 - proximity) * 0.25;
      headAo.scale.set(s, s, 1);
    };

    const renderStillFrame = () => {
      gavelPivot.rotation.set(0, 0, REST_ANGLE);
      soundBlockGroup.position.y = 0;
      scalesBeamGroup.rotation.z = 0.032;
      panPivotL.rotation.z = -0.032;
      panPivotR.rotation.z = -0.032;
      applyHeadAo(REST_ANGLE);
      flashLight.intensity = 0;
      dustPoints.visible = false;
      ringPool.forEach((item) => {
        item.active = false;
        item.mesh.visible = false;
        item.mat.opacity = 0;
      });
      camera.position.copy(baseCameraPos);
      camera.lookAt(baseLookAt);
      renderer.render(scene, camera);
    };

    const step = (now: number) => {
      if (disposed || prefersReducedMotion) return;

      if (lastFrameTs === null) lastFrameTs = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000));
      lastFrameTs = now;

      const prevT = loopTime;
      loopTime = (loopTime + dt) % LOOP_DURATION;
      elapsedTotal += dt;

      for (const s of STRIKES) {
        if (didCross(prevT, loopTime, s.impact)) {
          shakeEnergy = Math.max(shakeEnergy, s.strength * 0.9);
          flashEnergy = Math.max(flashEnergy, s.strength);
          blockRecoilVel -= 0.48 * s.strength;
          wristTwistVel += (Math.random() > 0.5 ? 1 : -1) * 0.52 * s.strength;
          // Mechanical impulse ripples through table into the brass Scales of Justice
          beamVel += (Math.random() > 0.5 ? 1 : -1) * 0.22 * s.strength;
          panVelL += 0.48 * s.strength;
          panVelR -= 0.42 * s.strength;
          spawnShockwaveRing(s.strength);
          spawnDustBurst(s.strength * 0.7);
          playKnock(s.strength);
        } else if (didCross(prevT, loopTime, s.bounce1Hit)) {
          blockRecoilVel -= 0.14 * s.strength;
          shakeEnergy = Math.max(shakeEnergy, s.strength * 0.22);
          flashEnergy = Math.max(flashEnergy, s.strength * 0.34);
          panVelL += 0.14 * s.strength;
          panVelR -= 0.12 * s.strength;
          playKnock(s.strength * 0.34);
        }
      }

      // Gavel rotation + subtle damped handle twist vibration
      const currentAngle = sampleGavelAngle(loopTime);
      const twistAcc = -165 * wristTwist - 12 * wristTwistVel;
      wristTwistVel += twistAcc * dt;
      wristTwist += wristTwistVel * dt;
      gavelPivot.rotation.set(wristTwist, 0, currentAngle);
      applyHeadAo(currentAngle);

      // Damped spring vertical recoil on the mahogany sound block
      const blockAcc = -245 * blockRecoilY - 19 * blockRecoilVel;
      blockRecoilVel += blockAcc * dt;
      blockRecoilY += blockRecoilVel * dt;
      soundBlockGroup.position.y = Math.max(-0.045, Math.min(0.015, blockRecoilY));

      // Coupled living physics on the brass Scales of Justice
      const targetBeam = Math.sin(elapsedTotal * 0.72) * 0.058;
      const beamAcc = (targetBeam - beamAngle) * 14.0 - beamVel * 3.4;
      beamVel += beamAcc * dt;
      beamAngle = Math.max(-0.14, Math.min(0.14, beamAngle + beamVel * dt));
      scalesBeamGroup.rotation.z = beamAngle;

      // Pans counter-rotate under gravity + gentle damped secondary pendulum sway
      const panAccL = -panSwingL * 20.0 - panVelL * 2.9 - beamVel * 0.45;
      panVelL += panAccL * dt;
      panSwingL = Math.max(-0.16, Math.min(0.16, panSwingL + panVelL * dt));
      panPivotL.rotation.z = -beamAngle + panSwingL;

      const panAccR = -panSwingR * 19.5 - panVelR * 2.9 + beamVel * 0.42;
      panVelR += panAccR * dt;
      panSwingR = Math.max(-0.16, Math.min(0.16, panSwingR + panVelR * dt));
      panPivotR.rotation.z = -beamAngle + panSwingR;

      // Subtle cinematic camera breathing drift + impact tremor
      const driftX = Math.sin(elapsedTotal * 0.36) * 0.14;
      const driftY = Math.cos(elapsedTotal * 0.25) * 0.05;
      let sx = 0;
      let sy = 0;
      if (shakeEnergy > 0.004) {
        sx =
          (Math.sin(now * 0.071) * 0.6 + Math.sin(now * 0.133) * 0.4) *
          0.08 *
          shakeEnergy;
        sy = (Math.cos(now * 0.089) - 0.38) * 0.1 * shakeEnergy;
        shakeEnergy *= Math.exp(-11.0 * dt);
      } else {
        shakeEnergy = 0;
      }
      camera.position.set(
        baseCameraPos.x + driftX + sx,
        baseCameraPos.y + driftY + sy,
        baseCameraPos.z,
      );
      camera.lookAt(
        baseLookAt.x + sx * 0.32,
        baseLookAt.y + sy * 0.4,
        baseLookAt.z,
      );

      // Warm golden flash light blooming over the brass band & sound block
      if (flashEnergy > 0.004) {
        flashLight.intensity = 24.0 * flashEnergy;
        flashEnergy *= Math.exp(-8.5 * dt);
      } else {
        flashEnergy = 0;
        flashLight.intensity = 0;
      }

      // Expanding burnished brass shockwave rings across block top
      for (const item of ringPool) {
        if (!item.active) continue;
        item.age += dt;
        const p = item.age / item.duration;
        if (p >= 1) {
          item.active = false;
          item.mesh.visible = false;
          item.mat.opacity = 0;
          continue;
        }
        const easeOut = 1 - Math.pow(1 - p, 2.7);
        const scale = lerp(0.32, item.maxScale, easeOut);
        item.mesh.scale.set(scale, scale, 1);
        item.mat.opacity = 0.72 * Math.pow(1 - p, 1.85);
      }

      // Subtle golden wood-dust particles settling after impact
      if (dustPoints.visible) {
        let alive = 0;
        for (let i = 0; i < DUST_COUNT; i++) {
          if (dustAge[i] >= dustLife[i]) {
            dustPositions[i * 3 + 1] = -999;
            continue;
          }
          alive++;
          dustAge[i] += dt;
          const v = dustVel[i];
          dustPositions[i * 3] += v.vx * dt;
          dustPositions[i * 3 + 1] += v.vy * dt;
          dustPositions[i * 3 + 2] += v.vz * dt;
          v.vx *= Math.exp(-2.8 * dt);
          v.vz *= Math.exp(-2.8 * dt);
          v.vy -= 2.4 * dt;
          if (dustPositions[i * 3 + 1] < BLOCK_TOP_Y + 0.02) {
            dustPositions[i * 3 + 1] = BLOCK_TOP_Y + 0.02;
            v.vy *= -0.15;
          }
        }
        (dustGeo.attributes.position as THREE.BufferAttribute).needsUpdate =
          true;
        if (alive === 0) {
          dustPoints.visible = false;
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(step);
    };

    const syncMotionMode = () => {
      prefersReducedMotion = reducedMotionQuery.matches;
      if (prefersReducedMotion) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        renderStillFrame();
      } else {
        lastFrameTs = null;
        if (rafId === null) {
          rafId = requestAnimationFrame(step);
        }
      }
    };

    updateLayout();
    syncMotionMode();

    const resizeObserver = new ResizeObserver(() => {
      updateLayout();
      if (prefersReducedMotion) renderStillFrame();
    });
    resizeObserver.observe(container);

    const onVisibilityChange = () => {
      if (!document.hidden) lastFrameTs = null;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setWebglAvailable(false);
    };
    canvas.addEventListener("webglcontextlost", onContextLost);

    if (reducedMotionQuery.addEventListener) {
      reducedMotionQuery.addEventListener("change", syncMotionMode);
    } else if (reducedMotionQuery.addListener) {
      reducedMotionQuery.addListener(syncMotionMode);
    }

    return () => {
      disposed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      if (reducedMotionQuery.removeEventListener) {
        reducedMotionQuery.removeEventListener("change", syncMotionMode);
      } else if (reducedMotionQuery.removeListener) {
        reducedMotionQuery.removeListener(syncMotionMode);
      }

      geometries.forEach((g) => g.dispose());
      shadowMat.dispose();
      dustMat.dispose();
      dustSprite.dispose();
      contactShadowTex.dispose();
      aoMaterials.forEach((m) => m.dispose());
      ringPool.forEach((item) => item.mat.dispose());

      for (const m of [
        lacquerMahoganyMat,
        lacquerHandleMat,
        lacquerSlabMat,
        antiqueBrassMat,
        satinBandBrassMat,
        bookTopCoverMat,
        bookTopSpineMat,
        bookBotCoverMat,
        bookBotSpineMat,
        pageEdgeMat,
      ]) {
        m.dispose();
      }
      for (const set of [
        mahoganyBodyTex,
        mahoganyHandleTex,
        mahoganySlabTex,
        brassTex,
        leatherTopCoverTex,
        leatherTopSpineTex,
        leatherBotCoverTex,
        leatherBotSpineTex,
        pageEdgeTex,
      ]) {
        set.map?.dispose();
        set.normalMap.dispose();
        set.roughnessMap.dispose();
      }
      envMap.disposeTarget();
      renderer.dispose();
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
    };
  }, [webglAvailable]);

  return (
    <>
      <div
        ref={containerRef}
        className={`hero-gavel-layer${webglAvailable ? "" : " is-fallback"}`}
        aria-hidden="true"
      >
        <div className="hero-gavel-glow" />
        {webglAvailable ? (
          <canvas ref={canvasRef} className="hero-gavel-canvas" />
        ) : null}
        <div className="hero-gavel-overlay" />
      </div>

      {webglAvailable ? (
        <button
          type="button"
          className="hero-gavel-sound"
          onClick={handleToggleSound}
          aria-pressed={soundEnabled}
          aria-label="Toggle gavel sound effects"
        >
          {soundEnabled ? (
            <Volume2 size={14} aria-hidden="true" />
          ) : (
            <VolumeX size={14} aria-hidden="true" />
          )}
          <span>{soundEnabled ? "Sound on" : "Sound off"}</span>
        </button>
      ) : null}
    </>
  );
}
