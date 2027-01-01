// Карта подоконника: 48 x 36 тайлов по 16 логических пикселей.
// Сухой паркет, трещины, плинтус, влажный мох у окна, капли Росы,
// кристаллы рафинада и наплывы Янтарной Смолы.

import { MAP_W, MAP_H, TILE, WORLD_W, WORLD_H, RES } from './config.js';
import { css, P } from './palette.js';

export const T = {
  PARQUET: 0,
  PARQUET_LIGHT: 1,
  CRACKED: 2,
  SKIRTING: 3,
  MOSS: 4,
  SILL: 5
};

export const SOLID = new Set([T.SKIRTING, T.SILL]);

export function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function idx(tx, ty) {
  return ty * MAP_W + tx;
}

export function inBounds(tx, ty) {
  return tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H;
}

export function tileAt(world, px, py) {
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  if (!inBounds(tx, ty)) return T.SKIRTING;
  return world.tiles[idx(tx, ty)];
}

export function isPassableTile(world, tx, ty) {
  if (!inBounds(tx, ty)) return false;
  return !SOLID.has(world.tiles[idx(tx, ty)]);
}

// Плинтус по краям, окно в правом верхнем углу, мох вокруг окна и щелей.
export function createWorld(seed = 1988) {
  const rnd = rng(seed);
  const tiles = new Uint8Array(MAP_W * MAP_H);

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const r = rnd();
      let t = r < 0.15 ? T.PARQUET_LIGHT : (r < 0.31 ? T.CRACKED : T.PARQUET);
      if (x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) t = T.SKIRTING;
      else if (x === 1 && y < 24) t = T.SKIRTING;
      else if (y === MAP_H - 2 && x > 20) t = T.SKIRTING;
      else if (y === 1 && x >= 33 && x <= 45) t = T.SILL;
      else if (x >= 29 && y <= 8 && rnd() < 0.42) t = T.MOSS;
      else if ((x <= 5 || y >= MAP_H - 5) && rnd() < 0.14) t = T.MOSS;
      tiles[idx(x, y)] = t;
    }
  }

  const resources = [];
  let nextId = 1;
  const addNode = (tx, ty, kind, amount) => {
    if (!isPassableTile(worldStub(tiles), tx, ty)) return;
    resources.push({
      id: nextId++,
      tx, ty,
      x: tx * TILE + 8,
      y: ty * TILE + 8,
      kind,
      res: kind === 'amber' ? RES.AMBER : RES.DEW,
      amount,
      max: amount
    });
  };

  const world = { tiles, resources, seed, terrain: null, nextResourceId: nextId };

  // Гарантированные ближние запасы у обеих сторон.
  addNode(9, 27, 'dew', 180);
  addNode(11, 24, 'sugar', 260);
  addNode(6, 32, 'amber', 110);
  addNode(37, 8, 'dew', 180);
  addNode(35, 11, 'sugar', 260);
  addNode(41, 3, 'amber', 110);

  // Рассыпанный рафинад и капли по центру подоконника.
  const dewSpots = [
    [17, 27], [22, 24], [26, 20], [30, 26], [20, 12],
    [14, 18], [32, 15], [24, 8], [38, 20], [11, 13]
  ];
  for (const [x, y] of dewSpots) addNode(x, y, 'dew', 90 + Math.floor(rnd() * 50));

  const sugarSpots = [
    [23, 18], [25, 19], [16, 11], [31, 30], [39, 27], [9, 19]
  ];
  for (const [x, y] of sugarSpots) addNode(x, y, 'sugar', 180 + Math.floor(rnd() * 80));

  // Наплывы Смолы у плинтуса и подоконной щели.
  const amberSpots = [
    [3, 16], [5, 34], [18, 33], [28, 3], [44, 15], [34, 5], [44, 32]
  ];
  for (const [x, y] of amberSpots) addNode(x, y, 'amber', 70 + Math.floor(rnd() * 40));

  world.resources.sort((a, b) => a.y - b.y || a.x - b.x);
  world.nextResourceId = nextId;
  return world;
}

function worldStub(tiles) {
  return { tiles };
}

// Строит статичный тайловый слой один раз при старте: 16-битный паркет без сглаживания.
// Тёмный шов лежит в верхних 6 px доски, светлая кромка — в нижних.
export function buildTerrainCanvas(world) {
  const c = document.createElement('canvas');
  c.width = WORLD_W;
  c.height = WORLD_H;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  const rnd = rng(world.seed ^ 0x5A3C);

  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const t = world.tiles[idx(tx, ty)];
      const x = tx * TILE;
      const y = ty * TILE;
      if (t === T.SKIRTING) {
        // Плинтус: вертикальная доска с фаской и тёмным стыком.
        g.fillStyle = css(P.OCHRE_DARK);
        g.fillRect(x, y, TILE, TILE);
        g.fillStyle = css(P.OCHRE);
        g.fillRect(x, y, TILE, 4);
        g.fillStyle = css(P.OCHRE_LIGHT);
        g.fillRect(x, y + 1, TILE, 1);
        g.fillStyle = css(P.CRACK);
        g.fillRect(x, y + 5, TILE, 1);
        g.fillStyle = css(P.SHADOW);
        g.fillRect(x, y + 15, TILE, 1);
        g.fillStyle = css(P.CRACK);
        g.fillRect(x + (tx % 2 ? 3 : 11), y + 7, 1, 7);
        continue;
      }
      if (t === T.SILL) {
        // Светлая подоконная плита.
        g.fillStyle = css(P.SUGAR_DARK);
        g.fillRect(x, y, TILE, TILE);
        g.fillStyle = css(P.SUGAR);
        g.fillRect(x, y + 3, TILE, 8);
        g.fillStyle = css(P.SUGAR_LIGHT);
        g.fillRect(x + 1, y + 3, TILE - 2, 1);
        g.fillStyle = css(P.CRACK);
        g.fillRect(x, y + 11, TILE, 1);
        g.fillStyle = css(P.SHADOW);
        g.fillRect(x, y + 15, TILE, 1);
        continue;
      }
      if (t === T.MOSS) {
        g.fillStyle = css(P.MOSS_DARK);
        g.fillRect(x, y, TILE, TILE);
        for (let i = 0; i < 8; i++) {
          const mx = x + Math.floor(rnd() * 14);
          const my = y + Math.floor(rnd() * 15);
          g.fillStyle = css(rnd() < 0.6 ? P.MOSS : P.MOSS_LIGHT);
          g.fillRect(mx, my, 2, 1);
        }
        g.fillStyle = css(P.MOSS);
        g.fillRect(x, y + 7, TILE, 1);
        continue;
      }
      // Доски паркета: тёмный шов сверху, тело доски, светлая кромка снизу.
      g.fillStyle = css(P.CRACK);
      g.fillRect(x, y, TILE, TILE);
      g.fillStyle = css(t === T.PARQUET_LIGHT ? P.OCHRE : P.OCHRE_DARK);
      g.fillRect(x, y + 1, TILE, 13);
      if (t === T.PARQUET_LIGHT) {
        g.fillStyle = css(P.OCHRE_LIGHT);
        g.fillRect(x, y + 12, TILE, 1);
        g.fillRect(x + 1, y + 2, TILE - 2, 1);
      } else {
        g.fillStyle = css(P.OCHRE);
        g.fillRect(x, y + 13, TILE, 1);
      }
      g.fillStyle = css(P.CRACK);
      g.fillRect(x, y + 7, TILE, 1);
      if ((tx + ty) % 2 === 0) g.fillRect(x + 7, y, 1, 7);
      else g.fillRect(x + 12, y + 8, 1, 8);
      for (let i = 0; i < 2; i++) {
        g.fillStyle = css(t === T.PARQUET_LIGHT ? P.OCHRE : P.OCHRE_DARK);
        g.fillRect(x + Math.floor(rnd() * 13), y + 2 + Math.floor(rnd() * 10), 2, 1);
      }
      if (t === T.CRACKED) {
        g.fillStyle = css(P.CRACK);
        g.fillRect(x + 3, y + 2, 1, 5);
        g.fillRect(x + 4, y + 6, 1, 4);
        g.fillRect(x + 10, y + 10, 4, 1);
        g.fillStyle = css(P.INK);
        g.fillRect(x + 3, y + 6, 1, 1);
      }
    }
  }
  world.terrain = c;
  return c;
}

// Проверка проходимости в пиксельных координатах (тайлы + ресурсы + здания задаёт симуляция).
export function passablePixel(world, px, py, extraSolid = null) {
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  if (!isPassableTile(world, tx, ty)) return false;
  if (extraSolid && extraSolid(px, py)) return false;
  return true;
}
