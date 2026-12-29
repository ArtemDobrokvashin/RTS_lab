import { CELL, GRID_W, GRID_H, HALF_W, HALF_H } from '../config';

/**
 * Сетка мира. Клетка (0,0) — северо-западный угол, мир центрирован в (0,0).
 * blocked = 1 → нельзя пройти/строить.
 */
export class Grid {
  readonly w = GRID_W;
  readonly h = GRID_H;
  readonly cell = CELL;
  blocked = new Uint8Array(GRID_W * GRID_H);

  idx(cx: number, cz: number): number {
    return cz * this.w + cx;
  }

  inBounds(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.w && cz < this.h;
  }

  isBlocked(cx: number, cz: number): boolean {
    if (!this.inBounds(cx, cz)) return true;
    return this.blocked[this.idx(cx, cz)] === 1;
  }

  setBlocked(cx: number, cz: number, v: boolean): void {
    if (this.inBounds(cx, cz)) this.blocked[this.idx(cx, cz)] = v ? 1 : 0;
  }

  cellToWorld(cx: number, cz: number): { x: number; z: number } {
    return { x: (cx + 0.5) * CELL - HALF_W, z: (cz + 0.5) * CELL - HALF_H };
  }

  worldToCell(x: number, z: number): { cx: number; cz: number } {
    return {
      cx: Math.floor((x + HALF_W) / CELL),
      cz: Math.floor((z + HALF_H) / CELL),
    };
  }

  isWorldFree(x: number, z: number): boolean {
    const c = this.worldToCell(x, z);
    return !this.isBlocked(c.cx, c.cz);
  }

  /** Ближайшая свободная клетка (спиральный поиск). */
  nearestFree(cx: number, cz: number): { cx: number; cz: number } {
    if (!this.isBlocked(cx, cz)) return { cx, cz };
    const max = Math.max(this.w, this.h);
    for (let r = 1; r < max; r++) {
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const x = cx + i;
          const z = cz + j;
          if (this.inBounds(x, z) && !this.isBlocked(x, z)) return { cx: x, cz: z };
        }
      }
    }
    return { cx: 0, cz: 0 };
  }
}
