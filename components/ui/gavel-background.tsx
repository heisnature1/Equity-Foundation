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
  strength = 2.0,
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

function createWalnutTextureSet({
  width = 512,
  height = 512,
  seed = 42,
  rings = 11,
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
      const nx = Math.cos(angle) * 1.15;
      const nz = Math.sin(angle) * 1.15;
      const ny = along * 0.55;

      const warp = fbm(nx * 1.4, ny * 2.2, nz * 1.4, 4);
      const fine = fbm(nx * 8.5 + 3.1, ny * 1.4, nz * 8.5 + 1.7, 3);
      const microPore = fbm(nx * 26.0, ny * 5.2, nz * 26.0, 2);

      const ringVal =
        Math.sin((circ * rings + warp * 2.15 + fine * 0.35) * twoPi) * 0.5 +
        0.5;
      const sharpened = Math.pow(ringVal, 0.72);
      const grainStreak =
        Math.sin((circ * rings * 3.0 + warp * 3.8) * twoPi) * 0.5 + 0.5;
      const poreDip = microPore < 0.28 ? (0.28 - microPore) * 2.2 : 0;

      const toneDrift = fbm(nx * 0.6 + 7.2, ny * 1.3, nz * 0.6 + 4.1, 2);
      const shade =
        (0.32 + 0.5 * sharpened + 0.14 * grainStreak) *
          (0.84 + 0.32 * toneDrift) -
        poreDip * 0.22;
      const s = Math.max(0, Math.min(1, shade * tone));

      // Oiled dark American walnut tuned for rich contrast on warm ivory
      const idx = (y * width + x) * 4;
      cImg.data[idx] = Math.min(
        255,
        Math.round(30 + s * 96 + Math.pow(s, 2.2) * 24),
      );
      cImg.data[idx + 1] = Math.min(
        255,
        Math.round(16 + s * 52 + Math.pow(s, 2.4) * 14),
      );
      cImg.data[idx + 2] = Math.min(
        255,
        Math.round(10 + s * 25 + Math.pow(s, 2.6) * 6),
      );
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.24,
        Math.min(0.84, 0.32 + (1 - sharpened) * 0.18 + poreDip * 0.42),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * width + x] =
        sharpened * 0.45 + grainStreak * 0.22 - poreDip * 0.65;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, width, height, 1.85);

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
      const dist = Math.sqrt(nx * nx + ny * ny * 1.08);
      const angle = Math.atan2(ny, nx);

      const wobble = fbm(nx * 2.1, ny * 2.1, 1.5, 4) * 0.16;
      const rays = fbm(
        Math.cos(angle) * 6.5,
        Math.sin(angle) * 6.5,
        dist * 0.6,
        2,
      );
      const rings = Math.sin((dist + wobble) * 56) * 0.5 + 0.5;
      const ringSharp = Math.pow(rings, 0.78);
      const pores = fbm(nx * 28, ny * 28, 3.2, 2);
      const poreDip = pores < 0.3 ? (0.3 - pores) * 1.8 : 0;

      const edgeDarken = Math.max(
        0.58,
        1 - Math.pow(Math.min(1, dist), 2.4) * 0.38,
      );
      const s = Math.max(
        0,
        Math.min(
          1,
          (0.28 + ringSharp * 0.5 + rays * 0.16 - poreDip * 0.24) * edgeDarken,
        ),
      );

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.round(28 + s * 86);
      cImg.data[idx + 1] = Math.round(15 + s * 46);
      cImg.data[idx + 2] = Math.round(9 + s * 22);
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.34,
        Math.min(0.86, 0.42 + (1 - ringSharp) * 0.18 + poreDip * 0.35),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] =
        ringSharp * 0.42 + rays * 0.12 - poreDip * 0.55;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.5);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.anisotropy = anisotropy;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = anisotropy;
  return { map, normalMap, roughnessMap };
}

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
      const warp = fbm(u * 1.6, v * 4.5, 0.7, 4);
      const fine = fbm(u * 3.0 + 4.1, v * 19.0, 2.2, 3);
      const cathedral = Math.sqrt(
        Math.pow((u - 0.5) * 0.48, 2) + Math.pow((v - 0.52) * 1.15, 2),
      );
      const rings =
        Math.sin((cathedral * 15 + warp * 1.85 + fine * 0.22) * Math.PI * 2) *
          0.5 +
        0.5;
      const sharp = Math.pow(rings, 0.7);
      const pores = fbm(u * 8.0, v * 42.0, 1.9, 2);
      const poreDip = pores < 0.28 ? (0.28 - pores) * 2.0 : 0;

      const dx = u - 0.5;
      const dy = v - 0.5;
      const centerDist = Math.sqrt(dx * dx + dy * dy);
      const patina = centerDist < 0.28 ? (1 - centerDist / 0.28) * 0.08 : 0;

      const s = Math.max(
        0,
        Math.min(
          1,
          0.32 + sharp * 0.48 + fine * 0.14 - poreDip * 0.22 - patina,
        ),
      );
      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.round(30 + s * 96 + Math.pow(s, 2.2) * 20);
      cImg.data[idx + 1] = Math.round(16 + s * 52 + Math.pow(s, 2.4) * 12);
      cImg.data[idx + 2] = Math.round(10 + s * 25 + Math.pow(s, 2.6) * 5);
      cImg.data[idx + 3] = 255;

      const rough = Math.max(
        0.24,
        Math.min(0.82, 0.3 + (1 - sharp) * 0.16 + poreDip * 0.4 + patina * 1.1),
      );
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      heightField[y * size + x] = sharp * 0.45 - poreDip * 0.65;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, size, size, 1.75);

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
      const rough = Math.max(0.14, Math.min(0.36, 0.16 + brush * 0.18));
      const rv = Math.round(rough * 255);
      const idx = (y * width + x) * 4;
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
      heightField[y * width + x] = brush * 0.3;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heightField, width, height, 0.75);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = anisotropy;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = anisotropy;

  return { roughnessMap, normalMap };
}

function createStudioEnvMap(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x4b3b2d);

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

  // Warm sunlit ivory studio softboxes so antique brass reads vividly on a cream hero
  makePanel(0xfff5e4, 4.2, 12, 5.5, [-4.5, 6.8, 4.5], [0, 0, 0]);
  makePanel(0xffd792, 4.6, 3.6, 8.5, [6.5, 3.8, -5.5], [0, 0, 0]);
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
      thumpOsc.frequency.exponentialRampToValueAtTime(54, now + 0.085);
      thumpGain.gain.setValueAtTime(0.001, now);
      thumpGain.gain.linearRampToValueAtTime(0.85, now + 0.003);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      thumpOsc.connect(thumpGain);
      thumpGain.connect(master);
      thumpOsc.start(now);
      thumpOsc.stop(now + 0.17);

      // Resonant hollow block tone
      const bodyOsc = ctx.createOscillator();
      const bodyFilter = ctx.createBiquadFilter();
      const bodyGain = ctx.createGain();
      bodyOsc.type = "sine";
      bodyOsc.frequency.setValueAtTime(380 + intensity * 18, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(210, now + 0.055);
      bodyFilter.type = "bandpass";
      bodyFilter.frequency.setValueAtTime(420, now);
      bodyFilter.Q.setValueAtTime(2.6, now);
      bodyGain.gain.setValueAtTime(0.001, now);
      bodyGain.gain.linearRampToValueAtTime(0.42, now + 0.002);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      bodyOsc.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      bodyGain.connect(master);
      bodyOsc.start(now);
      bodyOsc.stop(now + 0.1);

      // Short wood-on-wood transient click
      const bufferSize = Math.floor(ctx.sampleRate * 0.035);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const channel = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        channel[i] =
          (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.24));
      }
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = "bandpass";
      noiseFilter.frequency.setValueAtTime(1750 + intensity * 220, now);
      noiseFilter.Q.setValueAtTime(1.6, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.68, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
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
      rings: 12,
      tone: 1.04,
      anisotropy,
    });
    const handleWoodTex = createWalnutTextureSet({
      width: 512,
      height: 512,
      seed: 118,
      rings: 9,
      tone: 0.96,
      anisotropy,
    });
    const blockSideTex = createWalnutTextureSet({
      width: 512,
      height: 256,
      seed: 263,
      rings: 10,
      horizontal: true,
      tone: 0.94,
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

    const walnutHeadMat = new THREE.MeshStandardMaterial({
      map: headWoodTex.map,
      normalMap: headWoodTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: headWoodTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.45,
    });

    const walnutHandleMat = new THREE.MeshStandardMaterial({
      map: handleWoodTex.map,
      normalMap: handleWoodTex.normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: handleWoodTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.45,
    });

    const walnutEndMat = new THREE.MeshStandardMaterial({
      map: endGrainTex.map,
      normalMap: endGrainTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: endGrainTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.4,
    });

    const walnutBlockSideMat = new THREE.MeshStandardMaterial({
      map: blockSideTex.map,
      normalMap: blockSideTex.normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: blockSideTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.42,
    });

    const walnutSlabMat = new THREE.MeshStandardMaterial({
      map: slabGrainTex.map,
      normalMap: slabGrainTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: slabGrainTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.45,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc99c43,
      metalness: 0.92,
      roughness: 1.0,
      roughnessMap: brassTex.roughnessMap,
      normalMap: brassTex.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      envMapIntensity: 1.25,
    });

    const geometries: THREE.BufferGeometry[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Subtle soft espresso shadow grounded onto the warm ivory hero backdrop
    const shadowMat = new THREE.ShadowMaterial({
      opacity: 0.24,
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

    // ---------- Sound Block (centered at x = 0, z = 0, resting flush on y = 0) ----------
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

    // ---------- Impact Shockwave Rings (NormalBlending so brass pops on light ivory) ----------
    type RingItem = {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      active: boolean;
      age: number;
      duration: number;
      maxScale: number;
    };
    const ringPool: RingItem[] = [];
    const ringGeo = trackGeo(new THREE.RingGeometry(0.945, 1.0, 84));
    for (let i = 0; i < 4; i++) {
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
      mesh.position.set(0, BLOCK_TOP_Y + 0.01 + i * 0.001, 0);
      mesh.visible = false;
      stageGroup.add(mesh);
      ringPool.push({
        mesh,
        mat,
        active: false,
        age: 0,
        duration: 0.9,
        maxScale: 1.9,
      });
    }
    let nextRingIdx = 0;

    const spawnBrassRing = (strength = 1) => {
      const item = ringPool[nextRingIdx];
      nextRingIdx = (nextRingIdx + 1) % ringPool.length;
      item.active = true;
      item.age = 0;
      item.duration = 0.85 + strength * 0.12;
      item.maxScale = 1.65 + strength * 0.3;
      item.mesh.visible = true;
      item.mesh.scale.set(0.22, 0.22, 1);
      item.mat.opacity = 0.88;
    };

    // ---------- Lighting tuned for dark walnut & brass over warm ivory ----------
    scene.add(new THREE.HemisphereLight(0xfff4e2, 0x5c3a21, 0.9));
    scene.add(new THREE.AmbientLight(0xfff0d8, 0.25));

    const keyLight = new THREE.DirectionalLight(0xfff2dc, 3.3);
    keyLight.position.set(-4.2, 8.2, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    keyLight.shadow.camera.left = -6.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 6.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.radius = 4;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    // Brass-colored rim light from behind
    const rimLight = new THREE.DirectionalLight(0xd99f38, 2.9);
    rimLight.position.set(5.4, 3.6, -6.2);
    scene.add(rimLight);

    // Subtle warm fill catching the underside of the handle and pommel
    const handleFill = new THREE.DirectionalLight(0xf3d7a8, 0.8);
    handleFill.position.set(6.5, 1.4, 4.0);
    scene.add(handleFill);

    // Warm point-light flash on the sound block during each strike
    const flashLight = new THREE.PointLight(0xffb84d, 0, 8.0, 2);
    flashLight.position.set(0, BLOCK_TOP_Y + 0.36, 0.4);
    stageGroup.add(flashLight);

    // ---------- Responsive Camera Framing ----------
    const baseCameraPos = new THREE.Vector3();
    const baseLookAt = new THREE.Vector3();

    const updateLayout = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const aspect = w / Math.max(h, 1);
      const isMobile = w < 900;

      renderer.setSize(w, h, false);
      camera.aspect = aspect;

      if (isMobile) {
        // Mobile: cleanly positioned in the upper band above the centered hero copy
        const fov = 36;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const neededDistW = 6.3 / 2 / (0.86 * tanHalf * aspect);
        const neededDistH = 5.4 / 2 / (0.38 * tanHalf);
        const dist = Math.max(11.0, neededDistW, neededDistH);
        const lookYOffset = 0.24 * (2 * dist * tanHalf);

        stageGroup.rotation.y = -0.32;
        stageGroup.position.set(-0.95, 0.0, 0.0);
        camera.fov = fov;
        baseCameraPos.set(0.0, 2.8 + dist * 0.22, dist);
        baseLookAt.set(0.0, 1.55 - lookYOffset, 0.0);
      } else {
        // Desktop: anchored clearly on the right half while left column holds the headline
        const fov = 32;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const distH = 2.9 / (0.8 * tanHalf);
        const distW = 3.1 / (0.43 * tanHalf * aspect);
        const dist = Math.max(distH, distW);
        const worldHalfW = dist * tanHalf * aspect;
        const shiftRight = 0.4 * worldHalfW;

        stageGroup.rotation.y = -0.38;
        stageGroup.position.set(-0.95, 0.0, 0.0);
        camera.fov = fov;
        baseCameraPos.set(-shiftRight, 2.9 + dist * 0.14, dist);
        baseLookAt.set(-shiftRight, 1.65, 0.0);
      }

      camera.updateProjectionMatrix();
      camera.position.copy(baseCameraPos);
      camera.lookAt(baseLookAt);
    };

    // ---------- 6.5-second Strike Loop ----------
    const LOOP_DURATION = 6.5;
    const REST_ANGLE = -0.22;
    const STRIKES = [
      {
        impact: 1.0,
        liftStart: 0.45,
        slamStart: 0.84,
        liftAngle: -0.6,
        bounce: -0.056,
        endSettle: 1.15,
        restBefore: REST_ANGLE,
        strength: 0.92,
      },
      {
        impact: 2.05,
        liftStart: 1.38,
        slamStart: 1.88,
        liftAngle: -0.66,
        bounce: -0.06,
        endSettle: 2.2,
        restBefore: -0.032,
        strength: 1.02,
      },
      {
        impact: 3.22,
        liftStart: 2.48,
        slamStart: 3.04,
        liftAngle: -0.74,
        bounce: -0.068,
        endSettle: 3.4,
        restBefore: -0.032,
        strength: 1.18,
      },
    ];

    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
    const easeInPow = (t: number) => Math.pow(t, 3.2);
    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const sampleGavelAngle = (t: number) => {
      const breath = Math.sin((t / LOOP_DURATION) * Math.PI * 2) * 0.006;
      if (t < STRIKES[0].liftStart) return REST_ANGLE + breath;

      for (let i = 0; i < STRIKES.length; i++) {
        const s = STRIKES[i];
        if (t >= s.liftStart && t < s.slamStart) {
          const p = (t - s.liftStart) / (s.slamStart - s.liftStart);
          return lerp(s.restBefore, s.liftAngle, easeOutCubic(p));
        }
        if (t >= s.slamStart && t < s.impact) {
          const p = (t - s.slamStart) / (s.impact - s.slamStart);
          return lerp(s.liftAngle, 0.0, easeInPow(p));
        }
        if (t >= s.impact && t < s.endSettle) {
          const p = (t - s.impact) / (s.endSettle - s.impact);
          return lerp(0.0, -0.032, p) + Math.sin(p * Math.PI) * s.bounce;
        }
        const next = STRIKES[i + 1];
        if (next && t >= s.endSettle && t < next.liftStart) {
          return -0.032;
        }
      }

      if (t < 3.78) return -0.032;
      if (t < 4.68) {
        const p = (t - 3.78) / (4.68 - 3.78);
        return lerp(-0.032, REST_ANGLE, easeInOutCubic(p));
      }
      return REST_ANGLE + breath;
    };

    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let prefersReducedMotion = reducedMotionQuery.matches;
    let loopTime = 0;
    let lastFrameTs: number | null = null;
    let shakeEnergy = 0;
    let flashEnergy = 0;
    let rafId: number | null = null;
    let disposed = false;

    const triggerImpact = (strength: number) => {
      shakeEnergy = Math.max(shakeEnergy, strength);
      flashEnergy = Math.max(flashEnergy, strength);
      spawnBrassRing(strength);
      playKnock(strength);
    };

    const resetEffects = () => {
      shakeEnergy = 0;
      flashEnergy = 0;
      flashLight.intensity = 0;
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

      const prevTime = loopTime;
      loopTime = (loopTime + dt) % LOOP_DURATION;

      for (const s of STRIKES) {
        const crossed =
          prevTime <= loopTime
            ? prevTime < s.impact && loopTime >= s.impact
            : prevTime < s.impact || loopTime >= s.impact;
        if (crossed) {
          triggerImpact(s.strength);
        }
      }

      gavelPivot.rotation.z = sampleGavelAngle(loopTime);

      if (shakeEnergy > 0.002) {
        const sx =
          (Math.sin(now * 0.067) + Math.sin(now * 0.113) * 0.5) *
          0.08 *
          shakeEnergy;
        const sy = (Math.cos(now * 0.081) - 0.35) * 0.11 * shakeEnergy;
        camera.position.set(
          baseCameraPos.x + sx,
          baseCameraPos.y + sy,
          baseCameraPos.z,
        );
        camera.lookAt(
          baseLookAt.x + sx * 0.35,
          baseLookAt.y + sy * 0.45,
          baseLookAt.z,
        );
        shakeEnergy *= Math.exp(-11.5 * dt);
      } else {
        shakeEnergy = 0;
        camera.position.copy(baseCameraPos);
        camera.lookAt(baseLookAt);
      }

      if (flashEnergy > 0.004) {
        flashLight.intensity = 26.0 * flashEnergy;
        flashEnergy *= Math.exp(-9.0 * dt);
      } else {
        flashEnergy = 0;
        flashLight.intensity = 0;
      }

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
        const easeOut = 1 - Math.pow(1 - p, 2.6);
        const scale = lerp(0.22, item.maxScale, easeOut);
        item.mesh.scale.set(scale, scale, 1);
        item.mat.opacity = 0.82 * Math.pow(1 - p, 1.9);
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
