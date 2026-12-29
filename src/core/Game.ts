import { World } from '../sim/World';
import { Renderer } from './Renderer';
import { CameraController } from './Camera';
import { Input } from './Input';
import { HUD } from '../ui/HUD';
import { Audio } from '../audio/Audio';
import { AIController } from '../ai/AIController';
import { Minimap } from './Minimap';
import { MISSIONS, getMission, CAMPAIGN_ORDER, sabotageRemaining, ARCHONT_LINES, epilogueFor } from '../story/missions';
import { loadProgress, saveProgress, markDone, isMissionUnlocked } from '../story/progress';
import type { Progress } from '../story/progress';
import type { MissionDef } from '../story/missions';
import { SIM_DT, TEAM_PLAYER, TEAM_ENEMY, BUILDING_DEFS, BUILD_ORDER, FACTIONS, FACTION_BUILDINGS, DIFFICULTY } from '../config';
import type { Difficulty } from '../config';
import type { Building, BuildingKind, FactionId, ResourceNode, Unit, UnitKind } from '../types';

export class Game {
  world = new World();
  renderer!: Renderer;
  camera!: CameraController;
  hud!: HUD;
  input!: Input;
  audio = new Audio();
  ai!: AIController;
  minimap!: Minimap;
  buildMode: BuildingKind | null = null;
  attackMode = false;
  superMode = false;
  started = false; // брифинг показан — симуляция ждёт кнопку «В бой»
  mission: MissionDef = MISSIONS[0];
  missionId = 'h1_forpost';
  progress: Progress = { done: [], faction: null, difficulty: 1 };
  factionId: FactionId = 'helios';
  private lastDt = 0;
  private holdProgress = 0;
  private holdHalfFired = false;
  private shrines: ResourceNode[] = [];
  private relayHalfFired = false;
  private relayPositions: { x: number; z: number }[] = [];
  private surviveT = 0;
  private waveCount = 0;
  private nextWaveAt = 20;
  private escortId = -1;
  difficulty: Difficulty = 1;

  private accum = 0;
  private over = false;
  private selBox: HTMLElement;
  private lastShootSnd = 0;
  private lastHitSnd = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.camera = new CameraController(this.renderer.camera);
    this.minimap = new Minimap(document.getElementById('minimap') as HTMLCanvasElement);
    // Мир поднимается в begin() — после выбора миссии и фракции в брифинге
    this.selBox = document.getElementById('selbox') as HTMLElement;

    this.hud = new HUD(this);
    this.world.events = {
      onEvent: (m, k) => this.hud.log(m, k),
      onShoot: (x, z) => {
        this.renderer.muzzle(x, 1.2, z);
        const now = performance.now();
        if (now - this.lastShootSnd > 70) {
          this.audio.shoot();
          this.lastShootSnd = now;
        }
      },
      onHit: (x, y, z) => {
        this.renderer.hit(x, y, z);
        const now = performance.now();
        if (now - this.lastHitSnd > 60) {
          this.audio.hit();
          this.lastHitSnd = now;
        }
      },
      onDeath: (x, y, z, big) => {
        this.renderer.explosion(x, y, z, big);
        this.audio.explosion();
      },
      onDeliver: () => this.audio.deliver(),
      onStrikeWarn: (x, z) => this.renderer.strikeWarn(x, z),
      onStrike: (x, z) => {
        this.renderer.strikeImpact(x, z);
        this.audio.explosion();
      },
    };

    this.input = new Input(canvas, this);
    this.ai = new AIController(this.world, TEAM_ENEMY);

    const prog = loadProgress();
    this.progress = prog;
    this.difficulty = prog.difficulty ?? 1;
    if (prog.faction && FACTIONS[prog.faction as FactionId]) this.factionId = prog.faction as FactionId;
    const missionList = this.listForFaction(this.factionId);
    this.hud.showBriefing({
      missions: missionList,
      missionId: this.missionId,
      factions: Object.values(FACTIONS),
      factionId: this.factionId,
      onSelectMission: (id) => {
        this.missionId = id;
      },
      onSelectFaction: (id) => {
        this.factionId = id;
        const list = this.listForFaction(id);
        const firstFree = list.find((m) => !m.locked) ?? list[0];
        this.missionId = firstFree.id;
        this.hud.refreshBriefing({ missions: list, missionId: this.missionId, factionId: id });
      },
      difficulty: this.difficulty,
      onSelectDifficulty: (d) => {
        this.difficulty = d;
        this.progress.difficulty = d;
        saveProgress(this.progress);
        this.hud.refreshBriefing({ difficulty: d });
      },
      onStart: () => this.begin(),
    });
  }

  // ── Кадр ─────────────────────────────────────────────────────────────
  update(dt: number): void {
    this.lastDt = dt;
    if (this.over) {
      this.renderer.sync(this.world, dt);
      this.renderer.setSunFocus(this.camera.target.x, this.camera.target.z);
      this.renderer.render();
      return;
    }

    this.camera.update(dt, this.input.keys);
    this.edgePan(dt);

    if (this.started) {
      this.accum += dt;
      let steps = 0;
      while (this.accum >= SIM_DT && steps < 6) {
        this.world.update(SIM_DT);
        this.ai.update(SIM_DT);
        this.accum -= SIM_DT;
        steps++;
      }
      if (steps >= 6) this.accum = 0;

      while (this.world.pendingArchont.length > 0) {
        const k = this.world.pendingArchont.shift()!;
        this.hud.log(ARCHONT_LINES[k] ?? k, 'radio');
        this.audio.radio();
        if (k === 'surge') this.audio.alarm();
      }

      this.checkEnd();
    }
    this.renderer.sync(this.world, dt);
      this.renderer.setSunFocus(this.camera.target.x, this.camera.target.z);
    this.renderer.render();
    this.audio.setStorm(this.world.stormTimer > 0);
    this.hud.update(this.world, dt);
  }

  // ── Выбор ────────────────────────────────────────────────────────────
  selectedUnits(): Unit[] {
    return this.world.units.filter((u) => u.selected && u.alive);
  }

  selectedBuilding(): Building | null {
    for (const b of this.world.buildings) if (b.selected && b.alive) return b;
    return null;
  }

  clearSelection(): void {
    for (const u of this.world.units) u.selected = false;
    for (const b of this.world.buildings) b.selected = false;
  }

  selectAt(x: number, z: number, additive: boolean): void {
    const u = this.world.pickUnit(x, z, TEAM_PLAYER);
    if (u) {
      if (!additive) this.clearSelection();
      u.selected = true;
      this.audio.select();
      return;
    }
    const b = this.world.pickBuilding(x, z, TEAM_PLAYER);
    if (b) {
      if (!additive) this.clearSelection();
      b.selected = true;
      this.audio.select();
      return;
    }
    if (!additive) this.clearSelection();
  }

  selectBox(x1: number, z1: number, x2: number, z2: number, additive: boolean): void {
    if (!additive) this.clearSelection();
    const units = this.world.unitsInRect(x1, z1, x2, z2, TEAM_PLAYER);
    if (units.length > 0) {
      for (const u of units) u.selected = true;
      this.audio.select();
      return;
    }
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    for (const b of this.world.buildings) {
      if (!b.alive || b.team !== TEAM_PLAYER) continue;
      if (b.x >= minX && b.x <= maxX && b.z >= minZ && b.z <= maxZ) {
        b.selected = true;
        this.audio.select();
        return;
      }
    }
  }

  selectAllOfType(kind: UnitKind): void {
    this.clearSelection();
    let n = 0;
    for (const u of this.world.units) {
      if (u.alive && u.team === TEAM_PLAYER && u.kind === kind) {
        u.selected = true;
        n++;
      }
    }
    if (n > 0) this.audio.select();
  }

  // ── Приказы ──────────────────────────────────────────────────────────
  commandAt(x: number, z: number): void {
    const sel = this.selectedUnits();
    if (sel.length === 0) return;
    const eu = this.world.pickUnit(x, z, TEAM_ENEMY);
    if (eu) {
      this.world.issueAttack(sel, eu.id, -1);
      this.audio.attack();
      return;
    }
    const eb = this.world.pickBuilding(x, z, TEAM_ENEMY);
    if (eb) {
      this.world.issueAttack(sel, -1, eb.id);
      this.audio.attack();
      return;
    }
    const tw = this.world.pickTower(x, z);
    if (tw) {
      this.world.issueGarrison(sel, tw.id); // пехота займёт башню, остальные подойдут следом
      this.audio.move();
      return;
    }
    this.world.issueMove(sel, x, z, false);
    this.audio.move();
  }

  commandAttackMove(x: number, z: number): void {
    const sel = this.selectedUnits();
    if (sel.length === 0) return;
    this.world.issueMove(sel, x, z, true);
    this.audio.attack();
  }

  stopSelected(): void {
    this.world.stop(this.selectedUnits());
  }

  holdSelected(): void {
    const sel = this.selectedUnits();
    this.world.stop(sel); // заодно минёры ставят мины
    for (const u of sel) u.holdPosition = true;
  }

  // ── Строительство / производство ─────────────────────────────────────
  setBuildMode(kind: BuildingKind | null): void {
    this.buildMode = kind;
    this.attackMode = false;
  }

  hotkeyBuild(idx: number): void {
    const kind = BUILD_ORDER[idx];
    if (!kind) return;
    const def = BUILDING_DEFS[kind];
    const fb = FACTION_BUILDINGS[kind];
    if (fb && this.world.factions[TEAM_PLAYER] !== fb) {
      this.audio.error();
      this.hud.log('Эта постройка недоступна вашей фракции', 'warn');
      return;
    }
    if (this.world.credits[TEAM_PLAYER] < def.cost) {
      this.audio.error();
      this.hud.log('Не хватает Светоча', 'warn');
      return;
    }
    this.setBuildMode(kind);
  }

  tryPlace(x: number, z: number): void {
    if (!this.buildMode) return;
    const kind = this.buildMode;
    const def = BUILDING_DEFS[kind];
    const c = this.world.grid.worldToCell(x, z);
    const cx = c.cx - Math.floor(def.w / 2);
    const cz = c.cz - Math.floor(def.h / 2);
    if (!this.world.canPlace(kind, cx, cz)) {
      this.audio.error();
      this.hud.log('Здесь строить нельзя', 'warn');
      return;
    }
    const fb = FACTION_BUILDINGS[kind];
    if (fb && this.world.factions[TEAM_PLAYER] !== fb) {
      this.audio.error();
      this.hud.log('Эта постройка недоступна вашей фракции', 'warn');
      return;
    }
    if (this.world.credits[TEAM_PLAYER] < def.cost) {
      this.audio.error();
      this.hud.log('Не хватает Светоча', 'warn');
      return;
    }
    this.world.credits[TEAM_PLAYER] -= def.cost;
    this.world.placeBuilding(kind, TEAM_PLAYER, cx, cz, false);
    this.audio.build();
    this.buildMode = null;
  }

  queueUnit(b: Building, kind: UnitKind): void {
    if (this.world.queueUnit(b, kind)) this.audio.build();
    else this.audio.error();
  }

  private placeRelay(wx: number, wz: number): Building | null {
    const c = this.world.grid.worldToCell(wx, wz);
    for (let r = 0; r < 22; r++) {
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const b = this.world.placeBuilding('uplink', TEAM_ENEMY, c.cx + i, c.cz + j, true);
          if (b) return b;
        }
      }
    }
    return null;
  }

  private listForFaction(fac: FactionId): MissionDef[] {
    const order = CAMPAIGN_ORDER[fac];
    return order.map((id, i) => {
      const m = getMission(id);
      return { ...m, locked: m.locked || !isMissionUnlocked(i, this.progress.done, order) };
    });
  }

  private spawnWave(): void {
    const hq = this.world.buildings.find((b) => b.team === TEAM_PLAYER && b.kind === 'hq' && b.alive);
    if (!hq) return;
    this.waveCount++;
    const n = this.waveCount;
    const wm = DIFFICULTY[this.difficulty].waveMul;
    const rifles = Math.max(1, Math.round(Math.min(3 + n, 9) * wm));
    const apcs = Math.max(0, Math.round(Math.min(Math.floor(n / 2), 3) * wm));
    const total = rifles + apcs;
    const baseA = Math.random() * Math.PI * 2;
    const drop = (kind: UnitKind, i: number): void => {
      const a = baseA + (i / Math.max(1, total)) * Math.PI * 0.9;
      const r = 60 + (i % 3) * 5;
      const wx = Math.max(-118, Math.min(118, hq.x + Math.cos(a) * r));
      const wz = Math.max(-118, Math.min(118, hq.z + Math.sin(a) * r));
      const cell = this.world.grid.worldToCell(wx, wz);
      const free = this.world.grid.nearestFree(cell.cx, cell.cz);
      const pos = this.world.grid.cellToWorld(free.cx, free.cz);
      const u = this.world.spawnUnit(kind, TEAM_ENEMY, pos.x, pos.z);
      this.world.issueMove([u], hq.x, hq.z, true);
    };
    for (let i = 0; i < rifles; i++) drop('rifleman', i);
    for (let i = 0; i < apcs; i++) drop('apc', rifles + i);
    if (this.mission.enemyFaction === 'storm') {
      drop('stalker', total);
      drop('stalker', total + 1);
    }
    this.hud.log(`Волна ${n}: противник атакует!`, 'warn');
    this.audio.alarm();
  }

  private static SAVE_KEY = 'dyhanie-save-v1';

  hasSave(): boolean {
    try {
      return !!localStorage.getItem(Game.SAVE_KEY);
    } catch {
      return false;
    }
  }

  saveGame(): void {
    if (!this.started || this.over) {
      this.hud.log('Сохранять можно только во время идущей миссии.', 'warn');
      return;
    }
    try {
      const data = {
        v: 1,
        missionId: this.missionId,
        factionId: this.factionId,
        difficulty: this.difficulty,
        holdProgress: this.holdProgress,
        holdHalfFired: this.holdHalfFired,
        surviveT: this.surviveT,
        waveCount: this.waveCount,
        nextWaveAt: this.nextWaveAt,
        escortId: this.escortId,
        world: this.world.serialize(),
      };
      localStorage.setItem(Game.SAVE_KEY, JSON.stringify(data));
      this.hud.log('Миссия сохранена. Загрузка вернёт вас в этот момент — даже после перезагрузки страницы.', 'info');
      this.audio.radio();
    } catch {
      this.hud.log('Не удалось сохранить (хранилище переполнено?).', 'warn');
    }
  }

  loadGame(): void {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(Game.SAVE_KEY);
    } catch {
      raw = null;
    }
    if (!raw) {
      this.hud.log('Сохранения нет. Сначала сохраните идущую миссию.', 'warn');
      return;
    }
    try {
      const data = JSON.parse(raw) as {
        v: number; missionId: string; factionId: FactionId; difficulty: Difficulty;
        holdProgress: number; holdHalfFired: boolean; surviveT: number; waveCount: number;
        nextWaveAt: number; escortId: number; world: ReturnType<World['serialize']>;
      };
      if (data.v !== 1 || !data.world) throw new Error('bad save');
      this.missionId = data.missionId;
      this.mission = getMission(this.missionId);
      this.factionId = data.factionId;
      this.difficulty = data.difficulty ?? 1;
      this.world.deserialize(data.world);
      this.progress.faction = this.factionId;
      this.progress.difficulty = this.difficulty;
      saveProgress(this.progress);
      this.ai = new AIController(this.world, TEAM_ENEMY);
      this.renderer.resetDynamic();
      this.renderer.buildStatic(this.world);
      this.applyAccent();
      this.holdProgress = data.holdProgress ?? 0;
      this.holdHalfFired = data.holdHalfFired ?? false;
      this.surviveT = data.surviveT ?? 0;
      this.waveCount = data.waveCount ?? 0;
      this.nextWaveAt = data.nextWaveAt ?? 20;
      this.escortId = data.escortId ?? -1;
      this.relayPositions = [];
      if (this.mission.winKind === 'destroyRelays') {
        this.relayPositions = this.world.buildings
          .filter((b) => b.team === TEAM_ENEMY && b.kind === 'uplink')
          .map((b) => ({ x: b.x, z: b.z }));
      }
      if (this.mission.winKind === 'holdNodes') this.setupShrines();
      this.started = true;
      this.over = false;
      this.accum = 0;
      this.buildMode = null;
      this.superMode = false;
      this.attackMode = false;
      this.clearSelection();
      this.hud.hideBriefing();
      this.hud.hideEnd();
      this.hud.setObjective(this.mission.objective);
      this.hud.log('Сохранение загружено. Война продолжается с того же места.', 'radio');
      this.audio.radio();
    } catch {
      this.hud.log('Сохранение повреждено — начните миссию с брифинга.', 'warn');
    }
  }

  private setupShrines(): void {
    const spots: [number, number][] = [[0, 0], [24, -18], [-24, 18]];
    this.shrines = spots.map(([x, z]) => {
      let best = this.world.nodes[0];
      let bd = Infinity;
      for (const n of this.world.nodes) {
        const d = (n.x - x) ** 2 + (n.z - z) ** 2;
        if (d < bd) {
          bd = d;
          best = n;
        }
      }
      return best;
    });
  }

  private applyAccent(): void {
    const c = this.factionId === 'coalition' ? '#e8a33d' : this.factionId === 'storm' ? '#b07fe8' : '#35d0c0';
    document.documentElement.style.setProperty('--teal', c);
  }

  private begin(): void {
    this.mission = getMission(this.missionId);
    this.world.factions[TEAM_PLAYER] = this.factionId;
    this.progress.faction = this.factionId;
    saveProgress(this.progress);
    // «Выбор»: Архонт обжился на трофейной технике ГЕЛИОСа — у врага орбита
    // Фракция врага — по миссии (в «Выборе» Архонт сидит на технике ГЕЛИОСа)
    this.world.factions[TEAM_ENEMY] = this.mission.enemyFaction ?? 'coalition';
    const dd = DIFFICULTY[this.difficulty];
    this.world.difficulty = this.difficulty;
    this.world.enemyCreditMul = dd.creditMul;
    this.world.enemyStartBonus = dd.startBonus;
    this.world.setup();
    this.hud.log(`Сложность: ${dd.name}. ${dd.desc}`, 'info');
    this.renderer.buildStatic(this.world);
    this.applyAccent();
    if (this.mission.winKind === 'destroyRelays') {
      for (const [x, z] of [[0, -58], [0, 58]] as [number, number][]) {
        const b = this.placeRelay(x, z);
        if (b) this.relayPositions.push({ x: b.x, z: b.z });
      }
    }
    if (this.mission.winKind === 'holdNodes') this.setupShrines();
    this.holdProgress = 0;
    this.holdHalfFired = false;
    this.escortId = -1;
    this.relayPositions = [];
    if (this.mission.winKind === 'survive') {
      this.surviveT = 0;
      this.waveCount = 0;
      this.nextWaveAt = 20;
    }
    if (this.mission.winKind === 'escort' && this.mission.escortFrom) {
      const [fx, fz] = this.mission.escortFrom;
      const cellC = this.world.grid.worldToCell(fx, fz);
      const freeC = this.world.grid.nearestFree(cellC.cx, cellC.cz);
      const posC = this.world.grid.cellToWorld(freeC.cx, freeC.cz);
      this.escortId = this.world.spawnUnit('harvester', TEAM_PLAYER, posC.x, posC.z).id;
    }
    this.hud.setObjective(this.mission.objective);
    this.started = true;
    this.hud.log(FACTIONS[this.factionId].welcome, 'radio');
    this.mission.introRadio.forEach((line, i) => {
      window.setTimeout(() => this.hud.log(line, 'radio'), 600 + i * 2600);
    });
  }

  armSuper(): void {
    if (!this.world.superReady(TEAM_PLAYER)) {
      this.audio.error();
      return;
    }
    this.superMode = true;
    this.attackMode = false;
    this.buildMode = null;
    this.hud.log('«Солнечный удар»: клик по земле — цель. Esc — отмена.', 'info');
    this.audio.attack();
  }

  castSandstorm(): void {
    if (this.world.castSandstorm(TEAM_PLAYER)) {
      this.audio.radio();
    } else {
      this.audio.error();
    }
  }

  castSuper(x: number, z: number): void {
    this.superMode = false;
    if (this.world.solarStrike(TEAM_PLAYER, x, z)) {
      this.hud.log('Орбита: цель захвачена. Удар через полторы секунды.', 'warn');
    } else {
      this.audio.error();
    }
  }

  toggleMute(): void {
    this.audio.ensure();
    this.audio.setMuted(!this.audio.isMuted);
  }

  // ── Вспомогательное ──────────────────────────────────────────────────
  groundFromClient(clientX: number, clientY: number): { x: number; z: number } | null {
    return this.renderer.worldFromScreen(clientX, clientY);
  }

  updateSelBox(x: number, y: number, w: number, h: number): void {
    this.selBox.style.display = 'block';
    this.selBox.style.left = `${x}px`;
    this.selBox.style.top = `${y}px`;
    this.selBox.style.width = `${w}px`;
    this.selBox.style.height = `${h}px`;
  }

  hideSelBox(): void {
    this.selBox.style.display = 'none';
  }

  private edgePan(dt: number): void {
    const M = 14;
    let fx = 0;
    let fz = 0;
    if (this.input.mouseX < M) fx -= 1;
    if (this.input.mouseX > window.innerWidth - M) fx += 1;
    if (this.input.mouseY < M) fz -= 1;
    if (this.input.mouseY > window.innerHeight - M) fz += 1;
    if (fx === 0 && fz === 0) return;
    const yaw = this.camera.yaw;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const dx = fwdX * -fz + rightX * fx;
    const dz = fwdZ * -fz + rightZ * fx;
    const len = Math.hypot(dx, dz) || 1;
    const sp = this.camera.dist * 0.9 * dt;
    this.camera.nudge((dx / len) * sp, (dz / len) * sp);
  }

  private checkEnd(): void {
    const playerHq = this.world.buildings.find((b) => b.team === TEAM_PLAYER && b.kind === 'hq' && b.alive);
    if (!playerHq) {
      this.endGame(false);
      return;
    }
    if (this.mission.winKind === 'destroyHq') {
      const enemyHq = this.world.buildings.find((b) => b.team === TEAM_ENEMY && b.kind === 'hq' && b.alive);
      if (!enemyHq) this.endGame(true);
      return;
    }
    if (this.mission.winKind === 'destroyRelays') {
      const alive = this.world.buildings.filter((b) => b.team === TEAM_ENEMY && b.kind === 'uplink' && b.alive);
      this.hud.setObjective(`Ретрансляторы Архонта: осталось ${alive.length}`);
      if (alive.length === 0) {
        this.endGame(true);
        return;
      }
      if (alive.length === 1 && !this.relayHalfFired) {
        this.relayHalfFired = true;
        const gone = this.relayPositions.find(
          (pos) => !alive.some((b) => Math.abs(b.x - pos.x) < 1 && Math.abs(b.z - pos.z) < 1),
        );
        if (gone) this.renderer.stormBurst(gone.x, gone.z);
        this.hud.log('Архонт: «Минус один. Майор, вы торгуетесь с небом — а небо торгуется с вами»', 'radio');
        this.audio.alarm();
      }
      return;
    }

    if (this.mission.winKind === 'sabotage') {
      const left = sabotageRemaining(this.world.buildings, this.world.time);
      this.hud.setObjective(`Инфраструктура врага в строю: осталось ${left} (разрушь или отключи взломом)`);
      if (left <= 0) this.endGame(true);
      return;
    }
    if (this.mission.winKind === 'survive') {
      this.surviveT += this.lastDt;
      const need = this.mission.surviveTime ?? 360;
      if (this.world.time >= this.nextWaveAt) {
        this.nextWaveAt = this.world.time + 40;
        this.spawnWave();
      }
      const mm = String(Math.floor(this.surviveT / 60)).padStart(2, '0');
      const ss = String(Math.floor(this.surviveT % 60)).padStart(2, '0');
      const nm = String(Math.floor(need / 60)).padStart(2, '0');
      this.hud.setObjective(`Продержись: ${mm}:${ss} / ${nm}:00`);
      if (this.surviveT >= need) this.endGame(true);
      return;
    }
    if (this.mission.winKind === 'escort') {
      const u = this.world.units.find((x) => x.id === this.escortId);
      if (!u || !u.alive) {
        this.endGame(false);
        return;
      }
      const to = this.mission.escortTo ?? [0, 0];
      const d = Math.hypot(u.x - to[0], u.z - to[1]);
      this.hud.setObjective(`Конвой: ${Math.max(0, Math.round(d - 9))} м до узла`);
      if (d < 9) this.endGame(true);
      return;
    }

    // holdNodes: держи узлы, пока Дыхание не проснётся
    let captured = 0;
    for (const sh of this.shrines) {
      if (sh.amount <= 0.01) continue;
      let mine = false;
      let theirs = false;
      for (const u of this.world.units) {
        if (!u.alive || u.kind === 'harvester') continue;
        const d2 = (u.x - sh.x) ** 2 + (u.z - sh.z) ** 2;
        if (d2 > 14 * 14) continue;
        if (u.team === TEAM_PLAYER) mine = true;
        else theirs = true;
      }
      if (mine && !theirs) captured++;
    }
    const needCount = this.mission.holdCount ?? 2;
    const needTime = this.mission.holdTime ?? 240;
    if (captured >= needCount) this.holdProgress += this.lastDt;
    else this.holdProgress = Math.max(0, this.holdProgress - this.lastDt * 0.5);
    const pct = Math.min(100, Math.round((this.holdProgress / needTime) * 100));
    this.hud.setObjective(`Узлы: ${captured}/${needCount} · пробуждение ${pct}%`);

    if (pct >= 50 && !this.holdHalfFired) {
      this.holdHalfFired = true;
      this.hud.log('Радио: «…вы слышите?.. Оно уже не спит…»', 'radio');
      this.audio.alarm();
      this.renderer.stormBurst(0, 0);
      const enemyArmy = this.world.units.filter((u) => u.alive && u.team === TEAM_ENEMY && u.kind !== 'harvester');
      this.world.issueMove(enemyArmy, playerHq.x, playerHq.z, true);
      this.hud.log('Противник бросился к вашему штабу!', 'warn');
    }
    if (this.holdProgress >= needTime) this.endGame(true);
  }

  private endGame(win: boolean): void {
    if (this.over) return;
    this.over = true;
    let text = win ? this.mission.winText : this.mission.loseText;
    if (win) {
      this.progress = markDone(this.progress, this.mission.id);
      saveProgress(this.progress);
      const epi = epilogueFor(this.progress.done, this.factionId);
      if (epi) text = `${text}\n\n${epi}`;
    }
    this.hud.showOverlay(win, text);
  }
}
