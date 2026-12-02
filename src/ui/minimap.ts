import type { World } from '../world/world';

export interface MapBlip {
  x: number;
  z: number;
  kind:
    | 'player'
    | 'enemy'
    | 'pickup'
    | 'target'
    | 'target-done'
    | 'supply'
    | 'strike'
    | 'extraction'
    | 'extraction-locked';
  yaw?: number;
}

const COLORS: Record<string, string> = {
  building: '#77746a',
  tree: '#3f6b2a',
  barrier: '#a8a49a',
  compound: '#6b4a3a',
  steel: '#6b7680',
  water: '#2c5d7a',
  rubble: '#4a4740',
};

/** Top-down tactical map (north up). Static layer is cached and redrawn when props change. */
export class Minimap {
  private canvas = document.getElementById('minimap') as HTMLCanvasElement;
  private g = this.canvas.getContext('2d')!;
  private staticLayer = document.createElement('canvas');
  private dirty = true;
  private timer = 0;

  constructor(private readonly world: World) {
    this.staticLayer.width = this.canvas.width;
    this.staticLayer.height = this.canvas.height;
  }

  invalidate(): void {
    this.dirty = true;
  }

  setExpanded(on: boolean): void {
    this.canvas.classList.toggle('expanded', on);
  }

  private drawStatic(): void {
    const w = this.world;
    const g = this.staticLayer.getContext('2d')!;
    const sx = this.canvas.width / w.cols;
    const sz = this.canvas.height / w.rows;
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.fillStyle = '#23261e';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (const p of w.props) {
      if (!p) continue;
      let color: string | null = null;
      if (p.kind === 'building') color = p.state === 'destroyed' ? COLORS.rubble : COLORS.building;
      else if (p.kind === 'tree') color = p.state === 'intact' ? COLORS.tree : null;
      else if (p.kind === 'barrier') color = p.state === 'destroyed' ? COLORS.rubble : COLORS.barrier;
      else if (p.kind === 'steel') color = p.state === 'destroyed' ? COLORS.rubble : COLORS.steel;
      else if (p.kind === 'water') color = COLORS.water;
      else if (w.isObjective(p)) color = p.state === 'destroyed' ? COLORS.rubble : COLORS.compound;
      if (!color) continue;
      g.fillStyle = color;
      const c = p.tile % w.cols;
      const r = (p.tile / w.cols) | 0;
      const inset = p.kind === 'tree' ? sx * 0.25 : 0.5;
      g.fillRect(c * sx + inset, r * sz + inset, sx - inset * 2, sz - inset * 2);
    }
    g.fillStyle = 'rgba(226, 80, 63, 0.35)';
    for (const gate of w.level.enemyGates) g.fillRect(gate.col * sx, gate.row * sz, sx, sz);
    this.dirty = false;
  }

  draw(blips: MapBlip[], dt: number, time = 0): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.1;
    if (this.dirty) this.drawStatic();
    const g = this.g;
    const w = this.world;
    g.drawImage(this.staticLayer, 0, 0);
    const toX = (x: number): number => ((x + w.width / 2) / w.width) * this.canvas.width;
    const toY = (z: number): number => ((z + w.depth / 2) / w.depth) * this.canvas.height;
    const blink = Math.floor(time * 3) % 2 === 0;
    for (const b of blips) {
      const x = toX(b.x);
      const y = toY(b.z);
      switch (b.kind) {
        case 'player':
          g.save();
          g.translate(x, y);
          g.rotate(-(b.yaw ?? 0));
          g.fillStyle = '#e0c341';
          g.beginPath();
          g.moveTo(0, -11);
          g.lineTo(7, 8);
          g.lineTo(0, 4);
          g.lineTo(-7, 8);
          g.closePath();
          g.fill();
          g.restore();
          break;
        case 'enemy':
          g.fillStyle = '#ff5544';
          g.beginPath();
          g.arc(x, y, 6, 0, Math.PI * 2);
          g.fill();
          break;
        case 'target':
        case 'target-done':
          g.strokeStyle = b.kind === 'target' ? '#ff6b4a' : '#6b6f66';
          g.lineWidth = 3;
          g.beginPath();
          g.arc(x, y, 9, 0, Math.PI * 2);
          g.moveTo(x - 13, y);
          g.lineTo(x + 13, y);
          g.moveTo(x, y - 13);
          g.lineTo(x, y + 13);
          g.stroke();
          break;
        case 'supply':
          g.fillStyle = '#8fd3ff';
          g.fillRect(x - 5, y - 5, 10, 10);
          g.fillStyle = '#23261e';
          g.fillRect(x - 1, y - 4, 2, 8);
          g.fillRect(x - 4, y - 1, 8, 2);
          break;
        case 'pickup':
          g.fillStyle = '#7ef0ff';
          g.beginPath();
          g.arc(x, y, 4, 0, Math.PI * 2);
          g.fill();
          break;
        case 'strike':
          if (blink) {
            g.strokeStyle = '#ff3b2a';
            g.lineWidth = 2;
            g.beginPath();
            g.arc(x, y, 12, 0, Math.PI * 2);
            g.stroke();
          }
          break;
        case 'extraction':
        case 'extraction-locked':
          g.strokeStyle = b.kind === 'extraction' ? (blink ? '#5eff7a' : '#2f9a45') : '#5f655c';
          g.lineWidth = 3;
          g.strokeRect(x - 9, y - 9, 18, 18);
          g.fillStyle = g.strokeStyle;
          g.font = 'bold 12px sans-serif';
          g.textAlign = 'center';
          g.fillText('EX', x, y + 4);
          break;
      }
    }
  }
}
