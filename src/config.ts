import type { BuildingKind, FactionId, Team, UnitKind } from './types';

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
  stealth?: boolean; // невидимость, пока враг не подойдёт вплотную
  antiBuilding?: number; // множитель урона по зданиям (подрывник)
  air?: boolean; // летает: игнорирует наземные препятствия и мины
  antiAir?: boolean; // может бить по воздушным целям (полный урон — только по ним)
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
  drone: {
    kind: 'drone', name: 'Дрон «Оса»', cost: 250, buildTime: 3,
    hp: 45, speed: 9.5, radius: 0.5, range: 10, damage: 13, fireRate: 2.2,
    projectileSpeed: 65, sight: 13, vehicle: true, canHarvest: false,
    desc: 'Быстрый лёгкий дрон. Разведка, рейды и добивание раненых. Дроны Коалиции патрулируют сами и в рое (3+) бьют на 30% сильнее.',
  },
  arty: {
    kind: 'arty', name: 'Артиллерия «Гром»', cost: 800, buildTime: 14,
    hp: 170, speed: 3.0, radius: 1.05, range: 55, damage: 135, fireRate: 0.22,
    projectileSpeed: 42, sight: 62, vehicle: true, canHarvest: false,
    desc: 'Дальнобойная гаубица. Бьёт из-за горизонта — нужен наводчик.',
  },
  minelayer: {
    kind: 'minelayer', name: 'Минёр «Пахарь»', cost: 500, buildTime: 9,
    hp: 300, speed: 4.2, radius: 1.1, range: 0, damage: 0, fireRate: 0,
    projectileSpeed: 0, sight: 15, vehicle: true, canHarvest: false,
    desc: 'Ставит мину на остановке (клавиша S), перезарядка 2.5 с. Только Коалиция.',
  },
  stalker: {
    kind: 'stalker', name: 'Тень', cost: 400, buildTime: 6,
    hp: 130, speed: 5.6, radius: 0.45, range: 7.5, damage: 19, fireRate: 1.6,
    projectileSpeed: 55, sight: 14, vehicle: false, canHarvest: false, stealth: true,
    desc: 'Невидима, пока враг не подойдёт вплотную. Просачивается в тыл. Только Дети бури.',
  },
  saboteur: {
    kind: 'saboteur', name: 'Подрывник', cost: 600, buildTime: 10,
    hp: 180, speed: 6.4, radius: 0.5, range: 8, damage: 15, fireRate: 1.2,
    projectileSpeed: 50, sight: 13, vehicle: false, canHarvest: false, antiBuilding: 3,
    desc: 'Диверсант. По зданиям бьёт втрое сильнее. Теневая ячейка.',
  },
  hacker: {
    kind: 'hacker', name: 'Взломщик «Призрак»', cost: 550, buildTime: 9,
    hp: 120, speed: 6.6, radius: 0.45, range: 0, damage: 0, fireRate: 0,
    projectileSpeed: 0, sight: 13, vehicle: false, canHarvest: false, stealth: true,
    desc: 'Невидимка. Клик по зданию врага — проникновение: здание офлайн на 60 с (комбинат отдаст 1200 Светоча). Исчезает внутри.',
  },
  marker: {
    kind: 'marker', name: 'Наводчик «Око»', cost: 450, buildTime: 8,
    hp: 110, speed: 6.2, radius: 0.45, range: 0, damage: 0, fireRate: 0,
    projectileSpeed: 0, sight: 20, vehicle: false, canHarvest: false,
    desc: 'Маркирует всё, что видит: следующий урон по помеченным целям +50% на 25 с.',
  },
  bug: {
    kind: 'bug', name: 'Дрон «Цикада»', cost: 180, buildTime: 2,
    hp: 25, speed: 11, radius: 0.35, range: 0, damage: 0, fireRate: 0,
    projectileSpeed: 0, sight: 12, vehicle: true, canHarvest: false,
    desc: 'Рой камикадзе: взрывается при гибели, задевая врагов вокруг. Только Коалиция.',
  },
  mortar: {
    kind: 'mortar', name: 'Миномёт «Борода»', cost: 550, buildTime: 11,
    hp: 150, speed: 4.4, radius: 0.85, range: 30, damage: 90, fireRate: 0.5,
    projectileSpeed: 34, sight: 34, vehicle: true, canHarvest: false,
    desc: 'Плотный огонь по окопам и скоплениям на средней дистанции. Только Коалиция.',
  },
  aegis: {
    kind: 'aegis', name: '«Эгида»', cost: 700, buildTime: 13,
    hp: 320, speed: 4.8, radius: 1.15, range: 0, damage: 0, fireRate: 0,
    projectileSpeed: 0, sight: 16, vehicle: true, canHarvest: false,
    desc: 'Генератор поля: союзники рядом получают на 30% меньше урона. Только ГЕЛИОС.',
  },
  gunship: {
    kind: 'gunship', name: 'Штурмовик «Ястреб»', cost: 900, buildTime: 16,
    hp: 280, speed: 13, radius: 1.35, range: 17, damage: 24, fireRate: 1.3,
    projectileSpeed: 85, sight: 19, vehicle: true, canHarvest: false, air: true,
    desc: 'Летит поверх скал, мин и окопов. Неуязвим для наземного огня — собьют только ПВО и «Ястребы». Только ГЕЛИОС.',
  },
  aa: {
    kind: 'aa', name: 'Зенитка «Скорпион»', cost: 450, buildTime: 9,
    hp: 150, speed: 8.5, radius: 1.05, range: 21, damage: 13, fireRate: 2.6,
    projectileSpeed: 130, sight: 17, vehicle: true, canHarvest: false, antiAir: true,
    desc: 'Спасает небо: полный урон по авиации, по земле — вчетверо слабее. Доступна всем фракциям.',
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
  sight?: number; // радиус обзора (туман войны)
  dropoff?: boolean;
  desc: string;
}

export const BUILDING_DEFS: Record<BuildingKind, BuildingDef> = {
  hq: {
    kind: 'hq', name: 'Штаб', cost: 0, buildTime: 0, hp: 1600, w: 5, h: 5,
    power: 60, dropoff: true, sight: 22,
    desc: 'Сердце базы. Потеря Штаба — поражение.',
  },
  refinery: {
    kind: 'refinery', name: 'Комбинат «Светоч»', cost: 800, buildTime: 12,
    hp: 900, w: 4, h: 4, power: -20, dropoff: true,
    desc: 'Принимает добычу сборщиков.',
  },
  barracks: {
    kind: 'barracks', name: 'Казармы', cost: 500, buildTime: 8,
    hp: 600, w: 3, h: 3, power: -30, trains: ['rifleman', 'drone', 'stalker'],
    desc: 'Готовит стрелков.',
  },
  factory: {
    kind: 'factory', name: 'Мастерская', cost: 1100, buildTime: 14,
    hp: 850, w: 4, h: 4, power: -50, trains: ['apc', 'harvester', 'arty', 'minelayer', 'bug', 'mortar', 'aegis', 'gunship', 'aa'],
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
    range: 20, damage: 22, fireRate: 0.8, projectileSpeed: 70, sight: 26,
    desc: 'Оборонительная турель с дальним огнём.',
  },
  uplink: {
    kind: 'uplink', name: 'Ретранслятор', cost: 2000, buildTime: 18,
    hp: 550, w: 3, h: 3, power: -40, sight: 18,
    desc: 'Связь с орбитой. Открывает «Солнечный удар» — кинетический удар с неба по площади.',
  },
  totem: {
    kind: 'totem', name: 'Тотем бури', cost: 1500, buildTime: 16,
    hp: 500, w: 3, h: 3, power: -30, sight: 16,
    desc: 'Призывает песчаную бурю: враг тормозит и стреляет хуже. Только Дети бури.',
  },
  cell: {
    kind: 'cell', name: 'Теневая ячейка', cost: 900, buildTime: 14,
    hp: 600, w: 3, h: 3, power: -40, sight: 16,
    trains: ['saboteur', 'hacker', 'marker'],
    desc: 'Готовит диверсантов Sabotage-слоя: подрывника, взломщика и наводчика.',
  },
  trench: {
    kind: 'trench', name: 'Окоп', cost: 350, buildTime: 6,
    hp: 750, w: 2, h: 2, power: 0, sight: 14,
    desc: 'Пехота рядом с окопом получает вдвое меньше урона. Только Коалиция.',
  },
};

export const BUILD_ORDER: BuildingKind[] = ['refinery', 'barracks', 'factory', 'power', 'turret', 'uplink', 'totem', 'cell', 'trench'];

// ── Экономика ─────────────────────────────────────────────────────────
export const ECON = {
  startCredits: 1500,
  nodeAmount: 2200,
  harvestCapacity: 250,
  harvestRate: 130, // в секунду
  nodeCount: 16,
};

export const TEAM_COLORS: [number, number] = [0x35d0c0, 0xe0563a];

// ── Супероружие «Солнечный удар» (фракция ГЕЛИОС, орбита) ──────────────
export const SUPER = {
  chargeTime: 120, // секунды от закладки ретранслятора до готовности
  cooldown: 240, // перезарядка после выстрела
  delay: 1.6, // сирены, маркер цели — и удар (можно увести войска)
  radius: 15, // радиус поражения, world units
  damageUnits: 600,
  damageBuildings: 380,
};

// ── Песчаная буря (Дети бури): замедление врага и его огня ─────────────
export const SUPER_STORM = {
  chargeTime: 120,
  cooldown: 240,
  duration: 22, // секунд
};

export const DETECT_RADIUS = 6; // радиус обнаружения стелса, world units

// ── Фракции ─────────────────────────────────────────────────────────────
export interface FactionDef {
  id: FactionId;
  name: string;
  desc: string;
  harvestMult: number; // множитель скорости добычи
  speedMult: number; // множитель скорости юнитов
  buildingHpMult: number; // множитель прочности зданий
  superKind: 'solar' | 'sandstorm' | 'mines';
  startBonus?: number; // стартовый Светоч сверх ECON.startCredits
  welcome: string; // первая реплика фракции после брифинга
}

export const FACTIONS: Record<FactionId, FactionDef> = {
  helios: {
    id: 'helios', name: 'ГЕЛИОС',
    desc: 'ПВК с орбиты. «Солнечный удар» + добыча Светоча на 25% быстрее.',
    harvestMult: 1.25, speedMult: 1, buildingHpMult: 1, superKind: 'solar',
    startBonus: 500,
    welcome: 'Радио ГЕЛИОСа: «Орбита слушает. Небо на нашей стороне — не подведите его».',
  },
  coalition: {
    id: 'coalition', name: 'Коалиция',
    desc: 'Регулярная армия. Минёры, артиллерия и здания на 15% крепче.',
    harvestMult: 1, speedMult: 1, buildingHpMult: 1.15, superKind: 'mines',
    welcome: 'Радио Коалиции: «Инженерные войска уже здесь. Песок принимает мины спокойно».',
  },
  storm: {
    id: 'storm', name: 'Дети бури',
    desc: 'Местные. Стелс-«Тени», все юниты на 15% быстрее и песчаная буря.',
    harvestMult: 1, speedMult: 1.15, buildingHpMult: 1, superKind: 'sandstorm',
    welcome: 'Радио Детей бури: «Песок помнит каждого. Идите тихо».',
  },
};

/** Юниты/здания, доступные только одной фракции. */
export const FACTION_UNITS: Partial<Record<UnitKind, FactionId>> = {
  minelayer: 'coalition',
  stalker: 'storm',
  bug: 'coalition',
  mortar: 'coalition',
  aegis: 'helios',
  gunship: 'helios',
};

export const FACTION_BUILDINGS: Partial<Record<BuildingKind, FactionId>> = {
  uplink: 'helios',
  totem: 'storm',
  trench: 'coalition',
};

// ── Сложность ИИ ────────────────────────────────────────────────────────
export type Difficulty = 0 | 1 | 2;

export interface DifficultyDef {
  name: string;
  desc: string;
  creditMul: number; // множитель добычи Светоча врага
  startBonus: number; // стартовый запас врага
  reaction: number; // множитель интервала решений ИИ (>1 — медленнее)
  waveMul: number; // размер волн в survive-миссиях
  waveSize: number; // порог армии для волны наступления
}

export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  0: {
    name: 'Лёгкий',
    desc: 'Враг беднее и медленнее. Для первого знакомства с пустыней.',
    creditMul: 0.7, startBonus: -300, reaction: 1.8, waveMul: 0.6, waveSize: 14,
  },
  1: {
    name: 'Нормальный',
    desc: 'Честная война без поддавков и без милосердия.',
    creditMul: 1, startBonus: 0, reaction: 1, waveMul: 1, waveSize: 10,
  },
  2: {
    name: 'Сложный',
    desc: 'Враг богаче, быстрее и злее. Архонт одобряет.',
    creditMul: 1.35, startBonus: 600, reaction: 0.5, waveMul: 1.4, waveSize: 7,
  },
};

// ── Ветеранство юнитов ──────────────────────────────────────────────────
export const RANK_NAMES = ['Новобранец', 'Ветеран', 'Элита'];
export const RANK_DMG_MUL = [1, 1.15, 1.3];
export const RANK_HP_BONUS = 0.15; // +15% макс. HP за каждое повышение

export function rankForKills(kills: number): number {
  if (kills >= 8) return 2;
  if (kills >= 3) return 1;
  return 0;
}
