import { Grid } from './Grid';
import { MinHeap } from '../util';

/**
 * Flow field (Дейкстра от цели по всей карте) — эффективное групповое
 * перемещение: один расчёт на команду, все юниты следуют градиенту стоимости.
 * Для точных одиночных задач можно использовать A* (ниже).
 */
export class FlowField {
  private grid: Grid;
  private costs: Float32Array;
  readonly w: number;
  readonly h: number;

  constructor(grid: Grid) {
    this.grid = grid;
    this.w = grid.w;
    this.h = grid.h;
    this.costs = new Float32Array(this.w * this.h);
  }

  /** Пересчитать поле от мировой точки (tx,tz). */
  compute(tx: number, tz: number): void {
    const { w, h } = this;
    const costs = this.costs;
    costs.fill(Infinity);

    const start = this.grid.worldToCell(tx, tz);
    const s = this.grid.nearestFree(start.cx, start.cz);
    const si = s.cz * w + s.cx;
    costs[si] = 0;

    const heap = new MinHeap();
    heap.push(0, si);

    while (heap.size) {
      const idx = heap.pop();
      const cx = idx % w;
      const cz = (idx / w) | 0;
      const c = costs[idx];
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          if (i === 0 && j === 0) continue;
          const nx = cx + i;
          const nz = cz + j;
          if (this.grid.isBlocked(nx, nz)) continue;
          // не срезаем углы по диагонали
          if (i !== 0 && j !== 0 && (this.grid.isBlocked(cx + i, cz) || this.grid.isBlocked(cx, cz + j))) continue;
          const step = i !== 0 && j !== 0 ? 1.4142 : 1;
          const nc = c + step;
          const ni = nz * w + nx;
          if (nc < costs[ni]) {
            costs[ni] = nc;
            heap.push(nc, ni);
          }
        }
      }
    }
  }

  /** Следующая точка движения (центр соседней клетки с меньшей стоимостью). */
  dir(x: number, z: number): { x: number; z: number } | null {
    const c = this.grid.worldToCell(x, z);
    const cell = this.grid.nearestFree(c.cx, c.cz);
    const { w } = this;
    let best = this.costs[cell.cz * w + cell.cx];
    let bx = 0;
    let bz = 0;
    let found = false;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        if (i === 0 && j === 0) continue;
        const nx = cell.cx + i;
        const nz = cell.cz + j;
        if (this.grid.isBlocked(nx, nz)) continue;
        if (i !== 0 && j !== 0 && (this.grid.isBlocked(cell.cx + i, cell.cz) || this.grid.isBlocked(cell.cx, cell.cz + j))) continue;
        const v = this.costs[nz * w + nx];
        if (v < best) {
          best = v;
          bx = i;
          bz = j;
          found = true;
        }
      }
    }
    if (!found) return null;
    return this.grid.cellToWorld(cell.cx + bx, cell.cz + bz);
  }

  costAt(x: number, z: number): number {
    const c = this.grid.worldToCell(x, z);
    if (!this.grid.inBounds(c.cx, c.cz)) return Infinity;
    return this.costs[c.cz * this.w + c.cx];
  }
}

/** Точный A* для одиночного юнита (например, сборщика к конкретному узлу). */
export function findPath(grid: Grid, sx: number, sz: number, tx: number, tz: number): { x: number; z: number }[] | null {
  const { w, h } = grid;
  const start = grid.worldToCell(sx, sz);
  const s = grid.nearestFree(start.cx, start.cz);
  const target = grid.worldToCell(tx, tz);
  const t = grid.nearestFree(target.cx, target.cz);
  const startIdx = s.cz * w + s.cx;
  const targetIdx = t.cz * w + t.cx;
  if (startIdx === targetIdx) return [grid.cellToWorld(t.cx, t.cz)];

  const g = new Float32Array(w * h).fill(Infinity);
  const parent = new Int32Array(w * h).fill(-1);
  const closed = new Uint8Array(w * h);
  g[startIdx] = 0;

  const heap = new MinHeap();
  const heur = (idx: number): number => {
    const cx = idx % w;
    const cz = (idx / w) | 0;
    const dx = Math.abs(cx - t.cx);
    const dz = Math.abs(cz - t.cz);
    return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
  };
  heap.push(heur(startIdx), startIdx);

  while (heap.size) {
    const idx = heap.pop();
    if (closed[idx]) continue;
    closed[idx] = 1;
    if (idx === targetIdx) break;
    const cx = idx % w;
    const cz = (idx / w) | 0;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        if (i === 0 && j === 0) continue;
        const nx = cx + i;
        const nz = cz + j;
        if (grid.isBlocked(nx, nz)) continue;
        if (i !== 0 && j !== 0 && (grid.isBlocked(cx + i, cz) || grid.isBlocked(cx, cz + j))) continue;
        const step = i !== 0 && j !== 0 ? 1.4142 : 1;
        const ni = nz * w + nx;
        const ng = g[idx] + step;
        if (ng < g[ni]) {
          g[ni] = ng;
          parent[ni] = idx;
          heap.push(ng + heur(ni), ni);
        }
      }
    }
  }

  if (parent[targetIdx] === -1 && targetIdx !== startIdx) return null;
  const cells: number[] = [];
  let cur = targetIdx;
  while (cur !== -1) {
    cells.push(cur);
    cur = parent[cur];
  }
  cells.reverse();
  // упрощаем — убираем коллинеарные
  const pts = cells.map((i) => grid.cellToWorld(i % w, (i / w) | 0));
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (i === 0 || i === pts.length - 1) {
      out.push(pts[i]);
      continue;
    }
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (Math.abs(cross) > 0.001) out.push(pts[i]);
  }
  return out;
}
