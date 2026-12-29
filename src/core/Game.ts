import { World } from '../sim/World';
import { Renderer } from './Renderer';
import { CameraController } from './Camera';
import { Input } from './Input';
import { HUD } from '../ui/HUD';
import { Audio } from '../audio/Audio';
import { AIController } from '../ai/AIController';
import { Minimap } from './Minimap';
import { MISSIONS, getMission } from '../story/missions';
import { loadProgress, saveProgress, markDone, isMissionUnlocked } from '../story/progress';
import type { Progress } from '../story/progress';
import type { MissionDef } from '../story/missions';
import { SIM_DT, TEAM_PLAYER, TEAM_ENEMY, BUILDING_DEFS, BUILD_ORDER, FACTIONS, FACTION_BUILDINGS } from '../config';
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
  missionId = 'm1_forpost';
  progress: Progress = { done: [], faction: null };
  factionId: FactionId = 'helios';
  private lastDt = 0;
  private holdProgress = 0;
  private holdHalfFired = false;
  private shrines: ResourceNode[] = [];
  private relayHalfFired = false;
  private relayPositions: { x: number; z: number }[] = [];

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
    if (prog.faction && FACTIONS[prog.faction as FactionId]) this.factionId = prog.faction as FactionId;
    const order = MISSIONS.map((m) => m.id);
    const missionList = MISSIONS.map((m, i) => ({
      ...m,
      locked: m.locked || !isMissionUnlocked(i, prog.done, order),
    }));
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
      },
      onStart: () => this.begin(),
    });
  }

  // ── Кадр ─────────────────────────────────────────────────────────────
  update(dt: number): void {
    this.lastDt = dt;
    if (this.over) {
      this.renderer.sync(this.world, dt);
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

      this.checkEnd();
    }
    this.renderer.sync(this.world, dt);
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

  private begin(): void {
    this.mission = getMission(this.missionId);
    this.world.factions[TEAM_PLAYER] = this.factionId;
    this.progress.faction = this.factionId;
    saveProgress(this.progress);
    // «Выбор»: Архонт обжился на трофейной технике ГЕЛИОСа — у врага орбита
    // Фракция врага — по миссии (в «Выборе» Архонт сидит на технике ГЕЛИОСа)
    this.world.factions[TEAM_ENEMY] = this.mission.enemyFaction ?? 'coalition';
    this.world.setup();
    this.renderer.buildStatic(this.world);
    if (this.mission.winKind === 'destroyRelays') {
      for (const [x, z] of [[0, -58], [0, 58]] as [number, number][]) {
        const b = this.placeRelay(x, z);
        if (b) this.relayPositions.push({ x: b.x, z: b.z });
      }
    }
    if (this.mission.winKind === 'holdNodes') {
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

    // holdNodes («Зов»): держи узлы, пока Дыхание не проснётся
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
    if (win) {
      this.progress = markDone(this.progress, this.mission.id);
      saveProgress(this.progress);
    }
    this.hud.showOverlay(
      win,
      win ? this.mission.winText : this.mission.loseText,
    );
  }
}
