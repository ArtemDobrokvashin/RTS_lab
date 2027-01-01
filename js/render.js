// Рендер: логический буфер строго 640 x 360 (целочисленный x4 на 2560 x 1440),
// ctx.imageSmoothingEnabled = false. Справа — строгая штабная панель 144 px в духе Dune II
// на Mega Drive, без градиентов и мультяшных иконок.

import {
  VIEW_W, VIEW_H, PANEL_X, PANEL_W, PLAY_W, PLAY_H,
  MAP_W, MAP_H, TILE, WORLD_W, WORLD_H,
  UNIT, BUILDING, FACTION, BUILD_ORDER, RES_SHORT, AIR_LIFT
} from './config.js';
import { css, P } from './palette.js';
import { getSprite } from './sprites.js';
import { SIM } from './sim.js';
import { AUDIO } from './audio.js';

// --- Геометрия правой панели (144 логических пикселя).
const CMD_X = [PANEL_X + 3, PANEL_X + 73];
const CMD_Y = 246;
const CMD_W = 68;
const CMD_H = 15;
const CMD_ROW = 16;

const MINI_X = PANEL_X;
const MINI_Y = 52;
const MINI_W = PANEL_W;
const MINI_H = 108;
const MINI_TILE = 3; // 48 x 36 тайлов -> 144 x 108 пикселей

// Шрифт терминала. Моноширинный, только системный, без внешних файлов.
const FONT = '"Courier New", Courier, monospace';

export const RENDER = {
  canvas: null,
  ctx: null,
  drag: null,       // {x0,y0,x1,y1} в логических координатах поля
  screen: 'start',  // 'start' | 'game' | 'end'
  tick: 0,

  init(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.ctx.imageSmoothingEnabled = false;
    this.screen = 'start';
  },

  resize() {
    // Буфер 640x360 не меняется: растяжение до окна делает CSS с image-rendering: pixelated.
    this.ctx.imageSmoothingEnabled = false;
  },

  clampCamera() {
    SIM.camera.x = Math.max(0, Math.min(WORLD_W - PLAY_W, Math.round(SIM.camera.x)));
    SIM.camera.y = Math.max(0, Math.min(WORLD_H - PLAY_H, Math.round(SIM.camera.y)));
  },

  // ---------------------------------------------------------------- примитивы
  text(s, x, y, color = P.WHITE, size = 9, maxChars = 0) {
    const g = this.ctx;
    const str = maxChars ? String(s).slice(0, maxChars) : String(s);
    g.font = `${size}px ${FONT}`;
    g.textBaseline = 'top';
    g.fillStyle = css(color);
    g.fillText(str, Math.round(x), Math.round(y));
  },

  // Текст, который гарантированно влезает в ширину w пикселей: подбор кегля вниз.
  fitText(s, x, y, w, color = P.WHITE, maxSize = 9, minSize = 6) {
    const g = this.ctx;
    const str = String(s);
    let size = maxSize;
    for (; size > minSize; size--) {
      g.font = `${size}px ${FONT}`;
      if (g.measureText(str).width <= w) break;
    }
    g.font = `${size}px ${FONT}`;
    g.textBaseline = 'top';
    g.fillStyle = css(color);
    g.fillText(str, Math.round(x), Math.round(y));
  },

  // Текст, выровненный по правому краю.
  textRight(s, xRight, y, color = P.WHITE, size = 9) {
    const g = this.ctx;
    g.font = `${size}px ${FONT}`;
    g.textBaseline = 'top';
    g.fillStyle = css(color);
    const w = g.measureText(String(s)).width;
    g.fillText(String(s), Math.round(xRight - w), Math.round(y));
  },

  // Перенос строк по словам под ширину w при кегле size.
  wrap(s, w, size) {
    const g = this.ctx;
    g.font = `${size}px ${FONT}`;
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

  // Эллипс, залитый построчно (пиксельно, без сглаживания).
  ellipseFill(cx, cy, rx, ry, color) {
    for (let dy = -ry; dy <= ry; dy++) {
      const t = 1 - (dy * dy) / (ry * ry || 1);
      if (t < 0) continue;
      const half = Math.round(rx * Math.sqrt(t));
      this.rect(cx - half, cy + dy, half * 2 + 1, 1, color);
    }
  },

  // Пунктирное кольцо (аура бульдога).
  dashedRing(cx, cy, r, color, step = 44, dot = 2) {
    for (let a = 0; a < step; a++) {
      const ang = (a / step) * Math.PI * 2;
      this.rect(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, dot, dot, color);
    }
  },

  // ---------------------------------------------------------------- хит-тесты
  commandButtons() {
    const faction = SIM.playerFaction;
    const units = FACTION[faction].units;
    const buttons = [];
    units.forEach((type, i) => {
      buttons.push({ id: 'u:' + type, col: 0, row: i, label: shortUnitName(type), cost: UNIT[type] });
    });
    BUILD_ORDER.forEach((kind, i) => {
      if (i === 0) return; // Гнездо не строится вручную.
      buttons.push({ id: 'b:' + kind, col: 1, row: i - 1, label: shortBuildingName(kind), cost: BUILDING[kind] });
    });
    buttons.push({ id: 'ability', col: 0, row: 5, label: 'Q ОХОТА' });
    buttons.push({ id: 'cancel', col: 1, row: 5, label: 'ОТМЕНА' });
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
    if (x >= PANEL_X + 3 && x < PANEL_X + 67 && y >= 342 && y < 360) return { id: 'mute' };
    return null;
  },

  hitStart(x, y) {
    if (x >= 48 && x < 300 && y >= 262 && y < 310) return 'termite';
    if (x >= 340 && x < 592 && y >= 262 && y < 310) return 'ant';
    return null;
  },

  hitEnd(x, y) {
    if (x >= 208 && x < 432 && y >= 258 && y < 286) return 'restart';
    return null;
  },

  hitMinimap(x, y) {
    if (x < MINI_X || x >= MINI_X + MINI_W || y < MINI_Y || y >= MINI_Y + MINI_H) return null;
    return {
      x: (x - MINI_X) / MINI_W * WORLD_W - PLAY_W / 2,
      y: (y - MINI_Y) / MINI_H * WORLD_H - PLAY_H / 2
    };
  },

  // ---------------------------------------------------------------- кадр
  draw() {
    const g = this.ctx;
    g.imageSmoothingEnabled = false;
    this.tick += 1 / 30;
    this.rect(0, 0, VIEW_W, VIEW_H, P.INK);
    if (this.screen === 'start') { this.drawStart(); return; }
    this.clampCamera();
    this.drawPlayfield();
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
    this.drawAuraRings();
    this.drawGroundUnits();
    this.drawEffects();
    this.drawProjectiles();
    this.drawAirUnits();
    if (this.drag) this.drawSelectionBox();
    this.drawTicker();
    this.drawRadio();
    g.restore();
  },

  // ---------------------------------------------------------------- ресурсы
  drawResources() {
    for (const n of SIM.world.resources) {
      if (n.amount <= 0) continue;
      const x = Math.round(n.x - SIM.camera.x), y = Math.round(n.y - SIM.camera.y);
      if (x < -16 || x > PLAY_W + 16 || y < -16 || y > PLAY_H + 16) continue;
      if (n.kind === 'dew') {
        this.ellipseFill(x, y + 3, 6, 2, P.INK);
        this.rect(x - 4, y - 1, 9, 4, P.DEW);
        this.rect(x - 3, y - 2, 7, 2, P.DEW_LIGHT);
        this.rect(x - 2, y - 2, 3, 1, P.WHITE);
        this.rect(x + 3, y, 1, 2, P.DEW);
        if ((Math.floor(this.tick * 2) + n.id) % 3 === 0) this.rect(x + 5, y - 4, 1, 1, P.WHITE);
      } else if (n.kind === 'sugar') {
        // Кристалл рафинада: грань, тень, блик.
        this.ellipseFill(x, y + 5, 7, 2, P.INK);
        this.rect(x - 5, y - 4, 11, 10, P.INK);
        this.rect(x - 4, y - 5, 9, 10, P.SUGAR_DARK);
        this.rect(x - 3, y - 5, 7, 8, P.SUGAR);
        this.rect(x - 3, y - 4, 3, 4, P.SUGAR_LIGHT);
        this.rect(x + 2, y - 1, 2, 3, P.WHITE);
        this.rect(x - 1, y + 2, 3, 1, P.SUGAR_DARK);
      } else {
        // Наплыв Янтарной Смолы.
        this.ellipseFill(x, y + 4, 8, 2, P.INK);
        this.rect(x - 6, y - 1, 13, 5, P.INK);
        this.rect(x - 5, y - 2, 11, 5, P.AMBER_DEEP);
        this.rect(x - 4, y - 3, 8, 3, P.AMBER);
        this.rect(x - 3, y - 3, 4, 1, P.AMBER_LIGHT);
        this.rect(x + 2, y + 1, 2, 1, P.AMBER_LIGHT);
      }
    }
  },

  // ---------------------------------------------------------------- здания
  drawBuildings() {
    for (const b of SIM.buildings) {
      if (b.dead) continue;
      const x = Math.round(b.x - SIM.camera.x), y = Math.round(b.y - SIM.camera.y);
      const w = b.w * TILE, h = b.h * TILE;
      if (x + w < 0 || x > PLAY_W || y + h < 0 || y > PLAY_H) continue;
      const team = b.faction === 'termite'
        ? { d: P.TERM_DARK, m: P.TERM, l: P.TERM_LIGHT }
        : { d: P.ANT_DARK, m: P.ANT, l: P.ANT_LIGHT };
      const flash = b.flashT > 0;

      // Тень и тёмный контур.
      this.rect(x + 4, y + 5, w, h, P.SHADOW);
      this.rect(x, y, w, h, P.INK);

      if (b.buildT > 0) {
        // Стройплощадка: леса и настил.
        this.rect(x + 1, y + 1, w - 2, h - 2, P.OCHRE_DARK);
        for (let sy = y + 3; sy < y + h - 3; sy += 6) this.rect(x + 2, sy, w - 4, 1, P.OCHRE);
        for (let sx = x + 3; sx < x + w - 3; sx += 8) this.rect(sx, y + 2, 1, h - 4, P.OCHRE_LIGHT);
      } else if (b.kind === 'nest') {
        // Маточное гнездо: купол с входным отверстием.
        this.rect(x + 1, y + 1, w - 2, h - 2, team.d);
        this.rect(x + 3, y + 3, w - 6, h - 6, team.m);
        this.rect(x + 3, y + 3, w - 6, 2, team.l);
        this.ellipseFill(x + w / 2, y + h / 2 + 4, Math.floor(w * 0.34), Math.floor(h * 0.3), P.OCHRE_DARK);
        this.ellipseFill(x + w / 2, y + h / 2 + 4, Math.floor(w * 0.28), Math.floor(h * 0.24), P.AMBER_DEEP);
        this.ellipseFill(x + w / 2, y + h / 2 + 2, Math.floor(w * 0.2), Math.floor(h * 0.16), P.AMBER);
        this.ellipseFill(x + w / 2 - 3, y + h / 2 - 1, 5, 3, P.AMBER_LIGHT);
        this.rect(x + w / 2 - 7, y + h - 20, 14, 16, P.INK);
        this.rect(x + w / 2 - 5, y + h - 18, 10, 14, P.SHADOW);
        this.rect(x + 6, y + 6, 6, 4, team.l);
        this.rect(x + w - 12, y + 6, 6, 4, team.l);
        this.rect(x + 6, y + h - 10, 6, 4, team.l);
        this.rect(x + w - 12, y + h - 10, 6, 4, team.l);
      } else if (b.kind === 'incubator') {
        // Инкубатор: камеры с яйцами.
        this.rect(x + 1, y + 1, w - 2, h - 2, team.d);
        this.rect(x + 3, y + 3, w - 6, h - 6, team.m);
        this.rect(x + 3, y + 3, w - 6, 2, team.l);
        for (let i = 0; i < 3; i++) {
          const ex = x + 8 + i * 13, ey = y + 10;
          this.rect(ex, ey, 10, 26, P.INK);
          this.rect(ex + 1, ey + 1, 8, 24, i === 1 ? P.DEW : P.AMBER);
          this.rect(ex + 2, ey + 2, 3, 8, i === 1 ? P.DEW_LIGHT : P.AMBER_LIGHT);
          this.rect(ex + 4, ey + 12, 3, 6, i === 1 ? P.WHITE : P.AMBER_LIGHT);
        }
        this.rect(x + 4, y + h - 8, w - 8, 4, P.OCHRE_DARK);
      } else if (b.kind === 'press') {
        // Смоляной пресс: чан с настилом и давильным брусом.
        this.rect(x + 1, y + 1, w - 2, h - 2, team.d);
        this.rect(x + 3, y + 3, w - 6, h - 10, P.AMBER_DEEP);
        this.rect(x + 6, y + 6, w - 12, h - 18, P.AMBER);
        this.rect(x + 8, y + 8, 5, h - 24, P.AMBER_LIGHT);
        this.rect(x + 12, y + 14, w - 24, 5, P.OCHRE_LIGHT);
        this.rect(x + 6, y + h - 12, w - 12, 3, P.OCHRE_PALE);
        this.rect(x + 3, y + 3, w - 6, 2, team.l);
      } else if (b.kind === 'airfield') {
        // Взлётная площадка: настил с разметкой.
        this.rect(x + 1, y + 1, w - 2, h - 2, team.d);
        this.rect(x + 3, y + 3, w - 6, h - 6, P.OCHRE_DARK);
        this.rect(x + 6, y + 6, 2, h - 12, P.OCHRE_PALE);
        this.rect(x + w - 8, y + 6, 2, h - 12, P.OCHRE_PALE);
        this.rect(x + 8, y + h / 2 - 1, w - 16, 3, P.OCHRE_PALE);
        for (let i = 0; i < 3; i++) this.rect(x + 14 + i * 7, y + 10, 3, 2, team.l);
        this.rect(x + 4, y + 4, 4, 4, team.l);
      } else if (b.kind === 'turret') {
        // Смоляная башня: станина, ствол, дульный срез.
        this.rect(x + 1, y + 1, w - 2, h - 2, team.d);
        this.rect(x + 4, y + 7, w - 8, h - 10, team.l);
        this.rect(x + 4, y + 7, w - 8, 2, team.l);
        this.ellipseFill(x + w / 2, y + 13, 6, 6, P.INK);
        this.ellipseFill(x + w / 2, y + 13, 4, 4, P.STEEL);
        this.rect(x + w / 2, y + 3, 4, 9, P.INK);
        this.rect(x + w / 2 + 1, y + 4, 2, 7, P.WHITE);
        this.rect(x + w / 2 + 1, y + 3, 3, 2, P.DEW_LIGHT);
        this.rect(x + 5, y + h - 5, w - 10, 3, P.OCHRE_DARK);
      } else {
        this.rect(x + 1, y + 1, w - 2, h - 2, team.d);
        this.rect(x + 3, y + 3, w - 6, h - 6, team.m);
        this.rect(x + 3, y + 3, w - 6, 2, team.l);
      }

      if (flash) {
        const g = this.ctx;
        g.save();
        g.globalAlpha = 0.35;
        this.rect(x + 1, y + 1, w - 2, h - 2, P.WHITE);
        g.restore();
      }

      const selected = SIM.selected.includes(b);
      if (selected || SIM.place) this.selectionMark(x - 2, y - 2, w + 4, h + 4, selected);
      this.hpBar(x + w / 2, y - 7, b.hp / b.maxHp);
      if (b.queue.length && b.team === 'player') {
        this.rect(x, y + h + 2, w, 4, P.INK);
        const q = b.queue[0];
        const p = Math.max(0, Math.min(1, 1 - q.time / q.total));
        this.rect(x + 1, y + h + 3, Math.floor((w - 2) * p), 2, P.DEW_LIGHT);
      }
    }
  },

  // Тонкое пунктирное кольцо ауры вокруг ног бульдога.
  drawAuraRings() {
    for (const u of SIM.units) {
      if (u.dead || !u.def.auraRadius) continue;
      const x = Math.round(u.x - SIM.camera.x), y = Math.round(u.y - SIM.camera.y);
      if (x < -u.def.auraRadius || x > PLAY_W + u.def.auraRadius) continue;
      if (y < -u.def.auraRadius || y > PLAY_H + u.def.auraRadius) continue;
      const active = u.huntT > 0;
      const color = active ? P.DEW_LIGHT : (u.team === 'player' ? P.AMBER_LIGHT : P.BLOOD);
      this.dashedRing(x, y + 2, u.def.auraRadius, color, 48, 2);
    }
  },

  // ---------------------------------------------------------------- наземные виды
  drawGroundUnits() {
    for (const u of SIM.units) {
      if (u.dead || u.air) continue;
      const x = Math.round(u.x - SIM.camera.x), y = Math.round(u.y - SIM.camera.y);
      if (x < -40 || x > PLAY_W + 40 || y < -40 || y > PLAY_H + 40) continue;
      const spr = getSprite(u.type, u.frame, u.facing < 0, !!u.vert);
      const w = spr.width, h = spr.height;
      const sx = Math.round(x - w / 2), sy = Math.round(y - h / 2);

      // Тень под туловищем.
      this.ellipseFill(x, Math.round(y + h * 0.22), Math.round(w * 0.34), 3, P.INK);
      this.ctx.drawImage(spr, sx, sy);

      if (u.flashT > 0) {
        const g = this.ctx;
        g.save();
        g.globalAlpha = 0.4;
        this.rect(sx, sy, w, h, P.WHITE);
        g.restore();
      }
      // Переносимая капля ресурса видна перед головой.
      if (u.carry > 0) {
        const hx = u.facing < 0 ? sx - 2 : sx + w - 4;
        const hy = sy + Math.round(h * 0.4);
        this.rect(hx, hy, 6, 5, P.INK);
        this.rect(hx + 1, hy + 1, 4, 3, u.carryRes === 'amber' ? P.AMBER : P.DEW);
        this.rect(hx + 1, hy + 1, 2, 1, u.carryRes === 'amber' ? P.AMBER_LIGHT : P.WHITE);
      }
      if (u.huntT > 0) this.rect(sx + 2, sy - 4, w - 4, 2, P.DEW_LIGHT);
      const selected = SIM.selected.includes(u);
      if (selected) this.selectionMark(sx - 2, sy - 2, w + 4, h + 4, true);
      if (u.hp < u.maxHp || selected) this.hpBar(Math.round(x), sy - 7, u.hp / u.maxHp);
    }
  },

  // ---------------------------------------------------------------- воздушные виды
  // Висят на 18 px (оса) или 16 px (пчела) выше тёмной овальной тени на земле.
  drawAirUnits() {
    for (const u of SIM.units) {
      if (u.dead || !u.air) continue;
      const x = Math.round(u.x - SIM.camera.x), y = Math.round(u.y - SIM.camera.y);
      if (x < -48 || x > PLAY_W + 48 || y < -48 || y > PLAY_H + 48) continue;
      const lift = AIR_LIFT[u.type] || 18;
      const spr = getSprite(u.type, u.frame, u.facing < 0, false);
      const w = spr.width, h = spr.height;
      const sx = Math.round(x - w / 2), sy = Math.round(y - lift - h / 2);

      // Тёмная овальная тень на земле.
      this.ellipseFill(x, y + 2, 8, 3, P.INK);
      this.ellipseFill(x, y + 2, 5, 1, P.SHADOW);

      this.ctx.drawImage(spr, sx, sy);
      if (u.flashT > 0) {
        const g = this.ctx;
        g.save();
        g.globalAlpha = 0.35;
        this.rect(sx, sy, w, h, P.WHITE);
        g.restore();
      }
      if (u.huntT > 0) this.rect(sx + 2, sy - 4, w - 4, 2, P.DEW_LIGHT);
      const selected = SIM.selected.includes(u);
      if (selected) this.selectionMark(sx - 2, sy - 2, w + 4, h + 4, true);
      if (u.hp < u.maxHp || selected) this.hpBar(Math.round(x), sy - 7, u.hp / u.maxHp);
    }
  },

  selectionMark(x, y, w, h, bright) {
    const c = bright ? P.DEW_LIGHT : P.OCHRE_LIGHT;
    const L = 5;
    this.rect(x, y, L, 1, c);
    this.rect(x, y, 1, L, c);
    this.rect(x + w - L, y, L, 1, c);
    this.rect(x + w - 1, y, 1, L, c);
    this.rect(x, y + h - 1, L, 1, c);
    this.rect(x, y + h - L, 1, L, c);
    this.rect(x + w - L, y + h - 1, L, 1, c);
    this.rect(x + w - 1, y + h - L, 1, L, c);
  },

  hpBar(cx, y, ratio) {
    const r = Math.max(0, Math.min(1, ratio));
    const n = 12;
    const bx = Math.round(cx - n / 2 - 1);
    this.rect(bx, y, n + 2, 4, P.INK);
    const segs = 6;
    const filled = Math.ceil(r * segs);
    for (let i = 0; i < segs; i++) {
      const c = i >= filled ? P.SHADOW : (r > 0.6 ? P.MOSS_LIGHT : r > 0.3 ? P.DEW : P.BLOOD);
      this.rect(bx + 1 + i * 2, y + 1, 1, 2, c);
    }
  },

  // ---------------------------------------------------------------- эффекты
  drawEffects() {
    for (const e of SIM.effects) {
      const x = Math.round(e.x - SIM.camera.x), y = Math.round(e.y - SIM.camera.y);
      const p = Math.min(1, e.t / e.dur);
      if (e.type === 'burst') {
        const r = Math.floor(3 + p * 11);
        this.rect(x - r, y - 1, r * 2, 2, p < 0.4 ? P.WHITE : P.AMBER_LIGHT);
        this.rect(x - 1, y - r, 2, r * 2, p < 0.4 ? P.DEW_LIGHT : P.AMBER);
      } else if (e.type === 'hit' || e.type === 'muzzle') {
        const r = p < 0.5 ? 4 : 3;
        this.rect(x - r, y - r, r * 2, r * 2, p < 0.5 ? P.WHITE : P.DEW_LIGHT);
      } else if (e.type === 'resin' || e.type === 'acid' || e.type === 'sting') {
        const c = e.type === 'acid' ? P.MOSS_LIGHT : e.type === 'sting' ? P.WHITE : P.AMBER_LIGHT;
        this.ellipseFill(x, y, 4, 3, c);
        this.rect(x - 1, y - 2, 2, 2, P.WHITE);
      } else if (e.type === 'mark') {
        const r = Math.floor(e.r * Math.min(1, p * 2));
        this.dashedRing(x, y, r, P.DEW_LIGHT, 40, 2);
        this.dashedRing(x, y, Math.max(4, r - 10), P.WHITE, 24, 1);
      } else if (e.type === 'order' || e.type === 'orderAttack') {
        const r = Math.floor(3 + p * 9);
        const c = e.type === 'order' ? P.MOSS_LIGHT : P.BLOOD;
        this.rect(x - r, y, 3, 1, c);
        this.rect(x + r, y, 3, 1, c);
        this.rect(x, y - r, 1, 3, c);
        this.rect(x, y + r, 1, 3, c);
      }
    }
  },

  drawProjectiles() {
    for (const p of SIM.projectiles) {
      const x = Math.round(p.x - SIM.camera.x), y = Math.round(p.y - SIM.camera.y);
      const c = p.kind === 'acid' ? P.MOSS_LIGHT : p.kind === 'sting' ? P.WHITE : P.AMBER_LIGHT;
      this.rect(x - 2, y - 2, 5, 5, P.INK);
      this.rect(x - 1, y - 1, 3, 3, c);
      this.rect(x - 1, y - 1, 1, 1, P.WHITE);
    }
  },

  drawPlacement() {
    const kind = SIM.place;
    const def = BUILDING[kind];
    if (!def) return;
    const tx = Math.floor(SIM.mouseWorld.x / TILE) - Math.floor(def.w / 2);
    const ty = Math.floor(SIM.mouseWorld.y / TILE) - Math.floor(def.h / 2);
    const ok = SIM.canPlace(kind, tx, ty, 'player');
    const x = Math.round(tx * TILE - SIM.camera.x), y = Math.round(ty * TILE - SIM.camera.y);
    const w = def.w * TILE, h = def.h * TILE;
    const c = ok ? P.MOSS_LIGHT : P.BLOOD;
    this.rect(x, y, w, 1, c);
    this.rect(x, y + h - 1, w, 1, c);
    this.rect(x, y, 1, h, c);
    this.rect(x + w - 1, y, 1, h, c);
    for (let i = 6; i < w - 6; i += 6) {
      this.rect(x + i, y + 2, 3, 1, c);
      this.rect(x + i, y + h - 3, 3, 1, c);
    }
    for (let j = 6; j < h - 6; j += 6) {
      this.rect(x + 2, y + j, 1, 3, c);
      this.rect(x + w - 3, y + j, 1, 3, c);
    }
  },

  drawSelectionBox() {
    if (!this.drag) return;
    const x0 = Math.round(Math.min(this.drag.x0, this.drag.x1));
    const y0 = Math.round(Math.min(this.drag.y0, this.drag.y1));
    const x1 = Math.round(Math.max(this.drag.x0, this.drag.x1));
    const y1 = Math.round(Math.max(this.drag.y0, this.drag.y1));
    if (x1 - x0 < 4 && y1 - y0 < 4) return;
    this.rect(x0, y0, x1 - x0, 1, P.DEW_LIGHT);
    this.rect(x0, y1, x1 - x0, 1, P.DEW_LIGHT);
    this.rect(x0, y0, 1, y1 - y0, P.DEW_LIGHT);
    this.rect(x1, y0, 1, y1 - y0, P.DEW_LIGHT);
  },

  // ---------------------------------------------------------------- бегущая строка
  drawTicker() {
    const y = PLAY_H - 22;
    this.rect(0, y, PLAY_W, 22, P.INK);
    this.rect(0, y, PLAY_W, 1, P.OCHRE_DARK);
    const msg = SIM.ticker.text || 'СВОДКА ГЕНШТАБА: ОБСТАНОВКА НА ПОДОКОННИКЕ СТАБИЛЬНА.';
    const scroll = Math.floor(SIM.ticker.offset / 6);
    const line = msg + '    //    ' + msg;
    const shown = line.slice(scroll, scroll + 92);
    this.text(shown, 6, y + 7, SIM.alertTtl > 0 ? P.BLOOD : P.OCHRE_PALE, 9);
    if (SIM.alertTtl > 0 && Math.floor(this.tick * 4) % 2 === 0) {
      this.text('!ТРЕВОГА', PLAY_W - 66, y + 7, P.BLOOD, 9);
    }
  },

  // ---------------------------------------------------------------- радиодонесение
  drawRadio() {
    if (SIM.radio.ttl <= 0) return;
    const MAXW = 372;
    const MAX_LINES = 4;
    let size = 9;
    let lines = this.wrap(SIM.radio.text, MAXW, size);
    while (lines.length > MAX_LINES && size > 7) {
      size -= 1;
      lines = this.wrap(SIM.radio.text, MAXW, size);
    }
    lines = lines.slice(0, MAX_LINES);
    const lh = size + 4;
    const h = 22 + lines.length * lh;
    this.frame(6, 6, 392, h, P.SHADOW, P.OCHRE_LIGHT, P.INK);
    this.text('РАДИОДОНЕСЕНИЕ', 14, 11, P.DEW_LIGHT, 8);
    this.rect(14, 21, 376, 1, P.OCHRE_DARK);
    lines.forEach((ln, i) => this.text(ln, 14, 26 + i * lh, P.OCHRE_PALE, size));
  },

  // ---------------------------------------------------------------- правая панель
  drawPanel() {
    this.rect(PANEL_X, 0, PANEL_W, VIEW_H, P.INK);
    this.rect(PANEL_X, 0, 1, VIEW_H, P.OCHRE_LIGHT);
    this.rect(PANEL_X + 1, 1, PANEL_W - 2, VIEW_H - 2, P.SHADOW);

    // Шапка.
    this.rect(PANEL_X + 1, 1, PANEL_W - 2, 15, P.OCHRE_DARK);
    this.rect(PANEL_X + 1, 15, PANEL_W - 2, 1, P.INK);
    this.text('ГЕНШТАБ', PANEL_X + 42, 5, P.DEW_LIGHT, 10);

    // Ресурсы.
    const r = SIM.res.player;
    this.rect(PANEL_X + 3, 19, PANEL_W - 6, 30, P.INK);
    this.rect(PANEL_X + 5, 22, 4, 9, P.DEW);
    this.rect(PANEL_X + 5, 22, 2, 3, P.WHITE);
    this.text('САХАРНАЯ РОСА', PANEL_X + 13, 22, P.OCHRE_PALE, 8, 14);
    this.textRight(String(Math.floor(r.dew)), PANEL_X + PANEL_W - 6, 21, P.WHITE, 10);
    this.rect(PANEL_X + 5, 36, 4, 9, P.AMBER);
    this.rect(PANEL_X + 5, 36, 2, 3, P.AMBER_LIGHT);
    this.text('ЯНТАРНАЯ СМОЛА', PANEL_X + 13, 36, P.OCHRE_PALE, 8, 14);
    this.textRight(String(Math.floor(r.amber)), PANEL_X + PANEL_W - 6, 35, P.WHITE, 10);

    // Миникарта.
    this.drawMinimap();

    // Время и таймер волны.
    this.rect(PANEL_X + 3, 162, PANEL_W - 6, 1, P.OCHRE_DARK);
    const mm = Math.floor(SIM.time / 60), ss = Math.floor(SIM.time % 60);
    this.text(`${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, PANEL_X + 6, 167, P.WHITE, 9);
    this.textRight(`ВОЛНА ${Math.ceil(SIM.waveTimer)}`, PANEL_X + PANEL_W - 6, 167, P.OCHRE_PALE, 9);

    this.drawSelectionCard();
    this.drawCommandButtons();

    // Подвал: звук и сторона.
    this.rect(PANEL_X + 3, 344, PANEL_W - 6, 1, P.OCHRE_DARK);
    const mute = AUDIO.muted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
    this.frame(PANEL_X + 3, 347, 64, 11, P.INK, P.OCHRE_DARK, P.INK);
    this.fitText(mute, PANEL_X + 8, 349, 54, AUDIO.muted ? P.BLOOD : P.MOSS_LIGHT, 8, 6);
    this.fitText(SIM.playerFaction === 'termite' ? 'ТЕРМИТЫ' : 'МУРАВЬИ',
      PANEL_X + 73, 349, 64, P.OCHRE_PALE, 8, 6);
  },

  drawMinimap() {
    this.rect(MINI_X, MINI_Y, MINI_W, MINI_H, P.INK);
    const g = this.ctx;
    g.save();
    g.beginPath();
    g.rect(MINI_X + 1, MINI_Y + 1, MINI_W - 2, MINI_H - 2);
    g.clip();
    // Ровно 3 логических пикселя на тайл: 48x36 -> 144x108.
    const tiles = SIM.world.tiles;
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = tiles[ty * MAP_W + tx];
        let c = P.OCHRE_DARK;
        if (t === 1) c = P.OCHRE;
        else if (t === 2) c = P.CRACK;
        else if (t === 3 || t === 5) c = P.INK;
        else if (t === 4) c = P.MOSS;
        this.rect(MINI_X + tx * MINI_TILE, MINI_Y + ty * MINI_TILE, MINI_TILE, MINI_TILE, c);
      }
    }
    for (const n of SIM.world.resources) {
      if (n.amount <= 0) continue;
      const c = n.kind === 'amber' ? P.AMBER_LIGHT : n.kind === 'sugar' ? P.WHITE : P.DEW_LIGHT;
      this.rect(MINI_X + n.tx * MINI_TILE, MINI_Y + n.ty * MINI_TILE, 2, 2, c);
    }
    for (const b of SIM.buildings) {
      if (b.dead) continue;
      this.rect(MINI_X + b.tx * MINI_TILE, MINI_Y + b.ty * MINI_TILE, b.w * MINI_TILE, b.h * MINI_TILE,
        b.team === 'player' ? P.DEW_LIGHT : P.BLOOD);
    }
    for (const u of SIM.units) {
      if (u.dead) continue;
      this.rect(MINI_X + Math.floor(u.x / TILE) * MINI_TILE, MINI_Y + Math.floor(u.y / TILE) * MINI_TILE, 2, 2,
        u.team === 'player' ? P.WHITE : P.BLOOD);
    }
    // Рамка камеры.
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
    const X = PANEL_X + 6;
    const W = PANEL_W - 12;
    this.frame(PANEL_X + 3, 178, PANEL_W - 6, 62, P.INK, P.OCHRE_DARK, P.INK);
    const sel = SIM.selected.filter(e => !e.dead);
    const L = (t, y, color, size = 8) => this.fitText(t, X, y, W, color, size, 6);

    if (SIM.place) {
      const d = BUILDING[SIM.place];
      L('РАЗМЕЩЕНИЕ', 183, P.DEW_LIGHT, 9);
      L(fullBuildingName(SIM.place), 195, P.WHITE, 9);
      L(`РОСА ${d.dew} / СМОЛА ${d.amber}`, 207, P.OCHRE_PALE, 8);
      L('ЛКМ — ПОСТАВИТЬ', 219, P.MOSS_LIGHT, 8);
      L('ПКМ — ОТМЕНА', 230, P.OCHRE, 8);
      return;
    }
    if (!sel.length) {
      L('ОБЪЕКТ НЕ ВЫБРАН', 183, P.DEW_LIGHT, 9);
      L('ЛКМ — ВЫДЕЛЕНИЕ РАМКОЙ', 196, P.OCHRE_PALE, 8);
      L('ПКМ — ПРИКАЗ', 208, P.OCHRE_PALE, 8);
      L('Q — МЕТКА ОХОТЫ', 220, P.OCHRE_PALE, 8);
      L('1/2/3 — ГРУППЫ', 231, P.OCHRE, 8);
      return;
    }
    const e = sel[0];
    if (sel.length > 1) {
      L(`ВЫДЕЛЕНО: ${sel.length}`, 183, P.DEW_LIGHT, 9);
      const types = new Map();
      for (const u of sel) types.set(u.type, (types.get(u.type) || 0) + 1);
      let i = 0;
      for (const [type, count] of types) {
        L(`${count} x ${shortUnitName(type)}`, 195 + i * 10, P.OCHRE_PALE, 8);
        if (++i >= 4) break;
      }
      return;
    }
    if (e.isBuilding) {
      L(fullBuildingName(e.kind), 183, P.DEW_LIGHT, 9);
      L(`HP ${Math.ceil(e.hp)}/${e.maxHp}  БР ${e.armor}`, 195, P.OCHRE_PALE, 8);
      if (e.buildT > 0) {
        L(`СТРОИТСЯ ${Math.ceil(e.buildT)} С`, 207, P.DEW, 8);
        const p = 1 - e.buildT / (e.def.time || 1);
        this.rect(X, 230, W, 4, P.INK);
        this.rect(X + 1, 231, Math.floor((W - 2) * Math.max(0, Math.min(1, p))), 2, P.MOSS_LIGHT);
      } else if (e.queue.length) {
        const q = e.queue[0];
        L(`ОЧЕРЕДЬ: ${shortUnitName(q.type)}`, 207, P.WHITE, 8);
        L(`ГОТОВНОСТЬ ${q.time.toFixed(1)} С`, 218, P.DEW_LIGHT, 8);
        this.rect(X, 230, W, 3, P.INK);
        const p = Math.max(0, Math.min(1, 1 - q.time / q.total));
        this.rect(X + 1, 231, Math.floor((W - 2) * p), 1, P.DEW_LIGHT);
      } else {
        L(e.def.produces ? 'ПРОИЗВОДСТВО' : 'ДОБЫЧА И ОБОРОНА', 207, P.OCHRE, 8);
        L(e.def.dropoff ? 'ПУНКТ СДАЧИ РЕСУРСА' : 'ОГНЕВАЯ ТОЧКА', 218, P.OCHRE_PALE, 8);
      }
      return;
    }
    L(fullUnitName(e.type), 183, P.DEW_LIGHT, 9);
    L(`HP ${Math.ceil(e.hp)}/${e.maxHp}  БР ${e.armor}`, 195, P.OCHRE_PALE, 8);
    let status = 'ОЖИДАНИЕ ПРИКАЗА';
    if (e.order && e.order.type === 'harvest') status = e.carry > 0 ? `ГРУЗ ${e.carry}` : 'ДОБЫЧА';
    else if (e.order && e.order.type === 'attack') status = 'АТАКА';
    else if (e.order && e.order.type === 'attackmove') status = 'МАРШ С БОЕМ';
    else if (e.order && e.order.type === 'move') status = 'МАРШ';
    else if (e.order && e.order.type === 'leaving') status = 'ВОЗВРАТ ЗА КРАЙ';
    L(status, 207, P.OCHRE_PALE, 8);
    if (e.def.abilityCd) {
      const cd = Math.ceil(e.abilityCd);
      L(`Q МЕТКА ОХОТЫ: ${cd > 0 ? cd + ' С' : 'ГОТОВА'}`, 218, cd > 0 ? P.OCHRE : P.DEW_LIGHT, 8);
    } else if (e.slowT > 0) {
      L('ЗАМЕДЛЕНИЕ СМОЛОЙ', 218, P.BLOOD, 8);
    } else if (e.team === 'player' && e.def.role === 'worker') {
      L(`СБОР ЗА РЕЙС: ${e.def.harvest}`, 218, P.OCHRE, 8);
    } else if (e.def.damage) {
      const targets = e.def.attacks === 'both' ? 'ЗЕМЛЯ+ВОЗДУХ' : 'ЗЕМЛЯ';
      L(`УРОН ${e.def.damage}, ЦЕЛИ: ${targets}`, 229, P.OCHRE, 8);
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
      const priceW = b.cost ? 21 : 0;
      this.fitText(b.label, rect.x + 4, rect.y + 3, rect.w - 8 - priceW, txtColor, 8, 6);
      if (b.cost) {
        this.textRight(String(b.cost.dew), rect.x + rect.w - 4, rect.y + 3,
          enabled ? P.DEW : P.OCHRE_DARK, 8);
      }
      if (b.id === 'cancel' && SIM.place) this.rect(rect.x + 1, rect.y + 1, rect.w - 2, 1, P.BLOOD);
    }
  },

  // ---------------------------------------------------------------- стартовый экран
  drawStart() {
    const g = this.ctx;
    // Сухой паркет за титульным экраном.
    for (let y = 0; y < VIEW_H; y += TILE) {
      for (let x = 0; x < VIEW_W; x += TILE) {
        const light = ((x + y) / TILE) % 2 === 0;
        this.rect(x, y, TILE, TILE, P.CRACK);
        this.rect(x, y + 1, TILE, TILE - 3, light ? P.OCHRE : P.OCHRE_DARK);
        if (light) this.rect(x, y + TILE - 3, TILE, 1, P.OCHRE_LIGHT);
        this.rect(x, y + 11, TILE, 1, P.CRACK);
      }
    }
    g.save();
    g.globalAlpha = 0.88;
    this.rect(0, 0, VIEW_W, VIEW_H, P.INK);
    g.restore();

    this.frame(20, 14, VIEW_W - 40, VIEW_H - 28, P.INK, P.OCHRE_LIGHT, P.SHADOW);
    this.text('ПЛИНТУС: СВОДКА ГЕНШТАБА', 60, 28, P.DEW_LIGHT, 22);
    this.rect(44, 58, VIEW_W - 88, 2, P.OCHRE);
    this.rect(44, 62, VIEW_W - 88, 1, P.OCHRE_DARK);

    this.text('ТРЕТИЙ ДЕНЬ ОСАДЫ ПОДОКОННИКА. ЗАПАСЫ САХАРНОЙ РОСЫ НА ИСХОДЕ.', 44, 74, P.OCHRE_PALE, 12);
    this.text('КОЛОНИЯ ЧЁРНЫХ САДОВЫХ МУРАВЬЁВ СТЯГИВАЕТ РЕЗЕРВЫ К ПРОЛИТОЙ КАПЛЕ СИРОПА.', 44, 92, P.OCHRE, 12);
    this.text('ОТСТУПАТЬ НЕКУДА — ПОЗАДИ СУХОЙ ПЛИНТУС.', 44, 110, P.OCHRE, 12);
    this.rect(44, 132, VIEW_W - 88, 1, P.OCHRE_DARK);
    this.text('ВЫБЕРИТЕ СТОРОНУ:', 44, 142, P.DEW_LIGHT, 12);
    this.text('САХАРНАЯ РОСА — ОСНОВНОЙ РЕСУРС. ЯНТАРНАЯ СМОЛА — БРОНЯ, ПВО, ВОЗДУХ.', 44, 162, P.OCHRE, 10);
    this.text('ЛКМ — ВЫДЕЛЕНИЕ РАМКОЙ. ПКМ — ПРИКАЗ. Q — МЕТКА ОХОТЫ. 1/2/3 — ГРУППЫ.', 44, 180, P.OCHRE, 10);

    // Карточка термитов.
    this.frame(48, 262, 252, 48, P.INK, P.TERM_LIGHT, P.SHADOW);
    this.text('ТЕРМИТЫ', 62, 270, P.TERM_LIGHT, 16);
    this.text('ПРОЧНОСТЬ / ОСАДА / ПВО-ПЛЮЮЩИЙ', 62, 290, P.OCHRE_PALE, 9);
    this.text('1', 282, 272, P.DEW_LIGHT, 12);

    // Карточка муравьёв.
    this.frame(340, 262, 252, 48, P.INK, P.STEEL, P.SHADOW);
    this.text('ЧЁРНЫЕ САДОВЫЕ МУРАВЬИ', 354, 270, P.STEEL, 14);
    this.text('ЧИСЛО / АУРА БУЛЬДОГА / ЗВЕНО ПЧЁЛ', 354, 290, P.OCHRE_PALE, 9);
    this.text('2', 574, 272, P.DEW_LIGHT, 12);

    this.text('ВЫБОР СТОРОНЫ — ЛКМ ПО КАРТОЧКЕ ИЛИ КЛАВИШИ 1 / 2', 44, 326, P.OCHRE, 9);
  },

  // ---------------------------------------------------------------- итог операции
  drawEndOverlay() {
    const win = SIM.outcome === 'victory';
    const X = 110, Y = 62, W = 420, H = 232;
    this.rect(X - 4, Y - 4, W + 8, H + 8, P.SHADOW);
    this.frame(X, Y, W, H, P.INK, win ? P.DEW_LIGHT : P.BLOOD, P.SHADOW);
    this.fitText(win ? 'ОПЕРАЦИЯ ЗАВЕРШЕНА' : 'ГНЕЗДО ПОТЕРЯНО', X + 28, Y + 22, W - 56,
      win ? P.DEW_LIGHT : P.BLOOD, 20, 14);
    this.rect(X + 28, Y + 52, W - 56, 2, P.OCHRE);
    const msg = win ? MESSAGE_VICTORY : 'СВЯЗЬ С ПОДОКОННИКОМ ПРЕРВАНА. СВОДКА НЕ ПЕРЕДАНА.';
    const lines = this.wrap(msg, W - 56, 11).slice(0, 3);
    lines.forEach((ln, i) => this.text(ln, X + 28, Y + 64 + i * 14, P.OCHRE_PALE, 11));
    const baseY = Y + 64 + lines.length * 14 + 12;
    this.fitText(`ПОТЕРИ ПРОТИВНИКА: ${SIM.kills.player}`, X + 28, baseY, W - 56, P.OCHRE, 11);
    this.fitText(`НАШИ ПОТЕРИ: ${SIM.kills.enemy}`, X + 28, baseY + 16, W - 56, P.OCHRE, 11);
    this.fitText(`ВРЕМЯ ОПЕРАЦИИ: ${Math.floor(SIM.time)} С`, X + 28, baseY + 32, W - 56, P.OCHRE, 11);
    this.fitText(`СЕКТОР: ${FACTION[SIM.playerFaction].name.toUpperCase()}`, X + 28, baseY + 48, W - 56, P.OCHRE_PALE, 10);

    this.frame(208, 258, 224, 28, P.INK, P.OCHRE_LIGHT, P.SHADOW);
    this.fitText('НАЧАТЬ ЗАНОВО', 226, 265, 188, P.DEW_LIGHT, 12);
  }
};

const MESSAGE_VICTORY = 'ПРОТИВНИК ОТБРОШЕН ОТ ПОДОКОННИКА. СВОДКА ПЕРЕДАНА В АРХИВ.';

function shortUnitName(type) {
  const map = {
    termite_worker: 'РАБОЧИЙ',
    termite_nose: 'НОСАЧ',
    termite_spitter: 'ПЛЮЮЩИЙ',
    rhinoceros_beetle: 'НОСОРОГ',
    paper_wasp: 'БУМ. ОСА',
    garden_worker: 'РАБОЧИЙ',
    garden_soldier: 'СОЛДАТ',
    red_wood_ant: 'РЫЖИЙ',
    ant_bulldog: 'БУЛЬДОГ',
    honeybee: 'ПЧЁЛЫ x5'
  };
  return map[type] || UNIT[type].name.slice(0, 10).toUpperCase();
}

function fullUnitName(type) {
  return UNIT[type].name.toUpperCase();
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

function fullBuildingName(kind) {
  return BUILDING[kind].name.toUpperCase();
}
