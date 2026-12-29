import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  WORLD_W, WORLD_H, CELL, MAX_UNITS, MAX_PROJECTILES,
  TEAM_COLORS, BUILDING_DEFS, UNIT_DEFS, ECON, GRID_W, GRID_H, SUPER,
} from '../config';
import type { World } from '../sim/World';
import type { Unit, Building, UnitKind, BuildingKind, Team, FactionId } from '../types';
import { isActive } from '../types';
import { rand } from '../util';

const UNIT_Y: Record<UnitKind, number> = { rifleman: 0.95, apc: 0.5, harvester: 0.65, drone: 1.7, arty: 0.55, minelayer: 0.5, stalker: 0.95, saboteur: 0.95, hacker: 1.0, marker: 0.7, bug: 1.5, mortar: 0.55, aegis: 0.72, gunship: 6.5, aa: 0.55 };
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
// Раскладка колёс по видам техники: сдвиг x, позиции z, радиус, высота центра
const WHEEL_LAYOUTS: Partial<Record<UnitKind, { x: number; zs: number[]; r: number; y: number }>> = {
  apc: { x: 1.05, zs: [-1.3, 0, 1.3], r: 0.5, y: -0.05 },
  harvester: { x: 1.32, zs: [-1.35, 1.35], r: 0.66, y: -0.02 },
  arty: { x: 1.0, zs: [-1.35, 0, 1.35], r: 0.46, y: -0.08 },
  minelayer: { x: 1.1, zs: [-1.3, 0, 1.3], r: 0.48, y: -0.07 },
  mortar: { x: 0.95, zs: [-1.0, 1.0], r: 0.44, y: -0.1 },
  aa: { x: 1.05, zs: [-1.2, 0, 1.2], r: 0.47, y: -0.08 },
};

// ── Процедурные текстуры: детализация поверхностей вместо плоского цвета ──
function seededRand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

function makeSandDetailTexture(): THREE.CanvasTexture {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const rnd = seededRand(1234567);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const ripple = Math.sin((y + 5 * Math.sin(x * 0.0491 + y * 0.0123)) * 0.552) * 0.5 + 0.5;
      const grain = rnd() * 0.13 - 0.065;
      const pebble = rnd() > 0.9985 ? -0.32 : 0;
      let L = 0.83 + ripple * 0.1 + grain + pebble;
      L = Math.max(0.48, Math.min(1, L));
      const i = (y * S + x) * 4;
      img.data[i] = Math.round(255 * L);
      img.data[i + 1] = Math.round(243 * L);
      img.data[i + 2] = Math.round(215 * L);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePanelTexture(): THREE.CanvasTexture {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const rnd = seededRand(987654321);
  ctx.fillStyle = 'rgb(206,206,206)';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 120; i++) {
    const x = rnd() * S, y = rnd() * S, r = 12 + rnd() * 56;
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(148,150,148,0.20)' : 'rgba(233,233,230,0.16)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.45 + rnd() * 0.5), rnd() * 3.14, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(60,60,60,0.06)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(rnd() * S, rnd() * S, 1.6, 1.6);
  }
  ctx.strokeStyle = 'rgba(84,84,84,0.55)';
  ctx.lineWidth = 2;
  const vh: number[] = [];
  for (let i = 0; i < 6; i++) { const y = rnd() * S; vh.push(y); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke(); }
  for (let i = 0; i < 6; i++) { const x = rnd() * S; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke(); }
  ctx.fillStyle = 'rgba(70,70,70,0.75)';
  for (const y of vh) for (let x = 8; x < S; x += 18) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
  for (let i = 0; i < 80; i++) {
    const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI * 2, l = 4 + rnd() * 22;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(240,240,240,0.28)' : 'rgba(70,70,70,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  for (let i = 0; i < 24; i++) {
    const x = rnd() * S, y = rnd() * S * 0.6, h = 40 + rnd() * 110, w = 3 + rnd() * 9;
    const gr = ctx.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(122,98,64,0.14)');
    gr.addColorStop(1, 'rgba(122,98,64,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeMetalTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const rnd = seededRand(555777999);
  ctx.fillStyle = 'rgb(170,165,158)';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * S, y = rnd() * S, r = 5 + rnd() * 26;
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(110,105,98,0.22)' : 'rgba(210,205,198,0.20)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 160; i++) {
    const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI * 2, l = 3 + rnd() * 18;
    ctx.strokeStyle = rnd() > 0.55 ? 'rgba(235,232,226,0.35)' : 'rgba(60,56,50,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(50,46,40,0.08)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(rnd() * S, rnd() * S, 1.4, 1.4);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBuildingTexture(): THREE.CanvasTexture {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const rnd = seededRand(246802468);
  ctx.fillStyle = 'rgb(218,215,208)';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(90,86,78,0.07)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(rnd() * S, rnd() * S, 1.8, 1.8);
  }
  ctx.strokeStyle = 'rgba(96,93,86,0.55)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= S; y += 86) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke(); }
  for (let row = 0; row < 7; row++) {
    const off = (row % 2) * 128;
    for (let x = off; x <= S; x += 256) { ctx.beginPath(); ctx.moveTo(x, row * 86); ctx.lineTo(x, Math.min(S, row * 86 + 86)); ctx.stroke(); }
  }
  ctx.fillStyle = 'rgba(80,76,68,0.4)';
  for (let row = 0; row < 6; row++) for (let x = 32; x < S; x += 64) {
    ctx.beginPath(); ctx.arc(x + (row % 2) * 32, row * 86 + 43, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 16; i++) {
    const x = rnd() * S, y = rnd() * S * 0.7, h = 30 + rnd() * 90;
    const gr = ctx.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(152,96,54,0.18)');
    gr.addColorStop(1, 'rgba(152,96,54,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x, y, 2.5 + rnd() * 4, h);
  }
  const gr2 = ctx.createLinearGradient(0, S * 0.55, 0, S);
  gr2.addColorStop(0, 'rgba(74,64,48,0)');
  gr2.addColorStop(1, 'rgba(74,64,48,0.34)');
  ctx.fillStyle = gr2;
  ctx.fillRect(0, S * 0.55, S, S * 0.45);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Скруглённые боксы вместо острых примитивов: ребро ловит свет — модель читается объёмной
function rbox(w: number, h: number, d: number): THREE.BufferGeometry {
  const r = Math.max(0.005, Math.min(0.09, Math.min(w, h, d) * 0.32));
  return new RoundedBoxGeometry(w, h, d, 1, r);
}

// Цилиндры/сферы юнитов — минимум 14 сегментов: круглое выглядит круглым
function upgradeSegs(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g instanceof THREE.CylinderGeometry) {
    const p = g.parameters as unknown as Record<string, number | boolean>;
    const seg = Math.max(14, (p.radialSegments as number) ?? 8);
    if (seg === (p.radialSegments as number)) return g;
    const hs = (p.heightSegments as number) ?? 1;
    const oe = (p.openEnded as boolean) ?? false;
    if (p.rTop !== undefined) {
      return new THREE.CylinderGeometry(p.rTop as number, p.rBottom as number, p.height as number, seg, hs, oe);
    }
    return new THREE.ConeGeometry(p.radius as number, p.height as number, seg, hs, oe);
  }
  if (g instanceof THREE.SphereGeometry) {
    const p = g.parameters as unknown as Record<string, number | boolean>;
    const w = Math.max(16, (p.widthSegments as number) ?? 12);
    const h = Math.max(12, (p.heightSegments as number) ?? 8);
    if (w === (p.widthSegments as number) && h === (p.heightSegments as number)) return g;
    return new THREE.SphereGeometry(p.radius as number, w, h, (p.phiStart as number) ?? 0, (p.phiLength as number) ?? Math.PI * 2, (p.thetaStart as number) ?? 0, (p.thetaLength as number) ?? Math.PI);
  }
  return g;
}


class ParticleSystem {
  private cap: number;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private geo: THREE.BufferGeometry;
  private points: THREE.Points;
  private cursor = 0;

  constructor(cap: number, blending: THREE.Blending = THREE.AdditiveBlending, size = 0.75, opacity = 0.95) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    for (let i = 0; i < cap; i++) this.pos[i * 3 + 1] = -1000;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.PointsMaterial({
      size, vertexColors: true, transparent: true, opacity,
      blending, depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
  }

  get object(): THREE.Points {
    return this.points;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.cap;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = r;
    this.col[i * 3 + 1] = g;
    this.col[i * 3 + 2] = b;
    this.life[i] = life;
  }

  update(dt: number): void {
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3 + 1] -= 7 * dt;
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}

export class Renderer {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private canvas: HTMLCanvasElement;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  private unitMeshes: Record<UnitKind, THREE.InstancedMesh>;
  private unitRendered = new Map<number, { mesh: THREE.InstancedMesh; slot: number }>();
  private ringMesh: THREE.InstancedMesh;
  private barMesh: THREE.InstancedMesh;
  private projMesh: THREE.InstancedMesh;
  private nodeMesh: THREE.InstancedMesh;
  private rockMesh: THREE.InstancedMesh;
  private tuftMesh!: THREE.InstancedMesh;
  private pebbleMesh!: THREE.InstancedMesh;
  private wreckMesh!: THREE.InstancedMesh;
  private sun!: THREE.DirectionalLight;
  private sunDir = new THREE.Vector3(80, 120, 45).normalize();
  private texSand!: THREE.CanvasTexture;
  private texPanel!: THREE.CanvasTexture;
  private texMetal!: THREE.CanvasTexture;
  private texBuilding!: THREE.CanvasTexture;
  private legMeshL!: THREE.InstancedMesh;
  private legMeshR!: THREE.InstancedMesh;
  private wheelMesh!: THREE.InstancedMesh;
  private gait = new Map<number, number>();
  private gaitAmp = new Map<number, number>();
  private roll = new Map<number, number>();
  private tmpM = new THREE.Matrix4();
  private tmpM2 = new THREE.Matrix4();
  private apcTurretMesh!: THREE.InstancedMesh;
  private aaTurretMesh!: THREE.InstancedMesh;
  private rotorMesh!: THREE.InstancedMesh;
  private rotorShown = 0;
  private crateMesh!: THREE.InstancedMesh;
  private barrelMesh!: THREE.InstancedMesh;
  private debrisMesh!: THREE.InstancedMesh;
  private debrisList: { x: number; z: number; rot: number; life: number; max: number; s: number; big: boolean }[] = [];
  private oasisGroup: THREE.Group | null = null;
  private mineMesh!: THREE.InstancedMesh;
  private mineShown = 0;
  private markerMesh!: THREE.InstancedMesh;
  private markerShown = 0;
  private shadowMesh!: THREE.InstancedMesh;
  private towerMesh!: THREE.InstancedMesh;
  private towerCapMesh!: THREE.InstancedMesh;
  private shadowShown = 0;
  private dustTimer = 0;
  private buildingMeshes = new Map<number, THREE.Group>();
  private particles: ParticleSystem;
  private smoke: ParticleSystem;
  private ringCount = 0;
  private barCount = 0;
  private projCount = 0;

  // Туман войны: полотно по клеткам сетки
  private fogCanvas!: HTMLCanvasElement;
  private fogCtx!: CanvasRenderingContext2D;
  private fogImg!: ImageData;
  private fogTex!: THREE.CanvasTexture;
  private lastFogVersion = -1;

  // Эффекты «Солнечного удара»: луч-целеуказатель и вспышка попадания
  private strikes: { beam: THREE.Mesh; ring: THREE.Mesh; phase: 'warn' | 'impact'; t: number }[] = [];
  private beamGeo = new THREE.CylinderGeometry(1, 1.5, 80, 14, 1, true);
  private ringGeo = new THREE.RingGeometry(0.88, 1, 40);
  private strikeClock = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.4;
    pmrem.dispose();
    this.texSand = makeSandDetailTexture();
    this.texPanel = makePanelTexture();
    this.texMetal = makeMetalTexture();
    this.texBuilding = makeBuildingTexture();

    this.scene.fog = new THREE.Fog(0xe3c795, 170, 520);

    // Небо: градиентная сфера (тёплый горизонт → высь), туман совпадает с горизонтом
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(950, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color(0x6fa8cf) },
          mid: { value: new THREE.Color(0xdcc08d) },
          bot: { value: new THREE.Color(0xe3c795) },
          sunDir: { value: new THREE.Vector3(80, 120, 45).normalize() },
        },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir;' +
          'void main(){ vec3 dir = normalize(vP); float h = dir.y;' +
          'vec3 c = h > 0.12 ? mix(mid, top, smoothstep(0.12, 0.65, h)) : mix(bot, mid, smoothstep(-0.25, 0.12, h));' +
          'float sd = max(dot(dir, sunDir), 0.0);' +
          'c += vec3(1.0, 0.82, 0.55) * (pow(sd, 700.0) * 2.4 + pow(sd, 12.0) * 0.13);' +
          'gl_FragColor = vec4(c, 1.0); }',
      }),
    );
    this.scene.add(sky);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 1200);
    this.camera.position.set(0, 90, 90);
    this.camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xfff3da, 0x8a6f4a, 0.3);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe2b0, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -75;
    sun.shadow.camera.right = 75;
    sun.shadow.camera.top = 75;
    sun.shadow.camera.bottom = -75;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 420;
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.03;
    sun.shadow.camera.updateProjectionMatrix();
    this.sun = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.setSunFocus(0, 0);
    const fill = new THREE.DirectionalLight(0xbfd4e6, 0.5);
    fill.position.set(-70, 50, -80);
    this.scene.add(fill);

    // Земля: вершинные цвета (макровариация, тропы, вытоптанные зоны) x тайлящийся песок
    const groundGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_H, 160, 160);
    groundGeo.rotateX(-Math.PI / 2);
    {
      const pos = groundGeo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const hash2 = (ix: number, iz: number): number => {
        let h = (ix * 374761393 + iz * 668265263) | 0;
        h = (h ^ (h >> 13)) * 1274126177;
        return ((h ^ (h >> 16)) >>> 0) / 4294967295;
      };
      const vnoise = (x: number, z: number): number => {
        const ix = Math.floor(x), iz = Math.floor(z);
        const fx = x - ix, fz = z - iz;
        const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
        const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
        return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
      };
      const distSeg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
        const dx = bx - ax, dz = bz - az;
        const len2 = dx * dx + dz * dz || 1e-6;
        let t = ((px - ax) * dx + (pz - az) * dz) / len2;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
      };
      const base = new THREE.Color(0xc7a165);
      const red = new THREE.Color(0xa97c4c);
      const dark = new THREE.Color(0x8f6f42);
      const tmp = new THREE.Color();
      const routes: [number, number][][] = [
        [[-95, 95], [-52, 58], [0, 12], [52, -48], [95, -95]],
        [[-95, 95], [-40, 30], [18, -34], [95, -95]],
        [[-95, 95], [-70, 10], [-6, -52], [95, -95]],
      ];
      const wornSpots: [number, number][] = [[-70, 70], [-58, 92], [-84, 58], [70, -70], [58, -92], [84, -58], [0, 0], [24, -18], [-24, 18], [0, 34], [-6, -40], [40, 20], [-40, -20], [52, 48], [-52, -48], [10, 74]];
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const n1 = vnoise(x * 0.02 + 7, z * 0.02 + 3);
        const n2 = vnoise(x * 0.11 + 31, z * 0.11 + 17);
        tmp.copy(base);
        tmp.lerp(red, Math.max(0, n1 - 0.55) * 1.5);
        tmp.multiplyScalar(0.9 + n2 * 0.18);
        let trail = 0;
        for (const route of routes) {
          for (let j = 0; j < route.length - 1; j++) {
            const d = distSeg(x, z, route[j][0], route[j][1], route[j + 1][0], route[j + 1][1]);
            trail = Math.max(trail, 1 - Math.min(1, d / 3.2));
          }
        }
        if (trail > 0) tmp.lerp(dark, trail * 0.55);
        for (const [wx, wz] of wornSpots) {
          const d = Math.hypot(x - wx, z - wz);
          if (d < 9) tmp.lerp(dark, (1 - d / 9) * 0.4);
        }
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }
      groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const groundMat = new THREE.MeshStandardMaterial({ map: this.texSand, vertexColors: true, roughness: 1, metalness: 0 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Туман войны: полупрозрачная плоскость над землёй, текстура по клеткам мира.
    // Ориентация: canvas row 0 (верх) соответствует cz = 0 (север, z = -HALF).
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = GRID_W;
    this.fogCanvas.height = GRID_H;
    this.fogCtx = this.fogCanvas.getContext('2d')!;
    this.fogImg = this.fogCtx.createImageData(GRID_W, GRID_H);
    this.fogTex = new THREE.CanvasTexture(this.fogCanvas);
    this.fogTex.magFilter = THREE.LinearFilter;
    this.fogTex.minFilter = THREE.LinearFilter;
    const fogPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_W, WORLD_H),
      new THREE.MeshBasicMaterial({ map: this.fogTex, transparent: true, depthWrite: false }),
    );
    fogPlane.rotation.x = -Math.PI / 2;
    fogPlane.position.y = 0.12;
    fogPlane.renderOrder = 2;
    this.scene.add(fogPlane);

    // Юниты
    const unitMat = new THREE.MeshStandardMaterial({ map: this.texPanel, color: 0x74786c, roughness: 0.58, metalness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ map: this.texMetal, color: 0x3a362f, roughness: 0.5, metalness: 0.6 });
    const accentMat = new THREE.MeshStandardMaterial({ map: this.texPanel, roughness: 0.35, metalness: 0.2 });
    accentMat.color.setRGB(1.35, 1.35, 1.35);

    // Составные низкополигональные модели: части сливаются в две группы материалов
    // (0 — командный цвет, 1 — тёмный металл/стекло). Силуэт важнее мелочей.
    type Part = { g: THREE.BufferGeometry; m: 0 | 1 | 2; p: [number, number, number]; r: [number, number, number]; sc?: [number, number, number] };
    const part = (
      g: THREE.BufferGeometry, m: 0 | 1 | 2, p: [number, number, number],
      r: [number, number, number] = [0, 0, 0], sc?: [number, number, number],
    ): Part => ({ g: upgradeSegs(g), m, p, r, sc });
    const buildUnitGeo = (parts: Part[]): THREE.BufferGeometry => {
      const buckets: THREE.BufferGeometry[][] = [[], [], []];
      for (const pt of parts) {
        let g: THREE.BufferGeometry = pt.g.index ? pt.g.toNonIndexed() : pt.g.clone();
        const mtx = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pt.r[0], pt.r[1], pt.r[2]));
        if (pt.sc) mtx.multiply(new THREE.Matrix4().makeScale(pt.sc[0], pt.sc[1], pt.sc[2]));
        mtx.setPosition(pt.p[0], pt.p[1], pt.p[2]);
        g = g.applyMatrix4(mtx);
        buckets[pt.m].push(g);
      }
      // Пустой бакет (модель только из одного материала, например ноги) — плейсхолдер,
      // иначе mergeGeometries([]) падает на geometries[0].index
      const emptyBucket = (): THREE.BufferGeometry => {
        const eg = new THREE.BufferGeometry();
        eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
        eg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
        eg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(0), 2));
        return eg;
      };
      const mergedParts = buckets.map((b) => (b.length ? mergeGeometries(b)! : emptyBucket()));
      return mergeGeometries(mergedParts, true)!;
    };
    const wheels = (xOff: number, zs: number[], r: number, y: number): Part[] => {
      const out: Part[] = [];
      for (const z of zs) {
        for (const sx of [-1, 1]) {
          out.push(part(new THREE.CylinderGeometry(r, r, 0.28, 10), 1, [sx * xOff, y, z], [0, 0, Math.PI / 2]));
          out.push(part(new THREE.CylinderGeometry(r * 0.45, r * 0.45, 0.34, 8), 0, [sx * xOff, y, z], [0, 0, Math.PI / 2]));
        }
      }
      return out;
    };
    // Пехотинец: ноги в шаге, торс с бронежилетом, руки к оружию, голова с шлемом/капюшоном
    const soldierParts = (o: { bulk?: number; hood?: boolean; tanks?: boolean; terminal?: boolean; heavy?: boolean } = {}): Part[] => {
      const b = o.bulk ?? 1;
      const parts: Part[] = [
        part(rbox(0.52 * b, 0.28, 0.36), 1, [0, -0.24, 0]),
        part(rbox(0.64 * b, 0.6, 0.42), 0, [0, 0.12, 0], [0.06, 0, 0]),
        part(rbox(0.58 * b, 0.42, 0.14), 1, [0, 0.16, 0.24]),
        part(new THREE.SphereGeometry(0.24, 12, 10), 0, [0, 0.66, 0.02]),
        part(rbox(0.22, 0.18, 0.32), 2, [-0.42 * b, 0.36, 0.02]),
        part(rbox(0.22, 0.18, 0.32), 2, [0.42 * b, 0.36, 0.02]),
        part(rbox(0.18, 0.18, 0.54), 0, [-0.36 * b, 0.28, 0.3], [-0.55, 0.18, 0]),
        part(rbox(0.18, 0.18, 0.54), 0, [0.36 * b, 0.28, 0.3], [-0.55, -0.18, 0]),
      ];
      if (o.terminal) {
        parts.push(part(rbox(0.54, 0.66, 0.3), 0, [0, 0.18, -0.38]));
        parts.push(part(rbox(0.4, 0.3, 0.06), 2, [0, 0.3, 0.32], [-0.3, 0, 0]));
        parts.push(part(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 6), 1, [0.2, 0.72, -0.38]));
        parts.push(part(new THREE.SphereGeometry(0.07, 8, 6), 2, [0.2, 1.12, -0.38]));
        parts.push(part(rbox(0.1, 0.12, 0.6), 1, [0.2, 0.3, 0.58]));
      } else if (o.tanks) {
        parts.push(part(new THREE.CylinderGeometry(0.14, 0.14, 0.6, 10), 0, [-0.17, 0.18, -0.4]));
        parts.push(part(new THREE.CylinderGeometry(0.14, 0.14, 0.6, 10), 0, [0.17, 0.18, -0.4]));
        parts.push(part(new THREE.ConeGeometry(0.09, 0.2, 8), 2, [-0.17, 0.56, -0.4]));
        parts.push(part(new THREE.ConeGeometry(0.09, 0.2, 8), 2, [0.17, 0.56, -0.4]));
        parts.push(part(rbox(0.4, 0.34, 0.2), 1, [-0.4, -0.08, 0.05]));
      } else {
        parts.push(part(rbox(0.46 * b, 0.52, 0.26), 0, [0, 0.14, -0.32]));
      }
      if (o.hood) {
        parts.push(part(new THREE.ConeGeometry(0.3, 0.55, 10), 1, [0, 0.74, -0.02], [0.25, 0, 0]));
        parts.push(part(new THREE.ConeGeometry(0.52, 0.95, 10), 1, [0, -0.02, -0.3], [0.3, 0, 0]));
        parts.push(part(rbox(0.34, 0.07, 0.06), 2, [0, 0.68, 0.22]));
        parts.push(part(rbox(0.06, 0.1, 0.44), 2, [-0.38, 0.2, 0.55], [-0.7, 0, 0.2]));
        parts.push(part(rbox(0.06, 0.1, 0.44), 2, [0.38, 0.2, 0.55], [-0.7, 0, -0.2]));
      } else {
        parts.push(part(new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), 1, [0, 0.7, 0.02]));
      }
      if (o.heavy) {
        parts.push(part(rbox(0.22, 0.28, 1.25), 1, [0.14, 0.34, 0.7], [0.05, 0, 0]));
        parts.push(part(new THREE.CylinderGeometry(0.17, 0.17, 0.24, 10), 2, [0.14, 0.34, 0.38], [0, 0, Math.PI / 2]));
      } else if (!o.hood) {
        parts.push(part(rbox(0.1, 0.15, 1.0), 1, [0.16, 0.36, 0.66]));
        parts.push(part(rbox(0.07, 0.2, 0.12), 1, [0.16, 0.2, 0.55]));
        parts.push(part(rbox(0.05, 0.05, 0.12), 2, [0.16, 0.47, 0.98]));
      }
      return parts;
    };
    
const apcGeo = buildUnitGeo([
      part(rbox(2.1, 0.7, 3.4), 1, [0, -0.25, 0]),
      part(rbox(1.95, 0.6, 3.2), 0, [0, 0.15, 0]),
      part(rbox(1.9, 0.55, 0.9), 0, [0, 0.2, 1.55], [-0.5, 0, 0]),
      part(rbox(0.08, 0.2, 2.7), 2, [-1.0, 0.3, 0]),
      part(rbox(0.08, 0.2, 2.7), 2, [1.0, 0.3, 0]),
      part(rbox(0.85, 0.16, 0.85), 1, [0, 0.5, -0.7]),
      part(new THREE.CylinderGeometry(0.11, 0.11, 1.1, 8), 1, [-0.88, 0.42, -1.3], [Math.PI / 2, 0, 0]),
      part(rbox(0.28, 0.16, 0.1), 2, [-0.72, 0.05, 1.72]),
      part(rbox(0.28, 0.16, 0.1), 2, [0.72, 0.05, 1.72]),
      part(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 5), 1, [0.82, 0.95, -1.25]),
      part(new THREE.SphereGeometry(0.06, 8, 6), 2, [0.82, 1.62, -1.25]),
    ]);
    const harvesterGeo = buildUnitGeo([
      part(rbox(2.2, 0.7, 3.6), 1, [0, -0.2, 0]),
      part(rbox(2.3, 0.95, 2.5), 0, [0, 0.48, -0.45]),
      part(rbox(1.85, 1.15, 1.15), 0, [0, 0.38, 1.4]),
      part(rbox(1.55, 0.52, 0.08), 2, [0, 0.6, 1.99]),
      part(rbox(1.95, 0.22, 0.95), 1, [0, -0.42, 1.95], [0.5, 0, 0]),
      part(new THREE.CylinderGeometry(0.42, 0.42, 1.7, 12), 1, [0, 1.05, -1.0], [0, 0, Math.PI / 2]),
      part(rbox(0.08, 0.22, 2.2), 2, [-1.17, 0.5, -0.4]),
      part(rbox(0.08, 0.22, 2.2), 2, [1.17, 0.5, -0.4]),
      part(rbox(0.3, 0.18, 0.1), 2, [-0.95, 0.35, -1.72]),
      part(rbox(0.3, 0.18, 0.1), 2, [0.95, 0.35, -1.72]),
      part(rbox(1.2, 0.5, 0.6), 1, [0, 1.1, 0.9]),
    ]);
    const artyGeo = buildUnitGeo([
      part(rbox(2.0, 0.65, 3.3), 1, [0, -0.22, 0]),
      part(rbox(1.85, 0.55, 3.0), 0, [0, 0.18, -0.25]),
      part(rbox(1.9, 1.05, 0.18), 0, [0, 0.6, 1.2], [-0.28, 0, 0]),
      part(new THREE.CylinderGeometry(0.11, 0.13, 2.7, 10), 1, [0, 0.8, 1.85], [Math.PI / 2 - 0.16, 0, 0]),
      part(new THREE.CylinderGeometry(0.17, 0.17, 0.42, 10), 1, [0, 1.02, 3.0], [Math.PI / 2 - 0.16, 0, 0]),
      part(rbox(0.55, 0.4, 0.9), 1, [-0.55, 0.55, -1.35]),
      part(rbox(0.55, 0.4, 0.9), 1, [0.55, 0.55, -1.35]),
      part(rbox(0.08, 0.2, 2.4), 2, [-0.96, 0.28, -0.2]),
      part(rbox(0.08, 0.2, 2.4), 2, [0.96, 0.28, -0.2]),
      part(rbox(0.26, 0.15, 0.1), 2, [-0.62, 0.02, 1.66]),
      part(rbox(0.26, 0.15, 0.1), 2, [0.62, 0.02, 1.66]),
    ]);
    const minelayerGeo = buildUnitGeo([
      part(rbox(2.1, 0.65, 3.4), 1, [0, -0.22, 0]),
      part(rbox(1.9, 0.7, 3.1), 0, [0, 0.2, 0.1]),
      part(rbox(2.25, 0.55, 0.16), 1, [0, -0.32, 1.88], [0.42, 0, 0]),
      part(rbox(1.7, 0.5, 0.9), 1, [0, 0.72, -1.45]),
      part(new THREE.CylinderGeometry(0.27, 0.27, 0.55, 10), 0, [-0.55, 0.95, -1.45], [0, 0, Math.PI / 2]),
      part(new THREE.CylinderGeometry(0.27, 0.27, 0.55, 10), 0, [0, 0.95, -1.45], [0, 0, Math.PI / 2]),
      part(new THREE.CylinderGeometry(0.27, 0.27, 0.55, 10), 0, [0.55, 0.95, -1.45], [0, 0, Math.PI / 2]),
      part(new THREE.SphereGeometry(0.09, 8, 6), 2, [-0.55, 1.24, -1.45]),
      part(new THREE.SphereGeometry(0.09, 8, 6), 2, [0, 1.24, -1.45]),
      part(new THREE.SphereGeometry(0.09, 8, 6), 2, [0.55, 1.24, -1.45]),
      part(rbox(0.26, 0.15, 0.1), 2, [-0.68, 0.05, 1.72]),
      part(rbox(0.26, 0.15, 0.1), 2, [0.68, 0.05, 1.72]),
    ]);
    const mortarGeo = buildUnitGeo([
      part(rbox(1.9, 0.6, 3.0), 1, [0, -0.2, 0]),
      part(rbox(1.75, 0.6, 2.8), 0, [0, 0.18, 0]),
      part(new THREE.CylinderGeometry(0.24, 0.28, 1.6, 12), 1, [0, 0.85, 0.55], [0.72, 0, 0]),
      part(rbox(0.85, 0.18, 0.85), 1, [0, 0.42, 0.1]),
      part(new THREE.CylinderGeometry(0.3, 0.3, 0.75, 12), 0, [-0.52, 0.6, -0.95], [0, 0, Math.PI / 2]),
      part(new THREE.CylinderGeometry(0.3, 0.3, 0.75, 12), 0, [0.52, 0.6, -0.95], [0, 0, Math.PI / 2]),
      part(rbox(1.5, 0.34, 0.08), 2, [0, 0.62, 1.42]),
      part(rbox(0.08, 0.18, 2.2), 2, [-0.9, 0.28, 0]),
      part(rbox(0.08, 0.18, 2.2), 2, [0.9, 0.28, 0]),
    ]);
    const aaGeo2 = buildUnitGeo([
      part(rbox(2.0, 0.65, 3.5), 1, [0, -0.22, 0]),
      part(rbox(1.85, 0.55, 3.3), 0, [0, 0.18, 0]),
      part(rbox(0.16, 0.85, 0.16), 1, [0, 0.85, -1.35]),
      part(rbox(1.7, 0.14, 0.34), 1, [0, 1.35, -1.35], [-0.45, 0, 0]),
      part(rbox(0.08, 0.18, 2.8), 2, [-0.95, 0.3, 0]),
      part(rbox(0.08, 0.18, 2.8), 2, [0.95, 0.3, 0]),
      part(rbox(0.26, 0.15, 0.1), 2, [-0.66, 0.02, 1.76]),
      part(rbox(0.26, 0.15, 0.1), 2, [0.66, 0.02, 1.76]),
      part(new THREE.SphereGeometry(0.09, 8, 6), 2, [0, 1.35, -1.2]),
    ]);
    const gunshipGeo2 = buildUnitGeo([
      part(rbox(1.15, 0.9, 3.6), 0, [0, 0, 0]),
      part(new THREE.CylinderGeometry(0.16, 0.52, 1.1, 10), 0, [0, -0.08, 2.25], [Math.PI / 2, 0, 0]),
      part(new THREE.SphereGeometry(0.44, 12, 10), 2, [0, 0.38, 1.2], [0, 0, 0], [0.9, 0.62, 1.35]),
      part(rbox(0.5, 0.55, 1.5), 1, [-0.72, 0.05, -0.7]),
      part(rbox(0.5, 0.55, 1.5), 1, [0.72, 0.05, -0.7]),
      part(rbox(4.4, 0.13, 0.95), 0, [0, 0.08, -0.35]),
      part(rbox(4.4, 0.05, 0.16), 2, [0, 0.17, 0.08]),
      part(new THREE.CylinderGeometry(0.17, 0.17, 1.0, 10), 1, [-2.15, 0.02, -0.35], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.17, 0.17, 1.0, 10), 1, [2.15, 0.02, -0.35], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.19, 0.19, 1.15, 10), 1, [-1.35, -0.32, 0.25], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.19, 0.19, 1.15, 10), 1, [1.35, -0.32, 0.25], [Math.PI / 2, 0, 0]),
      part(new THREE.SphereGeometry(0.13, 10, 8), 2, [-1.35, -0.32, 0.85]),
      part(new THREE.SphereGeometry(0.13, 10, 8), 2, [1.35, -0.32, 0.85]),
      part(rbox(0.13, 1.0, 0.85), 0, [0, 0.62, -1.95]),
      part(rbox(0.15, 0.2, 0.85), 2, [0, 1.15, -1.95]),
      part(rbox(1.7, 0.11, 0.55), 0, [0, 0.18, -2.0]),
      part(new THREE.CylinderGeometry(0.13, 0.13, 0.55, 8), 1, [0, 0.62, -0.25]),
      part(new THREE.SphereGeometry(0.23, 10, 8), 2, [0, -0.5, 1.75]),
      part(rbox(0.09, 1.1, 0.09), 1, [-0.58, -0.75, 0.9], [0, 0, 0.25]),
      part(rbox(0.09, 1.1, 0.09), 1, [0.58, -0.75, 0.9], [0, 0, -0.25]),
      part(rbox(0.09, 1.1, 0.09), 1, [-0.58, -0.75, -0.9], [0, 0, 0.25]),
      part(rbox(0.09, 1.1, 0.09), 1, [0.58, -0.75, -0.9], [0, 0, -0.25]),
      part(rbox(0.11, 0.09, 2.6), 1, [-0.72, -1.3, 0]),
      part(rbox(0.11, 0.09, 2.6), 1, [0.72, -1.3, 0]),
    ]);
    const droneGeo2 = buildUnitGeo([
      part(rbox(0.95, 0.42, 1.35), 0, [0, 0, 0]),
      part(new THREE.SphereGeometry(0.17, 10, 8), 2, [0, -0.02, 0.72]),
      part(rbox(0.7, 0.14, 0.5), 2, [0, 0.26, -0.15]),
      part(new THREE.TorusGeometry(0.3, 0.08, 8, 16), 1, [-0.58, 0.22, 0.52], [Math.PI / 2, 0, 0]),
      part(new THREE.TorusGeometry(0.3, 0.08, 8, 16), 1, [0.58, 0.22, 0.52], [Math.PI / 2, 0, 0]),
      part(new THREE.TorusGeometry(0.3, 0.08, 8, 16), 1, [-0.58, 0.22, -0.52], [Math.PI / 2, 0, 0]),
      part(new THREE.TorusGeometry(0.3, 0.08, 8, 16), 1, [0.58, 0.22, -0.52], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 5), 1, [0.3, 0.5, -0.5], [0.3, 0, -0.2]),
      part(new THREE.SphereGeometry(0.05, 8, 6), 2, [0.37, 0.84, -0.6]),
    ]);
    const bugGeo2 = buildUnitGeo([
      part(rbox(1.35, 0.72, 2.1), 0, [0, 0.35, 0]),
      part(rbox(0.95, 0.52, 0.55), 1, [0, 0.3, 1.2]),
      part(new THREE.SphereGeometry(0.1, 8, 6), 2, [-0.26, 0.45, 1.48]),
      part(new THREE.SphereGeometry(0.1, 8, 6), 2, [0.26, 0.45, 1.48]),
      part(new THREE.ConeGeometry(0.11, 0.6, 6), 1, [-0.36, 0.08, 1.55], [Math.PI / 2 + 0.5, 0, 0.35]),
      part(new THREE.ConeGeometry(0.11, 0.6, 6), 1, [0.36, 0.08, 1.55], [Math.PI / 2 + 0.5, 0, -0.35]),
      part(rbox(0.13, 1.35, 0.13), 1, [-1.05, -0.95, 0.75], [0, 0, -0.65]),
      part(rbox(0.13, 1.35, 0.13), 1, [1.05, -0.95, 0.75], [0, 0, 0.65]),
      part(rbox(0.13, 1.35, 0.13), 1, [-1.1, -0.95, 0], [0, 0, -0.7]),
      part(rbox(0.13, 1.35, 0.13), 1, [1.1, -0.95, 0], [0, 0, 0.7]),
      part(rbox(0.13, 1.35, 0.13), 1, [-1.05, -0.95, -0.75], [0, 0, -0.65]),
      part(rbox(0.13, 1.35, 0.13), 1, [1.05, -0.95, -0.75], [0, 0, 0.65]),
      part(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 5), 1, [0, 1.1, -0.4], [-0.4, 0, 0]),
      part(new THREE.SphereGeometry(0.07, 8, 6), 2, [0, 1.48, -0.58]),
      part(new THREE.ConeGeometry(0.16, 0.7, 8), 1, [0, 0.3, -1.35], [-Math.PI / 2, 0, 0]),
    ]);
    const markerGeo = buildUnitGeo([
      part(rbox(0.13, 1.5, 0.13), 1, [-0.45, 0.05, 0.32], [0.35, 0, -0.4]),
      part(rbox(0.13, 1.5, 0.13), 1, [0.45, 0.05, 0.32], [0.35, 0, 0.4]),
      part(rbox(0.13, 1.5, 0.13), 1, [0, 0.05, -0.45], [-0.4, 0, 0]),
      part(rbox(0.58, 0.48, 0.58), 0, [0, 0.95, 0]),
      part(new THREE.SphereGeometry(0.14, 10, 8), 2, [0, 1.0, 0.33]),
      part(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 5), 1, [0.18, 1.65, -0.1], [0.15, 0, -0.12]),
      part(new THREE.SphereGeometry(0.06, 8, 6), 2, [0.25, 2.2, -0.18]),
      part(new THREE.ConeGeometry(0.3, 0.3, 10), 0, [0, 1.32, 0], [0.4, 0, 0]),
    ]);
    const aegisGeo = buildUnitGeo([
      part(rbox(1.55, 1.15, 0.85), 0, [0, 0.4, 0]),
      part(rbox(1.75, 1.55, 0.2), 0, [0, 0.35, 0.58], [-0.1, 0, 0]),
      part(rbox(0.52, 0.52, 0.1), 2, [0, 0.42, 0.72], [0, 0, Math.PI / 4]),
      part(rbox(0.55, 0.5, 0.7), 1, [-0.95, 0.82, 0]),
      part(rbox(0.55, 0.5, 0.7), 1, [0.95, 0.82, 0]),
      part(rbox(0.5, 0.42, 0.5), 1, [0, 1.12, 0.08]),
      part(rbox(0.42, 0.1, 0.08), 2, [0, 1.14, 0.35]),
      part(rbox(0.38, 0.55, 0.45), 1, [-0.42, -0.42, 0]),
      part(rbox(0.38, 0.55, 0.45), 1, [0.42, -0.42, 0]),
      part(rbox(0.44, 0.14, 0.6), 1, [-0.42, -0.68, 0.08]),
      part(rbox(0.44, 0.14, 0.6), 1, [0.42, -0.68, 0.08]),
      part(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 5), 1, [0.3, 1.55, -0.2], [0.2, 0, -0.15]),
      part(new THREE.SphereGeometry(0.06, 8, 6), 2, [0.37, 1.98, -0.29]),
    ]);
    
const geos: Record<UnitKind, THREE.BufferGeometry> = {
      rifleman: buildUnitGeo(soldierParts()),
      apc: apcGeo,
      harvester: harvesterGeo,
      drone: droneGeo2,
      arty: artyGeo,
      minelayer: minelayerGeo,
      stalker: buildUnitGeo(soldierParts({ hood: true })),
      saboteur: buildUnitGeo(soldierParts({ bulk: 1.22, tanks: true, heavy: true })),
      hacker: buildUnitGeo(soldierParts({ terminal: true })),
      marker: markerGeo,
      bug: bugGeo2,
      mortar: mortarGeo,
      aegis: aegisGeo,
      gunship: gunshipGeo2,
      aa: aaGeo2,
    };
    this.unitMeshes = {
      rifleman: new THREE.InstancedMesh(geos.rifleman, [unitMat, darkMat, accentMat], MAX_UNITS),
      apc: new THREE.InstancedMesh(geos.apc, [unitMat, darkMat, accentMat], MAX_UNITS),
      harvester: new THREE.InstancedMesh(geos.harvester, [unitMat, darkMat, accentMat], MAX_UNITS),
      drone: new THREE.InstancedMesh(geos.drone, [unitMat, darkMat, accentMat], MAX_UNITS),
      arty: new THREE.InstancedMesh(geos.arty, [unitMat, darkMat, accentMat], MAX_UNITS),
      minelayer: new THREE.InstancedMesh(geos.minelayer, [unitMat, darkMat, accentMat], MAX_UNITS),
      stalker: new THREE.InstancedMesh(geos.stalker, [unitMat, darkMat, accentMat], MAX_UNITS),
      saboteur: new THREE.InstancedMesh(geos.saboteur, [unitMat, darkMat, accentMat], MAX_UNITS),
      hacker: new THREE.InstancedMesh(geos.hacker, [unitMat, darkMat, accentMat], MAX_UNITS),
      marker: new THREE.InstancedMesh(geos.marker, [unitMat, darkMat, accentMat], MAX_UNITS),
      bug: new THREE.InstancedMesh(geos.bug, [unitMat, darkMat, accentMat], MAX_UNITS),
      mortar: new THREE.InstancedMesh(geos.mortar, [unitMat, darkMat, accentMat], MAX_UNITS),
      aegis: new THREE.InstancedMesh(geos.aegis, [unitMat, darkMat, accentMat], MAX_UNITS),
      gunship: new THREE.InstancedMesh(geos.gunship, [unitMat, darkMat, accentMat], MAX_UNITS),
      aa: new THREE.InstancedMesh(geos.aa, [unitMat, darkMat, accentMat], MAX_UNITS),
    };
    for (const k of Object.keys(this.unitMeshes) as UnitKind[]) {
      const m = this.unitMeshes[k];
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      this.scene.add(m);
    }

    // Кольца выделения
    this.ringMesh = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.8, 1.0, 24),
      new THREE.MeshBasicMaterial({ color: 0x35d0c0, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
      MAX_UNITS,
    );
    this.ringMesh.rotation.x = -Math.PI / 2;
    this.ringMesh.frustumCulled = false;
    this.scene.add(this.ringMesh);

    // Пятна-тени под юнитами: дёшево и заземляет картинку
    this.shadowMesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 18),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }),
      MAX_UNITS,
    );
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.renderOrder = 1;
    this.shadowMesh.frustumCulled = false;
    this.scene.add(this.shadowMesh);

    // Сторожевые башни: каменный корпус + крыша-плита цвета владельца
    const towerBodyGeo = mergeGeometries([
      new THREE.CylinderGeometry(1.7, 2.1, 4.4, 8).translate(0, 2.2, 0),
      new THREE.CylinderGeometry(2.3, 2.3, 0.5, 8).translate(0, 4.6, 0),
    ])!;
    this.towerMesh = new THREE.InstancedMesh(
      towerBodyGeo,
      new THREE.MeshStandardMaterial({ color: 0x8d8478, roughness: 0.9 }),
      16,
    );
    this.towerMesh.frustumCulled = false;
    this.scene.add(this.towerMesh);
    this.towerCapMesh = new THREE.InstancedMesh(
      rbox(3.6, 0.55, 3.6),
      new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.1 }),
      16,
    );
    this.towerCapMesh.frustumCulled = false;
    this.scene.add(this.towerCapMesh);

    // Полоски здоровья
    this.barMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.7, 0.22),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }),
      MAX_UNITS,
    );
    this.barMesh.frustumCulled = false;
    this.scene.add(this.barMesh);

    // Снаряды
    this.projMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.16, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_PROJECTILES,
    );
    this.projMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.projMesh.frustumCulled = false;
    this.scene.add(this.projMesh);

    // Узлы Светоча: гроздь кристаллов
    const crystalMain = new THREE.OctahedronGeometry(1.1, 0);
    crystalMain.scale(1, 1.7, 1);
    crystalMain.translate(0, 0.6, 0);
    const crystalL = new THREE.OctahedronGeometry(0.55, 0);
    crystalL.scale(1, 1.6, 1);
    crystalL.rotateZ(0.5);
    crystalL.translate(-0.85, 0.1, 0.25);
    const crystalR = new THREE.OctahedronGeometry(0.45, 0);
    crystalR.scale(1, 1.5, 1);
    crystalR.rotateZ(-0.55);
    crystalR.translate(0.8, 0.05, -0.3);
    const nodeGeo = mergeGeometries([crystalMain, crystalL, crystalR])!;
    this.nodeMesh = new THREE.InstancedMesh(
      nodeGeo,
      new THREE.MeshStandardMaterial({ color: 0xffd979, emissive: 0xff9d2a, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.1 }),
      ECON.nodeCount,
    );
    this.nodeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.nodeMesh.frustumCulled = false;
    this.scene.add(this.nodeMesh);

    // Скалы
    this.rockMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x6d6257, roughness: 0.95, metalness: 0.05 }),
      200,
    );
    this.rockMesh.frustumCulled = false;
    this.rockMesh.castShadow = true;
    this.scene.add(this.rockMesh);

    // Декор пустыни: сухие кусты, камешки, обломки техники (раскладка — в buildStatic)
    this.tuftMesh = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.55, 0.85, 5),
      new THREE.MeshStandardMaterial({ color: 0x66663a, roughness: 1 }),
      240,
    );
    this.tuftMesh.frustumCulled = false;
    this.scene.add(this.tuftMesh);
    this.pebbleMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.35, 0),
      new THREE.MeshStandardMaterial({ color: 0x7d7264, roughness: 1 }),
      200,
    );
    this.pebbleMesh.frustumCulled = false;
    this.scene.add(this.pebbleMesh);
    this.wreckMesh = new THREE.InstancedMesh(
      rbox(3.2, 1.0, 1.7),
      new THREE.MeshStandardMaterial({ color: 0x4a4238, roughness: 0.9, metalness: 0.3 }),
      8,
    );
    this.wreckMesh.castShadow = true;
    this.wreckMesh.frustumCulled = false;
    this.scene.add(this.wreckMesh);

    // Вращающиеся башни БТР и «Скорпиона» — отдельные инстансы за прицелом юнита
    const apcTurretGeo = buildUnitGeo([
      part(rbox(1.15, 0.5, 1.5), 0, [0, 0, 0]),
      part(new THREE.CylinderGeometry(0.09, 0.11, 1.9, 10), 1, [0, 0.1, 1.3], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 10), 1, [0, 0.1, 2.15], [Math.PI / 2, 0, 0]),
      part(rbox(0.3, 0.18, 0.4), 2, [0.3, 0.32, 0.5]),
      part(rbox(0.8, 0.35, 0.5), 1, [0, 0.05, -0.85]),
    ]);
    const aaTurretGeo = buildUnitGeo([
      part(rbox(1.5, 0.55, 1.3), 0, [0, 0, 0]),
      part(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 10), 1, [-0.3, 0.15, 1.0], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 10), 1, [0.3, 0.15, 1.0], [Math.PI / 2, 0, 0]),
      part(new THREE.SphereGeometry(0.18, 10, 8), 2, [0, 0.45, 0.45]),
      part(rbox(0.9, 0.5, 0.1), 1, [0, 0.5, -0.5], [-0.5, 0, 0]),
      part(rbox(1.5, 0.1, 0.06), 2, [0, 0.28, 0.66]),
    ]);
    
this.apcTurretMesh = new THREE.InstancedMesh(apcTurretGeo, [unitMat, darkMat, accentMat], MAX_UNITS);
    this.aaTurretMesh = new THREE.InstancedMesh(aaTurretGeo, [unitMat, darkMat, accentMat], MAX_UNITS);
    for (const tm of [this.apcTurretMesh, this.aaTurretMesh]) {
      tm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      tm.frustumCulled = false;
      tm.castShadow = true;
      this.scene.add(tm);
      // Слоты по id юнита: до первого появления всё прячем нулевой матрицей
      const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < MAX_UNITS; i++) tm.setMatrixAt(i, zeroM);
      tm.instanceMatrix.needsUpdate = true;
    }

    // Спиннинг роторов: один инстанс на летающий юнит (крест лопастей)
    const rotorGeo = mergeGeometries([
      rbox(3.9, 0.06, 0.3).toNonIndexed(),
      rbox(0.3, 0.06, 3.9).toNonIndexed(),
    ])!;
    this.rotorMesh = new THREE.InstancedMesh(
      rotorGeo,
      new THREE.MeshStandardMaterial({ color: 0x2b2b28, roughness: 0.6, metalness: 0.3 }),
      MAX_UNITS,
    );
    this.rotorMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rotorMesh.frustumCulled = false;
    this.rotorMesh.count = 0;
    this.scene.add(this.rotorMesh);

    // Ноги пехоты (origin в бедре) и колёса техники — отдельные анимируемые инстансы
    const legGeo = buildUnitGeo([
      part(rbox(0.24, 0.62, 0.28), 0, [0, -0.31, 0]),
      part(rbox(0.27, 0.15, 0.1), 2, [0, -0.28, 0.16]),
      part(rbox(0.25, 0.16, 0.44), 1, [0, -0.6, 0.09]),
    ]);
    const wheelGeo = buildUnitGeo([
      part(new THREE.CylinderGeometry(1, 1, 1, 18), 1, [0, 0, 0], [0, 0, Math.PI / 2]),
      part(new THREE.TorusGeometry(0.8, 0.2, 8, 18), 1, [0, 0, 0], [0, Math.PI / 2, 0]),
      part(new THREE.CylinderGeometry(0.45, 0.45, 1.08, 12), 2, [0, 0, 0], [0, 0, Math.PI / 2]),
    ]);
    const mkAnimMesh = (geo: THREE.BufferGeometry, cap: number): THREE.InstancedMesh => {
      const mm = new THREE.InstancedMesh(geo, [unitMat, darkMat, accentMat], cap);
      mm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mm.frustumCulled = false;
      mm.castShadow = true;
      mm.count = 0;
      this.scene.add(mm);
      return mm;
    };
    this.legMeshL = mkAnimMesh(legGeo, MAX_UNITS);
    this.legMeshR = mkAnimMesh(legGeo, MAX_UNITS);
    this.wheelMesh = mkAnimMesh(wheelGeo, MAX_UNITS * 6);

    // Ящики и ржавые бочки — следы лагерей (раскладка в buildStatic)
    this.crateMesh = new THREE.InstancedMesh(
      rbox(0.95, 0.95, 0.95),
      new THREE.MeshStandardMaterial({ color: 0x8a6b45, roughness: 0.95 }),
      64,
    );
    this.crateMesh.castShadow = true;
    this.crateMesh.frustumCulled = false;
    this.scene.add(this.crateMesh);
    this.barrelMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.42, 0.42, 1.05, 9),
      new THREE.MeshStandardMaterial({ color: 0x7a4a30, roughness: 0.7, metalness: 0.4 }),
      96,
    );
    this.barrelMesh.castShadow = true;
    this.barrelMesh.frustumCulled = false;
    this.scene.add(this.barrelMesh);

    // Обломки после гибели техники — живут несколько секунд на поле боя
    this.debrisMesh = new THREE.InstancedMesh(
      rbox(0.5, 0.5, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x3d362e, roughness: 0.8, metalness: 0.35 }),
      240,
    );
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.count = 0;
    this.scene.add(this.debrisMesh);

    // Мины Коалиции: плоские диски на земле
    this.mineMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.22, 10),
      new THREE.MeshStandardMaterial({ color: 0x3a352c, roughness: 0.6, metalness: 0.4 }),
      256,
    );
    this.mineMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mineMesh.frustumCulled = false;
    this.scene.add(this.mineMesh);

    // Метки наводчика: красные кристаллы над подсвеченными целями
    this.markerMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
      160,
    );
    this.markerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.markerMesh.frustumCulled = false;
    this.scene.add(this.markerMesh);

    this.particles = new ParticleSystem(2500);
    this.smoke = new ParticleSystem(900, THREE.NormalBlending, 1.5, 0.32);
    this.scene.add(this.particles.object);

    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Статичные объекты (скалы) — после world.setup(). */
  /** Сброс динамических объектов перед загрузкой сохранения: меши строятся заново по актуальным id. */
  resetDynamic(): void {
    for (const g of this.buildingMeshes.values()) this.scene.remove(g);
    this.buildingMeshes.clear();
    this.unitRendered.clear();
    for (const s of this.strikes) {
      this.scene.remove(s.beam);
      this.scene.remove(s.ring);
    }
    this.strikes = [];
    this.mineShown = 0;
    this.markerShown = 0;
    this.shadowShown = 0;
    this.ringCount = 0;
    this.barCount = 0;
    this.projCount = 0;
  }

  buildStatic(world: World): void {
    const d = this.dummy;
    world.rocks.forEach((r, i) => {
      d.position.set(r.x, 0.4 * r.s, r.z);
      d.rotation.set(0, r.r, 0);
      d.scale.set(r.s, r.s * 0.7, r.s);
      d.updateMatrix();
      this.rockMesh.setMatrixAt(i, d.matrix);
    });
    this.rockMesh.count = world.rocks.length;
    this.rockMesh.instanceMatrix.needsUpdate = true;
    world.towers.forEach((t, i) => {
      d.position.set(t.x, 0, t.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.towerMesh.setMatrixAt(i, d.matrix);
      d.position.set(t.x, 5.05, t.z);
      d.updateMatrix();
      this.towerCapMesh.setMatrixAt(i, d.matrix);
    });
    this.towerMesh.count = world.towers.length;
    this.towerCapMesh.count = world.towers.length;
    this.towerMesh.instanceMatrix.needsUpdate = true;
    this.towerCapMesh.instanceMatrix.needsUpdate = true;

    // Оазисы: вода, влажный песок, пальмы — редкие цветовые акценты карты
    const oasisSpots: [number, number][] = [[34, 46], [-46, -32]];
    if (this.oasisGroup) this.scene.remove(this.oasisGroup);
    const og = new THREE.Group();
    const waterMat = new THREE.MeshPhongMaterial({ color: 0x2e8f86, shininess: 140, specular: 0xbfeee6 });
    const wetMat = new THREE.MeshStandardMaterial({ color: 0x9a7c50, roughness: 1 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5c3e, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x5f8038, roughness: 0.9 });
    for (const [ox, oz] of oasisSpots) {
      const wet = new THREE.Mesh(new THREE.CircleGeometry(9, 24), wetMat);
      wet.rotation.x = -Math.PI / 2;
      wet.position.set(ox, 0.02, oz);
      wet.receiveShadow = true;
      og.add(wet);
      const water = new THREE.Mesh(new THREE.CircleGeometry(7.2, 24), waterMat);
      water.rotation.x = -Math.PI / 2;
      water.position.set(ox, 0.05, oz);
      og.add(water);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + ox * 0.1;
        const palm = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 4.2, 6), trunkMat);
        trunk.position.y = 2.1;
        trunk.rotation.z = 0.18 * Math.cos(a);
        trunk.rotation.x = -0.18 * Math.sin(a);
        trunk.castShadow = true;
        palm.add(trunk);
        for (let f = 0; f < 6; f++) {
          const fr = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3.0, 4), leafMat);
          const fa = (f / 6) * Math.PI * 2;
          fr.position.set(Math.cos(fa) * 1.2, 4.4, Math.sin(fa) * 1.2);
          fr.rotation.set(Math.sin(fa) * 1.15, 0, -Math.cos(fa) * 1.15);
          fr.castShadow = true;
          palm.add(fr);
        }
        palm.position.set(ox + Math.cos(a) * 7.8, 0, oz + Math.sin(a) * 7.8);
        og.add(palm);
      }
    }
    this.scene.add(og);
    this.oasisGroup = og;

    // Декор: кусты, камешки и обломки — подальше от баз, узлов, башен и оазисов
    const avoid = (x: number, z: number): boolean =>
      world.nodes.some((n) => Math.hypot(n.x - x, n.z - z) < 13) ||
      world.towers.some((t) => Math.hypot(t.x - x, t.z - z) < 9) ||
      world.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 20) ||
      oasisSpots.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < 11);
    const scatter = (count: number): { x: number; z: number }[] => {
      const out: { x: number; z: number }[] = [];
      let guard = 0;
      while (out.length < count && guard++ < count * 30) {
        const x = rand(-122, 122);
        const z = rand(-122, 122);
        if (!avoid(x, z)) out.push({ x, z });
      }
      return out;
    };
    const tufts = scatter(140);
    tufts.forEach((p, i) => {
      const s = rand(0.5, 1.15);
      d.position.set(p.x, 0.35 * s, p.z);
      d.rotation.set(rand(-0.15, 0.15), rand(0, 6.28), rand(-0.15, 0.15));
      d.scale.set(s, s, s);
      d.updateMatrix();
      this.tuftMesh.setMatrixAt(i, d.matrix);
    });
    this.tuftMesh.count = tufts.length;
    this.tuftMesh.instanceMatrix.needsUpdate = true;
    const pebbles = scatter(180);
    pebbles.forEach((p, i) => {
      const s = rand(0.6, 1.8);
      d.position.set(p.x, 0.15 * s, p.z);
      d.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
      d.scale.set(s, s * 0.7, s);
      d.updateMatrix();
      this.pebbleMesh.setMatrixAt(i, d.matrix);
    });
    this.pebbleMesh.count = pebbles.length;
    this.pebbleMesh.instanceMatrix.needsUpdate = true;
    const wrecks = scatter(8);
    wrecks.forEach((p, i) => {
      const s = rand(0.8, 1.4);
      d.position.set(p.x, 0.3, p.z);
      d.rotation.set(0, rand(0, 6.28), rand(-0.3, 0.3));
      d.scale.set(s, s, s);
      d.updateMatrix();
      this.wreckMesh.setMatrixAt(i, d.matrix);
    });
    this.wreckMesh.count = wrecks.length;
    this.wreckMesh.instanceMatrix.needsUpdate = true;

    // Ящики и ржавые бочки — следы лагерей у маршрутов
    const crates = scatter(22);
    crates.forEach((p, i) => {
      const s = rand(0.8, 1.3);
      d.position.set(p.x, 0.48 * s, p.z);
      d.rotation.set(0, rand(0, 3.14), 0);
      d.scale.set(s, s, s);
      d.updateMatrix();
      this.crateMesh.setMatrixAt(i, d.matrix);
    });
    this.crateMesh.count = crates.length;
    this.crateMesh.instanceMatrix.needsUpdate = true;
    let bi = 0;
    for (const c of scatter(12)) {
      const nB = 2 + Math.floor(rand(0, 3));
      for (let j = 0; j < nB && bi < 96; j++) {
        d.position.set(c.x + rand(-1.4, 1.4), 0.53, c.z + rand(-1.4, 1.4));
        d.rotation.set(rand(-0.12, 0.12), rand(0, 3), rand(-0.12, 0.12));
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.barrelMesh.setMatrixAt(bi++, d.matrix);
      }
    }
    this.barrelMesh.count = bi;
    this.barrelMesh.instanceMatrix.needsUpdate = true;
  }

  // ── Эффекты ─────────────────────────────────────────────────────────
  spawnDebris(x: number, z: number, big: boolean): void {
    const n = big ? 11 : 5;
    for (let i = 0; i < n; i++) {
      this.debrisList.push({
        x: x + rand(-0.8, 0.8), z: z + rand(-0.8, 0.8),
        rot: rand(0, 6.28), life: 0, max: rand(5, 9),
        s: rand(0.5, 1.4) * (big ? 1.5 : 1), big,
      });
    }
    if (this.debrisList.length > 240) this.debrisList.splice(0, this.debrisList.length - 240);
  }

  private updateDebris(dt: number): void {
    const d = this.dummy;
    this.debrisList = this.debrisList.filter((p) => p.life < p.max);
    let i = 0;
    for (const p of this.debrisList) {
      p.life += dt;
      const t = Math.min(1, p.life * 2.2);
      const fade = p.life > p.max - 1.2 ? Math.max(0.05, (p.max - p.life) / 1.2) : 1;
      const sc = p.s * fade;
      d.position.set(p.x, 0.3 + Math.sin(t * Math.PI) * (p.big ? 1.3 : 0.7), p.z);
      d.rotation.set(p.rot, p.rot * 1.7, p.rot * 0.6);
      d.scale.set(sc, sc, sc);
      d.updateMatrix();
      this.debrisMesh.setMatrixAt(i++, d.matrix);
    }
    this.debrisMesh.count = i;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  muzzle(x: number, y: number, z: number): void {
    for (let i = 0; i < 5; i++) {
      this.particles.spawn(x, y, z, rand(-1, 1), rand(0.5, 1.5), rand(-1, 1), 0.18, 1, 0.85, 0.4);
    }
    this.smoke.spawn(x, y + 0.2, z, rand(-0.3, 0.3), rand(0.5, 0.9), rand(-0.3, 0.3), 0.9, 0.55, 0.5, 0.42);
  }

  hit(x: number, y: number, z: number): void {
    for (let i = 0; i < 7; i++) {
      this.particles.spawn(x, y, z, rand(-4, 4), rand(1, 5), rand(-4, 4), 0.35, 1, 0.6, 0.25);
    }
  }

  explosion(x: number, y: number, z: number, big: boolean): void {
    const n = big ? 30 : 14;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(2, big ? 10 : 6);
      this.particles.spawn(
        x, y, z,
        Math.cos(a) * sp, rand(2, big ? 9 : 5), Math.sin(a) * sp,
        rand(0.4, 0.9), 1, rand(0.35, 0.7), 0.15,
      );
    }
    this.spawnDebris(x, z, big);
    for (let i = 0; i < (big ? 5 : 2); i++) {
      this.smoke.spawn(x + rand(-1, 1), y + rand(0.5, 1.5), z + rand(-1, 1), rand(-0.4, 0.4), rand(1, 2), rand(-0.4, 0.4), rand(1.6, 2.6), 0.32, 0.28, 0.24);
    }
  }

  gatherSpark(x: number, y: number, z: number): void {
    this.particles.spawn(x, y, z, rand(-1, 1), rand(1, 2.5), rand(-1, 1), 0.4, 1, 0.9, 0.4);
  }

  // ── Синхронизация с миром ───────────────────────────────────────────
  setSunFocus(x: number, z: number): void {
    const sx = Math.round(x / 2) * 2;
    const sz = Math.round(z / 2) * 2;
    this.sun.position.set(sx + this.sunDir.x * 170, this.sunDir.y * 170, sz + this.sunDir.z * 170);
    this.sun.target.position.set(sx, 0, sz);
    this.sun.target.updateMatrixWorld();
  }

  sync(world: World, dt: number): void {
    const d = this.dummy;

    // Юниты
    const towerById = new Map(world.towers.map((t) => [t.id, t]));
    const towerSlot = new Map<number, number>();
    const aliveNow = new Set<number>();
    let rotorCount = 0;
    let legCountL = 0;
    let legCountR = 0;
    let wheelCount = 0;
    for (const u of world.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && world.fogAt(u.x, u.z) < 2) continue; // враг в тумане не виден
      aliveNow.add(u.id);
      let rec = this.unitRendered.get(u.id);
      if (!rec) {
        const slot = u.id % MAX_UNITS;
        const mesh = this.unitMeshes[u.kind];
        rec = { mesh, slot };
        this.unitRendered.set(u.id, rec);
      }
      const isFoot = u.kind === 'rifleman' || u.kind === 'stalker' || u.kind === 'saboteur' || u.kind === 'hacker';
      const moving = u.state === 'move' || u.state === 'attackmove';
      let bob = 0;
      let sway = 0;
      let legSin = 0;
      let wheelRoll = 0;
      if (u.state === 'garrisoned') {
        // Жилец стоит на платформе башни, а не в её центре
        const tw = towerById.get(u.garrisonId);
        const idx = tw ? towerSlot.get(tw.id) ?? 0 : 0;
        if (tw) towerSlot.set(tw.id, idx + 1);
        const a = (idx / 4) * Math.PI * 2 + 0.6;
        d.position.set(
          tw ? tw.x + Math.cos(a) * 1.15 : u.x,
          4.95 + UNIT_Y[u.kind],
          tw ? tw.z + Math.sin(a) * 1.15 : u.z,
        );
      } else {
        if (isFoot || u.kind === 'bug') {
          // Фаза ходьбы: скорость шага от скорости юнита, амплитуда плавно гаснет на месте
          let ph = this.gait.get(u.id) ?? u.id * 1.37;
          let amp = this.gaitAmp.get(u.id) ?? 0;
          amp += ((moving ? 1 : 0) - amp) * Math.min(1, dt * 7);
          if (moving) ph += dt * UNIT_DEFS[u.kind].speed * (isFoot ? 2.6 : 1.7);
          this.gait.set(u.id, ph);
          this.gaitAmp.set(u.id, amp);
          const sw = Math.sin(ph) * amp;
          if (isFoot) {
            bob = Math.abs(sw) * 0.07;
            legSin = sw;
          }
          sway = sw * (isFoot ? 0.045 : 0.08);
        } else {
          const lay = WHEEL_LAYOUTS[u.kind];
          if (lay) {
            let roll = this.roll.get(u.id) ?? 0;
            if (moving) roll += dt * UNIT_DEFS[u.kind].speed / lay.r;
            this.roll.set(u.id, roll);
            wheelRoll = roll;
            bob = moving ? Math.abs(Math.sin(roll * 2)) * 0.025 : 0;
          }
        }
        d.position.set(u.x, UNIT_Y[u.kind] + bob, u.z);
      }
      d.rotation.set(0, u.angle, sway);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      rec.mesh.setMatrixAt(rec.slot, d.matrix);
      const teamCol = new THREE.Color(TEAM_COLORS[u.team]);
      if (u.kind === 'harvester') teamCol.lerp(new THREE.Color(0xffd979), 0.45);
      if (u.kind === 'drone') teamCol.lerp(new THREE.Color(0xffffff), 0.35);
      if (u.stealth && !u.detected) teamCol.lerp(new THREE.Color(0x0d2016), 0.6);
      if (u.rank === 2) teamCol.lerp(new THREE.Color(0xffd979), 0.45);
      else if (u.rank === 1) teamCol.lerp(new THREE.Color(0xffd979), 0.22);
      rec.mesh.setColorAt(rec.slot, teamCol);
      if (
        (u.kind === 'apc' || u.kind === 'harvester' || u.kind === 'arty' || u.kind === 'minelayer' || u.kind === 'aa' || u.kind === 'mortar') &&
        (u.state === 'move' || u.state === 'attackmove' || u.state === 'attack') &&
        Math.random() < 0.12
      ) {
        this.smoke.spawn(u.x - Math.sin(u.angle) * 1.7, 0.5, u.z - Math.cos(u.angle) * 1.7, rand(-0.4, 0.4), rand(0.4, 0.9), rand(-0.4, 0.4), rand(0.7, 1.3), 0.78, 0.66, 0.47);
      }
      if (u.kind === 'apc' || u.kind === 'aa') {
        // Башня смотрит в aimAngle (куда целится юнит), корпус — по курсу
        const aim = u.aimAngle ?? u.angle;
        const back = u.kind === 'apc' ? 0.25 : 0.3;
        const ty = UNIT_Y[u.kind] + (u.kind === 'apc' ? 0.66 : 0.7);
        d.position.set(u.x - Math.sin(aim) * back, ty, u.z - Math.cos(aim) * back);
        d.rotation.set(0, aim, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        const tMesh = u.kind === 'apc' ? this.apcTurretMesh : this.aaTurretMesh;
        tMesh.setMatrixAt(rec.slot, d.matrix);
        tMesh.instanceMatrix.needsUpdate = true;
      }
      if (u.kind === 'gunship' || u.kind === 'drone') {
        const isG = u.kind === 'gunship';
        const rs = isG ? 1 : 0.24;
        d.position.set(u.x, UNIT_Y[u.kind] + (isG ? 1.12 : 0.4), u.z);
        d.rotation.set(0, world.time * (isG ? 32 : 55) + u.id, 0);
        d.scale.set(rs, rs, rs);
        d.updateMatrix();
        this.rotorMesh.setMatrixAt(rotorCount++, d.matrix);
      }
      if (isFoot) {
        // Ноги качаются от бедра в противофазе; у жильцов башен — статично (legSin = 0)
        const bulk = u.kind === 'saboteur' ? 1.22 : 1;
        const swL = legSin * 0.62;
        this.tmpColor.set(TEAM_COLORS[u.team]);
        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? -1 : 1;
          this.tmpM.makeRotationY(u.angle);
          this.tmpM.setPosition(d.position.x, d.position.y, d.position.z);
          this.tmpM2.makeTranslation(sgn * 0.16 * bulk, -0.34, 0);
          this.tmpM.multiply(this.tmpM2);
          this.tmpM2.makeRotationX(sgn < 0 ? swL : -swL);
          this.tmpM.multiply(this.tmpM2);
          this.tmpM2.makeScale(bulk, 1, 1);
          this.tmpM.multiply(this.tmpM2);
          if (side === 0) {
            this.legMeshL.setMatrixAt(legCountL, this.tmpM);
            this.legMeshL.setColorAt(legCountL++, this.tmpColor);
          } else {
            this.legMeshR.setMatrixAt(legCountR, this.tmpM);
            this.legMeshR.setColorAt(legCountR++, this.tmpColor);
          }
        }
      }
      const lay = WHEEL_LAYOUTS[u.kind];
      if (lay && u.state !== 'garrisoned') {
        this.tmpColor.set(TEAM_COLORS[u.team]);
        for (const zz of lay.zs) {
          for (const sx of [-1, 1]) {
            this.tmpM.makeRotationY(u.angle);
            this.tmpM.setPosition(u.x, UNIT_Y[u.kind] + bob, u.z);
            this.tmpM2.makeTranslation(sx * lay.x, lay.y, zz);
            this.tmpM.multiply(this.tmpM2);
            this.tmpM2.makeRotationX(wheelRoll);
            this.tmpM.multiply(this.tmpM2);
            this.tmpM2.makeScale(0.3, lay.r, lay.r);
            this.tmpM.multiply(this.tmpM2);
            this.wheelMesh.setMatrixAt(wheelCount, this.tmpM);
            this.wheelMesh.setColorAt(wheelCount++, this.tmpColor);
          }
        }
      }
      rec.mesh.instanceMatrix.needsUpdate = true;
      if (rec.mesh.instanceColor) rec.mesh.instanceColor.needsUpdate = true;
    }
    for (const [id, rec] of this.unitRendered) {
      if (!aliveNow.has(id)) {
        rec.mesh.setMatrixAt(rec.slot, ZERO);
        rec.mesh.instanceMatrix.needsUpdate = true;
        if (rec.mesh === this.unitMeshes.apc) {
          this.apcTurretMesh.setMatrixAt(rec.slot, ZERO);
          this.apcTurretMesh.instanceMatrix.needsUpdate = true;
        }
        if (rec.mesh === this.unitMeshes.aa) {
          this.aaTurretMesh.setMatrixAt(rec.slot, ZERO);
          this.aaTurretMesh.instanceMatrix.needsUpdate = true;
        }
        this.gait.delete(id);
        this.gaitAmp.delete(id);
        this.roll.delete(id);
        this.unitRendered.delete(id);
      }
    }

    for (let i = rotorCount; i < this.rotorShown; i++) this.rotorMesh.setMatrixAt(i, ZERO);
    this.rotorShown = rotorCount;
    this.rotorMesh.count = rotorCount;
    this.rotorMesh.instanceMatrix.needsUpdate = true;
    this.legMeshL.count = legCountL;
    this.legMeshR.count = legCountR;
    this.legMeshL.instanceMatrix.needsUpdate = true;
    this.legMeshR.instanceMatrix.needsUpdate = true;
    if (this.legMeshL.instanceColor) this.legMeshL.instanceColor.needsUpdate = true;
    if (this.legMeshR.instanceColor) this.legMeshR.instanceColor.needsUpdate = true;
    this.wheelMesh.count = wheelCount;
    this.wheelMesh.instanceMatrix.needsUpdate = true;
    if (this.wheelMesh.instanceColor) this.wheelMesh.instanceColor.needsUpdate = true;

    // Крыши башен — по владельцу (серая — нейтральная)
    world.towers.forEach((t, i) => {
      this.tmpColor.set(t.owner === 0 ? 0x35d0c0 : t.owner === 1 ? 0xff5a4a : 0x8a8a8a);
      this.towerCapMesh.setColorAt(i, this.tmpColor);
    });
    if (this.towerCapMesh.instanceColor) this.towerCapMesh.instanceColor.needsUpdate = true;

    // Кольца выделения
    let ri = 0;
    for (const u of world.units) {
      if (!u.alive || !u.selected) continue;
      d.position.set(u.x, 0.06, u.z);
      d.rotation.set(0, 0, 0);
      const s = u.radius + 0.9;
      d.scale.set(s, s, s);
      d.updateMatrix();
      this.ringMesh.setMatrixAt(ri++, d.matrix);
    }
    for (let i = ri; i < this.ringCount; i++) this.ringMesh.setMatrixAt(i, ZERO);
    this.ringCount = ri;
    this.ringMesh.instanceMatrix.needsUpdate = true;

    // Тени-пятна под юнитами (враги в тумане скрыты вместе с юнитами)
    let si = 0;
    for (const u of world.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && world.fogAt(u.x, u.z) < 2) continue;
      const fly = u.kind === 'drone' || u.kind === 'bug' || u.kind === 'gunship';
      const ss = (u.radius * 1.5 + 0.35) * (fly ? 0.8 : 1);
      d.position.set(u.x, 0.04, u.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(ss, ss, ss);
      d.updateMatrix();
      this.shadowMesh.setMatrixAt(si++, d.matrix);
    }
    for (let i = si; i < this.shadowShown; i++) this.shadowMesh.setMatrixAt(i, ZERO);
    this.shadowShown = si;
    this.shadowMesh.instanceMatrix.needsUpdate = true;

    // Полоски здоровья
    let bi = 0;
    for (const u of world.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && world.fogAt(u.x, u.z) < 2) continue;
      if (u.hp >= u.maxHp && !u.selected) continue;
      const frac = Math.max(0, u.hp / u.maxHp);
      d.position.set(u.x, UNIT_Y[u.kind] + 1.5, u.z);
      d.quaternion.copy(this.camera.quaternion);
      d.scale.set(frac, 1, 1);
      d.updateMatrix();
      this.barMesh.setMatrixAt(bi, d.matrix);
      this.tmpColor.setHSL(frac * 0.33, 0.85, 0.5);
      this.barMesh.setColorAt(bi, this.tmpColor);
      bi++;
    }
    for (let i = bi; i < this.barCount; i++) this.barMesh.setMatrixAt(i, ZERO);
    this.barCount = bi;
    this.barMesh.instanceMatrix.needsUpdate = true;
    if (this.barMesh.instanceColor) this.barMesh.instanceColor.needsUpdate = true;

    // Снаряды
    let pi = 0;
    for (const p of world.projectiles) {
      if (!p.alive) continue;
      if (p.team !== 0 && world.fogAt(p.x, p.z) < 2) continue;
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.projMesh.setMatrixAt(pi, d.matrix);
      this.tmpColor.set(TEAM_COLORS[p.team]).lerp(new THREE.Color(0xffffff), 0.5);
      this.projMesh.setColorAt(pi, this.tmpColor);
      pi++;
    }
    for (let i = pi; i < this.projCount; i++) this.projMesh.setMatrixAt(i, ZERO);
    this.projCount = pi;
    this.projMesh.instanceMatrix.needsUpdate = true;
    if (this.projMesh.instanceColor) this.projMesh.instanceColor.needsUpdate = true;

    // Узлы
    for (let i = 0; i < world.nodes.length; i++) {
      const n = world.nodes[i];
      if (world.fogAt(n.x, n.z) < 1) continue;
      const frac = Math.max(0.06, n.amount / n.maxAmount);
      d.position.set(n.x, 1.1 * frac + 0.2, n.z);
      d.rotation.set(0, world.time * 0.6 + i, 0);
      const pulse = 1 + 0.1 * Math.sin(world.time * 2.2 + i * 1.7);
      d.scale.set(frac * pulse, frac * 1.3 * pulse, frac * pulse);
      d.updateMatrix();
      this.nodeMesh.setMatrixAt(i, d.matrix);
    }
    this.nodeMesh.count = world.nodes.length;
    this.nodeMesh.instanceMatrix.needsUpdate = true;

    // Мины
    let mi2 = 0;
    for (const m of world.mines) {
      if (m.team !== 0 && world.fogAt(m.x, m.z) < 1) continue;
      d.position.set(m.x, 0.12, m.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.mineMesh.setMatrixAt(mi2++, d.matrix);
    }
    for (let i = mi2; i < this.mineShown; i++) this.mineMesh.setMatrixAt(i, ZERO);
    this.mineShown = mi2;
    this.mineMesh.instanceMatrix.needsUpdate = true;

    // Метки наводчика
    let ki = 0;
    const pulse = 1 + 0.18 * Math.sin(world.time * 6);
    for (const u of world.units) {
      if (!u.alive || world.time >= u.markedUntil) continue;
      if (u.team !== 0 && world.fogAt(u.x, u.z) < 2) continue;
      d.position.set(u.x, UNIT_Y[u.kind] + 1.15, u.z);
      d.rotation.set(0, world.time * 3, 0);
      d.scale.setScalar(0.55 * pulse);
      d.updateMatrix();
      this.markerMesh.setMatrixAt(ki++, d.matrix);
      if (ki >= 160) break;
    }
    if (ki < 160) {
      for (const b of world.buildings) {
        if (!b.alive || world.time >= b.markedUntil) continue;
        if (b.team !== 0 && world.fogAt(b.x, b.z) < 1) continue;
        d.position.set(b.x, 5.4, b.z);
        d.rotation.set(0, world.time * 3, 0);
        d.scale.setScalar(1.15 * pulse);
        d.updateMatrix();
        this.markerMesh.setMatrixAt(ki++, d.matrix);
        if (ki >= 160) break;
      }
    }
    for (let i = ki; i < this.markerShown; i++) this.markerMesh.setMatrixAt(i, ZERO);
    this.markerShown = ki;
    this.markerMesh.instanceMatrix.needsUpdate = true;

    // Здания
    const seen = new Set<number>();
    for (const b of world.buildings) {
      if (!b.alive) continue;
      seen.add(b.id);
      let g = this.buildingMeshes.get(b.id);
      if (!g) {
        g = this.makeBuildingMesh(b.kind, b.team, world.factions[b.team]);
        g.position.set(b.x, 0, b.z);
        this.buildingMeshes.set(b.id, g);
        this.scene.add(g);
      }
      const def = BUILDING_DEFS[b.kind];
      if (b.team !== 0 && world.fogAt(b.x, b.z) < 1) {
        g.visible = false;
        continue;
      }
      if (b.underConstruction) {
        const prog = 1 - Math.max(0, b.buildTimer) / def.buildTime;
        g.scale.set(1, 0.2 + 0.8 * prog, 1);
        g.visible = true;
      } else {
        g.scale.set(1, 1, 1);
        g.visible = true;
        const head = g.userData.head as THREE.Group | undefined;
        if (head) head.rotation.y = b.angle;
        const beacon = g.userData.beacon as THREE.Mesh | undefined;
        if (beacon) {
          const bs = 0.75 + 0.45 * Math.sin(world.time * 3 + b.id);
          beacon.scale.set(bs, bs, bs);
        }
        const dish = g.userData.dish as THREE.Mesh | undefined;
        if (dish) dish.rotation.z = world.time * 0.4;
        if (world.time < b.onlineUntil && Math.random() < 0.3) {
          // отключённое взломом здание искрит и дымит
          this.particles.spawn(b.x + rand(-2, 2), 3.4, b.z + rand(-2, 2), rand(-0.3, 0.3), rand(0.8, 1.6), rand(-0.3, 0.3), 0.7, 1, 0.5, 0.15);
        }
        if (b.hp < b.maxHp * 0.4 && Math.random() < 0.1) {
          // повреждённое здание тлеет углями
          this.particles.spawn(b.x + rand(-2, 2), 2.8, b.z + rand(-2, 2), rand(-0.2, 0.2), rand(0.6, 1.2), rand(-0.2, 0.2), 0.8, 0.4, 0.18, 0.06);
          if (Math.random() < 0.15) this.smoke.spawn(b.x + rand(-2, 2), 3.4, b.z + rand(-2, 2), rand(-0.3, 0.3), rand(0.9, 1.5), rand(-0.3, 0.3), 2.6, 0.3, 0.26, 0.22);
        }
        if (b.kind === 'refinery' && !b.underConstruction && Math.random() < 0.1) {
          this.smoke.spawn(b.x + def.w * CELL * 0.25, 4.8, b.z - def.h * CELL * 0.3, rand(-0.2, 0.2), rand(0.9, 1.4), rand(-0.2, 0.2), 3.2, 0.42, 0.4, 0.38);
        }
      }
    }
    for (const [id, g] of this.buildingMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(g);
        this.buildingMeshes.delete(id);
      }
    }

    // Песчаная буря: пыль вокруг камеры и сгущение дымки горизонта
    const sceneFog = this.scene.fog as THREE.Fog;
    if (world.stormTimer > 0) {
      const cp = this.camera.position;
      for (let i = 0; i < 22; i++) {
        this.particles.spawn(
          cp.x + rand(-75, 75), rand(0.5, 11), cp.z + rand(-75, 75),
          rand(6, 12), rand(-0.5, 0.4), rand(-2, 2),
          rand(0.8, 1.8), 0.72, 0.6, 0.37,
        );
      }
      sceneFog.near = 28;
      sceneFog.far = 150;
    } else {
      sceneFog.near = 150;
      sceneFog.far = 420;
    }

    // Фоновая пыль пустыни вокруг камеры — карта дышит
    this.dustTimer -= dt;
    if (this.dustTimer <= 0) {
      this.dustTimer = 0.3 + Math.random() * 0.4;
      const cp2 = this.camera.position;
      this.particles.spawn(
        cp2.x + rand(-80, 80), rand(0.4, 3), cp2.z + rand(-80, 80),
        rand(1.5, 3.5), rand(0.1, 0.5), rand(-0.6, 0.6),
        rand(1.6, 3), 0.5, 0.44, 0.28,
      );
    }

    this.updateFogTexture(world);
    this.updateStrikes(dt);
    this.particles.update(dt);
    this.smoke.update(dt);
    this.updateDebris(dt);
  }

  private makeBuildingMesh(kind: BuildingKind, team: Team, faction: FactionId): THREE.Group {
    const def = BUILDING_DEFS[kind];
    const g = new THREE.Group();
    const w = def.w * CELL;
    const h = def.h * CELL;
    // Фракционные палитры: ГЕЛИОС — кость и бирюза, Коалиция — ржавчина и янтарь, Дети бури — бронза и фиолет
    const PAL: Record<FactionId, { wall: number; roof: number; trim: number; glow: number }> = {
      helios: { wall: 0xc9bda3, roof: 0x27635c, trim: 0xe6dcc4, glow: 0x8ff7ff },
      coalition: { wall: 0x9c5c2e, roof: 0x4c3018, trim: 0x33241a, glow: 0xffb84d },
      storm: { wall: 0x5d4836, roof: 0x3a2a44, trim: 0xdccdb2, glow: 0xc99aff },
    };
    const pal = PAL[faction];
    const wallC = new THREE.Color(pal.wall);
    const roofC = new THREE.Color(pal.roof);
    const mat = new THREE.MeshStandardMaterial({ map: this.texBuilding, color: wallC, roughness: 0.85, metalness: 0.05 });
    const roofMat = new THREE.MeshStandardMaterial({ map: this.texBuilding, color: roofC, roughness: 0.95, metalness: 0 });
    const trimMat = new THREE.MeshStandardMaterial({ map: this.texMetal, color: pal.trim, roughness: 0.5, metalness: 0.5 });
    const pipeMat = new THREE.MeshStandardMaterial({ map: this.texMetal, color: 0x8a8378, roughness: 0.45, metalness: 0.65 });
    const darkMatB = new THREE.MeshStandardMaterial({ map: this.texMetal, color: 0x5a554c, roughness: 0.6, metalness: 0.4 });
    const tankMat = new THREE.MeshStandardMaterial({ map: this.texMetal, color: wallC.clone().multiplyScalar(0.85), roughness: 0.5, metalness: 0.35 });
    const winMat = new THREE.MeshBasicMaterial({ color: pal.glow });
    const teamMat = new THREE.MeshStandardMaterial({ color: TEAM_COLORS[team], roughness: 0.6, metalness: 0.3 });

    const box = (bw: number, bh: number, bd: number, m: THREE.Material, x: number, y: number, z: number, rz = 0, rx = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(rbox(bw, bh, bd), m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      g.add(mesh);
      return mesh;
    };
    const cyl = (rt: number, rb: number, hh: number, seg: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, hh, seg), m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      g.add(mesh);
      return mesh;
    };
    const windows = (y: number, n: number, zoff: number, ww = 0.7): void => {
      for (let i = 0; i < n; i++) {
        const win = new THREE.Mesh(rbox(ww, 0.55, 0.12), winMat);
        win.position.set(n === 1 ? 0 : -w * 0.32 + (i * w * 0.64) / (n - 1), y, zoff);
        g.add(win);
      }
    };
    const door = (x: number, zoff: number): void => {
      const dr = new THREE.Mesh(rbox(1.1, 1.7, 0.12), darkMatB);
      dr.position.set(x, 0.85, zoff);
      g.add(dr);
      const canopy = new THREE.Mesh(rbox(1.5, 0.12, 0.6), trimMat);
      canopy.position.set(x, 1.85, zoff + 0.25);
      canopy.rotation.x = 0.35;
      g.add(canopy);
    };

    if (kind === 'hq') {
      // Ступенчатая башня: широкий низ, командный пояс, узкий верх, угловые башенки
      box(w * 0.96, 1.6, h * 0.96, mat, 0, 0.8, 0);
      box(w * 0.68, 1.7, h * 0.68, mat, 0, 2.4, 0);
      box(w * 0.44, 1.5, h * 0.44, roofMat, 0, 4.0, 0);
      box(w * 0.72, 0.35, h * 0.72, teamMat, 0, 1.78, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        cyl(0.55, 0.7, 2.6, 8, trimMat, sx * w * 0.42, 1.3, sz * h * 0.42);
        cyl(0.72, 0.72, 0.3, 8, roofMat, sx * w * 0.42, 2.7, sz * h * 0.42);
      }
      windows(2.5, 3, h * 0.345);
      door(0, h * 0.49);
      cyl(0.09, 0.14, 3.2, 6, pipeMat, -w * 0.18, 6.2, -h * 0.18);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: pal.glow }));
      beacon.position.set(-w * 0.18, 7.9, -h * 0.18);
      g.add(beacon);
      g.userData.beacon = beacon;
      if (faction === 'helios') {
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(1.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: 0x9fd8e8, roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.75 }),
        );
        dome.position.y = 4.75;
        g.add(dome);
      }
      if (faction === 'storm') {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.2, 6), trimMat);
        spike.position.set(w * 0.12, 5.8, -h * 0.12);
        g.add(spike);
      }
    } else if (kind === 'refinery') {
      // Цех сзади, три горизонтальные цистерны спереди, дымовая труба
      box(w * 0.9, 2.2, h * 0.45, mat, 0, 1.1, -h * 0.26);
      box(w * 0.94, 0.3, h * 0.5, roofMat, 0, 2.3, -h * 0.26);
      for (let i = 0; i < 3; i++) {
        const tx = -w * 0.3 + i * w * 0.3;
        cyl(0.85, 0.85, w * 0.24, 14, tankMat, tx, 1.15, h * 0.18, 0, Math.PI / 2);
        box(0.5, 0.7, 1.4, darkMatB, tx - w * 0.07, 0.35, h * 0.18);
        box(0.5, 0.7, 1.4, darkMatB, tx + w * 0.07, 0.35, h * 0.18);
      }
      cyl(0.38, 0.52, 3.6, 10, darkMatB, w * 0.25, 2.8, -h * 0.3);
      cyl(0.55, 0.55, 0.25, 10, pipeMat, w * 0.25, 4.55, -h * 0.3);
      windows(1.4, 3, -h * 0.03);
      door(-w * 0.3, -h * 0.03);
    } else if (kind === 'barracks') {
      // Длинный корпус с двускатной крышей и мешками у входа
      box(w * 0.94, 2.0, h * 0.8, mat, 0, 1.0, 0);
      box(w * 0.98, 0.18, h * 0.55, roofMat, 0, 2.45, -h * 0.2, 0, 0.62);
      box(w * 0.98, 0.18, h * 0.55, roofMat, 0, 2.45, h * 0.2, 0, -0.62);
      windows(1.25, 3, h * 0.41);
      door(0, h * 0.41);
      cyl(0.05, 0.08, 2.4, 6, pipeMat, w * 0.38, 3.4, -h * 0.1);
      for (let i = 0; i < 3; i++) {
        const bag = new THREE.Mesh(rbox(0.9, 0.4, 0.5), darkMatB);
        bag.position.set(-0.9 + i * 0.9, 0.2, h * 0.52);
        bag.rotation.y = (i - 1) * 0.25;
        g.add(bag);
      }
    } else if (kind === 'factory') {
      // Цех с пилообразной крышей, труба, вентиляторы и широкие ворота
      box(w * 0.94, 2.8, h * 0.94, mat, 0, 1.4, 0);
      for (let i = 0; i < 3; i++) {
        box(w * 0.3, 0.16, h * 0.96, roofMat, -w * 0.32 + i * w * 0.32, 3.3, 0, 0.5);
      }
      cyl(0.42, 0.55, 3.4, 10, darkMatB, -w * 0.3, 3.4, -h * 0.3);
      cyl(0.2, 0.2, 1.2, 8, pipeMat, w * 0.28, 3.6, -h * 0.25);
      cyl(0.2, 0.2, 1.2, 8, pipeMat, w * 0.28, 3.6, h * 0.2);
      const gate = new THREE.Mesh(rbox(w * 0.4, 2.0, 0.14), darkMatB);
      gate.position.set(0, 1.0, h * 0.48);
      g.add(gate);
      windows(2.2, 4, h * 0.48, 0.6);
    } else if (kind === 'power') {
      // Градирня с светящимся кольцом
      cyl(1.05, 1.65, 3.4, 16, mat, 0, 1.7, 0);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.14, 8, 20), trimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 3.42;
      g.add(rim);
      box(w * 0.7, 0.9, h * 0.7, darkMatB, 0, 0.45, 0);
      const glowRing = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.09, 6, 20), new THREE.MeshBasicMaterial({ color: pal.glow }));
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.y = 1.1;
      g.add(glowRing);
      cyl(0.07, 0.11, 1.3, 6, pipeMat, 0, 4.0, 0);
    } else if (kind === 'turret') {
      // Восьмигранный барабан и купол с башней-головой
      cyl(1.5, 1.8, 2.3, 8, mat, 0, 1.15, 0);
      cyl(1.85, 1.85, 0.35, 8, trimMat, 0, 2.45, 0);
      const head = new THREE.Group();
      head.position.y = 2.85;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 14, 10),
        new THREE.MeshStandardMaterial({ color: roofC.clone().multiplyScalar(1.25), roughness: 0.5, metalness: 0.4 }),
      );
      head.add(dome);
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.22, 3.4, 10),
        new THREE.MeshStandardMaterial({ color: 0x2b2f2d, roughness: 0.45, metalness: 0.7 }),
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.25, 1.6);
      head.add(barrel);
      g.add(head);
      g.userData.head = head;
    } else if (kind === 'uplink') {
      // Решётчатая мачта с чашей
      box(w * 0.8, 0.8, h * 0.8, mat, 0, 0.4, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.6, 6), trimMat);
        leg.position.set(sx * 0.85, 3.4, sz * 0.85);
        leg.rotation.set(sz * 0.16, 0, -sx * 0.16);
        g.add(leg);
      }
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25 - i * 0.22, 0.06, 6, 4), trimMat);
        ring.rotation.x = Math.PI / 2;
        ring.rotation.z = Math.PI / 4;
        ring.position.y = 1.8 + i * 1.6;
        g.add(ring);
      }
      cyl(0.14, 0.2, 1.4, 8, pipeMat, 0, 6.3, 0);
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(1.9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6),
        new THREE.MeshStandardMaterial({ color: wallC.clone().multiplyScalar(1.12), roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }),
      );
      dish.position.set(0, 7.3, 0);
      dish.rotation.x = Math.PI; // чаша смотрит в небо — орбита слушает
      g.add(dish);
      g.userData.dish = dish;
      const glow = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 8, 20), new THREE.MeshBasicMaterial({ color: 0xffd979 }));
      glow.position.set(0, 6.2, 0);
      glow.rotation.x = Math.PI / 2;
      g.add(glow);
    } else if (kind === 'totem') {
      // Столб из уменьшающихся ярусов и светящийся «глаз» наверху
      let ty = 1.1;
      let ts = 1.15;
      for (let i = 0; i < 4; i++) {
        const tier = new THREE.Mesh(
          rbox(w * 0.5 * ts, 1.1, h * 0.5 * ts),
          new THREE.MeshStandardMaterial({ map: this.texBuilding, color: 0x8a6b4a, roughness: 0.9 }),
        );
        tier.position.y = ty;
        g.add(tier);
        ty += 1.05;
        ts *= 0.78;
      }
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffb84d }));
      eye.position.y = ty + 0.5;
      g.add(eye);
      cyl(0.07, 0.1, 2.2, 6, pipeMat, w * 0.3, ty + 0.4, -h * 0.3);
    } else if (kind === 'cell') {
      // Теневой бункер: низкий корпус, люк, антенна, ящики
      box(w * 0.94, 1.5, h * 0.94, darkMatB, 0, 0.75, 0);
      box(w * 0.98, 0.3, h * 0.4, mat, 0, 1.55, -h * 0.28);
      const hatch = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), trimMat);
      hatch.scale.y = 0.55;
      hatch.position.set(0, 1.55, 0);
      g.add(hatch);
      door(w * 0.25, h * 0.48);
      windows(0.9, 2, h * 0.48, 0.5);
      for (let i = 0; i < 3; i++) {
        const crate = new THREE.Mesh(rbox(0.8, 0.8, 0.8), pipeMat);
        crate.position.set(-w * 0.48, 0.4, h * 0.3 - i * 0.85);
        crate.rotation.y = i * 0.4;
        g.add(crate);
      }
      cyl(0.04, 0.07, 2.6, 6, pipeMat, -w * 0.35, 2.4, -h * 0.35);
    } else if (kind === 'trench') {
      // Мешки с песком по периметру — низкий вал вместо корпуса
      const rimMat = new THREE.MeshStandardMaterial({ map: this.texBuilding, color: 0xa8905e, roughness: 1 });
      const mkWall = (x: number, z: number, ww: number, dd: number): void => {
        const wall = new THREE.Mesh(rbox(ww, 0.9, dd), rimMat);
        wall.position.set(x, 0.45, z);
        g.add(wall);
      };
      mkWall(0, -h / 2 + 0.45, w * 0.98, 0.9);
      mkWall(0, h / 2 - 0.45, w * 0.98, 0.9);
      mkWall(-w / 2 + 0.45, 0, 0.9, h * 0.98);
      mkWall(w / 2 - 0.45, 0, 0.9, h * 0.98);
      const pit = new THREE.Mesh(new THREE.CircleGeometry(w * 0.34, 18), new THREE.MeshBasicMaterial({ color: 0x2e2114 }));
      pit.rotation.x = -Math.PI / 2;
      pit.position.y = 0.06;
      g.add(pit);
      const flag = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), pipeMat);
      flag.position.set(0, 1.1, 0);
      g.add(flag);
    }
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    return g;
  }

  // ── Туман войны и «Солнечный удар» ───────────────────────────────────
  private updateFogTexture(world: World): void {
    if (world.fogVersion === this.lastFogVersion) return;
    this.lastFogVersion = world.fogVersion;
    const d = this.fogImg.data;
    for (let i = 0; i < world.fog.length; i++) {
      const o = i * 4;
      const st = world.fog[i];
      if (st === 2) {
        d[o] = 6; d[o + 1] = 8; d[o + 2] = 12; d[o + 3] = 0;
      } else if (st === 1) {
        d[o] = 6; d[o + 1] = 8; d[o + 2] = 14; d[o + 3] = 135;
      } else {
        d[o] = 3; d[o + 1] = 3; d[o + 2] = 5; d[o + 3] = 247;
      }
    }
    this.fogCtx.putImageData(this.fogImg, 0, 0);
    this.fogTex.needsUpdate = true;
  }

  strikeWarn(x: number, z: number): void {
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffc766, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(this.beamGeo, beamMat);
    beam.position.set(x, 40, z);
    beam.scale.set(2.4, 1, 2.4);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff5a3c, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.18, z);
    ring.scale.setScalar(SUPER.radius);
    this.scene.add(beam);
    this.scene.add(ring);
    this.strikes.push({ beam, ring, phase: 'warn', t: SUPER.delay });
  }

  /** Всплеск пыли в точке (событие миссии «Зов» и т.п.). */
  stormBurst(x: number, z: number): void {
    for (let i = 0; i < 130; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(3, 13);
      this.particles.spawn(
        x + rand(-4, 4), rand(0.5, 4), z + rand(-4, 4),
        Math.cos(a) * sp, rand(1, 4), Math.sin(a) * sp,
        rand(1.2, 2.6), 0.72, 0.6, 0.37,
      );
    }
  }

  strikeImpact(x: number, z: number): void {
    this.explosion(x, 2, z, true);
    const s = this.strikes.find(
      (s0) => Math.abs(s0.beam.position.x - x) < 0.01 && Math.abs(s0.beam.position.z - z) < 0.01 && s0.phase === 'warn',
    );
    if (s) {
      s.phase = 'impact';
      s.t = 0.55;
    }
  }

  private updateStrikes(dt: number): void {
    this.strikeClock += dt;
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.t -= dt;
      const beamMat = s.beam.material as THREE.MeshBasicMaterial;
      const ringMat = s.ring.material as THREE.MeshBasicMaterial;
      if (s.phase === 'warn') {
        const pulse = 0.5 + 0.5 * Math.sin(this.strikeClock * 14);
        beamMat.opacity = 0.32 + 0.25 * pulse;
        const bs = 2.2 + 0.5 * pulse;
        s.beam.scale.set(bs, 1, bs);
        s.ring.scale.setScalar(SUPER.radius * (1 + 0.06 * Math.sin(this.strikeClock * 10)));
        ringMat.opacity = 0.65 + 0.35 * pulse;
      } else {
        const k = Math.max(0, s.t / 0.55);
        const bs = 3 + (SUPER.radius - 3) * (1 - k);
        s.beam.scale.set(bs, 1, bs);
        beamMat.opacity = 0.85 * k;
        s.ring.scale.setScalar(SUPER.radius * (1.6 - 0.6 * k));
        ringMat.opacity = 0.9 * k;
      }
      if (s.t <= 0) {
        this.scene.remove(s.beam);
        this.scene.remove(s.ring);
        beamMat.dispose();
        ringMat.dispose();
        this.strikes.splice(i, 1);
      }
    }
  }

  // ── Экранные координаты ─────────────────────────────────────────────
  worldFromScreen(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    const ndc = new THREE.Vector2(nx, ny);
    this.raycaster.setFromCamera(ndc, this.camera);
    const out = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, out);
    if (!hit) return null;
    return { x: out.x, z: out.z };
  }

  screenFromWorld(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (v.x * 0.5 + 0.5) * rect.width,
      y: (-v.y * 0.5 + 0.5) * rect.height,
    };
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
