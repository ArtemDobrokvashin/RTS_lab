// Пиксельные арты насекомых: вид строго сбоку, голова вправо, свет сверху-слева.
// Матрицы: термиты и муравьи 24x24, жук-носорог и бумажная оса 32x32, бульдог 28x28.
// В каждом виде 3 отдела тела (голова, грудь, брюшко), 6 лап в 2 кадрах чередования
// треног, тёмный контур 1 px строится автоматически. Разворот — зеркалирование по X.

import { P, css } from './palette.js';

// Символы матриц -> индексы палитры.
const KEYS = {
  '.': null,
  k: P.INK,
  s: P.SHADOW,
  o: P.OCHRE_DARK,
  u: P.OCHRE,
  U: P.OCHRE_LIGHT,
  v: P.OCHRE_PALE,
  c: P.CRACK,
  g: P.MOSS_DARK,
  G: P.MOSS_LIGHT,
  S: P.SUGAR_DARK,
  w: P.SUGAR,
  W: P.SUGAR_LIGHT,
  e: P.DEW,
  E: P.DEW_LIGHT,
  a: P.AMBER_DEEP,
  A: P.AMBER,
  T: P.AMBER_LIGHT,
  R: P.SYRUP,
  t: P.TERM_DARK,
  b: P.TERM,
  B: P.TERM_LIGHT,
  n: P.ANT_DARK,
  m: P.ANT,
  l: P.ANT_LIGHT,
  x: P.BEE_DARK,
  y: P.BEE,
  p: P.PAPER,
  z: P.CHITIN,
  r: P.BLOOD,
  h: P.WHITE
};

// Два кадра каждого вида: чередование треног, взмахи крыльев, раскрытие жвал.
export const SPRITES = {
  termite_worker: [
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '...............kk.......',
      '..............kbbk......',
      '...............ktbk.....',
      '.....kkkkk.kkkk.ktbk....',
      '....kthhthkBBBbkBBtbk...',
      '...khthhtwBBBbbbBBkbbk..',
      '..khhththwBbbbbBbbbttk..',
      '..khwtwtwtbbbtttbbtttk..',
      '...kwtwttttbtttbkttkk...',
      '....ktttttttbktbbkk.....',
      '....kktttktbbkttktk.....',
      '...kttkkkkttk.ktkktk....',
      '....kk...ktk...k..ktk...',
      '........kttk.......k....',
      '........ktk.............',
      '.........k..............',
      '........................',
      '........................',
      '........................',
    ],
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '...............kk.......',
      '..............kbbk......',
      '...............ktbk.....',
      '.....kkkkk.kkkk.ktbk....',
      '....kthhthkBBBbkBBtbk...',
      '...khthhtwBBBbbbBBkbbk..',
      '..khhththwBbbbbBbbbttk..',
      '..khwtwtwtbbbtttbbtttk..',
      '...kwtwttttbtttttttkk...',
      '....ktttttbktbbkktttk...',
      '.....kkktbkktktk.kkktk..',
      '......ktkkttkktk....k...',
      '.....ktk.ktk.ktk........',
      '....ktk...k..ktk........',
      '.....k........k.........',
      '........................',
      '........................',
      '........................',
      '........................',
    ]
  ],
  termite_nose: [
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '............kk..........',
      '...........kbbk.........',
      '............kkbk........',
      '..............kbk.......',
      '......kkk.kkkkkkkk......',
      '....kkbbbkBBBtttktkkk...',
      '...kbbbbtBBBbttttttttkk.',
      '..kbbbbbbBbbbtttttttbbbk',
      '..kbbttttbbbsttstskkkkk.',
      '...ktttssssssssssk......',
      '....kssssssbssbbk.......',
      '...kksssksbkkssksk......',
      '..ksskkkkssk.kskssk.....',
      '...kk...ksk...k.kssk....',
      '.......ksk.......kk.....',
      '......ksk...............',
      '.......k................',
      '........................',
      '........................',
      '........................',
    ],
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '............kk..........',
      '...........kbbk.........',
      '............kkbk........',
      '..............kbk.......',
      '......kkk.kkkkkkkk......',
      '....kkbbbkBBBtttktkkk...',
      '...kbbbbtBBBbttttttttkk.',
      '..kbbbbbbBbbbtttttttbbbk',
      '..kbbttttbbbsttstskkkkk.',
      '...ktttssssssssssk......',
      '....ksssssksbbkssskk....',
      '.....ksbbksssbkkkkssk...',
      '.....kskksskssk...kk....',
      '...kksk.kskkssk.........',
      '..kssk...k..ksk.........',
      '...kk........k..........',
      '........................',
      '........................',
      '........................',
      '........................',
    ]
  ],
  termite_spitter: [
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '..............k.........',
      '.............kbk........',
      '..............kbkk......',
      '.....kkkkk.kk.kbbbkk....',
      '....kbbbbbkBBkbbbtttkkk.',
      '...kbbbbbBBBbbbbtktttssk',
      '..kbbbbbbBbbbbttttttsbbk',
      '..kbttttsbbbssttsstsssTk',
      '...ktttsssssssbsssskkkAk',
      '...kkssssskbkssbskk..kTk',
      '..kssskkkssk.kskssk...k.',
      '...kkk..kssk..k.kksk....',
      '.......kssk.......k.....',
      '.......ksk..............',
      '........k...............',
      '........................',
      '........................',
      '........................',
    ],
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '..............k.........',
      '.............kbk........',
      '..............kbkk......',
      '.....kkkkk.kk.kbbbkk....',
      '....kbbbbbkBBkbbbtttkkk.',
      '...kbbbbbBBBbbbbtktttssk',
      '..kbbbbbbBbbbbttttttsbbk',
      '..kbttttsbbbssttsstsssTk',
      '...ktttssssssbksssskkkk.',
      '....ksssssksbskkkksskhhk',
      '.....ksskkssksk...kkhhTk',
      '....kskkksskksk....khTAk',
      '...ksk...kk.ksk.....kAAk',
      '....k........k.......kk.',
      '........................',
      '........................',
      '........................',
      '........................',
    ]
  ],
  rhinoceros_beetle: [
    [
      '................................',
      '................................',
      '................................',
      '................................',
      '................................',
      '............................k...',
      '...........................khk..',
      '...........................khk..',
      '..........................khTk..',
      '......................k...khTk..',
      '.....................kTk..kTTk..',
      '....................kTuk.kTTk...',
      '....................kTk..kTTk...',
      '....................kuk.kTTok...',
      '..................kkuuukkTTk....',
      '........kkkkkkkk.kuuTuuooTk.....',
      '......kkuuuuuuuukuTTTTToook.....',
      '.....kuhTTTTuuooouuTTToooook....',
      '....kuuTTTTTooooouuoooooosksk...',
      '....kuTuuuuooooooooooosossssk...',
      '...kuuuuuoooooooooooosssssssk...',
      '...kssssssssssssssosssssskkk....',
      '....koooooooossssssosssuuk......',
      '...kkoooooosssssssskskkouk......',
      '..ksssooossssssssskksskksuk.....',
      '.kskkkkssssssssskuukkk.ksksk....',
      '..k....kkskkkkkkkuk.....kuksk...',
      '.......kksk....kuk.......kTssk..',
      '......kusk....kksk........kksk..',
      '.......ksk...kssk...........k...',
      '........k....ksk................',
      '..............k.................',
    ],
    [
      '................................',
      '................................',
      '................................',
      '................................',
      '................................',
      '............................k...',
      '...........................khk..',
      '...........................khk..',
      '..........................khTk..',
      '......................k...khTk..',
      '.....................kTk..kTTk..',
      '....................kTuk.kTTk...',
      '....................kTk..kTTk...',
      '....................kuk.kTTok...',
      '..................kkuuukkTTk....',
      '........kkkkkkkk.kuuTuuooTk.....',
      '......kkuuuuuuuukuTTTTToook.....',
      '.....kuhTTTTuuooouuTTToooook....',
      '....kuuTTTTTooooouuoooooosksk...',
      '....kuTuuuuooooooooooosossssk...',
      '...kuuuuuoooooooooooosssssssk...',
      '...kssssssssssssssosssssskkk....',
      '....koooooooossssssksssuoookk...',
      '....koooooosssssssskkkkukkksskk.',
      '.....kooosssssssssuk..kuk..ksssk',
      '......ksssssssssskuk..kukk..kkk.',
      '......kuukkkkkkkk.kuk.kskuk.....',
      '.....ksuk.........ksk.kskkTk....',
      '....kssuk.........ksk.ksk.k.....',
      '...kskkk..........ksk.ksk.......',
      '..ksk..............k...k........',
      '...k............................',
    ]
  ],
  paper_wasp: [
    [
      '................................',
      '................................',
      '................................',
      '................................',
      '..........k....k................',
      '.........kWk..kWk...............',
      '..........kWkkkWWk..............',
      '..........kWWWkkWpk.............',
      '...........kWWpkppk.............',
      '...........kWpppkpk.............',
      '............kpppkkpk.......kk...',
      '.....k..k..k.kpppkpk.....kkkkk..',
      '....kxkkxkkxk.kkkpkkk..kkkkkk...',
      '....kxEExEExk....kEEEkkykkk.....',
      '...kExEExEyxyk.kkEEEyyyykRk.....',
      '.kkEExEExyyxyskyxEyyysRRRsk.....',
      'kxkEExyyxyyxsxxyxyyyssRRssk.....',
      '.kkyyxyyxssxsskkkykyysyykk......',
      '...kyxysxssxsk...kkykykyk.......',
      '....kxssxssxk...kkkykykkyk......',
      '....kxkkxkkxk...kkyykyk.kkk.....',
      '.....k..k..k....kkykkyk..kkk....',
      '................kkyk.kkk..k.....',
      '................kkyk.kkk........',
      '................kkyykkkkk.......',
      '................kkkyk.kkk.......',
      '................kkkyk..k........',
      '.................kkyk...........',
      '................kkkkk...........',
      '.................k.k............',
      '................................',
      '................................',
    ],
    [
      '................................',
      '................................',
      '................................',
      '..............k..k..............',
      '.............kWkkWk.............',
      '.............kWWkk..............',
      '.............kWWk.k.............',
      '.............kWWpkWk............',
      '.............kWWpkpk............',
      '..............kppkpk............',
      '..............kppppk.......kk...',
      '.....k..k..k...kppk......kkkkk..',
      '....kxkkxkkxk...kpkkk..kkkkkk...',
      '....kxEExEExk....kEEEkkykkk.....',
      '...kExEExEyxyk.kkEEEyyyykRk.....',
      '.kkEExEExyyxyskyxEyyysRRRsk.....',
      'kxkEExyyxyyxsxxyxyyyssRRssk.....',
      '.kkyyxyyxssxsskkkykyysyykk......',
      '...kyxysxssxsk...kkykykyk.......',
      '....kxssxssxk...kkkykykkyk......',
      '....kxkkxkkxk...kkyykyk.kkk.....',
      '.....k..k..k....kkykkyk..kkk....',
      '................kkyk.kkk..k.....',
      '................kkyk.kkk........',
      '................kkyykkkkk.......',
      '................kkkyk.kkk.......',
      '................kkkyk..k........',
      '.................kkyk...........',
      '................kkkkk...........',
      '.................k.k............',
      '................................',
      '................................',
    ]
  ],
  garden_worker: [
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '....................k.k.',
      '..................kkmklk',
      '.................kmmllk.',
      '.................knlkk..',
      '......kkk....k...knmk...',
      '....kklllkkkklkkkknmk...',
      '...kllllmmmlllmmllkmk...',
      '..klllllmmmlmmmnlmmmlk..',
      '..kllmmmmnmmmmnnmmnnlk..',
      '..kmmmmnnnnmnnnmknnnk...',
      '...kmmnnnnnnmknnmmkk....',
      '....kknnnnknmkknknnk....',
      '...knnnkkkknk.knnknnk...',
      '....kkk..knnk..kk.knnk..',
      '.........knk.......kk...',
      '........knk.............',
      '.........k..............',
      '........................',
      '........................',
      '........................',
    ],
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '....................k.k.',
      '..................kkmklk',
      '.................kmmllk.',
      '.................knlkk..',
      '......kkk....k...knmk...',
      '....kklllkkkklkkkknmk...',
      '...kllllmmmlllmmllkmk...',
      '..klllllmmmlmmmnlmmmlk..',
      '..kllmmmmnmmmmnnmmnnlk..',
      '..kmmmmnnnnmnnnnnnnnk...',
      '...kmmnnnnnnnmmkknnnkk..',
      '....kknnnmnknknk.kknnnk.',
      '......kknkknkknk...kkk..',
      '.....knnkknk.knk........',
      '....knnk..k..knk........',
      '.....kk.......k.........',
      '........................',
      '........................',
      '........................',
      '........................',
    ]
  ],
  garden_soldier: [
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '......................k.',
      '....................kklk',
      '...................kllk.',
      '...................kmk..',
      '.................kkmk..k',
      '....kkkkkk.kkkk.kllmkkkl',
      '...kllllmmklllmklkkmlllk',
      '..klllllmmmlmmmllmmmmkk.',
      '..kllmmmmnmmmmnlmmmnlkkk',
      '..kmmmmmnnnmnnnmmnnnnlll',
      '..kmmmnnnnkmmnnkmnnkkkkk',
      '...kknnnnnnnmknnknnk....',
      '...knnnkkknnmkknkknnk...',
      '....kkk..knnk..k..knk...',
      '.........knk.......knk..',
      '........knk.........k...',
      '.........k..............',
      '........................',
      '........................',
      '........................',
    ],
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '......................k.',
      '....................kklk',
      '...................kllkk',
      '...................kmkkl',
      '.................kkmk.kl',
      '....kkkkkk.kkkk.kllmkkll',
      '...kllllmmklllmklkkmllkk',
      '..klllllmmmlmmmllmmmmk..',
      '..kllmmmmnmmmmnlmmmnnk..',
      '..kmmmmmnnnmnnnnmnnnllkk',
      '..kmmmnnnnmmkmmknnnkkkll',
      '...kknnnnmnknknkkkknnkkl',
      '.....kknnkknnknnk..kk.kl',
      '.....knnkknnkknnk......k',
      '....knnk..kk.knnk.......',
      '.....kk.......knk.......',
      '...............k........',
      '........................',
      '........................',
      '........................',
    ]
  ],
  red_wood_ant: [
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '.....................kk.',
      '...................kkRlk',
      '..................kRRlk.',
      '.................kRRlk..',
      '......kkk........knRk...',
      '....kklllkk.kkkk.knRk...',
      '...klllllmmklllRklnRk...',
      '..klllllmmmllRRRllRRRk..',
      '..kllmmmmmRRRRnnRRRnnk..',
      '..kmmmmmnnnnRnnnRRnnnk..',
      '..kmmmnnnnnRkRnkRRkkk...',
      '...kknnnnnnnRkknknk.....',
      '....knnnkkknnkknnknk....',
      '...knkkk.knnk..knkknk...',
      '....k....knk....k..knk..',
      '........knk.........k...',
      '.........k..............',
      '........................',
      '........................',
      '........................',
    ],
    [
      '........................',
      '........................',
      '........................',
      '........................',
      '.....................kk.',
      '...................kkRlk',
      '..................kRRlk.',
      '....kkkkkk.......kRRlk..',
      '.k.klllllmk......knRk...',
      'klkllllmmmmkkkkk.knRk...',
      '.klllmmmmmnnlllRklnRk...',
      '.kklmmmmnnnnlRRRllRRRk..',
      'klllmmnnnnnRRRnnRRRnnk..',
      '.kklmnnnnnnnRnnnRRnnnk..',
      'klllmmnnnnnRkRRRnnnkk...',
      'klkkknnnnnRknnnRkkknnk..',
      '.k...kkknknknknnk..kknk.',
      '.....knnk.knkknnk....k..',
      '....knnk...k..knk.......',
      '.....kk.......knk.......',
      '...............k........',
      '........................',
      '........................',
      '........................',
    ]
  ],
  ant_bulldog: [
    [
      '............................',
      '............................',
      '............................',
      '............................',
      '............................',
      '............................',
      '.........................kk.',
      '.......................kkllk',
      '......................kllkk.',
      '......................kRk...',
      '.....................kRk...k',
      '.....kkkkkk....kkk.kkkRkkkkl',
      '...kkllllllkkkklllklTlRkllll',
      '..kllllllmmmmlTlRRllkkRllkll',
      '..klllllmmmmRllRRRlRRRnnk.kk',
      '..klmmmmmmnnnRRRnnnRRnnllkll',
      '..kmmmmnnnnnnkRnnnRRnnnkklll',
      '...kknnnnnnknRRkRnnRRkk..kkk',
      '.....kkkknnnknkRkknnknk.....',
      '......knnkkkknkRk.knnknk....',
      '.......kk...knnnk..kkknnk...',
      '...........knnnk......knnk..',
      '............knk........kk...',
      '...........knk..............',
      '............k...............',
      '............................',
      '............................',
      '............................',
    ],
    [
      '............................',
      '............................',
      '............................',
      '............................',
      '............................',
      '............................',
      '.........................kk.',
      '.......................kkllk',
      '......................kllkk.',
      '......................kRk.kk',
      '.....................kRkkkll',
      '.....kkkkkk....kkk.kkkRkllll',
      '...kkllllllkkkklllklTlRllkkk',
      '..kllllllmmmmlTlRRllkkRRk...',
      '..klllllmmmmRllRRRlRRRnnk...',
      '..klmmmmmmnnnRRRnnnRRnnlk...',
      '..kmmmmnnnnnnnRnnnRnnnnklkkk',
      '...kknnnnnnkkRkknRRkknnnllll',
      '.....kkkkkkRRkknnRRk.kknnnll',
      '..........knkknnknnk...kkkkk',
      '........kknk.knkknknk.......',
      '.......knnk...k..knnk.......',
      '......knnk.......knnk.......',
      '.......kk.........kk........',
      '............................',
      '............................',
      '............................',
      '............................',
    ]
  ],
  honeybee: [
    [
      '........................',
      '......k...k.............',
      '.....kpk.kpk............',
      '.....kppkkppk...........',
      '.....kpppkppSk..........',
      '......kppSkSSk..........',
      '......kpSSSSSk..........',
      '...k..kkSSSSSSk......kkk',
      '..kxkkxkkSSSSSkkk...kxxx',
      '..kxkkxEExEEEEEEEkkkxxkk',
      '..kxEExEExyEEEEyyymmxxk.',
      '.kkxEExEyxyEEEyyyymxxxk.',
      'kxEEEExyyxyEEyyyyExxxxk.',
      'kxEExyxyyxyyyyyyEExxxxk.',
      '.kExyyxyyxxyyyEEEEkxxk..',
      '..kxyyxxxxxEyEEEEk.kxk..',
      '..kxkxxxxxxxEExkxk..kxk.',
      '..kxkkxkkxkkkkxkkxk..k..',
      '..kxkkxkkxk..kxkkxk.....',
      '...k..k..k...kxk.k......',
      '..............k.........',
      '........................',
      '........................',
      '........................',
    ],
    [
      '.........k..............',
      '........kpk..k..........',
      '........kpk.kpk.........',
      '........kppkkpk.........',
      '........kppkkpk.........',
      '........kpSSkSk.........',
      '........kpSSkSk.........',
      '...k..k..kSSkSk......kkk',
      '..kxkkxkkxSSESkkk...kxxx',
      '..kxkkxEExEEEEEEEkkkxxkk',
      '..kxEExEExyEEEEyyymmxxk.',
      '.kkxEExEyxyEEEyyyymxxxk.',
      'kxEEEExyyxyEEyyyyExxxxk.',
      'kxEExyxyyxyyyyyyEExxxxk.',
      '.kExyyxyyxxyyyEEEEkxxk..',
      '..kxyyxxxxxEyEEEEk.kxk..',
      '..kxkxxxxxxxEExkxk..kxk.',
      '..kxkkxkkxkkkkxkkxk..k..',
      '..kxkkxkkxk..kxkkxk.....',
      '...k..k..k...kxk.k......',
      '..............k.........',
      '........................',
      '........................',
      '........................',
    ]
  ],
};

const CACHE = new Map();

function teamOf(faction) {
  if (faction === 'termite') return { dark: P.TERM_DARK, main: P.TERM, light: P.TERM_LIGHT };
  return { dark: P.ANT_DARK, main: P.ANT, light: P.ANT_LIGHT };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  return { c, g };
}

// Итоговая матрица кадра: исходник + контур 1 px по четырём соседям.
function framed(rows) {
  const h = rows.length;
  const w = rows[0].length;
  const src = rows.map(r => r.split(''));
  const filled = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[y][x] !== '.';
  const out = src.map(r => r.slice());
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (filled(x, y)) continue;
      if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) {
        out[y][x] = 'k';
      }
    }
  }
  return out;
}

// raw = true отдаёт матрицу без обводки (для служебных нужд и проверок).
export function getMatrix(type, frame) {
  const set = SPRITES[type];
  if (!set) throw new Error('Нет пиксельного арта для вида ' + type);
  return framed(set[frame & 1]);
}

function build(type, frame, vertical) {
  const rows = getMatrix(type, frame);
  const h = rows.length;
  const w = rows[0].length;
  const { c, g } = makeCanvas(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (ch === '.') continue;
      const idx = KEYS[ch];
      if (idx === undefined || idx === null) continue;
      g.fillStyle = css(idx);
      if (vertical) {
        // Ракурс «к камере / от камеры»: силуэт сжат по X, как при взгляде сверху.
        const nx = Math.round(2 + x * 0.7);
        g.fillRect(nx, y, 1, 1);
      } else {
        g.fillRect(x, y, 1, 1);
      }
    }
  }
  return c;
}


export function getSprite(type, frame, flip = false, vertical = false) {
  const key = `${type}:${frame & 1}:${flip ? 'l' : 'r'}:${vertical ? 'v' : 'h'}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const base = build(type, frame, vertical);
  let result = base;
  if (flip) {
    const { c, g } = makeCanvas(base.width, base.height);
    g.translate(base.width, 0);
    g.scale(-1, 1);
    g.drawImage(base, 0, 0);
    result = c;
  }
  CACHE.set(key, result);
  return result;
}

export function spriteSize(type) {
  const set = SPRITES[type];
  if (!set) return 24;
  return { w: set[0][0].length, h: set[0].length };
}

export function factionTone(faction) {
  return teamOf(faction);
}
