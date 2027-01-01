// Симуляция: экономика (Роса и Смола), добыча, производство, боевые порядки,
// аура и способность Муравья-бульдога, перехват звена пчёл и ИИ.
// Фиксированный шаг 1/30 с, таймеры только на dt, без setTimeout/setInterval.

import {
  FIXED_DT, MAP_W, MAP_H, TILE, WORLD_W, WORLD_H, PLAY_W, PLAY_H, AIR_LIFT, RADIUS,
  UNIT, BUILDING, FACTION, MESSAGE, RES, START_DEW, START_AMBER,
  WAVE_INTERVAL, AI_INTERVAL, damage
} from './config.js';
import { createWorld, buildTerrainCanvas, isPassableTile, idx } from './world.js';
import { AUDIO } from './audio.js';

export const SIM = {
  world: null,
  playerFaction: 'termite',
  enemyFaction: 'ant',
  units: [],
  buildings: [],
  projectiles: [],
  effects: [],
  selected: [],
  groups: { 1: [], 2: [], 3: [] },
  res: { player: { dew: START_DEW, amber: START_AMBER }, enemy: { dew: START_DEW, amber: START_AMBER } },
  place: null,
  time: 0,
  aiTimer: 0,
  waveTimer: WAVE_INTERVAL,
  nextId: 1,
  pathVersion: 0,
  outcome: null,
  radio: { text: '', ttl: 0 },
  ticker: { text: '', offset: 0 },
  alertTtl: 0,
  camera: { x: 0, y: 0 },
  mouseWorld: { x: 0, y: 0 },
  kills: { player: 0, enemy: 0 },

  start(faction) {
    this.playerFaction = faction;
    this.enemyFaction = faction === 'termite' ? 'ant' : 'termite';
    this.world = createWorld(1988);
    buildTerrainCanvas(this.world);
    this.units = [];
    this.buildings = [];
    this.projectiles = [];
    this.effects = [];
    this.selected = [];
    this.groups = { 1: [], 2: [], 3: [] };
    this.res = {
      player: { dew: START_DEW, amber: START_AMBER },
      enemy: { dew: START_DEW, amber: START_AMBER }
    };
    this.place = null;
    this.time = 0;
    this.aiTimer = 0;
    this.waveTimer = WAVE_INTERVAL;
    this.nextId = 1;
    this.outcome = null;
    this.alertTtl = 0;
    this.kills = { player: 0, enemy: 0 };
    this.radio = { text: FACTION[faction].briefing[0] + ' ' + FACTION[faction].briefing[1], ttl: 9 };
    this.setTicker(FACTION[faction].briefing[0] + ' ' + FACTION[faction].briefing[2]);

    const pHome = this.spawnBuilding('nest', 'player', 5, 27);
    const eHome = this.spawnBuilding('nest', 'enemy', 40, 5);
    for (let i = 0; i < 3; i++) {
      this.spawnUnit(this.workerType('player'), 'player',
        pHome.x + pHome.w * TILE / 2 + (i - 1) * 23, pHome.y + pHome.h * TILE + 18 + (i % 2) * 15);
      const ew = this.spawnUnit(this.workerType('enemy'), 'enemy',
        eHome.x + eHome.w * TILE / 2 + (i - 1) * 23, eHome.y - 21 - (i % 2) * 15);
      this.aiAssign(ew);
    }
    for (const u of this.units) if (u.team === 'player') this.aiAssign(u);
    this.camera.x = Math.max(0, Math.min(WORLD_W - PLAY_W, pHome.x - PLAY_W / 2 + 36));
    this.camera.y = Math.max(0, Math.min(WORLD_H - PLAY_H, pHome.y - PLAY_H / 2 + 36));
  },

  workerType(team) {
    return team === 'player' ? FACTION[this.playerFaction].units[0] : FACTION[this.enemyFaction].units[0];
  },

  factionOf(team) {
    return team === 'player' ? this.playerFaction : this.enemyFaction;
  },

  setTicker(text) {
    this.ticker.text = text;
    this.ticker.offset = 0;
  },

  say(text, radio = true) {
    this.setTicker(text);
    if (radio) this.radio = { text, ttl: 6.5 };
  },

  spawnBuilding(kind, team, tx, ty, instant = true) {
    const def = BUILDING[kind];
    const b = {
      id: this.nextId++,
      kind, def, team, faction: this.factionOf(team),
      tx, ty, x: tx * TILE, y: ty * TILE,
      w: def.w, h: def.h,
      maxHp: def.hp, hp: instant ? def.hp : Math.max(1, Math.floor(def.hp * 0.1)),
      buildT: instant ? 0 : def.time,
      queue: [], cd: 0, angle: 0, flashT: 0, dead: false, isBuilding: true
    };
    this.buildings.push(b);
    this.pathVersion++;
    return b;
  },

  spawnUnit(type, team, x, y, order = null) {
    const def = UNIT[type];
    const u = {
      id: this.nextId++,
      type, def, team, faction: def.faction,
      x: Math.max(4, Math.min(WORLD_W - 4, x)),
      y: Math.max(4, Math.min(WORLD_H - 4, y)),
      hp: def.hp, maxHp: def.hp, armor: def.armor,
      speed: def.speed, air: !!def.air, size: def.size,
      order: order || { type: 'idle', x, y },
      path: null, pathIdx: 0, pathGoal: null,
      targetId: 0, nodeId: 0,
      carry: 0, carryRes: null, harvestT: 0,
      cd: 0, slowT: 0, huntT: 0, huntPenaltyT: 0,
      abilityCd: 0, frame: 0, anim: 0, facing: 1,
      leaving: false, dead: false
    };
    this.units.push(u);
    return u;
  },

  byId(id) {
    for (const u of this.units) if (u.id === id && !u.dead) return u;
    for (const b of this.buildings) if (b.id === id && !b.dead) return b;
    return null;
  },

  // Занято ли здание (для найма и размещения).
  buildingAt(px, py, team = null) {
    for (const b of this.buildings) {
      if (b.dead) continue;
      if (team && b.team !== team) continue;
      if (px >= b.x && px < b.x + b.w * TILE && py >= b.y && py < b.y + b.h * TILE) return b;
    }
    return null;
  },

  canPlace(kind, tx, ty, team = 'player') {
    const def = BUILDING[kind];
    if (tx < 3 || ty < 3 || tx + def.w >= MAP_W - 3 || ty + def.h >= MAP_H - 3) return false;
    for (let y = ty; y < ty + def.h; y++) {
      for (let x = tx; x < tx + def.w; x++) {
        if (!isPassableTile(this.world, x, y)) return false;
      }
    }
    const bx = tx * TILE, by = ty * TILE, bw = def.w * TILE, bh = def.h * TILE;
    for (const b of this.buildings) {
      if (b.dead) continue;
      if (bx < b.x + b.w * TILE + 2 && bx + bw + 2 > b.x &&
          by < b.y + b.h * TILE + 2 && by + bh + 2 > b.y) return false;
    }
    for (const n of this.world.resources) {
      if (n.amount <= 0) continue;
      if (bx < n.x + 8 && bx + bw > n.x - 8 && by < n.y + 8 && by + bh > n.y - 8) return false;
    }
    return true;
  },

  canAfford(team, cost) {
    const r = this.res[team];
    return r.dew >= cost.dew && r.amber >= cost.amber;
  },

  pay(team, cost) {
    this.res[team].dew -= cost.dew;
    this.res[team].amber -= cost.amber;
  },

  // Постановка здания в очередь строительства (без списания при ошибке).
  orderBuilding(kind, tx, ty, team = 'player') {
    const def = BUILDING[kind];
    if (!this.canAfford(team, def)) return false;
    if (!this.canPlace(kind, tx, ty, team)) return false;
    this.pay(team, def);
    const b = this.spawnBuilding(kind, team, tx, ty, false);
    AUDIO.play('build');
    return b;
  },

  // Заказ юнита со здания; для пчёл один заказ порождает звено из 5 штук.
  orderUnit(building, type, team = 'player') {
    const def = UNIT[type];
    if (!building || building.dead || building.buildT > 0) return false;
    if (def.faction !== building.faction) return false;
    if (!def.from || !building.def.produces || !building.def.produces.includes(def.role)) return false;
    if (building.queue.length >= 6) return false;
    if (!this.canAfford(team, def)) return false;
    this.pay(team, def);
    building.queue.push({ type, time: def.time, total: def.time });
    AUDIO.play('click');
    return true;
  },

  cancelQueue(building, team = 'player') {
    if (!building || building.dead || !building.queue.length) return false;
    const item = building.queue.pop();
    const def = UNIT[item.type];
    this.res[team].dew += def.dew;
    this.res[team].amber += def.amber;
    return true;
  },

  // Способность «Метка Охоты»: удвоение скорости атаки на 5 с,
  // затем штраф x0.5 на 2 с, иммунитет к замедлению Смолой.
  useAbility() {
    let cast = false;
    for (const u of this.selected) {
      if (u.dead || !u.def.abilityCd || u.abilityCd > 0) continue;
      u.abilityCd = u.def.abilityCd;
      cast = true;
      this.effects.push({ x: u.x, y: u.y, type: 'mark', t: 0, dur: 0.7, r: u.def.auraRadius });
      let affected = 0;
      for (const ally of this.units) {
        if (ally.dead || ally.team !== u.team) continue;
        const dx = ally.x - u.x, dy = ally.y - u.y;
        if (dx * dx + dy * dy <= (u.def.auraRadius + 6) * (u.def.auraRadius + 6)) {
          ally.huntT = 5;
          ally.huntPenaltyT = 7;
          affected++;
        }
      }
      if (affected > 0) this.say(MESSAGE.hunt, false);
    }
    if (cast) AUDIO.play('hunt');
    return cast;
  },

  // Поиск пути по сетке 48x36 (A*, с жёстким лимитом итераций).
  findPath(sx, sy, gx, gy) {
    const startX = Math.max(0, Math.min(MAP_W - 1, Math.floor(sx / TILE)));
    const startY = Math.max(0, Math.min(MAP_H - 1, Math.floor(sy / TILE)));
    let goalX = Math.max(0, Math.min(MAP_W - 1, Math.floor(gx / TILE)));
    let goalY = Math.max(0, Math.min(MAP_H - 1, Math.floor(gy / TILE)));
    if (startX === goalX && startY === goalY) return [{ x: gx, y: gy }];
    if (!isPassableTile(this.world, goalX, goalY)) {
      const alt = this.nearestPassable(goalX, goalY);
      if (!alt) return [{ x: gx, y: gy }];
      goalX = alt.x; goalY = alt.y;
    }
    const n = MAP_W * MAP_H;
    const start = idx(startX, startY);
    let goal = idx(goalX, goalY);
    const blocked = new Uint8Array(n);
    for (const b of this.buildings) {
      if (b.dead) continue;
      for (let y = b.ty; y < b.ty + b.h; y++) {
        for (let x = b.tx; x < b.tx + b.w; x++) {
          if (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H) blocked[idx(x, y)] = 1;
        }
      }
    }
    blocked[start] = 0;
    if (blocked[goal]) {
      let found = null;
      for (let r = 1; r <= 6 && !found; r++) {
        for (let dy = -r; dy <= r && !found; dy++) {
          for (let dx = -r; dx <= r && !found; dx++) {
            const nx = goalX + dx, ny = goalY + dy;
            if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
            if (!blocked[idx(nx, ny)] && isPassableTile(this.world, nx, ny)) found = { x: nx, y: ny };
          }
        }
      }
      if (!found) return [];
      goalX = found.x; goalY = found.y;
      goal = idx(goalX, goalY);
    }
    blocked[goal] = 0;
    const g = new Float32Array(n).fill(Infinity);
    const f = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const open = [start];
    const inOpen = new Uint8Array(n);
    const closed = new Uint8Array(n);
    g[start] = 0;
    f[start] = Math.abs(goalX - startX) + Math.abs(goalY - startY);
    inOpen[start] = 1;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    let iter = 0;
    while (open.length && iter < 2600) {
      iter++;
      let best = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[best]]) best = i;
      const cur = open.splice(best, 1)[0];
      inOpen[cur] = 0;
      if (cur === goal) break;
      closed[cur] = 1;
      const cx = cur % MAP_W, cy = (cur / MAP_W) | 0;
      for (let d = 0; d < dirs.length; d++) {
        const nx = cx + dirs[d][0], ny = cy + dirs[d][1];
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        const ni = idx(nx, ny);
        if (closed[ni] || blocked[ni] || !isPassableTile(this.world, nx, ny)) continue;
        if (d > 3 && (blocked[idx(cx + dirs[d][0], cy)] || blocked[idx(cx, cy + dirs[d][1])])) continue;
        const ng = g[cur] + (d > 3 ? 1.414 : 1);
        if (ng >= g[ni]) continue;
        came[ni] = cur;
        g[ni] = ng;
        f[ni] = ng + Math.abs(goalX - nx) + Math.abs(goalY - ny);
        if (!inOpen[ni]) { open.push(ni); inOpen[ni] = 1; }
      }
    }
    if (came[goal] === -1 && goal !== start) return [{ x: gx, y: gy }];
    const path = [];
    let cur = goal;
    let guard = 0;
    while (cur !== start && cur !== -1 && guard < n) {
      guard++;
      path.push({ x: (cur % MAP_W) * TILE + 8, y: ((cur / MAP_W) | 0) * TILE + 8 });
      cur = came[cur];
    }
    path.reverse();
    if (path.length) { path[path.length - 1].x = gx; path[path.length - 1].y = gy; }
    else path.push({ x: gx, y: gy });
    return path;
  },

  nearestPassable(tx, ty) {
    for (let r = 1; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          if (isPassableTile(this.world, tx + dx, ty + dy)) return { x: tx + dx, y: ty + dy };
        }
      }
    }
    return null;
  },

  // Расстояние до ближайшей точки прямоугольника здания (0 внутри).
  distToBuilding(x, y, b) {
    const dx = Math.max(b.x - x, 0, x - (b.x + b.w * TILE));
    const dy = Math.max(b.y - y, 0, y - (b.y + b.h * TILE));
    return Math.hypot(dx, dy);
  },

  nearestNode(x, y, resKind, team) {
    let best = null, bestD = Infinity;
    for (const n of this.world.resources) {
      if (n.amount <= 0 || n.kind !== resKind) continue;
      if (resKind === 'amber' && !this.hasBuilding(team, 'press')) continue;
      if (n.claimedBy && n.claimedBy !== 0) continue;
      const d = (n.x - x) ** 2 + (n.y - y) ** 2;
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  },

  hasBuilding(team, kind) {
    return this.buildings.some(b => !b.dead && b.team === team && b.kind === kind && b.buildT <= 0);
  },

  nearestDropoff(unit) {
    const resKind = unit.carryRes || RES.DEW;
    let best = null, bestD = Infinity;
    for (const b of this.buildings) {
      if (b.dead || b.team !== unit.team || b.buildT > 0 || !b.def.dropoff) continue;
      if (resKind === RES.AMBER && !b.def.refines) continue;
      const cx = b.x + b.w * TILE / 2, cy = b.y + b.h * TILE / 2;
      const d = (cx - unit.x) ** 2 + (cy - unit.y) ** 2;
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  },

  // Ближайший узел ресурсов независимо от типа (для приказа сбора ПКМ).
  nodeAt(x, y) {
    let best = null, bestD = RADIUS.nodeClick * RADIUS.nodeClick;
    for (const n of this.world.resources) {
      if (n.amount <= 0) continue;
      const d = (n.x - x) ** 2 + (n.y - y) ** 2;
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  },

  setOrder(unit, order) {
    unit.order = order;
    unit.path = null;
    unit.pathIdx = 0;
    unit.pathGoal = null;
    unit.targetId = 0;
    unit.nodeId = 0;
  },

  issueMove(units, x, y, attackMove = false) {
    for (const u of units) {
      if (u.dead) continue;
      const jitter = ((u.id * 17) % 13) - 6;
      this.setOrder(u, {
        type: attackMove ? 'attackmove' : 'move',
        x: Math.max(8, Math.min(WORLD_W - 8, x + jitter)),
        y: Math.max(8, Math.min(WORLD_H - 8, y + ((u.id * 11) % 11) - 5))
      });
    }
    AUDIO.play('order');
    this.effects.push({ x, y, type: 'order', t: 0, dur: 0.4 });
  },

  issueAttack(units, target) {
    for (const u of units) {
      if (u.dead || u.def.role === 'worker') continue;
      this.setOrder(u, { type: 'attack', x: target.x, y: target.y, targetId: target.id });
      u.targetId = target.id;
    }
    AUDIO.play('attack');
    this.effects.push({ x: target.x, y: target.y, type: 'orderAttack', t: 0, dur: 0.4 });
  },

  issueHarvest(units, node) {
    for (const u of units) {
      if (u.dead || u.def.role !== 'worker') continue;
      this.setOrder(u, { type: 'harvest', x: node.x, y: node.y, nodeId: node.id });
      u.nodeId = node.id;
    }
    AUDIO.play('order');
    this.effects.push({ x: node.x, y: node.y, type: 'order', t: 0, dur: 0.4 });
  },

  // Аура Муравья-бульдога и состояние Метки Охоты.
  auraBonus(unit) {
    let attack = 1, speed = 1, pierce = 0, double = 1, immune = false;
    for (const b of this.units) {
      if (b.dead || !b.def.auraRadius || b.team !== unit.team) continue;
      const dx = unit.x - b.x, dy = unit.y - b.y;
      if (dx * dx + dy * dy <= b.def.auraRadius * b.def.auraRadius) {
        attack *= 1 + b.def.auraAttack;
        speed *= 1 + b.def.auraSpeed;
        pierce = Math.max(pierce, b.def.auraPierce);
      }
    }
    if (unit.huntT > 0) { double = 2; immune = true; }
    else if (unit.huntPenaltyT > 0 && unit.huntT <= 0) double = 0.5;
    return { attack: attack * double, speed, pierce, immune };
  },

  dealDamage(target, amount, team, dmgType = '') {
    if (!target || target.dead) return;
    const actual = Math.max(1, Math.round(amount));
    target.hp -= actual;
    target.flashT = 0.12;
    if (target.hp <= 0) this.kill(target, team);
    if (target.team === 'player' && this.hasBuilding('player', 'nest')) {
      const home = this.buildings.find(b => b.team === 'player' && b.kind === 'nest' && !b.dead);
      if (home) {
        const dx = target.x - home.x, dy = target.y - home.y;
        if (dx * dx + dy * dy < RADIUS.baseAlert * RADIUS.baseAlert) this.alertTtl = 4;
      }
    }
  },

  kill(entity, killerTeam) {
    if (entity.dead) return;
    entity.dead = true;
    this.effects.push({ x: entity.x, y: entity.y, type: 'burst', t: 0, dur: 0.35 });
    AUDIO.play('die');
    if (killerTeam === 'player' && entity.team === 'enemy') this.kills.player++;
    if (killerTeam === 'enemy' && entity.team === 'player') {
      this.kills.enemy++;
      if (entity.def && entity.def.role && entity.def.name) {
        this.say(entity.def.name + ' пал в неравной схватке у крошки печенья. В гнездо направлено сухое уведомление.', false);
      }
    }
    if (entity.isBuilding && entity.kind === 'nest') {
      this.outcome = entity.team === 'enemy' ? 'victory' : 'defeat';
      this.say(this.outcome === 'victory' ? MESSAGE.victory : MESSAGE.defeat, true);
      AUDIO.play(this.outcome === 'victory' ? 'victory' : 'defeat');
    }
    if (!entity.isBuilding) {
      this.selected = this.selected.filter(u => u.id !== entity.id);
      for (const k of [1, 2, 3]) this.groups[k] = this.groups[k].filter(id => id !== entity.id);
      for (const n of this.world.resources) if (n.claimedBy === entity.id) n.claimedBy = 0;
    }
  },

  fireAt(attacker, target, chain = 0) {
    if (!target || target.dead || chain > 2) return;
    const def = attacker.def;
    const base = def.damage || 0;
    if (base <= 0) return;
    const raw = base;
    const isAirTarget = !!target.air;
    if (def.attacks === 'ground' && isAirTarget) return;
    const pierce = attacker.auraPierce || 0;
    const dmg = damage(raw, target.armor || 0, pierce);
    attacker.cd = (def.cd || 1) / (attacker.auraAttack || 1);
    attacker.flashT = 0.08;

    if (def.projectile) {
      this.projectiles.push({
        x: attacker.x, y: attacker.y - (attacker.air ? AIR_LIFT[attacker.type] || 18 : 6),
        tx: target.x, ty: target.y - (target.air ? AIR_LIFT[target.type] || 18 : 6),
        targetId: target.id, speed: def.projectile === 'acid' ? 315 : 262,
        dmg, team: attacker.team, kind: def.projectile,
        slow: def.slow || 0, slowTime: def.slowTime || 0,
        oneShot: !!def.oneShot, sourceType: attacker.type
      });
      this.effects.push({ x: attacker.x, y: attacker.y - (attacker.air ? AIR_LIFT[attacker.type] || 18 : 6), type: 'muzzle', t: 0, dur: 0.1 });
      AUDIO.play(def.projectile === 'acid' ? 'attack' : 'hit');
    } else {
      this.dealDamage(target, dmg, attacker.team);
      this.effects.push({ x: target.x, y: target.y, type: 'hit', t: 0, dur: 0.14 });
      AUDIO.play('hit');
    }

    if (def.oneShot && !attacker.leaving) {
      attacker.leaving = true;
      const edgeX = attacker.x < WORLD_W / 2 ? -30 : WORLD_W + 30;
      const edgeY = attacker.y < WORLD_H / 2 ? -30 : WORLD_H + 30;
      this.setOrder(attacker, {
        type: 'leaving', x: Math.abs(attacker.x - edgeX) < Math.abs(attacker.y - edgeY) ? edgeX : attacker.x,
        y: Math.abs(attacker.x - edgeX) < Math.abs(attacker.y - edgeY) ? attacker.y : edgeY
      });
    }
  },

  findTarget(unit, range) {
    let best = null, bestD = range * range;
    for (const e of this.units) {
      if (e.dead || e.team === unit.team) continue;
      if (unit.def.attacks !== 'both' && e.air && unit.def.attacks === 'ground') continue;
      const d = (e.x - unit.x) ** 2 + (e.y - unit.y) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!unit.air && unit.def.attacks !== 'ground') {
      for (const b of this.buildings) {
        if (b.dead || b.team === unit.team) continue;
        const cx = b.x + b.w * TILE / 2, cy = b.y + b.h * TILE / 2;
        const d = (cx - unit.x) ** 2 + (cy - unit.y) ** 2;
        if (d < bestD) { bestD = d; best = b; }
      }
    }
    return best;
  },

  moveTowards(unit, gx, gy, dt) {
    const bonus = this.auraBonus(unit);
    let spd = unit.speed * bonus.speed;
    if (unit.slowT > 0 && !bonus.immune) spd *= 1 - (unit.slowMul || 0.35);
    if (unit.leaving) spd *= 1.35;
    const dx = gx - unit.x, dy = gy - unit.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) return true;
    const step = Math.min(dist, spd * dt);
    const nx = dx / dist, ny = dy / dist;
    unit.facing = nx >= 0 ? 1 : -1;
    unit.anim += spd * dt * 0.14;

    const tryAxis = (px, py) => {
      if (unit.air) return true;
      if (px < 4 || py < 4 || px > WORLD_W - 4 || py > WORLD_H - 4) return false;
      const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
      if (!isPassableTile(this.world, tx, ty)) return false;
      for (const b of this.buildings) {
        if (b.dead) continue;
        if (px > b.x - 4.5 && px < b.x + b.w * TILE + 4.5 &&
            py > b.y - 4.5 && py < b.y + b.h * TILE + 4.5) return false;
      }
      return true;
    };

    let moved = false;
    if (tryAxis(unit.x + nx * step, unit.y + ny * step)) {
      unit.x += nx * step;
      unit.y += ny * step;
      moved = true;
    } else if (tryAxis(unit.x + nx * step, unit.y)) {
      unit.x += nx * step;
      moved = true;
    } else if (tryAxis(unit.x, unit.y + ny * step)) {
      unit.y += ny * step;
      moved = true;
    }
    if (!moved && unit.path && unit.pathIdx < unit.path.length) unit.pathIdx = unit.path.length;
    return dist <= step + 1;
  },

  followPath(unit, gx, gy, dt) {
    const stale = !unit.path || !unit.pathGoal || unit.pathVersion !== this.pathVersion ||
      Math.abs(unit.pathGoal.x - gx) > 8 || Math.abs(unit.pathGoal.y - gy) > 8;
    if (stale) {
      unit.path = unit.air ? [{ x: gx, y: gy }] : this.findPath(unit.x, unit.y, gx, gy);
      unit.pathIdx = 0;
      unit.pathGoal = { x: gx, y: gy };
      unit.pathVersion = this.pathVersion;
    }
    let guard = 0;
    while (unit.pathIdx < unit.path.length && guard++ < 64) {
      const wp = unit.path[unit.pathIdx];
      // Точка пути оказалась занята новостройкой — пересчитываем маршрут.
      if (!unit.air && !isPassableTile(this.world, Math.floor(wp.x / TILE), Math.floor(wp.y / TILE)) &&
          Math.hypot(wp.x - unit.x, wp.y - unit.y) > 12) {
        unit.path = this.findPath(unit.x, unit.y, gx, gy);
        unit.pathIdx = 0;
        unit.pathVersion = this.pathVersion;
        break;
      }
      const reached = this.moveTowards(unit, wp.x, wp.y, dt);
      if (!reached) return false;
      unit.pathIdx++;
    }
    return Math.hypot(gx - unit.x, gy - unit.y) < 10;
  },

  updateUnit(u, dt) {
    if (u.dead) return;
    if (u.cd > 0) u.cd -= dt;
    if (u.slowT > 0) u.slowT -= dt;
    if (u.huntT > 0) u.huntT -= dt;
    if (u.huntPenaltyT > 0) u.huntPenaltyT -= dt;
    if (u.abilityCd > 0) u.abilityCd -= dt;
    if (u.flashT > 0) u.flashT -= dt;
    u.frame = (u.anim | 0) & 1;

    const aura = this.auraBonus(u);
    u.auraAttack = aura.attack;
    u.auraPierce = aura.pierce;

    // Пчела-перехватчик уходит за край карты после расхода жала.
    if (u.leaving) {
      this.followPath(u, u.order.x, u.order.y, dt);
      if (u.x < -24 || u.x > WORLD_W + 24 || u.y < -24 || u.y > WORLD_H + 24) u.dead = true;
      return;
    }

    // Восстановление бумажной осы: у гнезда и вне боя — 3 HP/с, в бою — 1 HP/с.
    if (u.def.regenNest && u.hp < u.maxHp) {
      const nest = this.buildings.find(b => !b.dead && b.team === u.team && b.kind === 'nest');
      if (nest) {
        const nx = nest.x + nest.w * TILE / 2, ny = nest.y + nest.h * TILE / 2;
        if ((u.x - nx) ** 2 + (u.y - ny) ** 2 < RADIUS.regenNest * RADIUS.regenNest) {
          const rate = u.order && u.order.type === 'attack' ? 1 : u.def.regenNest;
          u.hp = Math.min(u.maxHp, u.hp + rate * dt);
        }
      }
    }

    // Лёгкое рассталкивание, чтобы колонны не слипались в одну точку.
    for (const o of this.units) {
      if (o === u || o.dead || o.air !== u.air || o.team !== u.team) continue;
      const dx = u.x - o.x, dy = u.y - o.y;
      const d2 = dx * dx + dy * dy;
      const min = (u.size + o.size) * 0.38;
      if (d2 > 0.01 && d2 < min * min) {
        const d = Math.sqrt(d2);
        const push = (min - d) * 3.75 * dt;
        const px = u.x + (dx / d) * push, py = u.y + (dy / d) * push;
        if (u.air || (px > 4 && py > 4 && px < WORLD_W - 4 && py < WORLD_H - 4 &&
            isPassableTile(this.world, Math.floor(px / TILE), Math.floor(py / TILE)))) {
          u.x = px; u.y = py;
        }
      }
    }

    const o = u.order;
    if (!o) return;

    if (o.type === 'harvest') {
      if (u.carry > 0) {
        const drop = this.nearestDropoff(u);
        if (!drop) { o.type = 'idle'; return; }
        const gx = Math.max(drop.x - 9, Math.min(drop.x + drop.w * TILE + 9, u.x));
        const gy = Math.max(drop.y - 9, Math.min(drop.y + drop.h * TILE + 9, u.y));
        if (this.distToBuilding(u.x, u.y, drop) <= RADIUS.dropoffReach || this.followPath(u, gx, gy, dt)) {
          const delivered = u.carryRes;
          this.res[u.team][delivered] += u.carry;
          u.carry = 0; u.carryRes = null;
          AUDIO.play('harvest');
          if (u.team === 'player') {
            this.setTicker(delivered === RES.AMBER ? MESSAGE.amber : MESSAGE.dew);
          }
        }
        return;
      }
      const node = this.world.resources.find(n => n.id === o.nodeId && n.amount > 0);
      if (!node) {
        const next = this.nearestNode(u.x, u.y, u.carryRes === RES.AMBER ? 'amber' : 'dew', u.team) ||
                     this.nearestNode(u.x, u.y, 'dew', u.team);
        if (next) { this.setOrder(u, { type: 'harvest', x: next.x, y: next.y, nodeId: next.id }); u.nodeId = next.id; }
        else o.type = 'idle';
        return;
      }
      if (!node.claimedBy) node.claimedBy = u.id;
      const d = Math.hypot(node.x - u.x, node.y - u.y);
      if (d > RADIUS.harvestReach) {
        this.followPath(u, node.x, node.y, dt);
      } else {
        u.harvestT += dt;
        if (u.harvestT >= 1.1) {
          u.harvestT = 0;
          const take = Math.min(node.amount, u.def.harvest);
          node.amount -= take;
          u.carry = take;
          u.carryRes = node.res;
          node.claimedBy = 0;
          AUDIO.play('harvest');
          if (node.amount <= 0) {
            if (u.team === 'player') this.say(MESSAGE.dew, false);
            this.effects.push({ x: node.x, y: node.y, type: 'burst', t: 0, dur: 0.25 });
          }
        }
      }
      return;
    }

    if (o.type === 'attack' || o.type === 'attackmove') {
      let target = o.targetId ? this.byId(o.targetId) : null;
      if (!target && o.type === 'attackmove') target = this.findTarget(u, RADIUS.attackMoveScan);
      if (!target) {
        if (o.type === 'attack') { o.type = 'idle'; return; }
        if (this.followPath(u, o.x, o.y, dt)) o.type = 'idle';
        return;
      }
      const cx = target.isBuilding ? target.x + target.w * TILE / 2 : target.x;
      const cy = target.isBuilding ? target.y + target.h * TILE / 2 : target.y - (target.air ? AIR_LIFT[target.type] || 18 : 0);
      const range = u.def.range || 12;
      const d = target.isBuilding ? this.distToBuilding(u.x, u.y, target) : Math.hypot(cx - u.x, cy - u.y);
      // Юнит стреляет с ходу: допуск равен пути, который он успевает пройти за один тик,
      // поэтому время поражения цели совпадает с прежним масштабом x1.5.
      const lead = (u.air && u.def.oneShot) ? u.speed * FIXED_DT + 12 : 3;
      const reach = target.isBuilding ? range : range + lead;
      if (d <= reach) {
        if (u.cd <= 0) this.fireAt(u, target);
      } else if (!u.air) {
        this.followPath(u, cx, target.isBuilding ? cy : target.y, dt);
      } else {
        this.moveTowards(u, cx, cy, dt);
      }
      return;
    }

    // Свободное нападение при отсутствии приказа.
    if (o.type === 'idle' && u.def.role !== 'worker') {
      const t = this.findTarget(u, u.def.range ? u.def.range + RADIUS.idleAggroBonus : RADIUS.idleAggroDefault);
      if (t) {
        this.setOrder(u, { type: 'attack', x: t.x, y: t.y, targetId: t.id });
        u.targetId = t.id;
        return;
      }
    }

    if (o.type === 'move' || o.type === 'attackmove') {
      if (this.followPath(u, o.x, o.y, dt)) o.type = 'idle';
    }
  },

  updateBuildings(dt) {
    for (const b of this.buildings) {
      if (b.dead) continue;
      if (b.flashT > 0) b.flashT -= dt;
      if (b.buildT > 0) {
        b.buildT -= dt;
        b.hp = Math.min(b.maxHp, b.maxHp * (1 - Math.max(0, b.buildT) / (b.def.time || 1)));
        if (b.buildT <= 0) {
          b.buildT = 0;
          b.hp = b.maxHp;
          if (b.team === 'player') AUDIO.play('build');
        }
        continue;
      }
      if (b.queue.length > 0) {
        const item = b.queue[0];
        item.time -= dt;
        if (item.time <= 0) {
          b.queue.shift();
          const def = UNIT[item.type];
          const count = def.count || 1;
          const cx = b.x + b.w * TILE / 2;
          const cy = b.y + b.h * TILE + 15;
          for (let i = 0; i < count; i++) {
            const u = this.spawnUnit(item.type, b.team, cx + (i - (count - 1) / 2) * 15, cy);
            if (b.team === 'player' && item.type === 'honeybee') {
              this.say(MESSAGE.beeLaunch, true);
              AUDIO.play('bee');
            }
            if (b.team === 'enemy') this.aiAssign(u);
          }
        }
      }
      if (b.def.damage) {
        if (b.cd > 0) b.cd -= dt;
        if (b.cd <= 0) {
          let best = null, bestD = b.def.range * b.def.range;
          const cx = b.x + b.w * TILE / 2, cy = b.y + b.h * TILE / 2;
          for (const u of this.units) {
            if (u.dead || u.team === b.team) continue;
            const d = (u.x - cx) ** 2 + (u.y - cy) ** 2;
            if (d < bestD) { bestD = d; best = u; }
          }
          if (best) {
            const dmg = damage(b.def.damage, best.armor || 0, 0);
            b.cd = b.def.cd;
            b.flashT = 0.1;
            this.projectiles.push({
              x: cx, y: cy - 15, tx: best.x, ty: best.y - (best.air ? AIR_LIFT[best.type] || 18 : 6),
              targetId: best.id, speed: 285, dmg, team: b.team,
              kind: b.def.projectile, slow: 0, slowTime: 0, oneShot: false, sourceType: 'turret'
            });
            AUDIO.play('attack');
          }
        }
      }
    }
  },

  updateProjectiles(dt) {
    for (const p of this.projectiles) {
      if (p.done) continue;
      const t = this.byId(p.targetId);
      if (t) {
        p.tx = t.isBuilding ? t.x + t.w * TILE / 2 : t.x;
        p.ty = (t.isBuilding ? t.y + t.h * TILE / 2 : t.y) - (t.air ? AIR_LIFT[t.type] || 18 : 6);
      }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (d <= step + 2) {
        p.done = true;
        if (t && !t.dead) {
          this.dealDamage(t, p.dmg, p.team, p.kind);
          if (p.slow > 0 && !t.isBuilding && !(t.huntT > 0)) {
            t.slowT = Math.max(t.slowT, p.slowTime);
            t.slowMul = p.slow;
          }
          this.effects.push({ x: t.x, y: t.y - (t.air ? AIR_LIFT[t.type] || 18 : 6), type: p.kind, t: 0, dur: 0.22 });
        } else {
          this.effects.push({ x: p.tx, y: p.ty, type: p.kind, t: 0, dur: 0.22 });
        }
      } else {
        p.x += dx / d * step;
        p.y += dy / d * step;
      }
    }
    this.projectiles = this.projectiles.filter(p => !p.done);
  },

  // ИИ: добыча Росы и Смолы, смешанная армия с ПВО и воздухом, волны к центру и базе.
  aiAssign(u) {
    if (u.def.role !== 'worker') return;
    const wantAmber = this.res[u.team].amber < 160 && this.hasBuilding(u.team, 'press');
    let node = this.nearestNode(u.x, u.y, wantAmber ? 'amber' : 'dew', 'enemy');
    if (!node) node = this.nearestNode(u.x, u.y, 'dew', 'enemy');
    if (node) this.setOrder(u, { type: 'harvest', x: node.x, y: node.y, nodeId: node.id });
  },

  aiBuild() {
    const b = this.buildings.find(x => x.team === 'enemy' && x.kind === 'nest' && !x.dead);
    if (!b) return;
    const r = this.res.enemy;
    const has = k => this.hasBuilding('enemy', k);
    const near = (tx, ty) => this.canPlace('incubator', tx, ty, 'enemy');

    if (!has('press') && b.queue.length < 3 && r.dew >= BUILDING.press.dew && r.amber >= BUILDING.press.amber) {
      for (const [tx, ty] of [[37, 4], [39, 3], [36, 5], [37, 6]]) {
        if (this.canPlace('press', tx, ty, 'enemy')) { this.orderBuilding('press', tx, ty, 'enemy'); return; }
      }
    }
    if (!has('incubator') && b.queue.length < 3) {
      for (const [tx, ty] of [[39, 10], [37, 9], [40, 11], [38, 8]]) {
        if (near(tx, ty)) { this.orderBuilding('incubator', tx, ty, 'enemy'); return; }
      }
    }
    if (has('incubator') && !has('airfield') && b.queue.length < 2) {
      for (const [tx, ty] of [[35, 8], [36, 10], [34, 6]]) {
        if (this.canPlace('airfield', tx, ty, 'enemy')) { this.orderBuilding('airfield', tx, ty, 'enemy'); return; }
      }
    }
    const turrets = this.buildings.filter(x => x.team === 'enemy' && x.kind === 'turret' && !x.dead).length;
    if (turrets < 2 && has('press') && b.queue.length < 2) {
      for (const [tx, ty] of [[37, 7], [41, 9], [38, 12]]) {
        if (this.canPlace('turret', tx, ty, 'enemy')) { this.orderBuilding('turret', tx, ty, 'enemy'); return; }
      }
    }

    const workers = this.units.filter(u => !u.dead && u.team === 'enemy' && u.def.role === 'worker').length;
    if (workers < 5 && b.queue.length < 4) this.orderUnit(b, this.workerType('enemy'), 'enemy');

    const inc = this.buildings.find(x => x.team === 'enemy' && x.kind === 'incubator' && !x.dead && x.buildT <= 0);
    if (inc && inc.queue.length < 3) {
      const enemyUnits = FACTION[this.enemyFaction].units;
      const pick = [
        enemyUnits[2], enemyUnits[1], enemyUnits[1], enemyUnits[3], enemyUnits[4]
      ][Math.floor(this.time / 7) % 5];
      this.orderUnit(inc, pick, 'enemy');
    }
    const air = this.buildings.find(x => x.team === 'enemy' && x.kind === 'airfield' && !x.dead && x.buildT <= 0);
    if (air && air.queue.length < 1 && Math.floor(this.time / 19) % 2 === 0) {
      this.orderUnit(air, FACTION[this.enemyFaction].units[4], 'enemy');
    }
  },

  aiWave() {
    const army = this.units.filter(u => !u.dead && u.team === 'enemy' && u.def.role !== 'worker');
    if (!army.length) return;
    this.waveIndex = (this.waveIndex || 0) + 1;
    const home = this.buildings.find(b => b.team === 'player' && b.kind === 'nest' && !b.dead);
    const toBase = this.waveIndex % 2 === 0 || !home;
    const tx = toBase ? (home ? home.x + 36 : 150) : WORLD_W / 2;
    const ty = toBase ? (home ? home.y + 36 : 675) : WORLD_H / 2;
    for (const u of army) {
      const jitter = ((u.id * 13) % 31) - 15;
      this.setOrder(u, { type: 'attackmove', x: tx + jitter, y: ty + jitter });
    }
    if (this.alertTtl <= 0) this.say(MESSAGE.raid, false);
    AUDIO.play('alarm');
  },

  updateAI(dt) {
    this.aiTimer -= dt;
    if (this.aiTimer <= 0) {
      this.aiTimer = AI_INTERVAL * 0.25;
      this.aiBuild();
      for (const u of this.units) {
        if (!u.dead && u.team === 'enemy' && u.def.role === 'worker' && u.order.type === 'idle') this.aiAssign(u);
      }
    }
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.waveTimer = WAVE_INTERVAL;
      this.aiWave();
    }
    const enemyNest = this.buildings.find(b => b.team === 'enemy' && b.kind === 'nest' && !b.dead);
    if (enemyNest) {
      const intruder = this.units.find(u => !u.dead && u.team === 'player' &&
        (u.x - enemyNest.x) ** 2 + (u.y - enemyNest.y) ** 2 < RADIUS.nestThreat * RADIUS.nestThreat);
      if (intruder) {
        if (this.alertTtl <= 0) this.alertTtl = 2;
        // Свободные бойцы гарнизона перехватывают прорвавшегося противника.
        for (const u of this.units) {
          if (u.dead || u.team !== 'enemy' || u.def.role === 'worker') continue;
          if (u.order.type !== 'attack' && u.order.type !== 'attackmove') {
            this.setOrder(u, { type: 'attack', x: intruder.x, y: intruder.y, targetId: intruder.id });
            u.targetId = intruder.id;
          }
        }
      }
    }
  },

  update(dt) {
    if (!this.world || this.outcome) return;
    const step = Math.min(dt, FIXED_DT);
    this.time += step;
    for (const u of this.units) this.updateUnit(u, step);
    this.units = this.units.filter(u => !u.dead);
    // Цели могли погибнуть в этом тике — сбрасываем битые приказы атаки.
    for (const u of this.units) {
      if (u.order && u.order.targetId && u.order.type === 'attack' && !this.byId(u.order.targetId)) {
        u.order.type = 'idle';
        u.targetId = 0;
      }
    }
    this.updateBuildings(step);
    this.buildings = this.buildings.filter(b => !b.dead);
    this.updateProjectiles(step);
    for (const e of this.effects) e.t += step;
    this.effects = this.effects.filter(e => e.t < e.dur);
    this.updateAI(step);
    if (this.radio.ttl > 0) this.radio.ttl -= step;
    if (this.alertTtl > 0) this.alertTtl -= step;
    this.ticker.offset = (this.ticker.offset + 84 * step) % Math.max(1, this.ticker.text.length * 6);
  }
};
