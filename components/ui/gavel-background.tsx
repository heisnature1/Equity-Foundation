"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import * as THREE from "three";

// ---------- Deterministic Noise & Procedural Canvas Textures ----------

function createNoise3D(seed = 1337) {
  function hash3(ix: number, iy: number, iz: number) {
    let n =
      ix * 374761393 +
      iy * 668265263 +
      iz * 2147483647 +
      seed * 1597334677;
    n = (n ^ (n >>> 13)) * 1274126177;
    n = n ^ (n >>> 16);
    return (n >>> 0) / 4294967295;
  }

  function smooth(t: number) {
    return t * t * (3 - 2 * t);
  }

  function lerp(a: number, b: number, t: number) {
    return a + (b - a) * t;
  }

  function value3(x: number, y: number, z: number) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = smooth(x - ix);
    const fy = smooth(y - iy);
    const fz = smooth(z - iz);

    const c000 = hash3(ix, iy, iz);
    const c100 = hash3(ix + 1, iy, iz);
    const c010 = hash3(ix, iy + 1, iz);
    const c110 = hash3(ix + 1, iy + 1, iz);
    const c001 = hash3(ix, iy, iz + 1);
    const c101 = hash3(ix + 1, iy, iz + 1);
    const c011 = hash3(ix, iy + 1, iz + 1);
    const c111 = hash3(ix + 1, iy + 1, iz + 1);

    const x00 = lerp(c000, c100, fx);
    const x10 = lerp(c010, c110, fx);
    const x01 = lerp(c001, c101, fx);
    const x11 = lerp(c011, c111, fx);

    return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
  }

  return function fbm(x: number, y: number, z: number, octaves = 4) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += value3(x * freq, y * freq, z * freq) * amp;
      norm += amp;
      freq *= 2.02;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

function heightToNormalCanvas(
  heightData: Float32Array,
  width: number,
  height: number,
  strength = 1.6,
) {
  const normalCanvas = document.createElement("canvas");
  normalCanvas.width = width;
  normalCanvas.height = height;
  const nCtx = normalCanvas.getContext("2d");
  if (!nCtx) return normalCanvas;

  const img = nCtx.createImageData(width, height);
  const out = img.data;

  for (let y = 0; y < height; y++) {
    const yUp = (y - 1 + height) % height;
    const yDn = (y + 1) % height;
    for (let x = 0; x < width; x++) {
      const xLt = (x - 1 + width) % width;
      const xRt = (x + 1) % width;

      const hL = heightData[y * width + xLt];
      const hR = heightData[y * width + xRt];
      const hU = heightData[yUp * width + x];
      const hD = heightData[yDn * width + x];

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * width + x) * 4;
      out[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  nCtx.putImageData(img, 0, 0);
  return normalCanvas;
}

type TextureSet = {
  map?: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
};

/**
 * Seamless cylindrical oiled American walnut grain running lengthwise along UV v
 * (or circumferentially along UV u when `horizontal = true`).
 */
function createWalnutTextureSet({
  width = 512,
  height = 512,
  seed = 42,
  rings = 9,
  horizontal = false,
  tone = 1.0,
  anisotropy = 4,
}: {
  width?: number;
  height?: number;
  seed?: number;
  rings?: number;
  horizontal?: boolean;
  tone?: number;
  anisotropy?: number;
}): TextureSet {
  const fbm = createNoise3D(seed);
  const colorCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = roughCanvas.width = width;
  colorCanvas.height = roughCanvas.height = height;

  const cCtx = colorCanvas.getContext("2d")!;
  const rCtx = roughCanvas.getContext("2d")!;
  const cImg = cCtx.createImageData(width, height);
  const rImg = rCtx.createImageData(width, height);
  const heightField = new Float32Array(width * height);

  const twoPi = Math.PI * 2;
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const circ = horizontal ? v : u;
      const along = horizontal ? u : v;
      const angle = circ * twoPi;
      const nx = Math.cos(angle) * 1.1;
      const nz = Math.sin(angle) * 1.1;
      const ny = along * 0.5;

      const warp = fbm(nx * 1.35, ny * 2.1, nz * 1.35, 4);
      const fine = fbm(nx * 7.5 + 3.1, ny * 1.3, nz * 7.5 + 1.7, 3);
      const microPore = fbm(nx * 24.0, ny * 5.0, nz * 24.0, 2);

      // Soft natural walnut grain (no high-contrast candy striping)
      const ringVal =
        Math.sin((circ * rings + warp * 1.85 + fine * 0.28) * twoPi) * 0.5 +
        0.5;
      const softGrain = Math.pow(ringVal, 0.85);
      const fiber =
        Math.sin((circ * rings * 2.5 + warp * 3.1) * twoPi) * 0.5 + 0.5;
      const poreDip = microPore < 0.27 ? (0.27 - microPore) * 1.8 : 0;

      const toneDrift = fbm(nx * 0.65 + 7.2, ny * 1.2, nz * 0.65 + 4.1, 2);
      const shade =
        (0.42 + 0.34 * softGrain + 0.1 * fiber) * (0.86 + 0.26 * toneDrift) -
        poreDip * 0.18;
      const s = Math.max(0, Math.min(1, shade * tone));

      const idx = (y * width + x) * 4;
      cImg.data[idx] = Math.min(255, Math.round(32 + s * 88 + s * s * 18));
      cImg.data[idx + 1] = Math.min(255, Math.round(18 + s * 48 + s * s * 10));
      cImg.data[idx + 2] = Math.min(255, Math.round(11 + s * 24 + s * s * 4));
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.24,
        Math.min(0.76, 0.32 + (1 - softGrain) * 0.13 + poreDip * 0.34),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * width + x] =
        softGrain * 0.3 + fiber * 0.14 - poreDip * 0.55;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, width, height, 1.35);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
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
 * Soft hand-rubbed walnut end-grain texture for the gavel head's circular striking faces.
 * Subtle organic rings with gentle darkening at the rim (no harsh bullseye stripes).
 */
function createEndGrainSet({
  size = 512,
  seed = 91,
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = createNoise3D(seed);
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
    const ny = (y / size - 0.5) * 2;
    for (let x = 0; x < size; x++) {
      const nx = (x / size - 0.5) * 2;
      // Slightly off-center natural pith for organic realism
      const ox = nx - 0.08;
      const oy = ny + 0.05;
      const dist = Math.sqrt(ox * ox * 0.94 + oy * oy * 1.1);
      const angle = Math.atan2(oy, ox);

      const wobble = fbm(nx * 1.9, ny * 1.9, 1.5, 4) * 0.14;
      const rays = fbm(
        Math.cos(angle) * 5.2,
        Math.sin(angle) * 5.2,
        dist * 0.7,
        2,
      );
      const broadTone = fbm(nx * 1.1 + 3.2, ny * 1.1 + 1.4, 2.0, 3);
      const rings = Math.sin((dist + wobble) * 38) * 0.5 + 0.5;
      const softRing = 0.5 + (rings - 0.5) * 0.42;
      const pores = fbm(nx * 26, ny * 26, 3.2, 2);
      const poreDip = pores < 0.28 ? (0.28 - pores) * 1.4 : 0;

      const edgeDarken = Math.max(
        0.64,
        1 - Math.pow(Math.min(1, dist), 2.1) * 0.34,
      );
      const s = Math.max(
        0,
        Math.min(
          1,
          (0.28 + softRing * 0.36 + broadTone * 0.18 + rays * 0.08 - poreDip * 0.18) *
            edgeDarken,
        ),
      );

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.round(30 + s * 78);
      cImg.data[idx + 1] = Math.round(17 + s * 42);
      cImg.data[idx + 2] = Math.round(10 + s * 21);
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.38,
        Math.min(0.84, 0.46 + (1 - softRing) * 0.12 + poreDip * 0.28),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] =
        softRing * 0.24 + rays * 0.09 - poreDip * 0.42;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.0);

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
 * Natural flat-sawn plank walnut texture for the sound block's top face —
 * flowing parallel grain lines (NOT concentric bullseye rings).
 */
function createSlabGrainSet({
  size = 512,
  seed = 205,
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = createNoise3D(seed);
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
      // Straight flowing horizontal grain with gentle organic plank wave
      const warp = fbm(u * 1.4, v * 3.8, 0.7, 4);
      const streak = fbm(u * 2.2 + 4.1, v * 22.0, 2.2, 3);
      const wideWave = Math.sin(u * Math.PI * 1.6 + warp * 1.4) * 0.04;
      const lines =
        Math.sin((v * 11.5 + wideWave + warp * 1.1 + streak * 0.14) * Math.PI * 2) *
          0.5 +
        0.5;
      const softGrain = 0.5 + (lines - 0.5) * 0.62;
      const pores = fbm(u * 6.5, v * 42.0, 1.9, 2);
      const poreDip = pores < 0.27 ? (0.27 - pores) * 1.7 : 0;

      // Very subtle burnished patina where the gavel strikes the center
      const dx = u - 0.5;
      const dy = v - 0.5;
      const centerDist = Math.sqrt(dx * dx + dy * dy);
      const patina = centerDist < 0.25 ? (1 - centerDist / 0.25) * 0.06 : 0;

      const toneDrift = fbm(u * 1.8 + 9.0, v * 1.6 + 2.5, 1.1, 2);
      const s = Math.max(
        0,
        Math.min(
          1,
          (0.35 + softGrain * 0.36 + streak * 0.12 - poreDip * 0.18 - patina) *
            (0.86 + toneDrift * 0.26),
        ),
      );

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.round(32 + s * 90 + s * s * 16);
      cImg.data[idx + 1] = Math.round(18 + s * 49 + s * s * 9);
      cImg.data[idx + 2] = Math.round(11 + s * 24 + s * s * 4);
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.26,
        Math.min(0.76, 0.31 + (1 - softGrain) * 0.13 + poreDip * 0.32 + patina * 0.7),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = softGrain * 0.28 - poreDip * 0.48;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.1);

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
  anisotropy = 4,
} = {}): TextureSet {
  const fbm = createNoise3D(777);
  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext("2d")!;
  const rImg = rCtx.createImageData(width, height);
  const heightField = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const latheBand = fbm(0.3, v * 48, 0.7, 3);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const angle = u * Math.PI * 2;
      const streak = fbm(
        Math.cos(angle) * 2.5,
        v * 92,
        Math.sin(angle) * 2.5,
        2,
      );
      const brush = latheBand * 0.55 + streak * 0.45;
      const rough = Math.max(0.14, Math.min(0.35, 0.16 + brush * 0.17));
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
  const normalCanvas = heightToNormalCanvas(heightField, width, height, 0.65);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = anisotropy;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = anisotropy;

  return { roughnessMap, normalMap };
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

function createStudioEnvMap(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x4a392b);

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

  makePanel(0xfff5e4, 4.2, 12, 5.5, [-4.5, 6.8, 4.5], [0, 0, 0]);
  makePanel(0xffd792, 4.8, 3.6, 8.5, [6.5, 3.8, -5.5], [0, 0, 0]);
  makePanel(0xe6be79, 2.2, 9, 5, [7.0, 1.8, 5.2], [0, 0, 0]);
  makePanel(0xf5ecde, 1.8, 8, 6, [-7.0, 2.4, -4.0], [0, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.04);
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

  const handleToggleSound = () => {
    const next = !soundEnabledRef.current;
    soundEnabledRef.current = next;
    setSoundEnabled(next);
    if (next) {
      ensureAudioContext();
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!webglAvailable || !container || !canvas) return;

    const playKnock = (intensity = 1) => {
      if (!soundEnabledRef.current) return;
      const ctx = ensureAudioContext();
      if (!ctx || ctx.state !== "running") return;

      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.45 * intensity, now);
      master.connect(ctx.destination);

      // Low woody thump
      const thumpOsc = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      thumpOsc.type = "triangle";
      thumpOsc.frequency.setValueAtTime(165 + intensity * 14, now);
      thumpOsc.frequency.exponentialRampToValueAtTime(52, now + 0.088);
      thumpGain.gain.setValueAtTime(0.001, now);
      thumpGain.gain.linearRampToValueAtTime(0.88, now + 0.003);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.165);
      thumpOsc.connect(thumpGain);
      thumpGain.connect(master);
      thumpOsc.start(now);
      thumpOsc.stop(now + 0.175);

      // Resonant hollow walnut block tone
      const bodyOsc = ctx.createOscillator();
      const bodyFilter = ctx.createBiquadFilter();
      const bodyGain = ctx.createGain();
      bodyOsc.type = "sine";
      bodyOsc.frequency.setValueAtTime(385 + intensity * 20, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(205, now + 0.058);
      bodyFilter.type = "bandpass";
      bodyFilter.frequency.setValueAtTime(425, now);
      bodyFilter.Q.setValueAtTime(2.8, now);
      bodyGain.gain.setValueAtTime(0.001, now);
      bodyGain.gain.linearRampToValueAtTime(0.44, now + 0.002);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      bodyOsc.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      bodyGain.connect(master);
      bodyOsc.start(now);
      bodyOsc.stop(now + 0.105);

      // Crisp short wood-on-wood transient click
      const bufferSize = Math.floor(ctx.sampleRate * 0.036);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const channel = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        channel[i] =
          (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
      }
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = "bandpass";
      noiseFilter.frequency.setValueAtTime(1800 + intensity * 220, now);
      noiseFilter.Q.setValueAtTime(1.6, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.7, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.034);
      noiseSource.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(master);
      noiseSource.start(now);
    };

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => setWebglAvailable(false));
      return;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

    const scene = new THREE.Scene();
    const envMap = createStudioEnvMap(renderer);
    scene.environment = envMap.texture;

    const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 60);

    // Procedural walnut & brushed brass textures
    const headWoodTex = createWalnutTextureSet({
      width: 512,
      height: 512,
      seed: 42,
      rings: 9,
      tone: 1.03,
      anisotropy,
    });
    const handleWoodTex = createWalnutTextureSet({
      width: 512,
      height: 512,
      seed: 118,
      rings: 7,
      tone: 0.96,
      anisotropy,
    });
    const blockSideTex = createWalnutTextureSet({
      width: 512,
      height: 256,
      seed: 263,
      rings: 8,
      horizontal: true,
      tone: 0.95,
      anisotropy,
    });
    const endGrainTex = createEndGrainSet({ size: 512, seed: 91, anisotropy });
    const slabGrainTex = createSlabGrainSet({
      size: 512,
      seed: 205,
      anisotropy,
    });
    const brassTex = createBrushedBrassSet({
      width: 512,
      height: 256,
      anisotropy,
    });
    const dustSprite = createDustSpriteTexture();

    const walnutHeadMat = new THREE.MeshStandardMaterial({
      map: headWoodTex.map,
      normalMap: headWoodTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: headWoodTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.46,
    });

    const walnutHandleMat = new THREE.MeshStandardMaterial({
      map: handleWoodTex.map,
      normalMap: handleWoodTex.normalMap,
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughnessMap: handleWoodTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.46,
    });

    const walnutEndMat = new THREE.MeshStandardMaterial({
      map: endGrainTex.map,
      normalMap: endGrainTex.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: endGrainTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.38,
    });

    const walnutBlockSideMat = new THREE.MeshStandardMaterial({
      map: blockSideTex.map,
      normalMap: blockSideTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: blockSideTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.42,
    });

    const walnutSlabMat = new THREE.MeshStandardMaterial({
      map: slabGrainTex.map,
      normalMap: slabGrainTex.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: slabGrainTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.48,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc99c43,
      metalness: 0.92,
      roughness: 1.0,
      roughnessMap: brassTex.roughnessMap,
      normalMap: brassTex.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      envMapIntensity: 1.28,
    });

    const geometries: THREE.BufferGeometry[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Subtle grounded soft shadow directly beneath the sound block and gavel
    const shadowMat = new THREE.ShadowMaterial({
      opacity: 0.2,
      color: 0x2a180b,
    });
    const shadowPlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(24, 24)),
      shadowMat,
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0;
    shadowPlane.receiveShadow = true;
    stageGroup.add(shadowPlane);

    // ---------- Sound Block (with spring-loaded recoil group!) ----------
    const BLOCK_TOP_Y = 0.78;
    const soundBlockGroup = new THREE.Group();
    stageGroup.add(soundBlockGroup);

    const baseProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(1.66, 0.0),
      new THREE.Vector2(1.7, 0.03),
      new THREE.Vector2(1.71, 0.08),
      new THREE.Vector2(1.65, 0.14),
      new THREE.Vector2(1.59, 0.18),
      new THREE.Vector2(1.48, 0.24),
      new THREE.Vector2(1.44, 0.27),
      new THREE.Vector2(1.22, 0.27),
    ];
    const baseMesh = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(baseProfile, 84)),
      walnutBlockSideMat,
    );
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    soundBlockGroup.add(baseMesh);

    const baseShelf = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(1.19, 1.44, 84)),
      walnutSlabMat,
    );
    baseShelf.rotation.x = -Math.PI / 2;
    baseShelf.position.y = 0.272;
    baseShelf.receiveShadow = true;
    soundBlockGroup.add(baseShelf);

    const blockProfile = [
      new THREE.Vector2(1.25, 0.27),
      new THREE.Vector2(1.22, 0.3),
      new THREE.Vector2(1.22, 0.72),
      new THREE.Vector2(1.19, 0.76),
      new THREE.Vector2(1.14, 0.78),
    ];
    const blockBody = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(blockProfile, 84)),
      walnutBlockSideMat,
    );
    blockBody.castShadow = true;
    blockBody.receiveShadow = true;
    soundBlockGroup.add(blockBody);

    const blockTop = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(1.14, 84)),
      walnutSlabMat,
    );
    blockTop.rotation.x = -Math.PI / 2;
    blockTop.position.y = BLOCK_TOP_Y;
    blockTop.receiveShadow = true;
    soundBlockGroup.add(blockTop);

    const blockBandProfile = [
      new THREE.Vector2(1.218, 0.43),
      new THREE.Vector2(1.241, 0.438),
      new THREE.Vector2(1.244, 0.452),
      new THREE.Vector2(1.238, 0.464),
      new THREE.Vector2(1.238, 0.536),
      new THREE.Vector2(1.244, 0.548),
      new THREE.Vector2(1.241, 0.562),
      new THREE.Vector2(1.218, 0.57),
    ];
    const blockBand = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(blockBandProfile, 84)),
      brassMat,
    );
    blockBand.castShadow = true;
    blockBand.receiveShadow = true;
    soundBlockGroup.add(blockBand);

    const baseCollar = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.235, 0.012, 12, 84)),
      brassMat,
    );
    baseCollar.rotation.x = Math.PI / 2;
    baseCollar.position.y = 0.278;
    soundBlockGroup.add(baseCollar);

    // ---------- Gavel (pivots from hand end of the handle at +HANDLE_LEN) ----------
    const HANDLE_LEN = 3.55;
    const HEAD_CONTACT_RADIUS = 0.474;

    const gavelPivot = new THREE.Group();
    gavelPivot.position.set(HANDLE_LEN, BLOCK_TOP_Y + HEAD_CONTACT_RADIUS, 0);
    stageGroup.add(gavelPivot);

    const headGroup = new THREE.Group();
    headGroup.position.set(-HANDLE_LEN, 0, 0);
    gavelPivot.add(headGroup);

    const headProfile = [
      new THREE.Vector2(0.415, -0.94),
      new THREE.Vector2(0.448, -0.915),
      new THREE.Vector2(0.466, -0.865),
      new THREE.Vector2(0.466, -0.6),
      new THREE.Vector2(0.456, -0.54),
      new THREE.Vector2(0.44, -0.45),
      new THREE.Vector2(0.432, -0.34),
      new THREE.Vector2(0.444, -0.18),
      new THREE.Vector2(0.45, 0.0),
      new THREE.Vector2(0.444, 0.18),
      new THREE.Vector2(0.432, 0.34),
      new THREE.Vector2(0.44, 0.45),
      new THREE.Vector2(0.456, 0.54),
      new THREE.Vector2(0.466, 0.6),
      new THREE.Vector2(0.466, 0.865),
      new THREE.Vector2(0.448, 0.915),
      new THREE.Vector2(0.415, 0.94),
    ];
    const headBody = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(headProfile, 64)),
      walnutHeadMat,
    );
    headBody.rotation.x = Math.PI / 2;
    headBody.castShadow = true;
    headBody.receiveShadow = true;
    headGroup.add(headBody);

    const capGeo = trackGeo(new THREE.CircleGeometry(0.416, 64));
    const capFront = new THREE.Mesh(capGeo, walnutEndMat);
    capFront.position.z = 0.9405;
    capFront.castShadow = true;
    capFront.receiveShadow = true;
    headGroup.add(capFront);

    const capBack = new THREE.Mesh(capGeo, walnutEndMat);
    capBack.rotation.y = Math.PI;
    capBack.position.z = -0.9405;
    capBack.castShadow = true;
    capBack.receiveShadow = true;
    headGroup.add(capBack);

    const headBandProfile = [
      new THREE.Vector2(0.454, -0.072),
      new THREE.Vector2(0.47, -0.064),
      new THREE.Vector2(0.474, -0.048),
      new THREE.Vector2(0.469, -0.036),
      new THREE.Vector2(0.469, 0.036),
      new THREE.Vector2(0.474, 0.048),
      new THREE.Vector2(0.47, 0.064),
      new THREE.Vector2(0.454, 0.072),
    ];
    const headBandGeo = trackGeo(new THREE.LatheGeometry(headBandProfile, 64));
    for (const centerZ of [-0.56, 0.56]) {
      const band = new THREE.Mesh(headBandGeo, brassMat);
      band.rotation.x = Math.PI / 2;
      band.position.z = centerZ;
      band.castShadow = true;
      band.receiveShadow = true;
      headGroup.add(band);
    }

    const handleProfile = [
      new THREE.Vector2(0.01, 0.1),
      new THREE.Vector2(0.145, 0.16),
      new THREE.Vector2(0.145, 0.21),
      new THREE.Vector2(0.132, 0.27),
      new THREE.Vector2(0.156, 0.34),
      new THREE.Vector2(0.142, 0.41),
      new THREE.Vector2(0.172, 0.72),
      new THREE.Vector2(0.18, 1.05),
      new THREE.Vector2(0.168, 1.45),
      new THREE.Vector2(0.148, 2.02),
      new THREE.Vector2(0.132, 2.65),
      new THREE.Vector2(0.128, 2.94),
      new THREE.Vector2(0.148, 3.04),
      new THREE.Vector2(0.162, 3.12),
      new THREE.Vector2(0.172, 3.18),
      new THREE.Vector2(0.176, 3.5),
    ];
    const handleMesh = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(handleProfile, 48)),
      walnutHandleMat,
    );
    handleMesh.rotation.z = Math.PI / 2;
    handleMesh.castShadow = true;
    handleMesh.receiveShadow = true;
    gavelPivot.add(handleMesh);

    const pommelMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.222, 40, 30)),
      walnutHandleMat,
    );
    pommelMesh.position.set(0.02, 0, 0);
    pommelMesh.scale.set(1.06, 1.0, 1.0);
    pommelMesh.rotation.z = Math.PI / 2;
    pommelMesh.castShadow = true;
    pommelMesh.receiveShadow = true;
    gavelPivot.add(pommelMesh);

    // ---------- Impact Shockwave Rings (NormalBlending for crisp contrast on ivory) ----------
    type RingItem = {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      active: boolean;
      age: number;
      duration: number;
      maxScale: number;
    };
    const ringPool: RingItem[] = [];
    const ringGeo = trackGeo(new THREE.RingGeometry(0.942, 1.0, 84));
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xa6781f : 0xc99c43,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, BLOCK_TOP_Y + 0.011 + i * 0.001, 0);
      mesh.visible = false;
      stageGroup.add(mesh);
      ringPool.push({
        mesh,
        mat,
        active: false,
        age: 0,
        duration: 0.9,
        maxScale: 2.0,
      });
    }
    let nextRingIdx = 0;

    const spawnBrassRing = (strength = 1) => {
      const primary = ringPool[nextRingIdx];
      nextRingIdx = (nextRingIdx + 1) % ringPool.length;
      primary.active = true;
      primary.age = 0;
      primary.duration = 0.88 + strength * 0.14;
      primary.maxScale = 1.8 + strength * 0.35;
      primary.mesh.visible = true;
      primary.mesh.scale.set(0.22, 0.22, 1);
      primary.mat.opacity = 0.85;
    };

    // ---------- Subtle Golden Impact Dust Burst ----------
    const DUST_COUNT = 34;
    const dustPositions = new Float32Array(DUST_COUNT * 3);
    const dustVel: Array<{ vx: number; vy: number; vz: number }> = [];
    const dustAge = new Float32Array(DUST_COUNT);
    const dustLife = new Float32Array(DUST_COUNT);
    for (let i = 0; i < DUST_COUNT; i++) {
      dustPositions[i * 3 + 1] = -999;
      dustVel.push({ vx: 0, vy: 0, vz: 0 });
      dustAge[i] = 99;
      dustLife[i] = 1;
    }
    const dustGeo = trackGeo(new THREE.BufferGeometry());
    dustGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(dustPositions, 3),
    );
    const dustMat = new THREE.PointsMaterial({
      size: 0.13,
      map: dustSprite,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.NormalBlending,
      color: 0xc49538,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    dustPoints.visible = false;
    stageGroup.add(dustPoints);

    const spawnDustBurst = (strength = 1) => {
      dustPoints.visible = true;
      for (let i = 0; i < DUST_COUNT; i++) {
        const angle = (i / DUST_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const speed = (1.1 + Math.random() * 1.4) * strength;
        dustPositions[i * 3] = Math.cos(angle) * 0.28;
        dustPositions[i * 3 + 1] = BLOCK_TOP_Y + 0.04;
        dustPositions[i * 3 + 2] = Math.sin(angle) * 0.65;
        dustVel[i] = {
          vx: Math.cos(angle) * speed,
          vy: 0.45 + Math.random() * 0.9 * strength,
          vz: Math.sin(angle) * speed * 0.9,
        };
        dustAge[i] = 0;
        dustLife[i] = 0.45 + Math.random() * 0.45;
      }
      (dustGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    };

    // ---------- Lighting (shadow grounded beneath the block & gavel) ----------
    scene.add(new THREE.HemisphereLight(0xfff4e2, 0x5c3a21, 0.95));
    scene.add(new THREE.AmbientLight(0xfff0d8, 0.24));

    const keyLight = new THREE.DirectionalLight(0xfff2dc, 3.35);
    keyLight.position.set(-2.0, 9.6, 5.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    keyLight.shadow.camera.left = -6.0;
    keyLight.shadow.camera.right = 6.0;
    keyLight.shadow.camera.top = 6.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.radius = 5;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd99f38, 2.95);
    rimLight.position.set(5.0, 3.8, -6.2);
    scene.add(rimLight);

    const handleFill = new THREE.DirectionalLight(0xf3d7a8, 0.85);
    handleFill.position.set(6.2, 1.5, 4.2);
    scene.add(handleFill);

    const flashLight = new THREE.PointLight(0xffb84d, 0, 8.5, 2);
    flashLight.position.set(0, BLOCK_TOP_Y + 0.36, 0.42);
    stageGroup.add(flashLight);

    // ---------- Centered Responsive Framing (gavel & text both centered) ----------
    const baseCameraPos = new THREE.Vector3();
    const baseLookAt = new THREE.Vector3();

    const updateLayout = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const aspect = w / Math.max(h, 1);
      const isMobile = w < 768;

      renderer.setSize(w, h, false);
      camera.aspect = aspect;

      // Center the visual mass of the gavel + sound block (local x spans roughly -1.7..+3.8, midpoint ~ +1.05)
      stageGroup.rotation.y = isMobile ? -0.26 : -0.32;
      stageGroup.position.set(-1.05, 0.0, 0.0);

      if (isMobile) {
        const fov = 36;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const neededDistW = 6.2 / 2 / (0.86 * tanHalf * aspect);
        const neededDistH = 5.0 / 2 / (0.68 * tanHalf);
        const dist = Math.max(10.6, neededDistW, neededDistH);
        camera.fov = fov;
        baseCameraPos.set(0.0, 2.85 + dist * 0.2, dist);
        baseLookAt.set(0.0, 1.65, 0.0);
      } else {
        const fov = 32;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const distH = 2.65 / (0.76 * tanHalf);
        const distW = 3.25 / (0.66 * tanHalf * aspect);
        const dist = Math.max(distH, distW);
        camera.fov = fov;
        baseCameraPos.set(0.0, 2.75 + dist * 0.14, dist);
        baseLookAt.set(0.0, 1.55, 0.0);
      }

      camera.updateProjectionMatrix();
      camera.position.copy(baseCameraPos);
      camera.lookAt(baseLookAt);
    };

    // ---------- Realistic Physics-Inspired Strike Choreography (~6.4s loop) ----------
    const LOOP_DURATION = 6.4;
    const REST_ANGLE = -0.22;

    const STRIKES = [
      {
        coilStart: 0.28,
        liftStart: 0.36,
        slamStart: 0.78,
        impact: 0.96,
        bounce1Peak: 1.045,
        bounce1Hit: 1.13,
        bounce2Peak: 1.18,
        bounce2Hit: 1.23,
        bounce1Amp: -0.092,
        bounce2Amp: -0.032,
        liftAngle: -0.64,
        restBefore: REST_ANGLE,
        strength: 0.94,
      },
      {
        coilStart: 1.48,
        liftStart: 1.56,
        slamStart: 2.02,
        impact: 2.21,
        bounce1Peak: 2.3,
        bounce1Hit: 2.39,
        bounce2Peak: 2.445,
        bounce2Hit: 2.5,
        bounce1Amp: -0.105,
        bounce2Amp: -0.036,
        liftAngle: -0.72,
        restBefore: 0.0,
        strength: 1.06,
      },
      {
        coilStart: 2.78,
        liftStart: 2.86,
        slamStart: 3.38,
        impact: 3.58,
        bounce1Peak: 3.68,
        bounce1Hit: 3.78,
        bounce2Peak: 3.845,
        bounce2Hit: 3.91,
        bounce1Amp: -0.125,
        bounce2Amp: -0.042,
        liftAngle: -0.82,
        restBefore: 0.0,
        strength: 1.24,
      },
    ];

    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
    const easeInGravity = (t: number) => Math.pow(t, 2.7);
    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const sampleGavelAngle = (t: number) => {
      // Natural living poise drift while awaiting the next call to order
      const breath = Math.sin((t / LOOP_DURATION) * Math.PI * 2) * 0.014;
      const shimmer = Math.sin(t * 2.1) * 0.004;
      const poise = (time: number) =>
        REST_ANGLE +
        Math.sin((time / LOOP_DURATION) * Math.PI * 2) * 0.014 +
        Math.sin(time * 2.1) * 0.004;

      if (t < STRIKES[0].coilStart) {
        return REST_ANGLE + breath + shimmer;
      }

      for (let i = 0; i < STRIKES.length; i++) {
        const s = STRIKES[i];
        const entryAngle = i === 0 ? poise(s.coilStart) : s.restBefore;
        // Slight anticipatory wrist dip before lifting
        if (t >= s.coilStart && t < s.liftStart) {
          const p = (t - s.coilStart) / (s.liftStart - s.coilStart);
          const coilTarget = s.restBefore + (i === 0 ? 0.035 : -0.025);
          return lerp(entryAngle, coilTarget, Math.sin(p * Math.PI));
        }
        // Smooth lift with natural deceleration at the peak
        if (t >= s.liftStart && t < s.slamStart) {
          const p = (t - s.liftStart) / (s.slamStart - s.liftStart);
          // Brief apex hang right around p = 0.88..1.0
          const eased = p < 0.9 ? easeOutCubic(p / 0.9) : 1.0 - (p - 0.9) * 0.08;
          return lerp(entryAngle, s.liftAngle, Math.min(1, eased));
        }
        // Fast accelerating gravity whip slam to flush contact (0 rad)
        if (t >= s.slamStart && t < s.impact) {
          const p = (t - s.slamStart) / (s.impact - s.slamStart);
          return lerp(s.liftAngle, 0.0, easeInGravity(p));
        }
        // Real elastic primary rebound bounce off the walnut sound block
        if (t >= s.impact && t < s.bounce1Peak) {
          const p = (t - s.impact) / (s.bounce1Peak - s.impact);
          return s.bounce1Amp * easeOutCubic(p);
        }
        if (t >= s.bounce1Peak && t < s.bounce1Hit) {
          const p = (t - s.bounce1Peak) / (s.bounce1Hit - s.bounce1Peak);
          return s.bounce1Amp * (1 - p * p);
        }
        // Secondary damped micro-bounce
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

      // Brief authoritative hold flush on the block, then smooth rise back to poise
      const holdEnd = 4.28;
      const returnEnd = 5.18;
      if (t < holdEnd) return 0.0;
      if (t < returnEnd) {
        const p = (t - holdEnd) / (returnEnd - holdEnd);
        return lerp(0.0, poise(returnEnd), easeInOutCubic(p));
      }
      return REST_ANGLE + breath + shimmer;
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
    let gavelTwist = 0;
    let rafId: number | null = null;
    let disposed = false;

    const triggerImpact = (strength: number, isSecondary = false) => {
      const s = isSecondary ? strength * 0.22 : strength;
      shakeEnergy = Math.max(shakeEnergy, s);
      flashEnergy = Math.max(flashEnergy, isSecondary ? s * 0.45 : s);
      blockRecoilVel -= 0.42 * s;
      if (!isSecondary) {
        gavelTwist = (Math.random() - 0.5) * 0.032 * strength;
        spawnBrassRing(strength);
        spawnDustBurst(strength);
      }
      playKnock(isSecondary ? strength * 0.28 : strength);
    };

    const resetEffects = () => {
      shakeEnergy = 0;
      flashEnergy = 0;
      blockRecoilY = 0;
      blockRecoilVel = 0;
      gavelTwist = 0;
      flashLight.intensity = 0;
      soundBlockGroup.position.y = 0;
      gavelPivot.rotation.x = 0;
      dustPoints.visible = false;
      for (const item of ringPool) {
        item.active = false;
        item.mesh.visible = false;
        item.mat.opacity = 0;
      }
    };

    const renderStillFrame = () => {
      resetEffects();
      gavelPivot.rotation.z = REST_ANGLE;
      camera.position.copy(baseCameraPos);
      camera.lookAt(baseLookAt);
      renderer.render(scene, camera);
    };

    const step = (now: number) => {
      if (disposed || prefersReducedMotion) {
        rafId = null;
        if (!disposed && prefersReducedMotion) renderStillFrame();
        return;
      }

      if (lastFrameTs === null) lastFrameTs = now;
      const dt = Math.min((now - lastFrameTs) / 1000, 0.05);
      lastFrameTs = now;
      elapsedTotal += dt;

      const prevTime = loopTime;
      loopTime = (loopTime + dt) % LOOP_DURATION;

      for (const s of STRIKES) {
        const crossedMain =
          prevTime <= loopTime
            ? prevTime < s.impact && loopTime >= s.impact
            : prevTime < s.impact || loopTime >= s.impact;
        if (crossedMain) triggerImpact(s.strength, false);

        const crossedBounce1 =
          prevTime <= loopTime
            ? prevTime < s.bounce1Hit && loopTime >= s.bounce1Hit
            : prevTime < s.bounce1Hit || loopTime >= s.bounce1Hit;
        if (crossedBounce1) triggerImpact(s.strength, true);
      }

      // Gavel swing angle + tiny axial torsion settling after wood strike
      gavelPivot.rotation.z = sampleGavelAngle(loopTime);
      gavelPivot.rotation.x = gavelTwist;
      gavelTwist *= Math.exp(-14.0 * dt);

      // Damped spring physics for the sound block's physical recoil depression
      const springK = 480;
      const damping = 26;
      const accel = -springK * blockRecoilY - damping * blockRecoilVel;
      blockRecoilVel += accel * dt;
      blockRecoilY += blockRecoilVel * dt;
      if (
        Math.abs(blockRecoilY) < 0.0002 &&
        Math.abs(blockRecoilVel) < 0.002
      ) {
        blockRecoilY = 0;
        blockRecoilVel = 0;
      }
      soundBlockGroup.position.y = blockRecoilY;

      // Subtle living studio camera arc + impact shake
      const driftX = Math.sin(elapsedTotal * 0.42) * 0.14;
      const driftY = Math.cos(elapsedTotal * 0.34) * 0.06;
      let sx = 0;
      let sy = 0;
      if (shakeEnergy > 0.002) {
        sx =
          (Math.sin(now * 0.073) + Math.sin(now * 0.121) * 0.5) *
          0.09 *
          shakeEnergy;
        sy = (Math.cos(now * 0.089) - 0.38) * 0.12 * shakeEnergy;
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
        baseLookAt.y + sy * 0.42,
        baseLookAt.z,
      );

      // Warm point-light flash blooming over the block & brass bands
      if (flashEnergy > 0.004) {
        flashLight.intensity = 28.0 * flashEnergy;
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
        const scale = lerp(0.22, item.maxScale, easeOut);
        item.mesh.scale.set(scale, scale, 1);
        item.mat.opacity = 0.78 * Math.pow(1 - p, 1.85);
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
      ringPool.forEach((item) => item.mat.dispose());
      walnutHeadMat.dispose();
      walnutHandleMat.dispose();
      walnutEndMat.dispose();
      walnutBlockSideMat.dispose();
      walnutSlabMat.dispose();
      brassMat.dispose();
      for (const set of [
        headWoodTex,
        handleWoodTex,
        blockSideTex,
        endGrainTex,
        slabGrainTex,
        brassTex,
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
