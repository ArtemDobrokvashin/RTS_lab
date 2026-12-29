// Прогресс кампании: пройденные миссии и выбранная фракция.
// localStorage в браузере; в Node-тестах подставляется фейковое хранилище.

import type { Difficulty } from '../config';

export interface Progress {
  done: string[];
  faction: string | null;
  difficulty: Difficulty;
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const KEY = 'dyhanie-progress-v1';

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadProgress(storage: StorageLike | null = defaultStorage()): Progress {
  if (!storage) return { done: [], faction: null, difficulty: 1 };
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return { done: [], faction: null, difficulty: 1 };
    const p = JSON.parse(raw) as Partial<Progress>;
    return {
      done: Array.isArray(p.done) ? p.done.filter((x) => typeof x === 'string') : [],
      faction: typeof p.faction === 'string' ? p.faction : null,
      difficulty: p.difficulty === 0 || p.difficulty === 2 ? p.difficulty : 1,
    };
  } catch {
    return { done: [], faction: null, difficulty: 1 };
  }
}

export function saveProgress(p: Progress, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(p));
  } catch {
    // приватный режим и т.п. — прогресс просто не сохранится
  }
}

/** Миссии открываются по цепочке: следующая — после прохождения предыдущей. */
export function isMissionUnlocked(index: number, done: string[], order: string[]): boolean {
  if (index <= 0) return true;
  return done.includes(order[index - 1]);
}

export function markDone(p: Progress, missionId: string): Progress {
  if (p.done.includes(missionId)) return p;
  return { ...p, done: [...p.done, missionId] };
}
