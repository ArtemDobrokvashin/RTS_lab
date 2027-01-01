// Пиксельные матрицы юнитов 16-битного стиля.
// Каждый вид имеет два кадра: перебирание лап/жвал или взмах крыльев.
// Контур 1 px строится автоматически вокруг силуэта.

import { P } from './palette.js';

const KEYS = {
  '.': null,
  k: P.INK,
  s: P.SHADOW,
  d: 'dark',
  m: 'main',
  l: 'light',
  w: P.WHITE,
  y: P.BEE,
  Y: P.BEE_DARK,
  p: P.PAPER,
  a: P.AMBER,
  A: P.AMBER_LIGHT,
  r: P.BLOOD,
  g: P.MOSS,
  G: P.MOSS_LIGHT,
  e: P.DEW_LIGHT,
  S: P.SUGAR,
  W: P.SUGAR_LIGHT,
  t: P.STEEL,
  c: P.CRACK,
  o: P.OCHRE,
  O: P.OCHRE_LIGHT
};

// Матрицы 12x12. Символы: d/m/l — тень/основной/блик панциря фракции.
const BODY_12 = {
  termite_worker: [
    [
      '............',
      '............',
      '...ddmmm....',
      '..dmmmmml...',
      '.dmmmmmll...',
      '..ddmmmll...',
      '...dmmml....',
      '..d.mm.m....',
      '.d..m..m....',
      '....m...m...',
      '............',
      '............'
    ],
    [
      '............',
      '............',
      '...ddmmm....',
      '..dmmmmml...',
      '.dmmmmmll...',
      '..ddmmmll...',
      '...dmmml....',
      '...d.mm.m...',
      '....m..m....',
      '.d..m...m...',
      '............',
      '............'
    ]
  ],
  termite_nose: [
    [
      '............',
      '..w.........',
      '.dwwddmmm...',
      '.dmmmmmmml..',
      'dmmmmmmmml..',
      '.ddmmmmll...',
      '..dmmmml....',
      '.d.mm.mm....',
      'd..m...m....',
      '...m....m...',
      '............',
      '............'
    ],
    [
      '............',
      '..w.........',
      '.dwwddmmm...',
      '.dmmmmmmml..',
      'dmmmmmmmml..',
      '.ddmmmmll...',
      '..dmmmml....',
      '...d.mm.m...',
      '.d..m...m...',
      'd...m....m..',
      '............',
      '............'
    ]
  ],
  termite_spitter: [
    [
      '............',
      '....a.......',
      '..ddmmm.a...',
      '.dmmmmml.a..',
      'dmmmmmml....',
      '.ddmmmmll...',
      '..dmmmml....',
      '.d.mm.mm....',
      'd..m...m....',
      '...m....m...',
      '............',
      '............'
    ],
    [
      '............',
      '.........a..',
      '..ddmmm..a..',
      '.dmmmmml.a..',
      'dmmmmmml....',
      '.ddmmmmll...',
      '..dmmmml....',
      '...d.mm.m...',
      '.d..m...m...',
      'd...m....m..',
      '............',
      '............'
    ]
  ],
  garden_worker: [
    [
      '............',
      '............',
      '............',
      '..ddm.mmm...',
      '.dmmm.mmml..',
      '..ddm.mmml..',
      '...d.mmm....',
      '..d.m..m....',
      '.d..m..m....',
      '....m...m...',
      '............',
      '............'
    ],
    [
      '............',
      '............',
      '............',
      '..ddm.mmm...',
      '.dmmm.mmml..',
      '..ddm.mmml..',
      '...d.mmm....',
      '...d.m..m...',
      '.d..m..m....',
      'd...m...m...',
      '............',
      '............'
    ]
  ],
  garden_soldier: [
    [
      '............',
      '.d..........',
      '.ddmm.mmm...',
      'dmmmm.mmml..',
      '.wddmm.mml..',
      '..dmmm.mml..',
      '...d.mmm....',
      '.d.m..m.m...',
      'd..m..m.m...',
      '...m..m..m..',
      '............',
      '............'
    ],
    [
      '............',
      '.d..........',
      '.ddmm.mmm...',
      'dmmmm.mmml..',
      '..wddmm.mml.',
      '..dmmm.mml..',
      '...d.mmm....',
      '...d.m..m.m.',
      '.d..m..m.m..',
      'd...m..m..m.',
      '............',
      '............'
    ]
  ],
  red_wood_ant: [
    [
      '............',
      '....a.......',
      '..ddm.mmm.a.',
      '.drrm.rmmla.',
      'drrrm.mmml..',
      '.ddrm.mml...',
      '...d.mmm....',
      '.d.m..m.m...',
      'd..m..m.m...',
      '...m..m..m..',
      '............',
      '............'
    ],
    [
      '............',
      '.......a....',
      '..ddm.mmm.a.',
      '.drrm.rmmla.',
      'drrrm.mmml..',
      '.ddrm.mml...',
      '...d.mmm....',
      '...d.m..m.m.',
      '.d..m..m.m..',
      'd...m..m..m.',
      '............',
      '............'
    ]
  ],
  paper_wasp: [
    [
      '............',
      '...pp..pp...',
      '..pppppppp..',
      '....dmm.....',
      '....wmmy....',
      '.d..dmmmy...',
      '.d..dmm.....',
      '.....m......',
      '............',
      '............',
      '............',
      '............'
    ],
    [
      '............',
      '............',
      '...pp..pp...',
      '..pppppppp..',
      '....dmm.....',
      '....wmmy....',
      '.d..dmmmy...',
      '.d..dmm.....',
      '.....m......',
      '............',
      '............',
      '............'
    ]
  ],
  honeybee: [
    [
      '............',
      '..pp....pp..',
      '.pppp..pppp.',
      '...dYYYYd...',
      '..dyyyYYyl..',
      '..dYYYYyd...',
      '.d.dyyyyd...',
      '....dd......',
      '............',
      '............',
      '............',
      '............'
    ],
    [
      '............',
      '............',
      '..pp....pp..',
      '.pppp..pppp.',
      '...dYYYYd...',
      '..dyyyYYyl..',
      '..dYYYYyd...',
      '.d.dyyyyd...',
      '....dd......',
      '............',
      '............',
      '............'
    ]
  ]
};

// Матрицы 16x16 для тяжёлых видов.
const BODY_16 = {
  rhinoceros_beetle: [
    [
      '................',
      '................',
      '....ww..........',
      '...dwwddddmm....',
      '..ddddmmmmmmml..',
      '.dmmmmmmmmmmml..',
      'dmmmmmmmmmmmll..',
      '.ddmmmmmmmmll...',
      '..ddddmmmmll....',
      '...d.mmmm.mm....',
      '..d..mm....mm...',
      '.d...m......m...',
      '.....m......m...',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '................',
      '....ww..........',
      '...dwwddddmm....',
      '..ddddmmmmmmml..',
      '.dmmmmmmmmmmml..',
      'dmmmmmmmmmmmll..',
      '.ddmmmmmmmmll...',
      '..ddddmmmmll....',
      '...d.mmmm.mm....',
      '....d.mm...mm...',
      '.d...m......m...',
      'd....m......m...',
      '................',
      '................',
      '................'
    ]
  ],
  ant_bulldog: [
    [
      '................',
      '..w........w....',
      '.dww......wwd...',
      '.dmd.ddmm.dmd...',
      '..dmmmmmmmmd....',
      '.dmmmmmmmmml....',
      'dmmmmmmmmmmml...',
      '.ddmmmmmmmmll...',
      '..d.mmmmmmll....',
      '...d.mmmm.mm....',
      '..d..mm....mm...',
      '.d...m......m...',
      '.....m......m...',
      '................',
      '................',
      '................'
    ],
    [
      '................',
      '.w..........w...',
      'dww........wwd..',
      '.dmd.ddmm.dmd...',
      '..dmmmmmmmmd....',
      '.dmmmmmmmmml....',
      'dmmmmmmmmmmml...',
      '.ddmmmmmmmmll...',
      '..d.mmmmmmll....',
      '...d.mmmm.mm....',
      '....d.mm...mm...',
      '.d...m......m...',
      'd....m......m...',
      '................',
      '................',
      '................'
    ]
  ]
};

const CACHE = new Map();

function teamColors(faction) {
  if (faction === 'termite') {
    return { dark: '#3b221b', main: '#634033', light: '#8b5d48' };
  }
  return { dark: '#1a1a1e', main: '#2e2e36', light: '#4c4d58' };
}

// Добавляет сплошной тёмный контур толщиной 1 px вокруг силуэта.
function withOutline(rows) {
  const h = rows.length;
  const w = rows[0].length;
  const filled = (x, y) =>
    x >= 0 && y >= 0 && x < w && y < h && rows[y][x] !== '.';
  const out = rows.map(r => r.split(''));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (filled(x, y)) continue;
      if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) {
        out[y][x] = 'k';
      }
    }
  }
  return out.map(r => r.join(''));
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  return { c, g };
}

export function getSprite(type, frame, faction) {
  const key = `${type}:${frame}:${faction}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const matrix = BODY_16[type] || BODY_12[type];
  if (!matrix) throw new Error(`Нет пиксельной матрицы для вида ${type}`);
  const rows = withOutline(matrix[frame & 1]);
  const h = rows.length;
  const w = rows[0].length;
  const { c, g } = makeCanvas(w, h);
  const colors = teamColors(faction);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const keyChar = rows[y][x];
      const color = KEYS[keyChar];
      if (color === undefined || color === null) continue;
      const value = typeof color === 'string' && color.startsWith('#') ? color : colors[color];
      if (!value) continue;
      g.fillStyle = value;
      g.fillRect(x, y, 1, 1);
    }
  }
  CACHE.set(key, c);
  return c;
}

export function spriteSize(type) {
  return BODY_16[type] ? 16 : 12;
}
