import * as THREE from 'three';
import { HALF_W, HALF_H } from '../config';
import { clamp } from '../util';

/** RTS-камера: цель на земле + орбита (yaw/pitch) + дистанция. */
export class CameraController {
  target = new THREE.Vector3(-95, 0, 95);
  yaw = Math.PI * 0.25;
  pitch = 1.02;
  dist = 100;

  constructor(private camera: THREE.PerspectiveCamera) {
    this.apply();
  }

  update(dt: number, keys: Set<string>): void {
    const pan = this.dist * 0.95 * dt;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let mx = 0;
    let mz = 0;
    if (keys.has('ArrowUp')) { mx += fx; mz += fz; }
    if (keys.has('ArrowDown')) { mx -= fx; mz -= fz; }
    if (keys.has('ArrowRight')) { mx += rx; mz += rz; }
    if (keys.has('ArrowLeft')) { mx -= rx; mz -= rz; }
    if (keys.has('KeyQ')) this.yaw += 1.7 * dt;
    if (keys.has('KeyE')) this.yaw -= 1.7 * dt;
    const len = Math.hypot(mx, mz);
    if (len > 0) {
      this.target.x += (mx / len) * pan;
      this.target.z += (mz / len) * pan;
    }
    this.clampTarget();
    this.apply();
  }

  zoom(delta: number): void {
    this.dist = clamp(this.dist * Math.exp(delta * 0.0012), 30, 200);
  }

  jumpTo(x: number, z: number): void {
    this.target.x = x;
    this.target.z = z;
    this.clampTarget();
  }

  nudge(dx: number, dz: number): void {
    this.target.x += dx;
    this.target.z += dz;
    this.clampTarget();
  }

  private clampTarget(): void {
    this.target.x = clamp(this.target.x, -HALF_W + 10, HALF_W - 10);
    this.target.z = clamp(this.target.z, -HALF_H + 10, HALF_H - 10);
  }

  private apply(): void {
    const y = Math.sin(this.pitch) * this.dist;
    const horiz = Math.cos(this.pitch) * this.dist;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * horiz,
      y,
      this.target.z + Math.cos(this.yaw) * horiz,
    );
    this.camera.lookAt(this.target.x, 0, this.target.z);
  }
}
