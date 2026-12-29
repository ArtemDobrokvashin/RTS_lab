import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  WORLD_W, WORLD_H, CELL, MAX_UNITS, MAX_PROJECTILES,
  TEAM_COLORS, BUILDING_DEFS, ECON, GRID_W, GRID_H, SUPER,
} from '../config';
import type { World } from '../sim/World';
import type { Unit, Building, UnitKind, BuildingKind, Team } from '../types';
import { isActive } from '../types';
import { rand } from '../util';

const UNIT_Y: Record<UnitKind, number> = { rifleman: 0.85, apc: 0.5, harvester: 0.65, drone: 1.7, arty: 0.55, minelayer: 0.5, stalker: 0.85, saboteur: 0.85, hacker: 0.9, marker: 0.7, bug: 1.5, mortar: 0.55, aegis: 0.6, gunship: 6.5, aa: 0.55 };
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function makeGroundTexture(): THREE.CanvasTexture {
  const size = 1024;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  // песок
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#b3915d');
  grad.addColorStop(0.5, '#c2a06a');
  grad.addColorStop(1, '#a98852');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  // пятна
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 4 + Math.random() * 26;
    ctx.fillStyle = `rgba(${90 + Math.random() * 60 | 0}, ${70 + Math.random() * 50 | 0}, ${40 + Math.random() * 30 | 0}, ${0.05 + Math.random() * 0.1})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // кратеры
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 6 + Math.random() * 18;
    ctx.fillStyle = 'rgba(60,45,30,0.18)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // сетка
  ctx.strokeStyle = 'rgba(70,55,35,0.22)';
  ctx.lineWidth = 1;
  const step = size / 128;
  for (let i = 0; i <= 128; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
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

  constructor(cap: number) {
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
      size: 0.75, vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false,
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

    this.scene.background = new THREE.Color(0xc9b489);
    this.scene.fog = new THREE.Fog(0xc9b489, 150, 420);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 1200);
    this.camera.position.set(0, 90, 90);
    this.camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xfff3da, 0x6b5a3e, 1.0);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe9c4, 1.4);
    sun.position.set(70, 110, 40);
    this.scene.add(sun);

    // Земля
    const groundMat = new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 0.95, metalness: 0 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W, WORLD_H), groundMat);
    ground.rotation.x = -Math.PI / 2;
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
    const unitMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.25 });
    const droneGeo = new THREE.OctahedronGeometry(0.65, 0);
    droneGeo.scale(1, 0.55, 1.5);
    const bugGeo = new THREE.OctahedronGeometry(0.42, 0);
    bugGeo.scale(1, 0.6, 1.35);
    // «Ястреб»: корпус + ротор + хвост + боковые подвески
    const gunBody = new THREE.BoxGeometry(1.1, 0.8, 3.2);
    const gunRotor = new THREE.CylinderGeometry(1.8, 1.8, 0.08, 10);
    gunRotor.translate(0, 0.8, 0.2);
    const gunTail = new THREE.BoxGeometry(0.5, 0.45, 1.5);
    gunTail.translate(0, 0.2, -2.2);
    const gunPodL = new THREE.BoxGeometry(0.35, 0.35, 1.7);
    gunPodL.translate(-0.9, -0.3, 0.3);
    const gunPodR = new THREE.BoxGeometry(0.35, 0.35, 1.7);
    gunPodR.translate(0.9, -0.3, 0.3);
    const gunshipGeo = mergeGeometries([gunBody, gunRotor, gunTail, gunPodL, gunPodR])!;
    // «Скорпион»: корпус + башня + спаренные стволы
    const aaHull = new THREE.BoxGeometry(1.9, 0.8, 2.9);
    const aaTurret = new THREE.BoxGeometry(1.1, 0.5, 1.2);
    aaTurret.translate(0, 0.6, -0.3);
    const aaBarrelL = new THREE.CylinderGeometry(0.07, 0.07, 1.7, 6);
    aaBarrelL.rotateX(Math.PI / 2);
    aaBarrelL.translate(-0.28, 0.65, 1.0);
    const aaBarrelR = new THREE.CylinderGeometry(0.07, 0.07, 1.7, 6);
    aaBarrelR.rotateX(Math.PI / 2);
    aaBarrelR.translate(0.28, 0.65, 1.0);
    const aaGeo = mergeGeometries([aaHull, aaTurret, aaBarrelL, aaBarrelR])!;
    const geos: Record<UnitKind, THREE.BufferGeometry> = {
      rifleman: new THREE.CapsuleGeometry(0.32, 0.85, 3, 8),
      apc: new THREE.BoxGeometry(2.0, 0.95, 3.0),
      harvester: new THREE.BoxGeometry(2.5, 1.25, 3.4),
      drone: droneGeo,
      arty: new THREE.BoxGeometry(1.7, 0.9, 3.6),
      minelayer: new THREE.BoxGeometry(2.2, 1.0, 3.2),
      stalker: new THREE.CapsuleGeometry(0.28, 0.95, 3, 8),
      saboteur: new THREE.CapsuleGeometry(0.34, 0.85, 3, 8),
      hacker: new THREE.CapsuleGeometry(0.26, 0.95, 3, 8),
      marker: new THREE.BoxGeometry(0.95, 1.25, 0.95),
      bug: bugGeo,
      mortar: new THREE.BoxGeometry(1.5, 0.8, 2.6),
      aegis: new THREE.SphereGeometry(1.15, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      gunship: gunshipGeo,
      aa: aaGeo,
    };
    this.unitMeshes = {
      rifleman: new THREE.InstancedMesh(geos.rifleman, unitMat, MAX_UNITS),
      apc: new THREE.InstancedMesh(geos.apc, unitMat, MAX_UNITS),
      harvester: new THREE.InstancedMesh(geos.harvester, unitMat, MAX_UNITS),
      drone: new THREE.InstancedMesh(geos.drone, unitMat, MAX_UNITS),
      arty: new THREE.InstancedMesh(geos.arty, unitMat, MAX_UNITS),
      minelayer: new THREE.InstancedMesh(geos.minelayer, unitMat, MAX_UNITS),
      stalker: new THREE.InstancedMesh(geos.stalker, unitMat, MAX_UNITS),
      saboteur: new THREE.InstancedMesh(geos.saboteur, unitMat, MAX_UNITS),
      hacker: new THREE.InstancedMesh(geos.hacker, unitMat, MAX_UNITS),
      marker: new THREE.InstancedMesh(geos.marker, unitMat, MAX_UNITS),
      bug: new THREE.InstancedMesh(geos.bug, unitMat, MAX_UNITS),
      mortar: new THREE.InstancedMesh(geos.mortar, unitMat, MAX_UNITS),
      aegis: new THREE.InstancedMesh(geos.aegis, unitMat, MAX_UNITS),
      gunship: new THREE.InstancedMesh(geos.gunship, unitMat, MAX_UNITS),
      aa: new THREE.InstancedMesh(geos.aa, unitMat, MAX_UNITS),
    };
    for (const k of Object.keys(this.unitMeshes) as UnitKind[]) {
      const m = this.unitMeshes[k];
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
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
      new THREE.BoxGeometry(3.6, 0.55, 3.6),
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

    // Узлы Светоча
    this.nodeMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(1.1, 0),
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
    this.scene.add(this.rockMesh);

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
  }

  // ── Эффекты ─────────────────────────────────────────────────────────
  muzzle(x: number, y: number, z: number): void {
    for (let i = 0; i < 3; i++) {
      this.particles.spawn(x, y, z, rand(-1, 1), rand(0.5, 1.5), rand(-1, 1), 0.18, 1, 0.85, 0.4);
    }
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
  }

  gatherSpark(x: number, y: number, z: number): void {
    this.particles.spawn(x, y, z, rand(-1, 1), rand(1, 2.5), rand(-1, 1), 0.4, 1, 0.9, 0.4);
  }

  // ── Синхронизация с миром ───────────────────────────────────────────
  sync(world: World, dt: number): void {
    const d = this.dummy;

    // Юниты
    const towerById = new Map(world.towers.map((t) => [t.id, t]));
    const towerSlot = new Map<number, number>();
    const aliveNow = new Set<number>();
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
        d.position.set(u.x, UNIT_Y[u.kind], u.z);
      }
      d.rotation.set(0, u.angle, 0);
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
      rec.mesh.instanceMatrix.needsUpdate = true;
      if (rec.mesh.instanceColor) rec.mesh.instanceColor.needsUpdate = true;
    }
    for (const [id, rec] of this.unitRendered) {
      if (!aliveNow.has(id)) {
        rec.mesh.setMatrixAt(rec.slot, ZERO);
        rec.mesh.instanceMatrix.needsUpdate = true;
        this.unitRendered.delete(id);
      }
    }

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
      d.scale.set(frac, frac * 1.3, frac);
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
        g = this.makeBuildingMesh(b.kind, b.team);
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
        if (world.time < b.onlineUntil && Math.random() < 0.3) {
          // отключённое взломом здание искрит и дымит
          this.particles.spawn(b.x + rand(-2, 2), 3.4, b.z + rand(-2, 2), rand(-0.3, 0.3), rand(0.8, 1.6), rand(-0.3, 0.3), 0.7, 1, 0.5, 0.15);
        }
        if (b.hp < b.maxHp * 0.4 && Math.random() < 0.1) {
          // повреждённое здание тлеет углями
          this.particles.spawn(b.x + rand(-2, 2), 2.8, b.z + rand(-2, 2), rand(-0.2, 0.2), rand(0.6, 1.2), rand(-0.2, 0.2), 0.8, 0.4, 0.18, 0.06);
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
  }

  private makeBuildingMesh(kind: BuildingKind, team: Team): THREE.Group {
    const def = BUILDING_DEFS[kind];
    const g = new THREE.Group();
    const w = def.w * CELL;
    const h = def.h * CELL;
    const base = new THREE.Color(TEAM_COLORS[team]);
    const mat = new THREE.MeshStandardMaterial({ color: base, roughness: 0.7, metalness: 0.2 });
    if (kind !== 'trench') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 2.6, h * 0.92), mat);
      body.position.y = 1.3;
      g.add(body);
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.62, 0.7, h * 0.62),
        new THREE.MeshStandardMaterial({ color: base.clone().multiplyScalar(0.65), roughness: 0.85 }),
      );
      roof.position.y = 2.9;
      g.add(roof);
    }

    if (kind === 'turret') {
      const head = new THREE.Group();
      head.position.y = 2.5;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.85, 12, 8),
        new THREE.MeshStandardMaterial({ color: base.clone().multiplyScalar(0.8), roughness: 0.5, metalness: 0.4 }),
      );
      head.add(dome);
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.2, 3.2, 8),
        new THREE.MeshStandardMaterial({ color: 0x2b2f2d, roughness: 0.45, metalness: 0.7 }),
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.2, 1.5);
      head.add(barrel);
      g.add(head);
      g.userData.head = head;
    }
    if (kind === 'refinery') {
      const chimney = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.5, 2.2, 8),
        new THREE.MeshStandardMaterial({ color: 0x4a4a44, roughness: 0.8 }),
      );
      chimney.position.set(w * 0.25, 3.2, 0);
      g.add(chimney);
    }
    if (kind === 'hq') {
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 3.5, 6),
        new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.6, metalness: 0.5 }),
      );
      mast.position.set(0, 4.2, 0);
      g.add(mast);
    }
    if (kind === 'uplink') {
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.3, 6.4, 8),
        new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.6, metalness: 0.5 }),
      );
      mast.position.set(0, 5.4, 0);
      g.add(mast);
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(1.8, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.6),
        new THREE.MeshStandardMaterial({ color: base.clone().multiplyScalar(1.25), roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }),
      );
      dish.position.set(0, 8.2, 0);
      dish.rotation.x = Math.PI; // чаша смотрит в небо — орбита слушает
      g.add(dish);
      const glow = new THREE.Mesh(
        new THREE.TorusGeometry(1.1, 0.08, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xffd979 }),
      );
      glow.position.set(0, 6.9, 0);
      glow.rotation.x = Math.PI / 2;
      g.add(glow);
    }
    if (kind === 'totem') {
      // Столб из уменьшающихся ярусов и светящийся «глаз» наверху
      let ty = 1.1;
      let ts = 1.15;
      for (let i = 0; i < 4; i++) {
        const tier = new THREE.Mesh(
          new THREE.BoxGeometry(w * 0.5 * ts, 1.1, h * 0.5 * ts),
          new THREE.MeshStandardMaterial({ color: 0x8a6b4a, roughness: 0.9 }),
        );
        tier.position.y = ty;
        g.add(tier);
        ty += 1.05;
        ts *= 0.78;
      }
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xffb84d }),
      );
      eye.position.y = ty + 0.5;
      g.add(eye);
    }
    if (kind === 'trench') {
      // Мешки с песком по периметру — низкий вал вместо корпуса
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xa8905e, roughness: 1 });
      const mkWall = (x: number, z: number, ww: number, dd: number): void => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.9, dd), rimMat);
        wall.position.set(x, 0.45, z);
        g.add(wall);
      };
      mkWall(0, -h / 2 + 0.45, w * 0.98, 0.9);
      mkWall(0, h / 2 - 0.45, w * 0.98, 0.9);
      mkWall(-w / 2 + 0.45, 0, 0.9, h * 0.98);
      mkWall(w / 2 - 0.45, 0, 0.9, h * 0.98);
      const flag = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6),
        new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.6, metalness: 0.5 }),
      );
      flag.position.set(0, 1.1, 0);
      g.add(flag);
    }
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
