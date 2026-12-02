/** Fixed-timestep accumulator. Simulation runs at `step` seconds; rendering receives an interpolation alpha. */
export class FixedStepper {
  private acc = 0;
  constructor(
    readonly step = 1 / 60,
    private readonly maxSteps = 5,
  ) {}

  /** Advances by `dt` seconds, calling `tick` zero or more times. Returns the render alpha in [0, 1). */
  advance(dt: number, tick: (step: number) => void): number {
    this.acc += Math.min(dt, this.step * this.maxSteps);
    let n = 0;
    while (this.acc >= this.step && n < this.maxSteps) {
      tick(this.step);
      this.acc -= this.step;
      n++;
    }
    if (n === this.maxSteps) this.acc = Math.min(this.acc, this.step);
    return this.acc / this.step;
  }

  reset(): void {
    this.acc = 0;
  }
}

export class GameLoop {
  private last = 0;
  private running = false;
  private readonly stepper = new FixedStepper();

  constructor(
    private readonly update: (dt: number) => void,
    private readonly render: (alpha: number, frameDt: number) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.stepper.reset();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    const dt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    const alpha = this.stepper.advance(dt, this.update);
    this.render(alpha, dt);
    requestAnimationFrame(this.frame);
  };
}
