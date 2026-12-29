// Общие типы симуляции. Без зависимостей от рендера — чистая логика.

export type Team = 0 | 1;

export type UnitKind = 'rifleman' | 'apc' | 'harvester' | 'drone' | 'arty';
export type BuildingKind = 'hq' | 'refinery' | 'barracks' | 'factory' | 'power' | 'turret' | 'uplink';

export type UnitState =
  | 'idle'
  | 'move'
  | 'attackmove'
  | 'attack'
  | 'harvest_go'
  | 'harvest_gather'
  | 'harvest_return';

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
  queueTimer: number;
  cooldown: number;
  angle: number;
  selected: boolean;
  alive: boolean;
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
}

export function isActive(b: Building): boolean {
  return b.alive && !b.underConstruction;
}
