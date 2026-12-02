import * as THREE from 'three';

/**
 * Fixed pool of point lights for muzzle flashes and explosions. The light count never changes,
 * so materials never need to recompile.
 */
export class FlashLights {
  private lights: THREE.PointLight[] = [];
  private life: number[] = [];
  private duration: number[] = [];
  private peak: number[] = [];
  private next = 0;

  constructor(scene: THREE.Scene, count = 4) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffa64d, 0, 30, 1.6);
      scene.add(l);
      this.lights.push(l);
      this.life.push(0);
      this.duration.push(1);
      this.peak.push(0);
    }
  }

  flash(
    x: number,
    y: number,
    z: number,
    intensity: number,
    duration: number,
    range = 30,
    color = 0xffa64d,
  ): void {
    const i = this.next;
    this.next = (this.next + 1) % this.lights.length;
    const l = this.lights[i];
    l.position.set(x, y, z);
    l.color.setHex(color);
    l.distance = range;
    this.life[i] = this.duration[i] = duration;
    this.peak[i] = intensity;
    l.intensity = intensity;
  }

  update(dt: number): void {
    this.lights.forEach((l, i) => {
      if (this.life[i] <= 0) return;
      this.life[i] = Math.max(0, this.life[i] - dt);
      const t = this.life[i] / this.duration[i];
      l.intensity = this.peak[i] * t * t;
    });
  }
}
