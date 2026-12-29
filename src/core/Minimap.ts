import { WORLD_W, WORLD_H, HALF_W, HALF_H, TEAM_COLORS, GRID_W, GRID_H } from '../config';
import type { World } from '../sim/World';

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private size: number;
  private fogCanvas = document.createElement('canvas');
  private fogCtx: CanvasRenderingContext2D;
  private fogVersion = -1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.size = canvas.width;
    this.fogCanvas.width = GRID_W;
    this.fogCanvas.height = GRID_H;
    this.fogCtx = this.fogCanvas.getContext('2d')!;
  }

  private mx(x: number): number {
    return ((x + HALF_W) / WORLD_W) * this.size;
  }

  private mz(z: number): number {
    return ((z + HALF_H) / WORLD_H) * this.size;
  }

  private drawFog(world: World): void {
    if (world.fogVersion === this.fogVersion) return;
    this.fogVersion = world.fogVersion;
    const img = this.fogCtx.createImageData(GRID_W, GRID_H);
    const d = img.data;
    for (let i = 0; i < world.fog.length; i++) {
      const o = i * 4;
      const st = world.fog[i];
      if (st === 2) {
        d[o + 3] = 0; // видно — прозрачно
      } else if (st === 1) {
        d[o] = 26; d[o + 1] = 24; d[o + 2] = 20; d[o + 3] = 140; // разведано — приглушено
      } else {
        d[o] = 4; d[o + 1] = 4; d[o + 2] = 6; d[o + 3] = 255; // не разведано — чёрное
      }
    }
    this.fogCtx.putImageData(img, 0, 0);
  }

  draw(world: World, camX: number, camZ: number): void {
    const c = this.ctx;
    const s = this.size;
    c.fillStyle = '#241f16';
    c.fillRect(0, 0, s, s);

    // Туман войны поверх подложки, под сущностями
    this.drawFog(world);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.fogCanvas, 0, 0, s, s);
    c.imageSmoothingEnabled = true;

    c.fillStyle = '#4d4438';
    for (const r of world.rocks) {
      if (world.fogAt(r.x, r.z) < 1) continue;
      c.fillRect(this.mx(r.x) - 1, this.mz(r.z) - 1, 2, 2);
    }

    for (const n of world.nodes) {
      if (n.amount <= 0.01) continue;
      if (world.fogAt(n.x, n.z) < 1) continue;
      c.fillStyle = '#ffcf5e';
      c.beginPath();
      c.arc(this.mx(n.x), this.mz(n.z), 2.4, 0, Math.PI * 2);
      c.fill();
    }

    for (const b of world.buildings) {
      if (!b.alive) continue;
      if (b.team !== 0 && world.fogAt(b.x, b.z) < 1) continue;
      c.fillStyle = '#' + TEAM_COLORS[b.team].toString(16).padStart(6, '0');
      const w = Math.max(3, (b.w * 2) / WORLD_W * s);
      const h = Math.max(3, (b.h * 2) / WORLD_H * s);
      c.fillRect(this.mx(b.x) - w / 2, this.mz(b.z) - h / 2, w, h);
    }

    for (const t of world.towers) {
      if (t.owner !== 0 && world.fogAt(t.x, t.z) < 1) continue;
      c.fillStyle = t.owner === 0 ? '#35d0c0' : t.owner === 1 ? '#ff5a4a' : '#b8b0a0';
      c.fillRect(this.mx(t.x) - 2, this.mz(t.z) - 2, 5, 5);
    }

    for (const m of world.mines) {
      if (m.team !== 0 && world.fogAt(m.x, m.z) < 1) continue;
      c.fillStyle = m.team === 0 ? '#ffd979' : '#ff5a3c';
      c.fillRect(this.mx(m.x) - 1, this.mz(m.z) - 1, 2, 2);
    }

    for (const u of world.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && world.fogAt(u.x, u.z) < 2) continue;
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
