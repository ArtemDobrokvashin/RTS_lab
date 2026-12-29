import { Grid } from './Grid';
import { FlowField } from './Pathfinding';
import { SpatialHash, dist, dist2, rand, randInt, clamp } from '../util';
import {
  UNIT_DEFS, BUILDING_DEFS, ECON, TEAM_PLAYER, TEAM_ENEMY, MAX_UNITS, MAX_PROJECTILES,
  CELL, HALF_W, HALF_H, GRID_W, GRID_H, SUPER, SUPER_STORM, DETECT_RADIUS,
  FACTIONS, FACTION_UNITS, FACTION_BUILDINGS,
  RANK_NAMES, RANK_DMG_MUL, RANK_HP_BONUS, rankForKills,
} from '../config';
import type { Difficulty } from '../config';
import type { Unit, Building, ResourceNode, Projectile, UnitKind, BuildingKind, Team, FactionId, Mine, WatchTower } from '../types';
import { isActive } from '../types';

let nextId = 1;

const AIR_Y = 6.5; // высота полёта авиации (мировая Y снаряда/цели)
const TOWER_SLOTS = 4; // мест в гарнизоне башни
const TOWER_RANGE = 17; // дальность огня башни

export interface WorldEvents {
  onEvent?: (msg: string, kind: 'info' | 'warn' | 'radio') => void;
  onShoot?: (x: number, z: number) => void;
  onHit?: (x: number, y: number, z: number) => void;
  onDeath?: (x: number, y: number, z: number, big: boolean) => void;
  onDeliver?: (amount: number) => void;
  onStrikeWarn?: (x: number, z: number) => void; // цель помечена, удар через SUPER.delay
  onStrike?: (x: number, z: number) => void; // удар произошёл
}

export class World {
  grid = new Grid();
  units: Unit[] = [];
  buildings: Building[] = [];
  nodes: ResourceNode[] = [];
  projectiles: Projectile[] = [];
  rocks: { x: number; z: number; s: number; r: number }[] = [];

  credits: number[] = [ECON.startCredits, ECON.startCredits];
  powerProduced: number[] = [0, 0];
  powerConsumed: number[] = [0, 0];
  time = 0;

  hash = new SpatialHash<number>(10);
  events: WorldEvents = {};

  private unitMap = new Map<number, Unit>();
  private buildingMap = new Map<number, Building>();
  private scratch: number[] = [];
  private cleanupTimer = 0;

  // Туман войны (взгляд игрока): 0 — не разведано, 1 — разведано, 2 — видно сейчас
  fog = new Uint8Array(GRID_W * GRID_H);
  fogVersion = 0;
  private fogTimer = 0;

  // Супероружие «Солнечный удар»: секунды до готовности (>9000 — нет ретранслятора)
  superCd: number[] = [9999, 9999];
  private pendingStrikes: { x: number; z: number; timer: number; team: Team }[] = [];

  // Фракции команд и их супер-механики
  factions: FactionId[] = ['helios', 'coalition'];
  mines: Mine[] = [];
  stormCd: number[] = [9999, 9999]; // заряд тотема (>9000 — тотема нет)
  stormTimer = 0; // сколько секунд ещё бушует буря
  stormTeam: Team = TEAM_PLAYER; // команда, поднявшая бурю (враг замедлен)
  towers: WatchTower[] = []; // сторожевые башни (нейтральные структуры)

  // Сложность ИИ (ставит Game из прогресса перед setup)
  difficulty: Difficulty = 1;
  enemyCreditMul = 1;
  enemyStartBonus = 0;

  // События Архонта: зоны «видения» сквозь туман + очередь реплик для Game
  revealZones: { x: number; z: number; r: number; until: number }[] = [];
  pendingArchont: string[] = [];
  private archontStage = 0;
  private nextArchontAt = 100;

  // ── Спавн ────────────────────────────────────────────────────────────
  spawnUnit(kind: UnitKind, team: Team, x: number, z: number): Unit {
    const def = UNIT_DEFS[kind];
    const u: Unit = {
      id: nextId++, kind, team, x, z, angle: rand(0, Math.PI * 2),
      hp: def.hp, maxHp: def.hp, speed: def.speed * FACTIONS[this.factions[team]].speedMult, radius: def.radius,
      range: def.range, damage: def.damage, fireRate: def.fireRate,
      projectileSpeed: def.projectileSpeed, sight: def.sight,
      state: 'idle', flow: null, flowTx: x, flowTz: z, tx: x, tz: z,
      targetUnitId: -1, targetBuildingId: -1, nodeId: -1, homeId: -1,
      cooldown: 0, carry: 0, gatherTimer: 0, selected: false, alive: true, holdPosition: false,
      garrisonId: -1, aimAngle: 0, kills: 0, rank: 0,
      stealth: def.stealth ?? false, detected: false, mineCd: 0, markedUntil: 0,
    };
    this.units.push(u);
    this.unitMap.set(u.id, u);
    u.aimAngle = u.angle;
    return u;
  }

  areaFree(cx: number, cz: number, w: number, h: number): boolean {
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) {
        if (this.grid.isBlocked(cx + i, cz + j)) return false;
      }
    }
    return true;
  }

  canPlace(kind: BuildingKind, cx: number, cz: number): boolean {
    const def = BUILDING_DEFS[kind];
    if (cx < 0 || cz < 0 || cx + def.w > this.grid.w || cz + def.h > this.grid.h) return false;
    return this.areaFree(cx, cz, def.w, def.h);
  }

  findFreeArea(cx: number, cz: number, w: number, h: number): { cx: number; cz: number } | null {
    if (this.areaFree(cx, cz, w, h)) return { cx, cz };
    for (let r = 1; r < 24; r++) {
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const x = cx + i;
          const z = cz + j;
          if (x < 0 || z < 0 || x + w > this.grid.w || z + h > this.grid.h) continue;
          if (this.areaFree(x, z, w, h)) return { cx: x, cz: z };
        }
      }
    }
    return null;
  }

  placeBuilding(kind: BuildingKind, team: Team, cx: number, cz: number, instant = false): Building | null {
    const def = BUILDING_DEFS[kind];
    if (!this.canPlace(kind, cx, cz)) return null;
    const fb = FACTION_BUILDINGS[kind];
    if (fb && this.factions[team] !== fb) return null;
    const b: Building = {
      id: nextId++, kind, team, cx, cz, w: def.w, h: def.h,
      x: (cx + def.w / 2) * CELL - HALF_W,
      z: (cz + def.h / 2) * CELL - HALF_H,
      hp: Math.round(def.hp * FACTIONS[this.factions[team]].buildingHpMult),
      maxHp: Math.round(def.hp * FACTIONS[this.factions[team]].buildingHpMult),
      underConstruction: !instant, buildTimer: instant ? 0 : def.buildTime,
      queue: [], queueTimer: 0, cooldown: 0, angle: 0, selected: false, alive: true, markedUntil: 0, onlineUntil: 0,
    };
    for (let i = 0; i < def.w; i++) {
      for (let j = 0; j < def.h; j++) this.grid.setBlocked(cx + i, cz + j, true);
    }
    this.buildings.push(b);
    this.buildingMap.set(b.id, b);
    if (kind === 'uplink' && this.superCd[team] > SUPER.chargeTime) this.superCd[team] = SUPER.chargeTime;
    if (kind === 'totem' && this.stormCd[team] > SUPER_STORM.chargeTime) this.stormCd[team] = SUPER_STORM.chargeTime;
    return b;
  }

  destroyBuilding(b: Building): void {
    if (!b.alive) return;
    b.alive = false;
    for (let i = 0; i < b.w; i++) {
      for (let j = 0; j < b.h; j++) this.grid.setBlocked(b.cx + i, b.cz + j, false);
    }
    this.buildingMap.delete(b.id);
    if (b.kind === 'uplink' && !this.buildings.some((o) => o.alive && o.team === b.team && o.kind === 'uplink')) {
      this.superCd[b.team] = 9999;
    }
    if (b.kind === 'totem' && !this.buildings.some((o) => o.alive && o.team === b.team && o.kind === 'totem')) {
      this.stormCd[b.team] = 9999;
    }
    this.events.onEvent?.(`${BUILDING_DEFS[b.kind].name} потерян`, 'warn');
  }

  // ── Экономика / производство ────────────────────────────────────────
  isDeficit(team: Team): boolean {
    return this.powerProduced[team] < this.powerConsumed[team];
  }

  queueUnit(b: Building, kind: UnitKind): boolean {
    const def = UNIT_DEFS[kind];
    if (!isActive(b)) return false;
    if (this.time < b.onlineUntil) return false; // здание отключено взломом
    const bdef = BUILDING_DEFS[b.kind];
    if (!bdef.trains || !bdef.trains.includes(kind)) return false;
    const fu = FACTION_UNITS[kind];
    if (fu && this.factions[b.team] !== fu) return false;
    if (b.queue.length >= 5) return false;
    if (this.credits[b.team] < def.cost) return false;
    this.credits[b.team] -= def.cost;
    b.queue.push(kind);
    b.queueTimer = 0;
    return true;
  }

  private recomputePower(): void {
    this.powerProduced = [0, 0];
    this.powerConsumed = [0, 0];
    for (const b of this.buildings) {
      if (!b.alive || b.underConstruction || this.time < b.onlineUntil) continue;
      const p = BUILDING_DEFS[b.kind].power;
      if (p >= 0) this.powerProduced[b.team] += p;
      else this.powerConsumed[b.team] += -p;
    }
  }

  // ── Обновление ──────────────────────────────────────────────────────
  update(dt: number): void {
    this.time += dt;
    if (this.time >= this.nextArchontAt) {
      this.fireArchontEvent();
      this.nextArchontAt = this.time + 180;
    }
    this.recomputePower();
    this.rebuildHash();

    for (const b of this.buildings) if (b.alive) this.updateBuilding(b, dt);
    for (const u of this.units) if (u.alive) this.updateUnit(u, dt);
    this.applySeparation();
    this.updateProjectiles(dt);
    this.updateSuper(dt);
    this.updateMines();
    this.updateTowers(dt);
    this.fogTimer += dt;
    if (this.fogTimer >= 0.4) {
      this.fogTimer = 0;
      this.updateFog();
    }

    this.cleanupTimer += dt;
    if (this.cleanupTimer > 0.5) {
      this.cleanupTimer = 0;
      if (this.units.some((u) => !u.alive)) this.units = this.units.filter((u) => u.alive);
      if (this.buildings.some((b) => !b.alive)) this.buildings = this.buildings.filter((b) => b.alive);
      if (this.projectiles.some((p) => !p.alive)) this.projectiles = this.projectiles.filter((p) => p.alive);
    }
  }

  // ── Туман войны ──────────────────────────────────────────────────────
  updateFog(): void {
    const fog = this.fog;
    for (let i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1;
    const stamp = (x: number, z: number, sight: number): void => {
      const r = sight / CELL;
      const c = this.grid.worldToCell(x, z);
      const x0 = Math.max(0, Math.floor(c.cx - r));
      const x1 = Math.min(GRID_W - 1, Math.ceil(c.cx + r));
      const z0 = Math.max(0, Math.floor(c.cz - r));
      const z1 = Math.min(GRID_H - 1, Math.ceil(c.cz + r));
      for (let cz = z0; cz <= z1; cz++) {
        const dz = cz - c.cz;
        for (let cx = x0; cx <= x1; cx++) {
          const dx = cx - c.cx;
          if (dx * dx + dz * dz <= r * r) fog[cz * GRID_W + cx] = 2;
        }
      }
    };
    for (const u of this.units) if (u.alive && u.team === TEAM_PLAYER) stamp(u.x, u.z, u.sight);
    for (const b of this.buildings) {
      if (b.alive && b.team === TEAM_PLAYER) stamp(b.x, b.z, BUILDING_DEFS[b.kind].sight ?? 15);
    }
    // «Видение» Архонта: выбранные зоны видны сквозь туман, пока действует таймер
    for (const rz of this.revealZones) if (this.time < rz.until) stamp(rz.x, rz.z, rz.r);
    if (this.revealZones.some((rz) => this.time >= rz.until)) {
      this.revealZones = this.revealZones.filter((rz) => this.time < rz.until);
    }
    // Обнаружение стелса: «Тень» видна, только если враг рядом
    const scratch = this.scratch;
    for (const u of this.units) {
      if (!u.alive || !u.stealth) continue;
      u.detected = false;
      this.hash.queryRadius(u.x, u.z, DETECT_RADIUS, scratch);
      for (const id of scratch) {
        const o = this.unitMap.get(id);
        // hash отдаёт соседей по клеткам — дистанция нужна точная
        if (o && o.alive && o.team !== u.team && dist(o.x, o.z, u.x, u.z) <= DETECT_RADIUS) {
          u.detected = true;
          break;
        }
      }
    }
    this.fogVersion++;
  }

  fogAt(x: number, z: number): number {
    const c = this.grid.worldToCell(x, z);
    if (!this.grid.inBounds(c.cx, c.cz)) return 0;
    return this.fog[c.cz * GRID_W + c.cx];
  }

  // ── Супероружие «Солнечный удар» ─────────────────────────────────────
  hasUplinkActive(team: Team): boolean {
    return this.buildings.some(
      (b) => b.alive && !b.underConstruction && this.time >= b.onlineUntil && b.team === team && b.kind === 'uplink',
    );
  }

  superReady(team: Team): boolean {
    return this.superCd[team] <= 0 && this.hasUplinkActive(team);
  }

  solarStrike(team: Team, x: number, z: number): boolean {
    if (!this.superReady(team)) return false;
    this.superCd[team] = SUPER.cooldown;
    this.pendingStrikes.push({ x, z, timer: SUPER.delay, team });
    this.events.onStrikeWarn?.(x, z);
    return true;
  }

  private updateSuper(dt: number): void {
    // Песчаная буря: заряд тотемов и таймер стихии
    for (const team of [TEAM_PLAYER, TEAM_ENEMY] as Team[]) {
      if (this.stormCd[team] <= 9000) this.stormCd[team] -= dt;
    }
    if (this.stormTimer > 0) {
      this.stormTimer -= dt;
      if (this.stormTimer <= 0) {
        this.stormTimer = 0;
        this.events.onEvent?.('Песчаная буря утихла — небо проясняется', 'info');
      }
    }
    for (const team of [TEAM_PLAYER, TEAM_ENEMY] as Team[]) {
      if (this.superCd[team] > 9000) continue;
      const before = this.superCd[team];
      this.superCd[team] -= dt;
      if (before > 0 && this.superCd[team] <= 0 && this.hasUplinkActive(team)) {
        this.events.onEvent?.(
          team === TEAM_PLAYER ? '«Солнечный удар» готов — орбита на связи' : 'Орбитальная группировка противника активна',
          'warn',
        );
      }
    }
    for (let i = this.pendingStrikes.length - 1; i >= 0; i--) {
      const st = this.pendingStrikes[i];
      st.timer -= dt;
      if (st.timer > 0) continue;
      this.pendingStrikes.splice(i, 1);
      this.applyStrike(st.x, st.z, st.team);
      this.events.onStrike?.(st.x, st.z);
    }
  }

  private applyStrike(x: number, z: number, team: Team): void {
    const enemy: Team = team === TEAM_PLAYER ? TEAM_ENEMY : TEAM_PLAYER;
    for (const u of this.units) {
      if (!u.alive || u.team !== enemy) continue;
      if (dist(u.x, u.z, x, z) < SUPER.radius + u.radius) this.damageUnit(u.id, SUPER.damageUnits);
    }
    for (const b of this.buildings) {
      if (!b.alive || b.team !== enemy) continue;
      const dx = Math.max(0, Math.abs(b.x - x) - (b.w * CELL) / 2);
      const dz = Math.max(0, Math.abs(b.z - z) - (b.h * CELL) / 2);
      if (Math.hypot(dx, dz) < SUPER.radius) this.damageBuilding(b.id, SUPER.damageBuildings);
    }
  }

  // ── Мины и песчаная буря ─────────────────────────────────────────────
  dropMine(team: Team, x: number, z: number): boolean {
    if (this.mines.length >= 160) return false;
    this.mines.push({ id: nextId++, x, z, team, armed: true });
    return true;
  }

  private updateMines(): void {
    const scratch = this.scratch;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (!m.armed) continue;
      this.hash.queryRadius(m.x, m.z, 4, scratch);
      let boom = false;
      for (const id of scratch) {
        const o = this.unitMap.get(id);
        if (!o || !o.alive || o.team === m.team || o.kind === 'drone' || UNIT_DEFS[o.kind].air) continue;
        if (dist(o.x, o.z, m.x, m.z) < 2.0 + o.radius) {
          boom = true;
          break;
        }
      }
      if (!boom) continue;
      this.mines.splice(i, 1);
      this.events.onDeath?.(m.x, 1, m.z, true);
      this.events.onHit?.(m.x, 1, m.z);
      for (const u of this.units) {
        if (!u.alive || u.team === m.team) continue;
        if (dist(u.x, u.z, m.x, m.z) < 3.4 + u.radius) this.damageUnit(u.id, 150);
      }
      for (const b of this.buildings) {
        if (!b.alive || b.team === m.team) continue;
        const dx = Math.max(0, Math.abs(b.x - m.x) - (b.w * CELL) / 2);
        const dz = Math.max(0, Math.abs(b.z - m.z) - (b.h * CELL) / 2);
        if (Math.hypot(dx, dz) < 3.4) this.damageBuilding(b.id, 90);
      }
    }
  }

  stormReady(team: Team): boolean {
    return (
      this.stormCd[team] <= 0 &&
      this.buildings.some((b) => b.alive && !b.underConstruction && this.time >= b.onlineUntil && b.team === team && b.kind === 'totem')
    );
  }

  castSandstorm(team: Team): boolean {
    if (!this.stormReady(team) || this.stormTimer > 0) return false;
    this.stormTimer = SUPER_STORM.duration;
    this.stormTeam = team;
    this.stormCd[team] = SUPER_STORM.cooldown;
    this.events.onEvent?.(
      team === TEAM_PLAYER ? 'Песчаная буря поднялась по вашему зову' : 'Противник поднял песчаную бурю!',
      'warn',
    );
    return true;
  }

  /** Пехота рядом со своим окопом защищена от урона вдвое. */
  /** Союзная «Эгида» рядом: общий щит на -30% урона (окопы и Эгида не складываются — разные фракции). */
  private aegisNear(u: Unit): boolean {
    for (const o of this.units) {
      if (!o.alive || o.team !== u.team || o.kind !== 'aegis') continue;
      if (dist(o.x, o.z, u.x, u.z) < 12) return true;
    }
    return false;
  }

  private inTrench(u: Unit): boolean {
    for (const b of this.buildings) {
      if (!b.alive || b.team !== u.team || b.kind !== 'trench') continue;
      if (dist(u.x, u.z, b.x, b.z) < 7) return true;
    }
    return false;
  }

  private rectDist(x: number, z: number, b: Building): number {
    const dx = Math.max(0, Math.abs(x - b.x) - (b.w * CELL) / 2);
    const dz = Math.max(0, Math.abs(z - b.z) - (b.h * CELL) / 2);
    return Math.hypot(dx, dz);
  }

  /** Взломщик растворился внутри здания: оно офлайн на 60 с; комбинат отдаёт Светоч. */
  /** «Цикада» взрывается при гибели: брызги по врагам вокруг (цепные реакции возможны). */
  private explodeBug(u: Unit): void {
    this.events.onHit?.(u.x, 1, u.z);
    for (const o of this.units) {
      if (!o.alive || o.team === u.team) continue;
      if (UNIT_DEFS[o.kind].air) continue; // взрыв «Цикады» — наземный
      if (dist(o.x, o.z, u.x, u.z) < 3.4 + o.radius) this.damageUnit(o.id, 60);
    }
  }

  private infiltrateBuilding(hacker: Unit, b: Building): void {
    hacker.alive = false;
    hacker.selected = false;
    this.unitMap.delete(hacker.id);
    b.onlineUntil = this.time + 60;
    const name = BUILDING_DEFS[b.kind].name;
    if (b.kind === 'refinery') {
      this.credits[hacker.team] += 1200;
      this.events.onEvent?.(`Взлом: ${name} перечисляет вам 1200 Светоча`, 'warn');
    } else {
      this.events.onEvent?.(`Взлом: ${name} отключён на 60 секунд`, 'warn');
    }
    this.events.onHit?.(b.x, 2, b.z);
  }

  private rebuildHash(): void {
    this.hash.clear();
    for (const u of this.units) {
      if (u.alive) this.hash.insert(u.id, u.x, u.z);
    }
  }

  private updateBuilding(b: Building, dt: number): void {
    if (b.underConstruction) {
      b.buildTimer -= dt;
      if (b.buildTimer <= 0) {
        b.underConstruction = false;
        this.events.onEvent?.(`${BUILDING_DEFS[b.kind].name} построен`, 'info');
      }
      return;
    }
    const def = BUILDING_DEFS[b.kind];

    if (this.time < b.onlineUntil) return; // взломано: производство и огонь молчат

    if (def.trains && b.queue.length > 0) {
      const kind = b.queue[0];
      const udef = UNIT_DEFS[kind];
      const speed = this.isDeficit(b.team) ? 0.5 : 1;
      b.queueTimer += dt * speed;
      if (b.queueTimer >= udef.buildTime) {
        b.queue.shift();
        b.queueTimer = 0;
        const pos = this.findSpawnAround(b);
        const u = this.spawnUnit(kind, b.team, pos.x, pos.z);
        if (u.kind === 'harvester') this.startHarvest(u);
        this.events.onEvent?.(`${udef.name} готов`, 'info');
      }
    }

    if (def.range && def.damage && def.fireRate) {
      b.cooldown -= dt;
      const target = this.nearestEnemyUnit(b.team, b.x, b.z, def.range);
      if (target) {
        b.angle = Math.atan2(target.x - b.x, target.z - b.z);
        if (b.cooldown <= 0) {
          b.cooldown = 1 / def.fireRate;
          this.fireProjectile(b.team, b.x, 2.4, b.z, target.id, -1, def.projectileSpeed ?? 70, def.damage);
          this.events.onShoot?.(b.x, b.z);
        }
      }
    }
  }

  private updateUnit(u: Unit, dt: number): void {
    u.cooldown = Math.max(0, u.cooldown - dt);
    if (u.mineCd > 0) u.mineCd -= dt;

    // Наводчик маркирует всё, что видит: следующий входящий урон по цели +50%
    if (u.kind === 'marker') {
      const scratchM = this.scratch;
      this.hash.queryRadius(u.x, u.z, u.sight, scratchM);
      for (const id of scratchM) {
        const o = this.unitMap.get(id);
        if (o && o.alive && o.team !== u.team && dist(o.x, o.z, u.x, u.z) <= u.sight) {
          o.markedUntil = this.time + 25;
        }
      }
      for (const b of this.buildings) {
        if (b.alive && b.team !== u.team && this.rectDist(u.x, u.z, b) <= u.sight) {
          b.markedUntil = this.time + 25;
        }
      }
    }
    switch (u.state) {
      case 'move':
        if (this.followFlow(u, dt)) {
          if (u.garrisonId >= 0 && !this.tryEnterTower(u)) u.garrisonId = -1; // успех: garrisonId остаётся — жильца ищут по нему
          if (u.state === 'move') u.state = 'idle';
        }
        break;
      case 'attackmove': {
        const t = u.damage > 0 ? this.acquireTarget(u) : null;
        if (t) this.engage(u, { kind: 'unit', id: t.id, x: t.x, z: t.z }, dt);
        else if (this.followFlow(u, dt)) u.state = 'idle';
        break;
      }
      case 'attack': {
        const t = this.resolveTarget(u);
        if (t && t.kind === 'unit') {
          const tu = this.unitMap.get(t.id);
          if (tu && tu.stealth && !tu.detected) {
            u.targetUnitId = -1;
            u.state = 'idle';
            break;
          }
        }
        if (t) this.engage(u, t, dt);
        else u.state = 'idle';
        break;
      }
      case 'harvest_go': {
        const node = this.nodes.find((n) => n.id === u.nodeId);
        if (!node || node.amount <= 0.01) {
          this.startHarvest(u);
          break;
        }
        u.tx = node.x;
        u.tz = node.z;
        if (dist(u.x, u.z, node.x, node.z) < 2.8) {
          u.state = 'harvest_gather';
          u.gatherTimer = 0;
        } else {
          this.followFlow(u, dt);
        }
        break;
      }
      case 'harvest_gather': {
        const node = this.nodes.find((n) => n.id === u.nodeId);
        if (!node || node.amount <= 0.01) {
          this.startHarvest(u);
          break;
        }
        const take = Math.min(ECON.harvestRate * FACTIONS[this.factions[u.team]].harvestMult * dt, node.amount, ECON.harvestCapacity - u.carry);
        u.carry += take;
        node.amount -= take;
        if (u.carry >= ECON.harvestCapacity - 0.01 || node.amount <= 0.01) {
          u.state = 'harvest_return';
          if (!this.assignHome(u)) u.state = 'idle';
        }
        break;
      }
      case 'harvest_return': {
        const home = this.buildingMap.get(u.homeId);
        if (!home || !home.alive) {
          if (!this.assignHome(u)) {
            u.state = 'idle';
            break;
          }
        }
        const h = this.buildingMap.get(u.homeId);
        if (!h) break;
        u.tx = h.x;
        u.tz = h.z;
        const rdx = Math.max(0, Math.abs(u.x - h.x) - (h.w * CELL) / 2);
        const rdz = Math.max(0, Math.abs(u.z - h.z) - (h.h * CELL) / 2);
        if (Math.hypot(rdx, rdz) < 2.0) {
          this.credits[u.team] += u.carry * (u.team === TEAM_ENEMY ? this.enemyCreditMul : 1);
          this.events.onDeliver?.(u.carry);
          u.carry = 0;
          this.startHarvest(u);
        } else {
          this.followFlow(u, dt);
        }
        break;
      }
      case 'idle': {
        let engaged = false;
        if (u.damage > 0) {
          const t = this.acquireTarget(u);
          if (t) {
            this.engage(u, { kind: 'unit', id: t.id, x: t.x, z: t.z }, dt);
            engaged = true;
          }
        }
        if (!engaged) this.patrolDrone(u);
        break;
      }
    }
  }

  // ── Движение ────────────────────────────────────────────────────────
  private followFlow(u: Unit, dt: number): boolean {
    // Воздух: летим по прямой к цели — скалы, здания и мины внизу не помеха
    if (UNIT_DEFS[u.kind].air) {
      this.moveToward(u, u.tx, u.tz, dt);
      return dist(u.x, u.z, u.tx, u.tz) < 1.5;
    }
    // Пересчёт поля, если цель уехала далеко от той, для которой оно считалось
    // (иначе устаревшее поле уводит юнита к старой цели — напр., сборщик на обратном пути).
    if (!u.flow || Math.abs(u.flowTx - u.tx) > 6 || Math.abs(u.flowTz - u.tz) > 6) {
      u.flow = new FlowField(this.grid);
      u.flow.compute(u.tx, u.tz);
      u.flowTx = u.tx;
      u.flowTz = u.tz;
    }
    const next = u.flow.dir(u.x, u.z);
    if (next) {
      // Персональный боковой сдвиг путевой точки: ломает симметрию «нос к носу»
      // в дверных проходах (очередь сборщиков к комбинату, колонны в ущельях).
      const dx = next.x - u.x;
      const dz = next.z - u.z;
      const dl = Math.hypot(dx, dz) || 1;
      const lane = ((((u.id * 1103515245 + 12345) >>> 0) % 1000) / 1000 - 0.5) * 1.8;
      this.moveToward(u, next.x + (-dz / dl) * lane, next.z + (dx / dl) * lane, dt);
    } else this.moveToward(u, u.tx, u.tz, dt);
    if (dist(u.x, u.z, u.tx, u.tz) < 1.5) {
      u.flow = null;
      return true;
    }
    return false;
  }

  private moveToward(u: Unit, tx: number, tz: number, dt: number): void {
    const dx = tx - u.x;
    const dz = tz - u.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-4) return;
    const stormSlow = this.stormTimer > 0 && u.team !== this.stormTeam ? 0.55 : 1;
    const step = Math.min(d, u.speed * stormSlow * dt);
    u.x += (dx / d) * step;
    u.z += (dz / d) * step;
    u.angle = Math.atan2(dx, dz);
  }

  private applySeparation(): void {
    const scratch = this.scratch;
    for (const u of this.units) {
      if (!u.alive || u.state === 'garrisoned') continue; // жильцы башен не толкаются
      this.hash.queryRadius(u.x, u.z, 4, scratch);
      for (const id of scratch) {
        if (id === u.id) continue;
        const o = this.unitMap.get(id);
        if (!o || !o.alive || o.state === 'garrisoned') continue;
        const dx = u.x - o.x;
        const dz = u.z - o.z;
        const d = Math.hypot(dx, dz);
        const min = u.radius + o.radius + 0.12;
        if (d > 1e-4 && d < min) {
          const push = (min - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          u.x += nx * push;
          u.z += nz * push;
          o.x -= nx * push;
          o.z -= nz * push;
        }
      }
    }
  }

  // ── Бой ─────────────────────────────────────────────────────────────
  private acquireTarget(u: Unit): Unit | null {
    let best: Unit | null = null;
    let bestD = u.sight * u.sight;
    const scratch = this.scratch;
    this.hash.queryRadius(u.x, u.z, u.sight, scratch);
    for (const id of scratch) {
      const o = this.unitMap.get(id);
      if (!o || !o.alive || o.team === u.team) continue;
      if (o.stealth && !o.detected) continue;
      // Наземные не видят небо; ПВО и авиация видят всех
      if (UNIT_DEFS[o.kind].air && !this.canHitAir(u)) continue;
      const d2 = dist2(u.x, u.z, o.x, o.z);
      if (d2 < bestD) {
        bestD = d2;
        best = o;
      }
    }
    return best;
  }

  private nearestEnemyUnit(team: Team, x: number, z: number, range: number): Unit | null {
    let best: Unit | null = null;
    let bestD = range * range;
    for (const o of this.units) {
      if (!o.alive || o.team === team) continue;
      if (o.stealth && !o.detected) continue;
      if (UNIT_DEFS[o.kind].air) continue; // турель наземная — до неба не достаёт
      const d2 = dist2(x, z, o.x, o.z);
      if (d2 < bestD) {
        bestD = d2;
        best = o;
      }
    }
    return best;
  }

  private resolveTarget(u: Unit): { kind: 'unit' | 'building'; id: number; x: number; z: number } | null {
    if (u.targetUnitId >= 0) {
      const t = this.unitMap.get(u.targetUnitId);
      if (t && t.alive) return { kind: 'unit', id: t.id, x: t.x, z: t.z };
      u.targetUnitId = -1;
    }
    if (u.targetBuildingId >= 0) {
      const t = this.buildingMap.get(u.targetBuildingId);
      if (t && t.alive) return { kind: 'building', id: t.id, x: t.x, z: t.z };
      u.targetBuildingId = -1;
    }
    return null;
  }

  private engage(
    u: Unit,
    t: { kind: 'unit' | 'building'; id: number; x: number; z: number },
    dt: number,
  ): void {
    if (t.kind === 'unit') {
      const tu0 = this.unitMap.get(t.id);
      if (tu0 && UNIT_DEFS[tu0.kind].air && !this.canHitAir(u)) return; // нечем стрелять по небу
    }
    if (u.kind === 'hacker' && t.kind === 'building') {
      const b = this.buildingMap.get(t.id);
      if (!b || !b.alive) return;
      if (isActive(b) && this.rectDist(u.x, u.z, b) < 2.6) {
        this.infiltrateBuilding(u, b);
        return;
      }
      u.tx = b.x;
      u.tz = b.z;
      this.followFlow(u, dt);
      return;
    }
    const d = dist(u.x, u.z, t.x, t.z);
    if (d <= u.range) {
      u.aimAngle = Math.atan2(t.x - u.x, t.z - u.z);
      u.angle = Math.atan2(t.x - u.x, t.z - u.z);
      if (u.cooldown <= 0 && u.damage > 0) {
        const stormSlow = this.stormTimer > 0 && u.team !== this.stormTeam ? 1.8 : 1;
        u.cooldown = (1 / u.fireRate) * stormSlow;
        const sy = UNIT_DEFS[u.kind].air ? AIR_Y : 1.2;
        const tgt = t.kind === 'unit' ? this.unitMap.get(t.id) : undefined;
        const dmg = this.shotDamage(u, !!tgt && !!UNIT_DEFS[tgt.kind].air);
        if (t.kind === 'unit') this.fireProjectile(u.team, u.x, sy, u.z, t.id, -1, u.projectileSpeed, dmg, u.kind, u.id);
        else this.fireProjectile(u.team, u.x, sy, u.z, -1, t.id, u.projectileSpeed, dmg, u.kind, u.id);
        this.events.onShoot?.(u.x, u.z);
      }
    } else {
      u.tx = t.x;
      u.tz = t.z;
      this.followFlow(u, dt);
    }
  }

  fireProjectile(
    team: Team, x: number, y: number, z: number,
    targetUnitId: number, targetBuildingId: number,
    speed: number, damage: number, srcKind?: UnitKind, srcId?: number,
  ): void {
    if (this.projectiles.length >= MAX_PROJECTILES) return;
    this.projectiles.push({
      id: nextId++, x, y, z, targetUnitId, targetBuildingId, speed, damage, team, alive: true, srcKind, srcId,
    });
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      let tx = 0;
      let ty = 0;
      let tz = 0;
      let ok = false;
      if (p.targetUnitId >= 0) {
        const u = this.unitMap.get(p.targetUnitId);
        if (u && u.alive) {
          tx = u.x; ty = UNIT_DEFS[u.kind].air ? AIR_Y : 1.0; tz = u.z; ok = true;
        }
      } else {
        const b = this.buildingMap.get(p.targetBuildingId);
        if (b && b.alive) {
          tx = b.x; ty = 1.6; tz = b.z; ok = true;
        }
      }
      if (!ok) {
        p.alive = false;
        continue;
      }
      const dx = tx - p.x;
      const dy = ty - p.y;
      const dz = tz - p.z;
      const d = Math.hypot(dx, dy, dz);
      const step = p.speed * dt;
      if (d <= step + 0.4) {
        if (p.targetUnitId >= 0) this.damageUnit(p.targetUnitId, p.damage, p.srcId);
        else {
          const mult = p.srcKind ? (UNIT_DEFS[p.srcKind].antiBuilding ?? 1) : 1;
          this.damageBuilding(p.targetBuildingId, p.damage * mult, p.srcId);
        }
        p.alive = false;
        this.events.onHit?.(tx, ty, tz);
      } else {
        p.x += (dx / d) * step;
        p.y += (dy / d) * step;
        p.z += (dz / d) * step;
      }
    }
  }

  /** Рой Коалиции: свободный дрон сам уходит патрулировать кольцо вокруг штаба. */
  private patrolDrone(u: Unit): void {
    if (u.kind !== 'drone' || u.selected || this.factions[u.team] !== 'coalition') return;
    if (u.cooldown > 0) return;
    const hq = this.buildings.find((b) => b.team === u.team && b.kind === 'hq' && b.alive);
    if (!hq) return;
    u.cooldown = 7;
    const ring = 26 + (u.id % 3) * 8;
    const a = u.id * 1.37 + Math.floor(this.time / 9) * 2.1;
    u.tx = hq.x + Math.cos(a) * ring;
    u.tz = hq.z + Math.sin(a) * ring;
    u.flow = null;
    u.state = 'move';
    u.targetUnitId = -1;
    u.targetBuildingId = -1;
  }

  private swarmCount(u: Unit): number {
    let n = 0;
    for (const o of this.units) {
      if (o.alive && o.team === u.team && o.kind === 'drone' && dist(o.x, o.z, u.x, u.z) <= 12) n++;
    }
    return n;
  }

  canGarrison(kind: UnitKind): boolean {
    return kind === 'rifleman' || kind === 'stalker' || kind === 'saboteur' || kind === 'hacker' || kind === 'marker';
  }

  ejectFromTower(u: Unit): void {
    const t = this.towers.find((tw) => tw.id === u.garrisonId);
    if (t) t.occupants = t.occupants.filter((id) => id !== u.id);
    u.garrisonId = -1;
    if (u.state === 'garrisoned') u.state = 'idle';
    u.flow = null;
  }

  /** Приказ занять башню: пехота идёт внутрь, остальные — просто к башне. */
  issueGarrison(units: Unit[], towerId: number): void {
    const t = this.towers.find((tw) => tw.id === towerId);
    if (!t) return;
    const foot = units.filter((u) => u.alive && this.canGarrison(u.kind));
    const rest = units.filter((u) => u.alive && !this.canGarrison(u.kind));
    if (rest.length > 0) this.issueMove(rest, t.x, t.z, false);
    for (const u of foot) {
      if (u.state === 'garrisoned') this.ejectFromTower(u);
      u.garrisonId = towerId;
    }
    if (foot.length > 0) this.issueMove(foot, t.x, t.z, false);
  }

  private tryEnterTower(u: Unit): boolean {
    const t = this.towers.find((tw) => tw.id === u.garrisonId);
    if (!t) return false;
    if (t.occupants.length >= TOWER_SLOTS) return false;
    if (t.occupants.length > 0 && t.owner !== u.team) return false; // чужих жильцов не вытесняют
    if (t.occupants.length === 0) t.owner = u.team; // пустая башня переходит новому хозяину
    t.occupants.push(u.id);
    u.x = t.x;
    u.z = t.z;
    u.state = 'garrisoned';
    u.targetUnitId = -1;
    u.targetBuildingId = -1;
    return true;
  }

  pickTower(x: number, z: number): WatchTower | null {
    let best: WatchTower | null = null;
    let bd = 3.6 * 3.6;
    for (const t of this.towers) {
      const d2 = dist2(x, z, t.x, t.z);
      if (d2 < bd) {
        bd = d2;
        best = t;
      }
    }
    return best;
  }

  private updateTowers(dt: number): void {
    for (const t of this.towers) {
      if (t.occupants.some((id) => !this.unitMap.has(id))) {
        t.occupants = t.occupants.filter((id) => this.unitMap.has(id));
      }
      if (t.occupants.length === 0 || (t.owner !== 0 && t.owner !== 1)) continue;
      t.cooldown -= dt;
      if (t.cooldown > 0) continue;
      const team = t.owner as Team;
      const target = this.nearestEnemyUnit(team, t.x, t.z, TOWER_RANGE);
      if (!target) continue;
      t.cooldown = 1.0;
      const src = this.unitMap.get(t.occupants[0]);
      const dmg = 6 + t.occupants.length * 3; // чем полнее гарнизон, тем тяжелее огонь
      this.fireProjectile(team, t.x, 5.2, t.z, target.id, -1, 95, dmg, src?.kind, t.occupants[0]);
      this.events.onShoot?.(t.x, t.z);
    }
  }

  /** Полный снапшот мира для сохранения миссии (FlowField и снаряды не хранятся — пересчитаются). */
  serialize(): unknown {
    return {
      time: this.time,
      credits: [...this.credits],
      factions: [...this.factions],
      difficulty: this.difficulty,
      enemyCreditMul: this.enemyCreditMul,
      enemyStartBonus: this.enemyStartBonus,
      superCd: [...this.superCd],
      stormCd: [...this.stormCd],
      stormTimer: this.stormTimer,
      stormTeam: this.stormTeam,
      archontStage: this.archontStage,
      nextArchontAt: this.nextArchontAt,
      pendingStrikes: this.pendingStrikes.map((s) => ({ ...s })),
      revealZones: this.revealZones.map((z) => ({ ...z })),
      pendingArchont: [...this.pendingArchont],
      fog: Array.from(this.fog),
      rocks: this.rocks.map((r) => ({ ...r })),
      nodes: this.nodes.map((n) => ({ ...n })),
      mines: this.mines.map((m) => ({ ...m })),
      towers: this.towers.map((t) => ({ ...t, occupants: [...t.occupants] })),
      units: this.units.filter((u) => u.alive).map((u) => ({
        id: u.id, kind: u.kind, team: u.team, x: u.x, z: u.z, angle: u.angle,
        hp: u.hp, maxHp: u.maxHp, speed: u.speed, radius: u.radius, range: u.range,
        damage: u.damage, fireRate: u.fireRate, projectileSpeed: u.projectileSpeed, sight: u.sight,
        state: u.state === 'garrisoned' ? 'garrisoned' : u.state,
        tx: u.tx, tz: u.tz, targetUnitId: u.targetUnitId, targetBuildingId: u.targetBuildingId,
        nodeId: u.nodeId, homeId: u.homeId, cooldown: u.cooldown, carry: u.carry,
        gatherTimer: u.gatherTimer, stealth: u.stealth, detected: u.detected, mineCd: u.mineCd,
        markedUntil: u.markedUntil, garrisonId: u.garrisonId, aimAngle: u.aimAngle, kills: u.kills, rank: u.rank,
        holdPosition: u.holdPosition,
      })),
      buildings: this.buildings.filter((b) => b.alive).map((b) => ({
        id: b.id, kind: b.kind, team: b.team, cx: b.cx, cz: b.cz, w: b.w, h: b.h, x: b.x, z: b.z,
        hp: b.hp, maxHp: b.maxHp, underConstruction: b.underConstruction, buildTimer: b.buildTimer,
        queue: [...b.queue], markedUntil: b.markedUntil, onlineUntil: b.onlineUntil,
        queueTimer: b.queueTimer, cooldown: b.cooldown, angle: b.angle,
      })),
    };
  }

  deserialize(data: ReturnType<World['serialize']>): void {
    const d = data as {
      time: number; credits: number[]; factions: FactionId[]; difficulty: Difficulty;
      enemyCreditMul: number; enemyStartBonus: number; superCd: number[]; stormCd: number[];
      stormTimer: number; stormTeam: Team; archontStage: number; nextArchontAt: number;
      pendingStrikes: { x: number; z: number; timer: number; team: Team }[];
      revealZones: { x: number; z: number; r: number; until: number }[];
      pendingArchont: string[]; fog: number[];
      rocks: { x: number; z: number; s: number; r: number }[];
      nodes: ResourceNode[]; mines: Mine[]; towers: WatchTower[];
      units: Record<string, unknown>[]; buildings: Record<string, unknown>[];
    };
    this.grid = new Grid();
    this.rocks = d.rocks.map((r) => ({ ...r }));
    for (const r of this.rocks) {
      const c = this.grid.worldToCell(r.x, r.z);
      this.grid.setBlocked(c.cx, c.cz, true);
    }
    this.buildings = d.buildings.map((raw) => {
      const b = raw as unknown as Building;
      const copy: Building = { ...b, queue: [...b.queue], selected: false, alive: true };
      for (let i = 0; i < copy.w; i++)
        for (let j = 0; j < copy.h; j++) this.grid.setBlocked(copy.cx + i, copy.cz + j, true);
      return copy;
    });
    this.buildingMap = new Map(this.buildings.map((b) => [b.id, b]));
    this.units = d.units.map((raw) => {
      const u = raw as unknown as Unit;
      const copy: Unit = {
        ...u, selected: false, alive: true, flow: null, flowTx: u.tx, flowTz: u.tz,
      };
      return copy;
    });
    this.unitMap = new Map(this.units.map((u) => [u.id, u]));
    this.nodes = d.nodes.map((n) => ({ ...n }));
    this.mines = d.mines.map((m) => ({ ...m }));
    const aliveIds = new Set(this.units.map((u) => u.id));
    this.towers = d.towers.map((t) => ({
      ...t,
      occupants: t.occupants.filter((id) => aliveIds.has(id)),
    }));
    this.projectiles = [];
    this.time = d.time;
    this.credits = [...d.credits];
    this.factions = [...d.factions];
    this.difficulty = d.difficulty;
    this.enemyCreditMul = d.enemyCreditMul;
    this.enemyStartBonus = d.enemyStartBonus;
    this.superCd = [...d.superCd];
    this.stormCd = [...d.stormCd];
    this.stormTimer = d.stormTimer;
    this.stormTeam = d.stormTeam;
    this.archontStage = d.archontStage;
    this.nextArchontAt = d.nextArchontAt;
    this.pendingStrikes = d.pendingStrikes.map((s) => ({ ...s }));
    this.revealZones = d.revealZones.map((z) => ({ ...z }));
    this.pendingArchont = [...d.pendingArchont];
    if (d.fog.length === this.fog.length) this.fog.set(d.fog);
    this.fogVersion++;
    this.cleanupTimer = 0;
    this.fogTimer = 99; // туман пересчитается на первом же тике
    let maxId = 0;
    for (const u of this.units) maxId = Math.max(maxId, u.id);
    for (const b of this.buildings) maxId = Math.max(maxId, b.id);
    for (const n of this.nodes) maxId = Math.max(maxId, n.id);
    for (const m of this.mines) maxId = Math.max(maxId, m.id);
    for (const t of this.towers) maxId = Math.max(maxId, t.id);
    if (maxId >= nextId) nextId = maxId + 1;
  }

  damageMulFor(u: Unit): number {
    return RANK_DMG_MUL[u.rank] ?? 1;
  }

  isAirKind(kind: UnitKind): boolean {
    return !!UNIT_DEFS[kind].air;
  }

  canHitAir(u: Unit): boolean {
    const d = UNIT_DEFS[u.kind];
    return !!d.antiAir || !!d.air;
  }

  /** Урон выстрела: ранг + специализация (ПВО по наземным целям — четверть урона). */
  shotDamage(u: Unit, targetAir: boolean): number {
    let dmg = u.damage * this.damageMulFor(u);
    if (UNIT_DEFS[u.kind].antiAir && !targetAir) dmg *= 0.25;
    // Рой: три и больше дрона Коалиции рядом — скоординированный огонь +30%
    if (u.kind === 'drone' && this.factions[u.team] === 'coalition' && this.swarmCount(u) >= 3) dmg *= 1.3;
    return dmg;
  }

  /** Засчитать убийство стрелявшему: повышение ранга даёт +HP и +урон. */
  awardKill(id: number): void {
    const a = this.unitMap.get(id);
    if (!a || !a.alive) return;
    a.kills++;
    const nr = rankForKills(a.kills);
    if (nr > a.rank) {
      a.rank = nr;
      const add = Math.round(a.maxHp * RANK_HP_BONUS);
      a.maxHp += add;
      a.hp += add;
      this.events.onEvent?.(`${UNIT_DEFS[a.kind].name}: звание «${RANK_NAMES[a.rank]}»!`, 'info');
    }
  }

  /** Событие Архонта: echo (дары), surge (буря), reveal (видение), blackout (отключение). */
  fireArchontEvent(kind?: string): void {
    const kinds = ['echo', 'surge', 'reveal', 'blackout'];
    const k = kind ?? kinds[this.archontStage % kinds.length];
    this.archontStage++;
    if (k === 'echo') {
      this.credits[TEAM_PLAYER] += 700;
      this.credits[TEAM_ENEMY] += 400;
    } else if (k === 'surge') {
      this.stormTimer = Math.max(this.stormTimer, 12);
      this.stormTeam = Math.random() < 0.5 ? TEAM_PLAYER : TEAM_ENEMY;
    } else if (k === 'reveal') {
      const hq = this.buildings.find((b) => b.team === TEAM_ENEMY && b.kind === 'hq' && b.alive);
      if (hq) this.revealZones.push({ x: hq.x, z: hq.z, r: 42, until: this.time + 20 });
    } else if (k === 'blackout') {
      const cands = this.buildings.filter((b) => b.team === TEAM_ENEMY && b.alive && b.kind !== 'hq');
      if (cands.length > 0) {
        const b = cands[Math.floor(Math.random() * cands.length)];
        b.onlineUntil = Math.max(b.onlineUntil, this.time + 30);
      }
    }
    this.pendingArchont.push(k);
  }

  damageUnit(id: number, dmg: number, killerId = -1): void {
    const u = this.unitMap.get(id);
    if (!u || !u.alive) return;
    if (this.time < u.markedUntil) dmg *= 1.5; // цель подсвечена наводчиком
    if (!UNIT_DEFS[u.kind].vehicle && this.inTrench(u)) dmg *= 0.5; // окоп прикрывает пехоту
    if (this.aegisNear(u)) dmg *= 0.7; // поле «Эгиды» режет урон своим
    u.hp -= dmg;
    if (u.hp <= 0) {
      u.alive = false;
      this.unitMap.delete(id);
      if (killerId >= 0) this.awardKill(killerId);
      this.events.onDeath?.(u.x, 1, u.z, u.kind !== 'rifleman');
      if (u.kind === 'bug') this.explodeBug(u);
    }
  }

  damageBuilding(id: number, dmg: number, killerId = -1): void {
    const b = this.buildingMap.get(id);
    if (!b || !b.alive) return;
    if (this.time < b.markedUntil) dmg *= 1.5; // цель подсвечена наводчиком
    b.hp -= dmg;
    if (b.hp <= 0) {
      this.events.onDeath?.(b.x, 2, b.z, true);
      this.destroyBuilding(b);
      if (killerId >= 0) this.awardKill(killerId);
    }
  }

  // ── Приказы ─────────────────────────────────────────────────────────
  issueMove(units: Unit[], x: number, z: number, attackmove = false): void {
    const ff = new FlowField(this.grid);
    ff.compute(x, z);
    for (const u of units) {
      if (!u.alive) continue;
      if (u.state === 'garrisoned') this.ejectFromTower(u);
      u.state = attackmove ? 'attackmove' : 'move';
      u.tx = x;
      u.tz = z;
      u.flow = ff;
      u.flowTx = x;
      u.flowTz = z;
      u.targetUnitId = -1;
      u.targetBuildingId = -1;
      u.holdPosition = false;
    }
  }

  issueAttack(units: Unit[], targetUnitId: number, targetBuildingId: number): void {
    for (const u of units) {
      if (!u.alive) continue;
      if (u.state === 'garrisoned') this.ejectFromTower(u);
      u.state = 'attack';
      u.targetUnitId = targetUnitId;
      u.targetBuildingId = targetBuildingId;
      u.flow = null;
    }
  }

  stop(units: Unit[]): void {
    for (const u of units) {
      if (!u.alive) continue;
      if (u.state === 'garrisoned') this.ejectFromTower(u);
      u.state = 'idle';
      u.flow = null;
      u.targetUnitId = -1;
      u.targetBuildingId = -1;
      if (u.kind === 'minelayer' && u.mineCd <= 0 && this.dropMine(u.team, u.x, u.z)) u.mineCd = 2.5;
    }
  }

  // ── Выбор / запросы ─────────────────────────────────────────────────
  pickUnit(x: number, z: number, team?: Team): Unit | null {
    let best: Unit | null = null;
    let bestD = Infinity;
    for (const u of this.units) {
      if (!u.alive) continue;
      if (team !== undefined && u.team !== team) continue;
      const d2 = dist2(x, z, u.x, u.z);
      const r = Math.max(2.5, u.radius + 1.2);
      if (d2 < r * r && d2 < bestD) {
        best = u;
        bestD = d2;
      }
    }
    return best;
  }

  pickBuilding(x: number, z: number, team?: Team): Building | null {
    for (const b of this.buildings) {
      if (!b.alive) continue;
      if (team !== undefined && b.team !== team) continue;
      const hw = (b.w * CELL) / 2;
      const hh = (b.h * CELL) / 2;
      if (Math.abs(x - b.x) <= hw && Math.abs(z - b.z) <= hh) return b;
    }
    return null;
  }

  unitsInRect(x1: number, z1: number, x2: number, z2: number, team?: Team): Unit[] {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    const out: Unit[] = [];
    for (const u of this.units) {
      if (!u.alive) continue;
      if (team !== undefined && u.team !== team) continue;
      if (u.x >= minX && u.x <= maxX && u.z >= minZ && u.z <= maxZ) out.push(u);
    }
    return out;
  }

  // ── Добыча ──────────────────────────────────────────────────────────
  nearestNode(x: number, z: number): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bestD = Infinity;
    for (const n of this.nodes) {
      if (n.amount <= 0.01) continue;
      const d2 = dist2(x, z, n.x, n.z);
      if (d2 < bestD) {
        bestD = d2;
        best = n;
      }
    }
    return best;
  }

  assignHome(u: Unit): boolean {
    let best: Building | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (!b.alive || b.team !== u.team) continue;
      const def = BUILDING_DEFS[b.kind];
      if (!def.dropoff) continue;
      const d2 = dist2(u.x, u.z, b.x, b.z);
      if (d2 < bestD) {
        bestD = d2;
        best = b;
      }
    }
    if (!best) return false;
    u.homeId = best.id;
    return true;
  }

  startHarvest(u: Unit): void {
    const node = this.nearestNode(u.x, u.z);
    if (!node) {
      u.state = 'idle';
      u.nodeId = -1;
      return;
    }
    if (!this.assignHome(u)) {
      u.state = 'idle';
      return;
    }
    u.nodeId = node.id;
    u.tx = node.x;
    u.tz = node.z;
    u.state = 'harvest_go';
  }

  private findSpawnAround(b: Building): { x: number; z: number } {
    for (let r = 1; r < 10; r++) {
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const cx = b.cx + i;
          const cz = b.cz + j;
          if (this.areaFree(cx, cz, 1, 1)) {
            const w = this.grid.cellToWorld(cx, cz);
            return { x: w.x + rand(-0.4, 0.4), z: w.z + rand(-0.4, 0.4) };
          }
        }
      }
    }
    return { x: b.x, z: b.z + (b.h * CELL) / 2 + 2 };
  }

  // ── Стартовая расстановка ───────────────────────────────────────────
  setup(): void {
    for (const team of [TEAM_PLAYER, TEAM_ENEMY] as Team[]) {
      this.credits[team] += FACTIONS[this.factions[team]].startBonus ?? 0;
    }
    this.credits[TEAM_ENEMY] = Math.max(0, this.credits[TEAM_ENEMY] + this.enemyStartBonus);
    this.archontStage = 0;
    this.nextArchontAt = this.time + 100;
    this.pendingArchont = [];
    this.revealZones = [];
    const nodeSpots: [number, number][] = [
      [-70, 70], [-58, 92], [-84, 58],
      [70, -70], [58, -92], [84, -58],
      [0, 0], [24, -18], [-24, 18], [0, 34], [-6, -40], [40, 20], [-40, -20],
      [52, 48], [-52, -48], [10, 74],
    ];

    // Скалы
    const baseP = this.grid.worldToCell(-95, 95);
    const baseE = this.grid.worldToCell(95, -95);
    let placed = 0;
    let guard = 0;
    while (placed < 60 && guard++ < 4000) {
      const cx = randInt(10, this.grid.w - 10);
      const cz = randInt(10, this.grid.h - 10);
      if (Math.abs(cx - baseP.cx) < 24 && Math.abs(cz - baseP.cz) < 24) continue;
      if (Math.abs(cx - baseE.cx) < 24 && Math.abs(cz - baseE.cz) < 24) continue;
      const wpos = this.grid.cellToWorld(cx, cz);
      if (nodeSpots.some(([nx, nz]) => dist2(nx, nz, wpos.x, wpos.z) < 100)) continue;
      this.grid.setBlocked(cx, cz, true);
      this.rocks.push({ x: wpos.x, z: wpos.z, s: rand(0.8, 2.4), r: rand(0, Math.PI) });
      placed++;
    }

    // Узлы Светоча
    for (const [x, z] of nodeSpots) {
      this.nodes.push({ id: nextId++, x, z, amount: ECON.nodeAmount, maxAmount: ECON.nodeAmount });
    }

    // Базы
    this.buildBase(TEAM_PLAYER, baseP.cx, baseP.cz);
    this.buildBase(TEAM_ENEMY, baseE.cx, baseE.cz);

    // Сторожевые башни: нейтральные точки силы у центра и флангов
    this.towers = [];
    const towerSpots: [number, number][] = [[18, -6], [-18, 6], [6, 18], [-6, -18], [36, 28], [-36, -28]];
    for (const [tx, tz] of towerSpots) {
      const c = this.grid.worldToCell(tx, tz);
      const free = this.grid.nearestFree(c.cx, c.cz);
      const pos = this.grid.cellToWorld(free.cx, free.cz);
      this.towers.push({ id: nextId++, x: pos.x, z: pos.z, owner: -1, occupants: [], cooldown: 0 });
    }
    this.updateFog();
  }

  private buildBase(team: Team, cx: number, cz: number): void {
    const put = (kind: BuildingKind, dx: number, dz: number): Building | null => {
      const def = BUILDING_DEFS[kind];
      let px = cx + dx;
      let pz = cz + dz;
      if (!this.canPlace(kind, px, pz)) {
        const f = this.findFreeArea(px, pz, def.w, def.h);
        if (!f) return null;
        px = f.cx;
        pz = f.cz;
      }
      return this.placeBuilding(kind, team, px, pz, true);
    };
    put('hq', 0, 0);
    put('refinery', 6, -3);
    put('power', -5, 6);
    put('barracks', 3, 6);
    put('factory', 8, 4);
    put('turret', -7, -7);
    put('turret', 9, 9);

    const c = this.grid.cellToWorld(cx, cz);
    for (let i = 0; i < 4; i++) this.spawnUnit('rifleman', team, c.x + rand(-7, 7), c.z + rand(-7, 7));
    this.spawnUnit('apc', team, c.x + rand(-8, 8), c.z + rand(6, 10));
    for (let i = 0; i < 2; i++) {
      const h = this.spawnUnit('harvester', team, c.x + rand(-6, 6), c.z + rand(6, 10));
      this.startHarvest(h);
    }

    // Стартовый отряд по фракции
    const fac = this.factions[team];
    if (fac === 'helios') {
      this.spawnUnit('drone', team, c.x + 10, c.z - 6);
    } else if (fac === 'coalition') {
      this.spawnUnit('minelayer', team, c.x - 8, c.z + 6);
    } else {
      this.spawnUnit('stalker', team, c.x + 6, c.z + 4);
      this.spawnUnit('stalker', team, c.x - 6, c.z + 5);
    }
  }

  emit(msg: string, kind: 'info' | 'warn' | 'radio' = 'info'): void {
    this.events.onEvent?.(msg, kind);
  }
}

