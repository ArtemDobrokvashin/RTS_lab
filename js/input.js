// Ввод: выделение рамкой, приказы ПКМ, способности, группы, камера и миникарта.

import { PLAY_W, PLAY_H, VIEW_W, VIEW_H, TILE, UNIT, BUILDING, AIR_LIFT, RADIUS } from './config.js';
import { SIM } from './sim.js';
import { RENDER } from './render.js';
import { AUDIO } from './audio.js';

const keys = new Set();

function toLogical(ev) {
  const r = RENDER.canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - r.left) * VIEW_W / r.width,
    y: (ev.clientY - r.top) * VIEW_H / r.height
  };
}

function screenToWorld(lx, ly) {
  return { x: lx + SIM.camera.x, y: ly + SIM.camera.y };
}

function findEntityAt(wx, wy, team = null) {
  let best = null, bestD = RADIUS.unitPick * RADIUS.unitPick;
  for (const u of SIM.units) {
    if (u.dead) continue;
    if (team && u.team !== team) continue;
    // Воздушные виды кликаются и по корпусу, и по тени на земле.
    const cy = u.y - (u.air ? (AIR_LIFT[u.type] || 18) : 0);
    const d = Math.min(
      (u.x - wx) ** 2 + (cy - wy) ** 2,
      u.air ? (u.x - wx) ** 2 + (u.y - wy) ** 2 : Infinity
    );
    if (d < bestD) { bestD = d; best = u; }
  }
  for (const b of SIM.buildings) {
    if (b.dead) continue;
    if (team && b.team !== team) continue;
    const cx = b.x + b.w * TILE / 2, cy = b.y + b.h * TILE / 2;
    const inside = wx >= b.x - 2 && wx <= b.x + b.w * TILE + 2 &&
                   wy >= b.y - 2 && wy <= b.y + b.h * TILE + 2;
    const d = inside ? 0 : (cx - wx) ** 2 + (cy - wy) ** 2;
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}

function enemyAt(wx, wy) {
  return findEntityAt(wx, wy, 'enemy');
}

function selectOnly(entities, add = false) {
  if (!add) SIM.selected = [];
  for (const e of entities) {
    if (!e || e.dead || e.team !== 'player') continue;
    if (!SIM.selected.includes(e)) SIM.selected.push(e);
  }
  if (SIM.selected.length) AUDIO.play('select');
}

export const INPUT = {
  init() {
    const c = RENDER.canvas;
    c.addEventListener('contextmenu', ev => ev.preventDefault());
    c.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    c.addEventListener('wheel', ev => ev.preventDefault(), { passive: false });
  },

  onDown(ev) {
    AUDIO.unlock();
    const p = toLogical(ev);
    const world = screenToWorld(p.x, p.y);
    SIM.mouseWorld = world;

    if (RENDER.screen === 'start') {
      if (ev.button === 0) {
        const pick = RENDER.hitStart(p.x, p.y);
        if (pick) {
          SIM.start(pick);
          RENDER.screen = 'game';
          AUDIO.play('build');
          RENDER.canvas.focus();
        }
      }
      return;
    }
    if (SIM.outcome) {
      if (ev.button === 0 && RENDER.hitEnd(p.x, p.y) === 'restart') {
        RENDER.screen = 'start';
        SIM.outcome = null;
        AUDIO.play('click');
      }
      return;
    }

    if (p.x >= PLAY_W) {
      if (ev.button === 2) {
        if (SIM.place) { SIM.place = null; AUDIO.play('click'); return; }
        const b = SIM.selected.find(e => e && e.isBuilding);
        if (b) SIM.cancelQueue(b, 'player');
        return;
      }
      if (ev.button !== 0) return;
      // Клик по миникарте переносит камеру.
      const dest = RENDER.hitMinimap(p.x, p.y);
      if (dest) {
        SIM.camera.x = dest.x;
        SIM.camera.y = dest.y;
        RENDER.clampCamera();
        AUDIO.play('click');
        return;
      }
      const hit = RENDER.hitButton(p.x, p.y);
      if (!hit) return;
      if (hit.id === 'mute') { AUDIO.toggle(); AUDIO.play('click'); return; }
      if (hit.id === 'ability') { SIM.useAbility(); return; }
      if (hit.id === 'cancel') {
        if (SIM.place) SIM.place = null;
        else {
          const b = SIM.selected.find(e => e && e.isBuilding);
          if (b) SIM.cancelQueue(b, 'player');
        }
        AUDIO.play('click');
        return;
      }
      if (hit.id.startsWith('b:')) {
        SIM.place = hit.id.slice(2);
        AUDIO.play('click');
        return;
      }
      if (hit.id.startsWith('u:')) {
        const type = hit.id.slice(2);
        const def = UNIT[type];
        let b = SIM.selected.find(e => e && e.isBuilding && e.team === 'player' &&
          !e.dead && e.buildT <= 0 && e.def.produces && e.def.produces.includes(def.role) &&
          e.faction === def.faction);
        if (!b) {
          b = SIM.buildings.find(e => e.team === 'player' && !e.dead && e.buildT <= 0 &&
            e.def.produces && e.def.produces.includes(def.role) && e.faction === def.faction);
        }
        if (b) SIM.orderUnit(b, type, 'player');
        return;
      }
      return;
    }

    if (ev.button === 2) {
      if (SIM.place) { SIM.place = null; AUDIO.play('click'); return; }
      const sel = SIM.selected.filter(u => !u.dead && !u.isBuilding);
      if (!sel.length) return;
      const target = enemyAt(world.x, world.y);
      const node = SIM.nodeAt(world.x, world.y);
      if (target) SIM.issueAttack(sel, target);
      else if (node && sel.some(u => u.def.role === 'worker')) SIM.issueHarvest(sel, node);
      else SIM.issueMove(sel, world.x, world.y);
      return;
    }

    if (ev.button !== 0) return;
    if (SIM.place) {
      const kind = SIM.place;
      const def = BUILDING[kind];
      const tx = Math.floor(world.x / TILE) - Math.floor(def.w / 2);
      const ty = Math.floor(world.y / TILE) - Math.floor(def.h / 2);
      if (SIM.orderBuilding(kind, tx, ty, 'player')) SIM.place = null;
      else AUDIO.play('hit');
      return;
    }
    RENDER.drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  },

  onMove(ev) {
    const p = toLogical(ev);
    SIM.mouseWorld = screenToWorld(p.x, p.y);
    if (RENDER.drag) {
      RENDER.drag.x1 = Math.max(0, Math.min(PLAY_W, p.x));
      RENDER.drag.y1 = Math.max(0, Math.min(PLAY_H, p.y));
    }
  },

  onUp(ev) {
    if (ev.button !== 0 || !RENDER.drag) return;
    const d = RENDER.drag;
    RENDER.drag = null;
    const p = toLogical(ev);
    if (p.x >= PLAY_W || RENDER.screen !== 'game') return;
    const w0 = { x: d.x0 + SIM.camera.x, y: d.y0 + SIM.camera.y };
    const w1 = { x: d.x1 + SIM.camera.x, y: d.y1 + SIM.camera.y };
    const big = Math.abs(d.x1 - d.x0) > 6 || Math.abs(d.y1 - d.y0) > 6;
    const add = ev.shiftKey;
    if (big) {
      const x0 = Math.min(w0.x, w1.x), x1 = Math.max(w0.x, w1.x);
      const y0 = Math.min(w0.y, w1.y), y1 = Math.max(w0.y, w1.y);
      selectOnly(SIM.units.filter(u => !u.dead && u.team === 'player' &&
        u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1), add);
    } else {
      const e = findEntityAt(w0.x, w0.y, 'player');
      if (e) selectOnly([e], add);
      else if (!add) SIM.selected = [];
    }
  },

  onKeyDown(ev) {
    const k = ev.key.toLowerCase();
    keys.add(k);
    AUDIO.unlock();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) ev.preventDefault();
    if (RENDER.screen === 'start') {
      if (k === '1') { SIM.start('termite'); RENDER.screen = 'game'; AUDIO.unlock(); }
      if (k === '2') { SIM.start('ant'); RENDER.screen = 'game'; AUDIO.unlock(); }
      return;
    }
    if (SIM.outcome) {
      if (k === 'enter' || k === ' ') { RENDER.screen = 'start'; SIM.outcome = null; }
      return;
    }
    if (k === 'escape') {
      SIM.place = null;
      SIM.selected = [];
      RENDER.drag = null;
      return;
    }
    if (k === 'q') { SIM.useAbility(); return; }
    if (k === ' ' || k === 'h') {
      const first = SIM.selected.find(e => !e.dead);
      if (first) {
        SIM.camera.x = first.x - PLAY_W / 2;
        SIM.camera.y = first.y - PLAY_H / 2;
        RENDER.clampCamera();
      }
      return;
    }
    if (k === '1' || k === '2' || k === '3') {
      const g = Number(k);
      const ids = SIM.selected.filter(u => !u.dead && !u.isBuilding).map(u => u.id);
      if (ev.ctrlKey || ev.shiftKey || ids.length === 0) {
        if (ids.length) {
          SIM.groups[g] = ids;
          AUDIO.play('click');
        } else {
          SIM.selected = SIM.groups[g].map(id => SIM.byId(id)).filter(e => e && !e.dead && e.team === 'player');
        }
      } else {
        SIM.selected = SIM.groups[g].map(id => SIM.byId(id)).filter(e => e && !e.dead && e.team === 'player');
        AUDIO.play('select');
      }
    }
  },

  onKeyUp(ev) {
    keys.delete(ev.key.toLowerCase());
  },

  update(dt) {
    if (RENDER.screen !== 'game' || SIM.outcome) return;
    let dx = 0, dy = 0;
    if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
    if (keys.has('arrowright') || keys.has('d')) dx += 1;
    if (keys.has('arrowup') || keys.has('w')) dy -= 1;
    if (keys.has('arrowdown') || keys.has('s')) dy += 1;
    if (!dx && !dy) return;
    const len = Math.hypot(dx, dy) || 1;
    SIM.camera.x += dx / len * RADIUS.screenScroll * dt;
    SIM.camera.y += dy / len * RADIUS.screenScroll * dt;
    RENDER.clampCamera();
  }
};
