// Общие типы симуляции. Без зависимостей от рендера — чистая логика.

export type Team = 0 | 1;

export type UnitKind = 'rifleman' | 'apc' | 'harvester' | 'drone' | 'arty' | 'minelayer' | 'stalker' | 'saboteur' | 'hacker' | 'marker' | 'bug' | 'mortar' | 'aegis' | 'gunship' | 'aa';
export type BuildingKind = 'hq' | 'refinery' | 'barracks' | 'factory' | 'power' | 'turret' | 'uplink' | 'totem' | 'cell' | 'trench';

export type FactionId = 'helios' | 'coalition' | 'storm';

export type UnitState =
  | 'idle'
  | 'move'
  | 'attackmove'
  | 'attack'
  | 'harvest_go'
  | 'harvest_gather'
  | 'harvest_return'
  | 'garrisoned'; // внутри сторожевой башни

import type { FlowField } from './sim/Pathfinding';

export interface Unit {
  id: number;
  kind: UnitKind;
  team: Team;
  x: number;
  z: number;
  angle: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  range: number;
  damage: number;
  fireRate: number; // выстрелов в секунду
  projectileSpeed: number;
  sight: number;
  state: UnitState;
  flow: FlowField | null;
  flowTx: number; // цель, для которой посчитано поле (пересчёт при сдвиге)
  flowTz: number;
  tx: number;
  tz: number;
  targetUnitId: number;
  targetBuildingId: number;
  nodeId: number;
  homeId: number; // здание-приёмник (комбинат/штаб)
  cooldown: number;
  carry: number;
  gatherTimer: number;
  garrisonId: number; // башня-цель/текущий гарнизон (-1 — нет)
  aimAngle: number; // куда смотрит башня/оружие (рендер башен техники)
  kills: number; // убийства для ветеранства
  rank: number; // 0 новобранец, 1 ветеран, 2 элита
  stealth: boolean; // «Тень»: невидима, пока враг не подойдёт вплотную
  detected: boolean; // стелс обнаружен ближайшим врагом (обновляет туман войны)
  mineCd: number; // перезарядка постановки мин (минёр)
  markedUntil: number; // цель подсвечена наводчиком до этого времени мира
  selected: boolean;
  alive: boolean;
  holdPosition: boolean;
}

export interface Building {
  id: number;
  kind: BuildingKind;
  team: Team;
  cx: number; // верхний левый угол в клетках
  cz: number;
  w: number; // размер в клетках
  h: number;
  x: number; // центр в мировых координатах
  z: number;
  hp: number;
  maxHp: number;
  underConstruction: boolean;
  buildTimer: number;
  queue: UnitKind[];
  markedUntil: number; // цель наводчика (урон x1.5)
  onlineUntil: number; // здание отключено взломом до этого времени
  queueTimer: number;
  cooldown: number;
  angle: number;
  selected: boolean;
  alive: boolean;
}

/** Сторожевая башня: нейтральная структура, захватывается пехотой. */
export interface WatchTower {
  id: number;
  x: number;
  z: number;
  owner: number; // -1 нейтральная, 0 игрок, 1 враг
  occupants: number[]; // id юнитов внутри (до 4)
  cooldown: number;
}

export interface ResourceNode {
  id: number;
  x: number;
  z: number;
  amount: number;
  maxAmount: number;
}

export interface Projectile {
  id: number;
  x: number;
  y: number;
  z: number;
  targetUnitId: number;
  targetBuildingId: number;
  speed: number;
  damage: number;
  team: Team;
  alive: boolean;
  srcKind?: UnitKind; // кто стрелял (анти-зданий множитель подрывника)
  srcId?: number; // id стрелявшего юнита (ветеранство)
}

export interface Mine {
  id: number;
  x: number;
  z: number;
  team: Team;
  armed: boolean;
}

export function isActive(b: Building): boolean {
  return b.alive && !b.underConstruction;
}
