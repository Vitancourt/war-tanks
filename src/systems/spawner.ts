import type { EnemyType } from '../config';
import type { Rng } from '../core/rng';

export function pickWeighted<K extends string>(weights: Record<K, { weight: number }>, rng: Rng): K {
  const keys = Object.keys(weights) as K[];
  const total = keys.reduce((s, k) => s + weights[k].weight, 0);
  let roll = rng.next() * total;
  for (const k of keys) {
    roll -= weights[k].weight;
    if (roll < 0) return k;
  }
  return keys[keys.length - 1];
}

export function pickEnemyType(mix: Partial<Record<EnemyType, number>>, rng: Rng): EnemyType {
  const entries = Object.entries(mix).filter(([, w]) => (w ?? 0) > 0) as [EnemyType, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let roll = rng.next() * total;
  for (const [type, w] of entries) {
    roll -= w;
    if (roll < 0) return type;
  }
  return entries[entries.length - 1][0];
}

/**
 * Squad composition: a scout leads larger squads when available (better eyes), the rest are drawn
 * from the level's mix.
 */
export function squadComposition(
  size: number,
  mix: Partial<Record<EnemyType, number>>,
  rng: Rng,
): EnemyType[] {
  const types: EnemyType[] = [];
  if (size >= 3 && (mix.scout ?? 0) > 0) types.push('scout');
  while (types.length < size) types.push(pickEnemyType(mix, rng));
  return types;
}
