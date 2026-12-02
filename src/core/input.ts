export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  /** Left button: fire the selected weapon. */
  fire = false;
  /** Right (or middle) button: aim down sights. */
  aim = false;
  /** Accumulated mouse-wheel steps (positive = down). */
  private wheel = 0;
  locked = false;

  constructor(private readonly target: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => {
      this.down.clear();
      this.fire = false;
      this.aim = false;
    });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Browsers can emit one huge bogus delta right after pointer lock is (re)acquired or the page
      // re-lays out; a real hand can't move hundreds of pixels in one event, so drop those.
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.fire = true;
      if (e.button === 1 || e.button === 2) this.aim = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fire = false;
      if (e.button === 1 || e.button === 2) this.aim = false;
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener(
      'wheel',
      (e) => {
        if (this.locked) this.wheel += Math.sign(e.deltaY);
      },
      { passive: true },
    );
    // Middle-click autoscroll would steal the aim button.
    addEventListener('mousedown', (e) => e.button === 1 && e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.target;
      if (!this.locked) {
        this.fire = false;
        this.aim = false;
      }
    });
  }

  requestLock(): void {
    const p = this.target.requestPointerLock() as unknown;
    if (p instanceof Promise) p.catch(() => undefined);
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  /** True once per key press. Cleared by `endFrame`. */
  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  axis(neg: string, pos: string): number {
    return (this.isDown(pos) ? 1 : 0) - (this.isDown(neg) ? 1 : 0);
  }

  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  consumeMouse(): { dx: number; dy: number } {
    const r = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = this.mouseDY = 0;
    return r;
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
