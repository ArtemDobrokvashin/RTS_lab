// Статические данные: карта, экономика, фракции, точный баланс и сводки Генштаба.

export const FIXED_DT = 1 / 30;
export const MAX_DT = 0.1;

export const VIEW_W = 426;
export const VIEW_H = 240;
export const PANEL_X = 330;
export const PANEL_W = 96;
export const PLAY_W = PANEL_X;
export const PLAY_H = VIEW_H;

export const MAP_W = 48;
export const MAP_H = 36;
export const TILE = 16;
export const WORLD_W = MAP_W * TILE;   // 768
export const WORLD_H = MAP_H * TILE;   // 576

export const RES = { DEW: 'dew', AMBER: 'amber' };
export const RES_NAME = { dew: 'Сахарная Роса', amber: 'Янтарная Смола' };
export const RES_SHORT = { dew: 'РОСА', amber: 'СМОЛА' };

// Формула урона, единая для всех атак.
export function damage(base, armor, pierce = 0) {
  return Math.max(1, base - Math.max(0, armor - pierce));
}

export const UNIT = {
  // Термиты
  termite_worker: {
    name: 'Рабочий термит', faction: 'termite', role: 'worker',
    dew: 75, amber: 0, time: 6, hp: 65, armor: 2, speed: 72,
    harvest: 15, carry: 15, damage: 5, range: 10, cd: 1.1, air: false,
    size: 12, from: 'nest', attacks: 'ground'
  },
  termite_nose: {
    name: 'Термит-носач', faction: 'termite', role: 'melee',
    dew: 140, amber: 15, time: 8, hp: 165, armor: 6, speed: 64,
    damage: 20, range: 11, cd: 1.2, air: false,
    size: 12, from: 'incubator', attacks: 'ground'
  },
  termite_spitter: {
    name: 'Термит-плюющий', faction: 'termite', role: 'ranged',
    dew: 175, amber: 45, time: 9.5, hp: 105, armor: 3, speed: 60,
    damage: 16, range: 68, cd: 1.3, air: false,
    slow: 0.35, slowTime: 2.5, projectile: 'resin',
    size: 12, from: 'incubator', attacks: 'both'
  },
  rhinoceros_beetle: {
    name: 'Жук-носорог', faction: 'termite', role: 'siege',
    dew: 260, amber: 85, time: 14, hp: 310, armor: 8, speed: 52,
    damage: 44, range: 14, cd: 1.9, air: false,
    bonusBuilding: true, size: 16, from: 'incubator', attacks: 'ground'
  },
  paper_wasp: {
    name: 'Бумажная оса', faction: 'termite', role: 'air',
    dew: 180, amber: 40, time: 11, hp: 95, armor: 4, speed: 95,
    damage: 18, range: 44, cd: 0.95, air: true,
    projectile: 'sting', regenNest: 3,
    size: 12, from: 'airfield', attacks: 'both'
  },
  // Чёрные садовые муравьи
  garden_worker: {
    name: 'Садовый муравей (рабочий)', faction: 'ant', role: 'worker',
    dew: 40, amber: 0, time: 2.8, hp: 32, armor: 0, speed: 108,
    harvest: 8, carry: 8, damage: 3, range: 9, cd: 1.0, air: false,
    size: 12, from: 'nest', attacks: 'ground'
  },
  garden_soldier: {
    name: 'Садовый муравей (солдат)', faction: 'ant', role: 'melee',
    dew: 50, amber: 0, time: 2.5, hp: 42, armor: 0, speed: 118,
    damage: 9, range: 10, cd: 0.8, air: false,
    size: 12, from: 'incubator', attacks: 'ground'
  },
  red_wood_ant: {
    name: 'Рыжий лесной муравей', faction: 'ant', role: 'ranged',
    dew: 85, amber: 20, time: 4, hp: 46, armor: 0, speed: 104,
    damage: 12, range: 58, cd: 1.05, air: false,
    projectile: 'acid', size: 12, from: 'incubator', attacks: 'both'
  },
  ant_bulldog: {
    name: 'Муравей-бульдог', faction: 'ant', role: 'aura',
    dew: 220, amber: 65, time: 8.5, hp: 125, armor: 2, speed: 115,
    damage: 22, range: 11, cd: 0.95, air: false,
    auraRadius: 130, auraAttack: 0.45, auraSpeed: 0.25, auraPierce: 3,
    abilityCd: 25, abilityName: 'Метка Охоты',
    size: 16, from: 'incubator', attacks: 'ground'
  },
  honeybee: {
    name: 'Медоносная пчела', faction: 'ant', role: 'air',
    dew: 165, amber: 20, time: 5, count: 5, hp: 26, armor: 0, speed: 165,
    damage: 24, range: 20, cd: 0.1, air: true,
    oneShot: true, size: 12, from: 'airfield', attacks: 'both'
  }
};

export const BUILDING = {
  nest: {
    name: 'Маточное гнездо', w: 3, h: 3, hp: 900, armor: 6,
    dew: 0, amber: 0, time: 0, produces: ['worker'], dropoff: true, refines: false
  },
  incubator: {
    name: 'Инкубатор', w: 2, h: 2, hp: 420, armor: 4,
    dew: 200, amber: 0, time: 8, produces: ['melee', 'ranged', 'siege', 'aura']
  },
  press: {
    name: 'Смоляной пресс', w: 2, h: 2, hp: 380, armor: 3,
    dew: 180, amber: 20, time: 7, dropoff: true, refines: true
  },
  airfield: {
    name: 'Взлётная площадка', w: 2, h: 2, hp: 300, armor: 2,
    dew: 240, amber: 40, time: 9, produces: ['air']
  },
  turret: {
    name: 'Смоляная башня', w: 1, h: 1, hp: 260, armor: 3,
    dew: 160, amber: 35, time: 6, damage: 14, range: 84, cd: 1.1,
    attacks: 'both', projectile: 'resin'
  }
};

export const BUILD_ORDER = ['nest', 'incubator', 'press', 'airfield', 'turret'];

export const FACTION = {
  termite: {
    name: 'Термиты',
    units: ['termite_worker', 'termite_nose', 'termite_spitter', 'rhinoceros_beetle', 'paper_wasp'],
    briefing: [
      'Третий день осады подоконника. Запасы Сахарной Росы на исходе.',
      'Колония чёрных садовых муравьёв стягивает резервы к пролитой капле сиропа.',
      'Отступать некуда — позади сухой плинтус.',
      'Приказ Генштаба: удержать рубеж, нарастить добычу Смолы и сломать натиск.'
    ]
  },
  ant: {
    name: 'Чёрные садовые муравьи',
    units: ['garden_worker', 'garden_soldier', 'red_wood_ant', 'ant_bulldog', 'honeybee'],
    briefing: [
      'Третий день осады подоконника. Запасы Сахарной Росы на исходе.',
      'Термиты закреплись у плинтуса и разворачивают осадные кадры.',
      'Пять медоносных пчел подняты по тревоге. Приказ — перехватить бумажную осу',
      'до выхода на рубеж сахарницы. Возвращение экипажей регламентом не предусмотрено.'
    ]
  }
};

export const MESSAGE = {
  capture: 'Кристалл рафинада перешёл под наш контроль. Доставка займёт сорок минут при условии отсутствия сквозняка.',
  beeLaunch: 'Пять медоносных пчел подняты по тревоге. Приказ — перехватить бумажную осу до выхода на рубеж сахарницы. Возвращение экипажей регламентом не предусмотрено.',
  unitLost: 'Термит-носач пал в неравной схватке у крошки печенья. В гнездо направлено сухое уведомление.',
  amber: 'Наплыв Янтарной Смолы взят под охрану. Оборот пресса стабилен.',
  dew: 'Капля Сахарной Росы зачислена в противоположный отсек учёта.',
  raid: 'Разведка докладывает: противник выводит колонну к центру подоконника.',
  baseAttack: 'Тревога: удар по периметру гнезда. Поднять резервы.',
  hunt: 'Метка Охоты активирована. Подразделение переведено на усиленный режим.',
  victory: 'Операция завершена. Противник отброшен от подоконника. Сводка передана в архив.',
  defeat: 'Гнездо потеряно. Связь с подоконником прервана.'
};

export const START_DEW = 420;
export const START_AMBER = 60;
export const AI_INTERVAL = 42;
export const WAVE_INTERVAL = 55;
export const TICKER_SPEED = 34;
