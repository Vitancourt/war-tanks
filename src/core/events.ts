import type { PropKind } from '../world/level';
import type { PowerUpKind } from '../config';

export interface GameEvents {
  shellFired: { x: number; y: number; z: number; byPlayer: boolean };
  shellImpact: { x: number; y: number; z: number; material: 'metal' | 'concrete' | 'wood' | 'ground' };
  tankHit: { targetId: number; byPlayer: boolean; damage: number; fromX: number; fromZ: number };
  tankDestroyed: {
    id: number;
    isPlayer: boolean;
    enemyType?: string;
    rearKill: boolean;
    byPlayer: boolean;
    x: number;
    z: number;
  };
  propDamaged: { tile: number; kind: PropKind };
  propDestroyed: { tile: number; kind: PropKind; byPlayer: boolean };
  explosion: { x: number; y: number; z: number; size: number };
  powerUpCollected: { kind: PowerUpKind };
  enemySpawned: { id: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers.get(type)?.forEach((h) => (h as Handler<E[K]>)(payload));
  }

  clear(): void {
    this.handlers.clear();
  }
}
