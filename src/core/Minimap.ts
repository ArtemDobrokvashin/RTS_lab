import { WORLD_W, WORLD_H, HALF_W, HALF_H, TEAM_COLORS } from '../config';
import type { World } from '../sim/World';

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private size: number;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.size = canvas.width;
  }

  private mx(x: number): number {
    return ((x + HALF_W) / WORLD_W) * this.size;
  }

  private mz(z: number): number {
    return ((z + HALF_H) / WORLD_H) * this.size;
  }

  draw(world: World, camX: number, camZ: number): void {
    const c = this.ctx;
    const s = this.size;
    c.fillStyle = '#241f16';
    c.fillRect(0, 0, s, s);

    c.fillStyle = '#4d4438';
    for (const r of world.rocks) {
      c.fillRect(this.mx(r.x) - 1, this.mz(r.z) - 1, 2, 2);
    }

    for (const n of world.nodes) {
      if (n.amount <= 0.01) continue;
      c.fillStyle = '#ffcf5e';
      c.beginPath();
      c.arc(this.mx(n.x), this.mz(n.z), 2.4, 0, Math.PI * 2);
      c.fill();
    }

    for (const b of world.buildings) {
      if (!b.alive) continue;
      c.fillStyle = '#' + TEAM_COLORS[b.team].toString(16).padStart(6, '0');
      const w = Math.max(3, (b.w * 2) / WORLD_W * s);
      const h = Math.max(3, (b.h * 2) / WORLD_H * s);
      c.fillRect(this.mx(b.x) - w / 2, this.mz(b.z) - h / 2, w, h);
    }

    for (const u of world.units) {
      if (!u.alive) continue;
      c.fillStyle = u.team === 0 ? '#8ff5e8' : '#ff9070';
      c.fillRect(this.mx(u.x) - 1, this.mz(u.z) - 1, 2, 2);
    }

    c.strokeStyle = 'rgba(255,255,255,0.65)';
    c.lineWidth = 1;
    c.strokeRect(this.mx(camX) - 16, this.mz(camZ) - 11, 32, 22);
  }

  toWorld(px: number, py: number): { x: number; z: number } {
    return {
      x: (px / this.size) * WORLD_W - HALF_W,
      z: (py / this.size) * WORLD_H - HALF_H,
    };
  }
}
