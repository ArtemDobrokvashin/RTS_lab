import { World } from '../sim/World';
import { Renderer } from './Renderer';
import { CameraController } from './Camera';
import { Input } from './Input';
import { HUD } from '../ui/HUD';
import { Audio } from '../audio/Audio';
import { AIController } from '../ai/AIController';
import { Minimap } from './Minimap';
import { MISSIONS } from '../story/missions';
import type { MissionDef } from '../story/missions';
import { SIM_DT, TEAM_PLAYER, TEAM_ENEMY, BUILDING_DEFS, BUILD_ORDER } from '../config';
import type { Building, BuildingKind, Unit, UnitKind } from '../types';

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

  private accum = 0;
  private over = false;
  private selBox: HTMLElement;
  private lastShootSnd = 0;
  private lastHitSnd = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.camera = new CameraController(this.renderer.camera);
    this.minimap = new Minimap(document.getElementById('minimap') as HTMLCanvasElement);
    this.world.setup();
    this.renderer.buildStatic(this.world);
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

    this.hud.setObjective(this.mission.objective);
    this.hud.showBriefing(this.mission, () => this.startMission());
  }

  // ── Кадр ─────────────────────────────────────────────────────────────
  update(dt: number): void {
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
    for (const u of this.selectedUnits()) {
      u.holdPosition = true;
      u.state = 'idle';
      u.flow = null;
      u.targetUnitId = -1;
      u.targetBuildingId = -1;
    }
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

  startMission(): void {
    this.started = true;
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
    const enemyHq = this.world.buildings.find((b) => b.team === TEAM_ENEMY && b.kind === 'hq' && b.alive);
    if (!playerHq) this.endGame(false);
    else if (!enemyHq) this.endGame(true);
  }

  private endGame(win: boolean): void {
    if (this.over) return;
    this.over = true;
    this.hud.showOverlay(
      win,
      win ? this.mission.winText : this.mission.loseText,
    );
  }
}
