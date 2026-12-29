import type { BuildingKind, Team, UnitKind } from './types';

// ── Мир ────────────────────────────────────────────────────────────────
export const CELL = 2; // world units на клетку
export const GRID_W = 128;
export const GRID_H = 128;
export const WORLD_W = CELL * GRID_W; // 256
export const WORLD_H = CELL * GRID_H;
export const HALF_W = WORLD_W / 2;
export const HALF_H = WORLD_H / 2;

export const TEAM_PLAYER: Team = 0;
export const TEAM_ENEMY: Team = 1;

export const SIM_DT = 1 / 30; // фиксированный шаг симуляции
export const MAX_UNITS = 700;
export const MAX_PROJECTILES = 1600;

// ── Юниты ──────────────────────────────────────────────────────────────
export interface UnitDef {
  kind: UnitKind;
  name: string;
  cost: number;
  buildTime: number; // секунды
  hp: number;
  speed: number; // world units / сек
  radius: number;
  range: number;
  damage: number;
  fireRate: number;
  projectileSpeed: number;
  sight: number;
  vehicle: boolean;
  canHarvest: boolean;
  desc: string;
}

export const UNIT_DEFS: Record<UnitKind, UnitDef> = {
  rifleman: {
    kind: 'rifleman', name: 'Стрелок', cost: 100, buildTime: 4,
    hp: 70, speed: 5.0, radius: 0.45, range: 9, damage: 7, fireRate: 1.4,
    projectileSpeed: 46, sight: 15, vehicle: false, canHarvest: false,
    desc: 'Дешёвый пехотинец. Основа любой волны.',
  },
  apc: {
    kind: 'apc', name: 'БТР «Шмель»', cost: 450, buildTime: 8,
    hp: 260, speed: 3.6, radius: 1.15, range: 13, damage: 16, fireRate: 0.9,
    projectileSpeed: 60, sight: 17, vehicle: true, canHarvest: false,
    desc: 'Бронетехника с пулемётной установкой.',
  },
  harvester: {
    kind: 'harvester', name: 'Сборщик «Жатва»', cost: 650, buildTime: 10,
    hp: 340, speed: 2.8, radius: 1.3, range: 0, damage: 0, fireRate: 0,
    projectileSpeed: 0, sight: 14, vehicle: true, canHarvest: true,
    desc: 'Добывает Светоч и доставляет на комбинат.',
  },
};

// ── Здания ────────────────────────────────────────────────────────────
export interface BuildingDef {
  kind: BuildingKind;
  name: string;
  cost: number;
  buildTime: number;
  hp: number;
  w: number; // клеток
  h: number;
  power: number; // + выработка, − потребление
  range?: number;
  damage?: number;
  fireRate?: number;
  projectileSpeed?: number;
  trains?: UnitKind[];
  dropoff?: boolean;
  desc: string;
}

export const BUILDING_DEFS: Record<BuildingKind, BuildingDef> = {
  hq: {
    kind: 'hq', name: 'Штаб', cost: 0, buildTime: 0, hp: 1600, w: 5, h: 5,
    power: 60, dropoff: true,
    desc: 'Сердце базы. Потеря Штаба — поражение.',
  },
  refinery: {
    kind: 'refinery', name: 'Комбинат «Светоч»', cost: 800, buildTime: 12,
    hp: 900, w: 4, h: 4, power: -20, dropoff: true,
    desc: 'Принимает добычу сборщиков.',
  },
  barracks: {
    kind: 'barracks', name: 'Казармы', cost: 500, buildTime: 8,
    hp: 600, w: 3, h: 3, power: -30, trains: ['rifleman'],
    desc: 'Готовит стрелков.',
  },
  factory: {
    kind: 'factory', name: 'Мастерская', cost: 1100, buildTime: 14,
    hp: 850, w: 4, h: 4, power: -50, trains: ['apc', 'harvester'],
    desc: 'Производит бронетехнику и сборщиков.',
  },
  power: {
    kind: 'power', name: 'Генератор', cost: 400, buildTime: 6,
    hp: 450, w: 2, h: 2, power: 120,
    desc: 'Даёт энергию. Дефицит замедляет производство.',
  },
  turret: {
    kind: 'turret', name: 'Турель «Глаз»', cost: 550, buildTime: 7,
    hp: 500, w: 2, h: 2, power: -15,
    range: 20, damage: 22, fireRate: 0.8, projectileSpeed: 70,
    desc: 'Оборонительная турель с дальним огнём.',
  },
};

export const BUILD_ORDER: BuildingKind[] = ['refinery', 'barracks', 'factory', 'power', 'turret'];

// ── Экономика ─────────────────────────────────────────────────────────
export const ECON = {
  startCredits: 1500,
  nodeAmount: 2200,
  harvestCapacity: 250,
  harvestRate: 130, // в секунду
  nodeCount: 16,
};

export const TEAM_COLORS: [number, number] = [0x35d0c0, 0xe0563a];
