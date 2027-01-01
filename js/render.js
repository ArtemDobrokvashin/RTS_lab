// Рендер: логический буфер строго 426 x 240 пикселей, imageSmoothingEnabled = false.
// Интерфейс в духе Dune II на Mega Drive: 96-пиксельная пиксельная панель справа,
// без градиентов и мультяшных иконок.

import {
  VIEW_W, VIEW_H, PANEL_X, PANEL_W, PLAY_W, PLAY_H,
  MAP_W, MAP_H, TILE, WORLD_W, WORLD_H,
  UNIT, BUILDING, FACTION, BUILD_ORDER, RES_SHORT, TICKER_SPEED
} from './config.js';
import { css, P } from './palette.js';
import { getSprite } from './sprites.js';
import { SIM } from './sim.js';
import { AUDIO } from './audio.js';

const CMD_X = [332, 379];
const CMD_Y = 158;
const CMD_W = 45;
const CMD_H = 11;
const CMD_ROW = 11;

const MINI_X = PANEL_X;
const MINI_Y = 36;
const MINI_W = PANEL_W;
const MINI_H = 72;

export const RENDER = {
  canvas: null,
  ctx: null,
  drag: null,     // {x0,y0,x1,y1} в логических координатах поля
  screen: 'start', // 'start' | 'game' | 'end'
  tick: 0,

  init(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.ctx.imageSmoothingEnabled = false;
    this.screen = 'start';
  },

  resize() {
    // Буфер не меняется: масштабирование выполняет CSS с image-rendering: pixelated.
    this.ctx.imageSmoothingEnabled = false;
  },

  clampCamera() {
    SIM.camera.x = Math.max(0, Math.min(WORLD_W - PLAY_W, Math.round(SIM.camera.x)));
    SIM.camera.y = Math.max(0, Math.min(WORLD_H - PLAY_H, Math.round(SIM.camera.y)));
  },

  text(s, x, y, color = P.WHITE, size = 7, maxWidth = 0) {
    const g = this.ctx;
    const str = maxWidth ? String(s).slice(0, Math.max(1, maxWidth)) : String(s);
    g.font = `${size}px "Courier New", monospace`;
    g.textBaseline = 'top';
    g.fillStyle = css(color);
    g.fillText(str, Math.round(x), Math.round(y));
  },

  // Текст, который гарантированно влезает в ширину w пикселей: подбираем кегль вниз.
  fitText(s, x, y, w, color = P.WHITE, maxSize = 7, minSize = 5) {
    const g = this.ctx;
    let size = maxSize;
    const str = String(s);
    for (; size > minSize; size--) {
      g.font = `${size}px "Courier New", monospace`;
      if (g.measureText(str).width <= w) break;
    }
    g.font = `${size}px "Courier New", monospace`;
    g.textBaseline = 'top';
    g.fillStyle = css(color);
    g.fillText(str, Math.round(x), Math.round(y));
  },

  // Перенос строк по словам под ширину w при кегле size.
  wrap(s, w, size) {
    const g = this.ctx;
    g.font = `${size}px "Courier New", monospace`;
    const words = String(s).split(' ');
    const lines = [];
    let cur = '';
    for (const word of words) {
      const test = cur ? cur + ' ' + word : word;
      if (g.measureText(test).width > w && cur) {
        lines.push(cur);
        cur = word;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  },

  rect(x, y, w, h, color) {
    this.ctx.fillStyle = css(color);
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  },

  frame(x, y, w, h, fill = P.SHADOW, border = P.OCHRE_LIGHT, inner = P.INK) {
    this.rect(x, y, w, h, border);
    this.rect(x + 1, y + 1, w - 2, h - 2, inner);
    this.rect(x + 2, y + 2, w - 4, h - 4, fill);
  },

  // Список командных кнопок панели; используется и рендером, и вводом.
  commandButtons() {
    const faction = SIM.playerFaction;
    const units = FACTION[faction].units;
    const buttons = [];
    units.forEach((type, i) => {
      const d = UNIT[type];
      const b = { id: 'u:' + type, col: 0, row: i, label: shortUnitName(type), cost: d, enabled: true };
      buttons.push(b);
    });
    BUILD_ORDER.forEach((kind, i) => {
      if (i === 0) return; // Гнездо не строится вручную
      const d = BUILDING[kind];
      buttons.push({ id: 'b:' + kind, col: 1, row: i - 1, label: shortBuildingName(kind), cost: d, enabled: true });
    });
    buttons.push({ id: 'ability', col: 0, row: 5, label: 'Q ОХОТА', enabled: true });
    buttons.push({ id: 'cancel', col: 1, row: 5, label: 'ОТМЕНА', enabled: true });
    return buttons;
  },

  buttonRect(col, row) {
    return { x: CMD_X[col], y: CMD_Y + row * CMD_ROW, w: CMD_W, h: CMD_H };
  },

  hitButton(x, y) {
    for (const b of this.commandButtons()) {
      const r = this.buttonRect(b.col, b.row);
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return b;
    }
    if (x >= PANEL_X + 2 && x < PANEL_X + 42 && y >= 230 && y < 239) return { id: 'mute' };
    return null;
  },

  hitStart(x, y) {
    if (x >= 30 && x < 200 && y >= 176 && y < 208) return 'termite';
    if (x >= 226 && x < 396 && y >= 176 && y < 208) return 'ant';
    return null;
  },

  hitEnd(x, y) {
    if (x >= 138 && x < 288 && y >= 178 && y < 204) return 'restart';
    return null;
  },

  hitMinimap(x, y) {
    if (x < MINI_X || x >= MINI_X + MINI_W || y < MINI_Y || y >= MINI_Y + MINI_H) return null;
    return {
      x: (x - MINI_X) / MINI_W * WORLD_W - PLAY_W / 2,
      y: (y - MINI_Y) / MINI_H * WORLD_H - PLAY_H / 2
    };
  },

  draw() {
    const g = this.ctx;
    g.imageSmoothingEnabled = false;
    this.tick += 1 / 30;
    this.rect(0, 0, VIEW_W, VIEW_H, P.INK);
    if (this.screen === 'start') { this.drawStart(); return; }
    this.clampCamera();
    this.drawPlayfield();
    if (this.drag) this.drawSelectionBox();
    this.drawPanel();
    if (SIM.outcome) this.drawEndOverlay();
  },

  drawPlayfield() {
    const g = this.ctx;
    const cx = SIM.camera.x, cy = SIM.camera.y;
    g.save();
    g.beginPath();
    g.rect(0, 0, PLAY_W, PLAY_H);
    g.clip();

    if (SIM.world.terrain) {
      g.drawImage(SIM.world.terrain, cx, cy, PLAY_W, PLAY_H, 0, 0, PLAY_W, PLAY_H);
    }
    this.drawResources();
    if (SIM.place) this.drawPlacement();
    this.drawBuildings();
    this.drawGroundUnits();
    this.drawEffects();
    this.drawProjectiles();
    this.drawAirUnits();
    this.drawTicker();
    this.drawRadio();
    g.restore();
  },

  drawResources() {
    for (const n of SIM.world.resources) {
      if (n.amount <= 0) continue;
      const x = Math.round(n.x - SIM.camera.x), y = Math.round(n.y - SIM.camera.y);
      if (x < -12 || x > PLAY_W + 12 || y < -12 || y > PLAY_H + 12) continue;
      if (n.kind === 'dew') {
        this.rect(x - 3, y + 2, 7, 3, P.INK);
        this.rect(x - 2, y, 5, 4, P.DEW);
        this.rect(x - 1, y, 2, 2, P.DEW_LIGHT);
        if ((Math.floor(this.tick * 2) + n.id) % 3 === 0) this.rect(x + 2, y - 2, 1, 1, P.WHITE);
      } else if (n.kind === 'sugar') {
        this.rect(x - 4, y - 4, 9, 9, P.INK);
        this.rect(x - 3, y - 3, 7, 7, P.SUGAR_DARK);
        this.rect(x - 2, y - 3, 5, 6, P.SUGAR);
        this.rect(x - 2, y - 2, 2, 3, P.SUGAR_LIGHT);
        this.rect(x + 1, y + 1, 2, 2, P.WHITE);
      } else {
        this.rect(x - 5, y + 1, 11, 5, P.INK);
        this.rect(x - 4, y, 9, 5, P.AMBER_DEEP);
        this.rect(x - 3, y - 1, 6, 3, P.AMBER);
        this.rect(x - 2, y - 1, 3, 1, P.AMBER_LIGHT);
      }
    }
  },

  drawBuildings() {
    for (const b of SIM.buildings) {
      if (b.dead) continue;
      const x = Math.round(b.x - SIM.camera.x), y = Math.round(b.y - SIM.camera.y);
      const w = b.w * TILE, h = b.h * TILE;
      if (x + w < 0 || x > PLAY_W || y + h < 0 || y > PLAY_H) continue;
      const team = b.faction === 'termite'
        ? { d: P.TERM_DARK, m: P.TERM, l: P.TERM_LIGHT }
        : { d: P.ANT_DARK, m: P.ANT, l: P.ANT_LIGHT };
      const damaged = b.hp < b.maxHp * 0.5;
      const flash = b.flashT > 0;

      // Тень и контур.
      this.rect(x + 2, y + 2, w, h, P.INK);
      this.rect(x, y, w, h, P.INK);
      if (b.buildT > 0) {
        this.rect(x + 1, y + 1, w - 2, h - 2, P.OCHRE_DARK);
        for (let sy = y + 2; sy < y + h - 2; sy += 4) this.rect(x + 1, sy, w - 2, 1, P.OCHRE);
        for (let sx = x + 2; sx < x + w - 2; sx += 5) this.rect(sx, y + 1, 1, h - 2, P.OCHRE_LIGHT);
      } else {
        this.rect(x + 1, y + 1, w - 2, h - 2, flash ? P.WHITE : team.d);
        this.rect(x + 2, y + 2, w - 5, h - 5, flash ? P.WHITE : team.m);
        this.rect(x + 2, y + 2, w - 5, 2, team.l);
        // Детали по типу сооружения.
        if (b.kind === 'nest') {
          this.rect(x + 6, y + 8, w - 12, h - 14, P.INK);
          this.rect(x + 8, y + 10, w - 16, h - 18, P.AMBER_DEEP);
          this.rect(x + 10, y + 12, w - 20, h - 22, P.AMBER);
          this.rect(x + 12, y + 14, 4, 3, P.DEW_LIGHT);
          this.rect(x + 10, y + 4, 3, 2, team.l);
          this.rect(x + w - 13, y + 4, 3, 2, team.l);
        } else if (b.kind === 'incubator') {
          for (let i = 0; i < 3; i++) {
            this.rect(x + 4 + i * 8, y + 5, 6, 8, P.INK);
            this.rect(x + 5 + i * 8, y + 6, 4, 6, i === 1 ? P.DEW_LIGHT : P.AMBER);
          }
        } else if (b.kind === 'press') {
          this.rect(x + 4, y + 5, w - 8, h - 10, P.AMBER_DEEP);
          this.rect(x + 6, y + 7, 4, h - 14, P.AMBER_LIGHT);
          this.rect(x + 12, y + 7, 3, h - 14, P.AMBER);
          this.rect(x + 4, y + h - 6, w - 8, 2, P.OCHRE_LIGHT);
        } else if (b.kind === 'airfield') {
          this.rect(x + 3, y + 4, w - 6, h - 8, P.OCHRE_DARK);
          this.rect(x + 6, y + 6, 1, h - 12, P.OCHRE_PALE);
          this.rect(x + w - 7, y + 6, 1, h - 12, P.OCHRE_PALE);
          this.rect(x + 3, y + h / 2 - 1, w - 6, 2, P.OCHRE_PALE);
          this.rect(x + 2, y + 2, 3, 3, team.l);
        } else if (b.kind === 'turret') {
          this.rect(x + 3, y + 3, 10, 10, team.l);
          this.rect(x + 5, y + 5, 6, 6, P.INK);
          this.rect(x + 7, y + 1, 2, 6, P.STEEL);
          this.rect(x + 7, y, 2, 2, P.WHITE);
        }
        if (damaged) {
          this.rect(x + 3, y + 3, 2, 1, P.AMBER_LIGHT);
          this.rect(x + w - 5, y + h - 5, 3, 2, P.AMBER_DEEP);
        }
      }
      if (SIM.selected.includes(b) || SIM.place) this.selectionMark(x, y, w, h, SIM.selected.includes(b));
      this.hpBar(x, y - 4, w, b.hp / b.maxHp);
      if (b.queue.length && b.team === 'player') {
        this.rect(x, y + h + 1, w, 3, P.INK);
        const q = b.queue[0];
        const p = Math.max(0, Math.min(1, 1 - q.time / q.total));
        this.rect(x + 1, y + h + 2, Math.floor((w - 2) * p), 1, P.DEW_LIGHT);
      }
    }
  },

  drawGroundUnits() {
    for (const u of SIM.units) {
      if (u.dead || u.air) continue;
      const x = Math.round(u.x - SIM.camera.x), y = Math.round(u.y - SIM.camera.y);
      if (x < -18 || x > PLAY_W + 18 || y < -18 || y > PLAY_H + 18) continue;
      const spr = getSprite(u.type, u.frame, u.faction);
      const w = spr.width, h = spr.height;
      const sx = Math.round(x - w / 2), sy = Math.round(y - h / 2);
      this.rect(Math.round(x - w * 0.34), Math.round(y + h * 0.28), Math.round(w * 0.68), 3, P.INK);
      const g = this.ctx;
      if (u.facing < 0) {
        g.save();
        g.translate(Math.round(x), 0);
        g.scale(-1, 1);
        g.drawImage(spr, Math.round(-w / 2), sy);
        g.restore();
      } else {
        g.drawImage(spr, sx, sy);
      }
      if (u.flashT > 0) {
        g.save();
        g.globalAlpha = 0.45;
        g.fillStyle = css(P.WHITE);
        g.fillRect(sx, sy, w, h);
        g.restore();
      }
      if (u.carry > 0) {
        this.rect(sx + w - 2, sy - 2, 4, 3, u.carryRes === 'amber' ? P.AMBER_LIGHT : P.DEW_LIGHT);
      }
      if (u.huntT > 0) this.rect(sx + 1, sy - 3, w - 2, 1, P.DEW_LIGHT);
      if (SIM.selected.includes(u)) this.selectionMark(sx - 1, sy - 1, w + 2, h + 2, true);
      if (u.hp < u.maxHp || SIM.selected.includes(u)) this.hpBar(sx, sy - 5, w, u.hp / u.maxHp);
    }
  },

  // Воздушные виды висят на 13 px выше своей тёмной овальной тени.
  drawAirUnits() {
    const AIR_LIFT = 13;
    for (const u of SIM.units) {
      if (u.dead || !u.air) continue;
      const x = Math.round(u.x - SIM.camera.x), y = Math.round(u.y - SIM.camera.y);
      if (x < -18 || x > PLAY_W + 18 || y < -18 || y > PLAY_H + 18) continue;
      const spr = getSprite(u.type, u.frame, u.faction);
      const w = spr.width, h = spr.height;
      const sx = Math.round(x - w / 2), sy = Math.round(y - AIR_LIFT - h / 2);
      this.rect(Math.round(x - 5), Math.round(y + 1), 10, 3, P.INK);
      this.rect(Math.round(x - 3), Math.round(y + 1), 6, 1, P.SHADOW);
      const g = this.ctx;
      if (u.facing < 0) {
        g.save();
        g.translate(Math.round(x), 0);
        g.scale(-1, 1);
        g.drawImage(spr, Math.round(-w / 2), sy);
        g.restore();
      } else {
        g.drawImage(spr, sx, sy);
      }
      if (u.flashT > 0) {
        g.save();
        g.globalAlpha = 0.4;
        g.fillStyle = css(P.WHITE);
        g.fillRect(sx, sy, w, h);
        g.restore();
      }
      if (u.huntT > 0) this.rect(sx + 1, sy - 3, w - 2, 1, P.DEW_LIGHT);
      if (SIM.selected.includes(u)) this.selectionMark(sx - 1, sy - 1, w + 2, h + 2, true);
      if (u.hp < u.maxHp || SIM.selected.includes(u)) this.hpBar(sx, sy - 5, w, u.hp / u.maxHp);
    }
  },

  selectionMark(x, y, w, h, bright) {
    const c = bright ? P.DEW_LIGHT : P.OCHRE_LIGHT;
    this.rect(x, y, 3, 1, c);
    this.rect(x, y, 1, 3, c);
    this.rect(x + w - 3, y, 3, 1, c);
    this.rect(x + w - 1, y, 1, 3, c);
    this.rect(x, y + h - 1, 3, 1, c);
    this.rect(x, y + h - 3, 1, 3, c);
    this.rect(x + w - 3, y + h - 1, 3, 1, c);
    this.rect(x + w - 1, y + h - 3, 1, 3, c);
  },

  hpBar(x, y, w, ratio) {
    const r = Math.max(0, Math.min(1, ratio));
    const n = 8;
    const bx = Math.round(x + w / 2 - n / 2 - 1);
    this.rect(bx, y, n + 2, 3, P.INK);
    const segs = 6;
    const filled = Math.ceil(r * segs);
    for (let i = 0; i < segs; i++) {
      const c = i >= filled ? P.SHADOW : (r > 0.6 ? P.MOSS_LIGHT : r > 0.3 ? P.DEW : P.BLOOD);
      this.rect(bx + 1 + Math.floor(i * (n / segs)), y + 1, Math.max(1, Math.floor(n / segs) - 1), 1, c);
    }
  },

  drawEffects() {
    for (const e of SIM.effects) {
      const x = Math.round(e.x - SIM.camera.x), y = Math.round(e.y - SIM.camera.y);
      const p = e.t / e.dur;
      if (e.type === 'burst') {
        const r = Math.floor(2 + p * 8);
        this.rect(x - r, y - 1, r * 2, 2, p < 0.4 ? P.WHITE : P.AMBER_LIGHT);
        this.rect(x - 1, y - r, 2, r * 2, p < 0.4 ? P.DEW_LIGHT : P.AMBER);
      } else if (e.type === 'hit' || e.type === 'muzzle') {
        this.rect(x - 2, y - 2, 5, 5, p < 0.5 ? P.WHITE : P.DEW_LIGHT);
      } else if (e.type === 'resin' || e.type === 'acid') {
        const c = e.type === 'acid' ? P.MOSS_LIGHT : P.AMBER_LIGHT;
        this.rect(x - 2, y - 1, 5, 3, c);
        this.rect(x - 1, y - 2, 3, 1, P.WHITE);
      } else if (e.type === 'mark') {
        const r = Math.floor(e.r * Math.min(1, p * 2));
        for (let a = 0; a < 24; a++) {
          const ang = a * Math.PI / 12;
          this.rect(x + Math.cos(ang) * r, y + Math.sin(ang) * r, 1, 1, P.DEW_LIGHT);
        }
      } else if (e.type === 'order' || e.type === 'orderAttack') {
        const r = Math.floor(2 + p * 6);
        const c = e.type === 'order' ? P.MOSS_LIGHT : P.BLOOD;
        this.rect(x - r, y, 2, 1, c);
        this.rect(x + r, y, 2, 1, c);
        this.rect(x, y - r, 1, 2, c);
        this.rect(x, y + r, 1, 2, c);
      }
    }
  },

  drawProjectiles() {
    for (const p of SIM.projectiles) {
      const x = Math.round(p.x - SIM.camera.x), y = Math.round(p.y - SIM.camera.y);
      const c = p.kind === 'acid' ? P.MOSS_LIGHT : p.kind === 'sting' ? P.WHITE : P.AMBER_LIGHT;
      this.rect(x - 1, y - 1, 3, 3, P.INK);
      this.rect(x, y, 2, 2, c);
    }
  },

  drawPlacement() {
    const kind = SIM.place;
    const def = BUILDING[kind];
    if (!def) return;
    const tx = Math.floor((SIM.mouseWorld.x) / TILE) - Math.floor(def.w / 2);
    const ty = Math.floor((SIM.mouseWorld.y) / TILE) - Math.floor(def.h / 2);
    const ok = SIM.canPlace(kind, tx, ty, 'player');
    const x = Math.round(tx * TILE - SIM.camera.x), y = Math.round(ty * TILE - SIM.camera.y);
    const w = def.w * TILE, h = def.h * TILE;
    const c = ok ? P.MOSS_LIGHT : P.BLOOD;
    this.rect(x, y, w, 1, c);
    this.rect(x, y + h - 1, w, 1, c);
    this.rect(x, y, 1, h, c);
    this.rect(x + w - 1, y, 1, h, c);
    for (let i = 4; i < w - 4; i += 4) {
      this.rect(x + i, y + 1, 2, 1, c);
      this.rect(x + i, y + h - 2, 2, 1, c);
    }
    for (let j = 4; j < h - 4; j += 4) {
      this.rect(x + 1, y + j, 1, 2, c);
      this.rect(x + w - 2, y + j, 1, 2, c);
    }
  },

  drawSelectionBox() {
    if (!this.drag) return;
    const x0 = Math.round(Math.min(this.drag.x0, this.drag.x1));
    const y0 = Math.round(Math.min(this.drag.y0, this.drag.y1));
    const x1 = Math.round(Math.max(this.drag.x0, this.drag.x1));
    const y1 = Math.round(Math.max(this.drag.y0, this.drag.y1));
    if (x1 - x0 < 3 && y1 - y0 < 3) return;
    this.rect(x0, y0, x1 - x0, 1, P.DEW_LIGHT);
    this.rect(x0, y1, x1 - x0, 1, P.DEW_LIGHT);
    this.rect(x0, y0, 1, y1 - y0, P.DEW_LIGHT);
    this.rect(x1, y0, 1, y1 - y0, P.DEW_LIGHT);
  },

  drawTicker() {
    const y = PLAY_H - 15;
    this.rect(0, y, PLAY_W, 15, P.INK);
    this.rect(0, y, PLAY_W, 1, P.OCHRE_DARK);
    const msg = SIM.ticker.text || 'СВОДКА ГЕНШТАБА: ОБСТАНОВКА НА ПОДОКОННИКЕ СТАБИЛЬНА.';
    const scroll = Math.floor(SIM.ticker.offset / 4);
    const line = msg + '    //    ' + msg;
    const shown = line.slice(scroll, scroll + 68);
    this.text(shown, 3, y + 4, SIM.alertTtl > 0 ? P.BLOOD : P.OCHRE_PALE, 7);
    if (SIM.alertTtl > 0 && Math.floor(this.tick * 4) % 2 === 0) {
      this.text('!ТРЕВОГА', PLAY_W - 48, y + 4, P.BLOOD, 7);
    }
  },

  drawRadio() {
    if (SIM.radio.ttl <= 0) return;
    const MAXW = 286;
    const MAX_LINES = 4;
    let size = 6;
    let lines = this.wrap(SIM.radio.text, MAXW, size);
    while (lines.length > MAX_LINES && size > 5) {
      size -= 1;
      lines = this.wrap(SIM.radio.text, MAXW, size);
    }
    lines = lines.slice(0, MAX_LINES);
    const lh = size + 3;
    const h = 14 + lines.length * lh;
    this.frame(4, 4, 304, h, P.SHADOW, P.OCHRE_LIGHT, P.INK);
    this.text('РАДИОДОНЕСЕНИЕ', 9, 7, P.DEW_LIGHT, 6);
    lines.forEach((ln, i) => this.text(ln, 9, 17 + i * lh, P.OCHRE_PALE, size));
  },

  drawPanel() {
    // Строгая 96-пиксельная рамка Dune II.
    this.rect(PANEL_X, 0, PANEL_W, VIEW_H, P.INK);
    this.rect(PANEL_X, 0, 1, VIEW_H, P.OCHRE_LIGHT);
    this.rect(PANEL_X + 1, 1, PANEL_W - 2, VIEW_H - 2, P.SHADOW);
    this.rect(PANEL_X + 1, 1, PANEL_W - 2, 10, P.OCHRE_DARK);
    this.text('ГЕНШТАБ', PANEL_X + 26, 3, P.DEW_LIGHT, 7);

    const r = SIM.res.player;
    this.rect(PANEL_X + 2, 12, PANEL_W - 4, 22, P.INK);
    this.rect(PANEL_X + 4, 14, 3, 6, P.DEW_LIGHT);
    this.text(RES_SHORT.dew, PANEL_X + 10, 14, P.OCHRE_PALE, 7);
    this.text(String(Math.floor(r.dew)), PANEL_X + 78, 14, P.WHITE, 7);
    this.rect(PANEL_X + 4, 24, 3, 6, P.AMBER);
    this.text(RES_SHORT.amber, PANEL_X + 10, 24, P.OCHRE_PALE, 7);
    this.text(String(Math.floor(r.amber)), PANEL_X + 78, 24, P.WHITE, 7);

    this.drawMinimap();
    this.rect(PANEL_X + 2, 110, PANEL_W - 4, 1, P.OCHRE_DARK);
    const mm = Math.floor(SIM.time / 60), ss = Math.floor(SIM.time % 60);
    this.text(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, PANEL_X + 4, 112, P.OCHRE_PALE, 7);
    this.text(`ВОЛНА ${Math.ceil(SIM.waveTimer)}`, PANEL_X + 48, 112, P.OCHRE_PALE, 7);

    this.drawSelectionCard();
    this.drawCommandButtons();

    this.rect(PANEL_X + 2, 228, PANEL_W - 4, 1, P.OCHRE_DARK);
    const mute = AUDIO.muted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
    this.frame(PANEL_X + 2, 230, 40, 9, P.INK, P.OCHRE_DARK, P.INK);
    this.text(mute, PANEL_X + 4, 231, AUDIO.muted ? P.BLOOD : P.MOSS_LIGHT, 7);
    this.text(SIM.playerFaction === 'termite' ? 'ТЕРМИТЫ' : 'МУРАВЬИ', PANEL_X + 45, 231, P.OCHRE_PALE, 7, 10);
  },

  drawMinimap() {
    this.rect(MINI_X, MINI_Y, MINI_W, MINI_H, P.INK);
    const g = this.ctx;
    g.save();
    g.beginPath();
    g.rect(MINI_X + 1, MINI_Y + 1, MINI_W - 2, MINI_H - 2);
    g.clip();
    // Ровно 2 логических пикселя на тайл: 48x36 -> 96x72.
    const tiles = SIM.world.tiles;
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = tiles[ty * MAP_W + tx];
        let c = P.OCHRE_DARK;
        if (t === 1) c = P.OCHRE;
        else if (t === 2) c = P.CRACK;
        else if (t === 3 || t === 5) c = P.INK;
        else if (t === 4) c = P.MOSS;
        this.rect(MINI_X + tx * 2, MINI_Y + ty * 2, 2, 2, c);
      }
    }
    for (const n of SIM.world.resources) {
      if (n.amount <= 0) continue;
      const c = n.kind === 'amber' ? P.AMBER_LIGHT : n.kind === 'sugar' ? P.WHITE : P.DEW_LIGHT;
      this.rect(MINI_X + n.tx * 2, MINI_Y + n.ty * 2, 2, 2, c);
    }
    for (const b of SIM.buildings) {
      if (b.dead) continue;
      this.rect(MINI_X + b.tx * 2, MINI_Y + b.ty * 2, b.w * 2, b.h * 2,
        b.team === 'player' ? P.DEW_LIGHT : P.BLOOD);
    }
    for (const u of SIM.units) {
      if (u.dead) continue;
      this.rect(MINI_X + Math.floor(u.x / TILE) * 2, MINI_Y + Math.floor(u.y / TILE) * 2, 1, 1,
        u.team === 'player' ? P.WHITE : P.BLOOD);
    }
    const cx = MINI_X + SIM.camera.x / WORLD_W * MINI_W;
    const cy = MINI_Y + SIM.camera.y / WORLD_H * MINI_H;
    const cw = PLAY_W / WORLD_W * MINI_W;
    const ch = PLAY_H / WORLD_H * MINI_H;
    this.rect(cx, cy, cw, 1, P.WHITE);
    this.rect(cx, cy + ch - 1, cw, 1, P.WHITE);
    this.rect(cx, cy, 1, ch, P.WHITE);
    this.rect(cx + cw - 1, cy, 1, ch, P.WHITE);
    g.restore();
    this.rect(MINI_X, MINI_Y, MINI_W, 1, P.OCHRE_LIGHT);
    this.rect(MINI_X, MINI_Y + MINI_H - 1, MINI_W, 1, P.OCHRE_LIGHT);
    this.rect(MINI_X, MINI_Y, 1, MINI_H, P.OCHRE_LIGHT);
    this.rect(MINI_X + MINI_W - 1, MINI_Y, 1, MINI_H, P.OCHRE_LIGHT);
  },

  drawSelectionCard() {
    const X = PANEL_X + 4;
    const W = 88;
    this.frame(PANEL_X + 2, 116, PANEL_W - 4, 40, P.INK, P.OCHRE_DARK, P.INK);
    const sel = SIM.selected.filter(e => !e.dead);
    if (SIM.place) {
      const d = BUILDING[SIM.place];
      this.fitText('РАЗМЕЩЕНИЕ', X, 119, W, P.DEW_LIGHT, 6);
      this.fitText(shortBuildingName(SIM.place), X, 129, W, P.WHITE, 6);
      this.fitText(`РОСА ${d.dew} / СМОЛА ${d.amber}`, X, 139, W, P.OCHRE_PALE, 6);
      this.fitText('ЛКМ — ПОСТАВИТЬ', X, 149, W, P.MOSS_LIGHT, 6);
      return;
    }
    if (!sel.length) {
      this.fitText('ОБЪЕКТ НЕ ВЫБРАН', X, 119, W, P.OCHRE_PALE, 6);
      this.fitText('ЛКМ — ВЫДЕЛЕНИЕ', X, 130, W, P.OCHRE, 6);
      this.fitText('ПКМ — ПРИКАЗ', X, 140, W, P.OCHRE, 6);
      this.fitText('1/2/3 — ГРУППЫ', X, 150, W, P.OCHRE, 6);
      return;
    }
    const e = sel[0];
    if (sel.length > 1) {
      this.fitText(`ВЫДЕЛЕНО: ${sel.length}`, X, 119, W, P.DEW_LIGHT, 6);
      const types = new Map();
      for (const u of sel) types.set(u.type, (types.get(u.type) || 0) + 1);
      let i = 0;
      for (const [type, count] of types) {
        this.fitText(`${count} ${shortUnitName(type)}`, X, 130 + i * 9, W, P.OCHRE_PALE, 6);
        if (++i >= 3) break;
      }
      return;
    }
    if (e.isBuilding) {
      this.fitText(shortBuildingName(e.kind), X, 119, W, P.DEW_LIGHT, 6);
      this.fitText(`HP ${Math.ceil(e.hp)}/${e.maxHp} БР ${e.armor}`, X, 130, W, P.OCHRE_PALE, 6);
      if (e.buildT > 0) {
        this.fitText(`СТРОИТСЯ ${Math.ceil(e.buildT)} С`, X, 140, W, P.DEW, 6);
      } else if (e.queue.length) {
        const q = e.queue[0];
        this.fitText(`ОЧЕРЕДЬ: ${shortUnitName(q.type)}`, X, 140, W, P.WHITE, 6);
        this.fitText(`ГОТОВНОСТЬ ${q.time.toFixed(1)} С`, X, 150, W, P.DEW_LIGHT, 6);
      } else {
        this.fitText(e.def.produces ? 'ПРОИЗВОДСТВО' : 'ДОБЫЧА', X, 140, W, P.OCHRE, 6);
      }
      return;
    }
    this.fitText(shortUnitName(e.type), X, 119, W, P.DEW_LIGHT, 6);
    this.fitText(`HP ${Math.ceil(e.hp)}/${e.maxHp} БР ${e.armor}`, X, 130, W, P.OCHRE_PALE, 6);
    let status = 'ОЖИДАНИЕ ПРИКАЗА';
    if (e.order && e.order.type === 'harvest') status = 'ДОБЫЧА';
    else if (e.order && e.order.type === 'attack') status = 'АТАКА';
    else if (e.order && e.order.type === 'move') status = 'МАРШ';
    else if (e.order && e.order.type === 'leaving') status = 'ВОЗВРАТ';
    if (e.carry > 0) status = `ГРУЗ ${e.carry}`;
    this.fitText(status, X, 140, W, P.OCHRE, 6);
    if (e.def.abilityCd) {
      const cd = Math.ceil(e.abilityCd);
      this.fitText(`Q МЕТКА: ${cd > 0 ? cd + ' С' : 'ГОТОВА'}`, X, 150, W, cd > 0 ? P.OCHRE : P.DEW_LIGHT, 6);
    } else if (e.slowT > 0) {
      this.fitText('ЗАМЕДЛЕНИЕ СМОЛЫ', X, 150, W, P.BLOOD, 6);
    }
  },

  drawCommandButtons() {
    const r = SIM.res.player;
    for (const b of this.commandButtons()) {
      const rect = this.buttonRect(b.col, b.row);
      let enabled = true;
      if (b.cost) enabled = r.dew >= b.cost.dew && r.amber >= b.cost.amber;
      if (b.id === 'ability') {
        enabled = SIM.selected.some(u => !u.dead && u.def.abilityCd && u.abilityCd <= 0);
      }
      const fill = enabled ? P.INK : P.SHADOW;
      const border = enabled ? P.OCHRE : P.CRACK;
      this.frame(rect.x, rect.y, rect.w, rect.h, fill, border, P.INK);
      const txtColor = enabled ? (b.cost ? P.WHITE : P.DEW_LIGHT) : P.OCHRE_DARK;
      const priceW = b.cost ? 13 : 0;
      this.fitText(b.label, rect.x + 3, rect.y + 3, rect.w - 6 - priceW, txtColor, 6, 5);
      if (b.cost) {
        this.fitText(String(b.cost.dew), rect.x + rect.w - priceW + 3, rect.y + 3, priceW - 4,
          enabled ? P.DEW : P.OCHRE_DARK, 6, 5);
      }
      if (b.id === 'cancel' && SIM.place) this.rect(rect.x, rect.y, rect.w, 1, P.BLOOD);
    }
  },

  drawStart() {
    const g = this.ctx;
    this.rect(0, 0, VIEW_W, VIEW_H, P.INK);
    // Сухой паркет за титульным экраном.
    for (let y = 0; y < VIEW_H; y += 16) {
      for (let x = 0; x < VIEW_W; x += 16) {
        this.rect(x, y, 16, 16, ((x + y) / 16) % 2 ? P.OCHRE_DARK : P.CRACK);
        this.rect(x, y + 7, 16, 1, P.INK);
      }
    }
    this.rect(0, 0, VIEW_W, VIEW_H, P.SHADOW);
    g.globalAlpha = 0.84;
    this.rect(0, 0, VIEW_W, VIEW_H, P.INK);
    g.globalAlpha = 1;

    this.frame(16, 10, VIEW_W - 32, VIEW_H - 20, P.INK, P.OCHRE_LIGHT, P.SHADOW);
    this.text('ПЛИНТУС: СВОДКА ГЕНШТАБА', 42, 20, P.DEW_LIGHT, 11);
    this.rect(30, 36, 366, 1, P.OCHRE);
    this.text('ТРЕТИЙ ДЕНЬ ОСАДЫ ПОДОКОННИКА.', 30, 44, P.OCHRE_PALE, 8);
    this.text('ЗАПАСЫ САХАРНОЙ РОСЫ НА ИСХОДЕ.', 30, 56, P.OCHRE_PALE, 8);
    this.text('КОЛОНИЯ ПРОТИВНИКА СТЯГИВАЕТ РЕЗЕРВЫ', 30, 68, P.OCHRE, 8);
    this.text('К ПРОЛИТОЙ КАПЛЕ СИРОПА. ОТСТУПАТЬ', 30, 80, P.OCHRE, 8);
    this.text('НЕКУДА — ПОЗАДИ СУХОЙ ПЛИНТУС.', 30, 92, P.OCHRE, 8);
    this.rect(30, 108, 366, 1, P.OCHRE_DARK);
    this.text('ВЫБЕРИТЕ СТОРОНУ:', 30, 116, P.DEW_LIGHT, 8);
    this.text('РОСА — ОСНОВНОЙ РЕСУРС   СМОЛА — БРОНЯ, ПВО, ВОЗДУХ', 30, 132, P.OCHRE, 7, 64);

    this.frame(30, 176, 170, 32, P.INK, P.TERM_LIGHT, P.SHADOW);
    this.text('ТЕРМИТЫ', 40, 181, P.TERM_LIGHT, 9);
    this.text('ПРОЧНОСТЬ / ОСАДА', 40, 194, P.OCHRE_PALE, 7);

    this.frame(226, 176, 170, 32, P.INK, P.ANT_LIGHT, P.SHADOW);
    this.text('ЧЁРНЫЕ САДОВЫЕ МУРАВЬИ', 232, 181, P.ANT_LIGHT, 7);
    this.text('ЧИСЛО / АУРА / ПЧЁЛЫ', 232, 194, P.OCHRE_PALE, 7);

    this.text('СТРЕЛКИ/WASD — КАМЕРА   ЛКМ — ВЫДЕЛЕНИЕ   ПКМ — ПРИКАЗ', 30, 216, P.OCHRE, 7, 64);
  },

  drawEndOverlay() {
    const win = SIM.outcome === 'victory';
    this.rect(40, 40, 346, 158, P.INK);
    this.frame(40, 40, 346, 158, P.INK, win ? P.DEW_LIGHT : P.BLOOD, P.SHADOW);
    this.fitText(win ? 'ОПЕРАЦИЯ ЗАВЕРШЕНА' : 'ГНЕЗДО ПОТЕРЯНО', 56, 54, 314,
      win ? P.DEW_LIGHT : P.BLOOD, 10, 7);
    this.rect(56, 72, 314, 1, P.OCHRE);
    const msgLines = this.wrap(win ? MESSAGE_VICTORY : 'СВЯЗЬ С ПОДОКОННИКОМ ПРЕРВАНА. СВОДКА НЕ ПЕРЕДАНА.', 310, 7).slice(0, 2);
    msgLines.forEach((ln, i) => this.text(ln, 56, 80 + i * 9, P.OCHRE_PALE, 7));
    const baseY = 80 + msgLines.length * 9 + 6;
    this.fitText(`ПОТЕРИ ПРОТИВНИКА: ${SIM.kills.player}`, 56, baseY, 300, P.OCHRE, 7);
    this.fitText(`НАШИ ПОТЕРИ: ${SIM.kills.enemy}`, 56, baseY + 11, 300, P.OCHRE, 7);
    this.fitText(`ВРЕМЯ ОПЕРАЦИИ: ${Math.floor(SIM.time)} С`, 56, baseY + 22, 300, P.OCHRE, 7);
    this.frame(138, 172, 150, 18, P.INK, P.OCHRE_LIGHT, P.SHADOW);
    this.fitText('НАЧАТЬ ЗАНОВО', 150, 177, 126, P.DEW_LIGHT, 7);
  }
};

const MESSAGE_VICTORY = 'ПРОТИВНИК ОТБРОШЕН ОТ ПОДОКОННИКА. СВОДКА ПЕРЕДАНА В АРХИВ.';

function shortUnitName(type) {
  const map = {
    termite_worker: 'РАБОЧИЙ',
    termite_nose: 'НОСАЧ',
    termite_spitter: 'ПЛЮЮЩИЙ',
    rhinoceros_beetle: 'НОСОРОГ',
    paper_wasp: 'БУМ.ОСА',
    garden_worker: 'РАБОЧИЙ',
    garden_soldier: 'СОЛДАТ',
    red_wood_ant: 'РЫЖИЙ',
    ant_bulldog: 'БУЛЬДОГ',
    honeybee: 'ПЧЁЛЫ x5'
  };
  return map[type] || UNIT[type].name.slice(0, 10).toUpperCase();
}

function shortBuildingName(kind) {
  const map = {
    nest: 'ГНЕЗДО',
    incubator: 'ИНКУБАТОР',
    press: 'ПРЕСС',
    airfield: 'АЭРОДРОМ',
    turret: 'БАШНЯ'
  };
  return map[kind] || BUILDING[kind].name.slice(0, 10).toUpperCase();
}
