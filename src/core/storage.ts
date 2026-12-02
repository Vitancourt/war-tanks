import type { Quality } from '../config';

export interface Settings {
  sensitivity: number;
  invertY: boolean;
  volume: number;
  music: boolean;
  quality: Quality;
  fov: number;
}

export interface HighScore {
  initials: string;
  score: number;
  level: number;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1,
  invertY: false,
  volume: 0.7,
  music: true,
  quality: 'medium',
  fov: 70,
};

const KEY = 'war-tanks:';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(KEY + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(KEY + key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode); keep running without persistence */
  }
}

export const loadSettings = (): Settings => ({
  ...DEFAULT_SETTINGS,
  ...read<Partial<Settings>>('settings', {}),
});
export const saveSettings = (s: Settings): void => write('settings', s);

export const loadUnlocked = (): number => read('unlocked', 1);
export const saveUnlocked = (n: number): void => write('unlocked', Math.max(loadUnlocked(), n));

export const loadHighScores = (): HighScore[] => read<HighScore[]>('scores', []);

/** Inserts a score into the top-10 table; returns its rank (0-based) or -1. */
export function insertHighScore(table: HighScore[], entry: HighScore): { table: HighScore[]; rank: number } {
  const next = [...table, entry].sort((a, b) => b.score - a.score).slice(0, 10);
  return { table: next, rank: next.indexOf(entry) };
}

export const qualifiesForHighScore = (table: HighScore[], score: number): boolean =>
  score > 0 && (table.length < 10 || score > table[table.length - 1].score);

export function addHighScore(entry: HighScore): number {
  const { table, rank } = insertHighScore(loadHighScores(), entry);
  write('scores', table);
  return rank;
}
