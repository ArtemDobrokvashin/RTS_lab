import { World } from '../sim/World';
import { UNIT_DEFS, BUILDING_DEFS, DIFFICULTY } from '../config';
import type { BuildingKind, Team } from '../types';
import { isActive } from '../types';
import { dist, dist2 } from '../util';

type AIState = 'train' | 'attack' | 'defend';

const RADIO = [
  'Радио противника: «…канал зашифрован, но мы всё равно нас слышно…»',
  'Радио противника: «Светоч наш. Песок наш. Всё остальное — предмет торга».',
  'Радио противника: «Не стоните. Это записывается в протокол».',
  'Радио противника: «Подкрепление в пути. Координаты — по запросу, форма 3-Б».',
  'Радио противника: «Командир на связи. Вернее, его заместитель. Вернее, его секретарь».',
];

/** Базовый ИИ: State Machine (Train -> Attack -> Defend) + экономика. */
export class AIController {
  private state: AIState = 'train';
  private waveTimer = 30;
  private decideTimer = 0;
  private radioTimer = 18;
  private radioIdx = 0;
  private cellTimer = 90; // первая Теневая ячейка — к середине ранней игры
  private trenchTimer = 35;
  private uplinkTimer = 100; // ГЕЛИОС строит ретранслятор и бьёт с орбиты
  private portTimer = 5; // спецтехника фабрики — приоритетный цикл
  private towerTimer = 20; // занятие сторожевых башен

  constructor(private world: World, private team: Team) {}

  /** Поставить здание кольцом вокруг штаба (первая свободная клетка по спирали). */
  private tryPlaceNearBase(kind: BuildingKind): boolean {
    const hq = this.world.buildings.find((b) => b.team === this.team && b.kind === 'hq' && b.alive);
    const cx0 = hq ? this.world.grid.worldToCell(hq.x, hq.z).cx : 64;
    const cz0 = hq ? this.world.grid.worldToCell(hq.x, hq.z).cz : 64;
    for (let r = 5; r < 20; r++) {
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          if (this.world.placeBuilding(kind, this.team, cx0 + i, cz0 + j, false)) return true;
        }
      }
    }
    return false;
  }

  update(dt: number): void {
    this.towerTimer -= dt;
    this.cellTimer -= dt;
    this.trenchTimer -= dt;
    this.uplinkTimer -= dt;
    const enemyTeam = this.team === 0 ? 1 : 0;
    const my = this.world.units.filter((u) => u.team === this.team && u.alive);
    const myBuildings = this.world.buildings.filter((b) => b.team === this.team && b.alive);
    const enemyBuildings = this.world.buildings.filter((b) => b.team === enemyTeam && b.alive);
    const hq = myBuildings.find((b) => b.kind === 'hq' && b.alive);
    const baseX = hq ? hq.x : 0;
    const baseZ = hq ? hq.z : 0;

    const harvesters = my.filter((u) => u.kind === 'harvester');
    const army = my.filter((u) => u.kind !== 'harvester' && u.state !== 'garrisoned'); // жильцы башен в волны не считаются
    const enemies = this.world.units.filter((u) => u.team === enemyTeam && u.alive);

    // Экономика: держим 2–3 сборщика
    const factories = myBuildings.filter((b) => b.kind === 'factory' && isActive(b));
    if (harvesters.length < 3 && factories.length > 0) {
      const f = factories[0];
      // Не больше одного сборщика в очереди: очередь до упора забивала фабрику
      if (this.world.credits[this.team] >= UNIT_DEFS.harvester.cost && !f.queue.includes('harvester')) {
        this.world.queueUnit(f, 'harvester');
      }
    }

    // Спецтехника фабрики — в приоритете перед рядовым производством:
    // «Цикады», «Эгиды», «Ястребы» и ПВО не должны голодать в общей очереди
    this.portTimer -= dt;
    if (this.portTimer <= 0) {
      this.portTimer = 3 * DIFFICULTY[this.world.difficulty].reaction;
      const facF = myBuildings.find((b) => b.kind === 'factory' && isActive(b));
      if (facF && facF.queue.length < 4 && this.world.credits[this.team] > 1400) { // спецтехника не ждёт, пока рядовые освободят очередь
        const enemyAir = enemies.some((e) => this.world.isAirKind(e.kind));
        if (this.world.factions[this.team] === 'helios' && this.world.credits[this.team] > 1900 && Math.random() < 0.3) {
          this.world.queueUnit(facF, 'gunship');
        } else if (enemyAir && Math.random() < 0.6) {
          this.world.queueUnit(facF, 'aa');
        } else if (this.world.factions[this.team] === 'coalition' && Math.random() < 0.35) {
          this.world.queueUnit(facF, 'bug');
        } else if (this.world.factions[this.team] === 'helios' && Math.random() < 0.3) {
          this.world.queueUnit(facF, 'aegis');
        }
      }
    }

    // Производство войск (экономика прежде всего: без сборщиков армия не кормит войну)
    const economyFirst = harvesters.length < 2 && this.world.credits[this.team] < 900;
    for (const b of myBuildings) {
      if (economyFirst) continue;
      if (!isActive(b)) continue;
      const def = BUILDING_DEFS[b.kind];
      if (!def.trains) continue;
      if (b.queue.length >= 2) continue;
      if (this.world.credits[this.team] < 200) continue;
      const kind = def.trains[0];
      const udef = UNIT_DEFS[kind];
      if (kind === 'rifleman' && this.world.credits[this.team] >= udef.cost) {
        this.world.queueUnit(b, kind);
      } else if (kind === 'apc' && army.length >= 4 && this.world.credits[this.team] >= udef.cost) {
        this.world.queueUnit(b, kind);
      }
    }

    // Диверсанты атакуют здания игрока: взломщик — по экономике, подрывник — по базе
    for (const c of my) {
      if ((c.kind !== 'hacker' && c.kind !== 'saboteur') || c.state !== 'idle') continue;
      const pref = c.kind === 'hacker' ? ['refinery', 'power', 'factory', 'barracks'] : ['power', 'refinery', 'factory', 'hq'];
      let target: (typeof enemyBuildings)[number] | undefined;
      for (const k of pref) {
        target = enemyBuildings.find((b) => b.kind === k);
        if (target) break;
      }
      if (target) this.world.issueAttack([c], -1, target.id);
    }

    // Лёгкие дроны — разведка и добивание, эконом-класс волн
    if (this.world.credits[this.team] > 900) {
      const br = myBuildings.find((b) => b.kind === 'barracks' && isActive(b));
      if (br && br.queue.length < 2) this.world.queueUnit(br, 'drone');
    }

    // Радио-помехи (чёрный юмор)
    this.radioTimer -= dt;
    if (this.radioTimer <= 0) {
      this.radioTimer = 30 + Math.random() * 25;
      this.world.emit(RADIO[this.radioIdx % RADIO.length], 'radio');
      this.radioIdx++;
    }

    this.waveTimer -= dt;
    this.decideTimer -= dt;
    if (this.decideTimer <= 0) {
      this.decideTimer = 3 * DIFFICULTY[this.world.difficulty].reaction;
      const invaders = enemies.filter((e) => dist(e.x, e.z, baseX, baseZ) < 48);

      // Строительство: Теневая ячейка и окопы — по таймерам и при запасе Светоча
      if (this.cellTimer <= 0) {
        this.cellTimer = 75;
        const defC = BUILDING_DEFS.cell;
        if (this.world.credits[this.team] > defC.cost + 600 && !myBuildings.some((b) => b.kind === 'cell')) {
          if (this.tryPlaceNearBase('cell')) this.world.credits[this.team] -= defC.cost;
        }
      }
      // Ретранслятор ГЕЛИОСа: орбитальный удар — главный козырь фракции
      if (this.uplinkTimer <= 0) {
        this.uplinkTimer = 90;
        const defU = BUILDING_DEFS.uplink;
        if (
          this.world.factions[this.team] === 'helios' &&
          this.world.credits[this.team] > defU.cost + 800 &&
          !myBuildings.some((b) => b.kind === 'uplink')
        ) {
          if (this.tryPlaceNearBase('uplink')) this.world.credits[this.team] -= defU.cost;
        }
      }
      if (this.trenchTimer <= 0) {
        this.trenchTimer = 40;
        const defT = BUILDING_DEFS.trench;
        if (this.world.credits[this.team] > defT.cost + 500) {
          if (this.tryPlaceNearBase('trench')) this.world.credits[this.team] -= defT.cost;
        }
      }

      // Обучение диверсантов в ячейке
      const cells = myBuildings.filter((b) => b.kind === 'cell' && isActive(b));
      if (cells.length > 0 && this.world.credits[this.team] > 1300 && cells[0].queue.length < 2) {
        const roll = Math.random();
        const commando = roll < 0.45 ? 'hacker' : roll < 0.8 ? 'saboteur' : 'marker';
        this.world.queueUnit(cells[0], commando);
      }

      // Дети бури: тени и буря при обороне базы
      if (this.world.factions[this.team] === 'storm') {
        if (this.world.stormReady(this.team) && enemies.some((e) => dist(e.x, e.z, baseX, baseZ) < 55)) {
          this.world.castSandstorm(this.team);
        }
        const brs = myBuildings.find((b) => b.kind === 'barracks' && isActive(b));
        if (brs && brs.queue.length < 1 && Math.random() < 0.4) this.world.queueUnit(brs, 'stalker');
      }


      // Гарнизоны: свободная пехота занимает ближайшую чужую/пустую башню
      if (this.towerTimer <= 0) {
        this.towerTimer = 25;
        const foot = my.filter((u) => this.world.canGarrison(u.kind) && u.state === 'idle');
        const tws = this.world.towers
          .filter((t) => t.owner !== this.team && t.occupants.length === 0)
          .sort((a, b) => dist2(a.x, a.z, baseX, baseZ) - dist2(b.x, b.z, baseX, baseZ));
        const alreadyHolds = this.world.towers.some((t) => t.owner === this.team && t.occupants.length > 0);
        if (tws.length > 0 && foot.length >= 2 && !alreadyHolds) this.world.issueGarrison(foot.slice(0, 2), tws[0].id);
      }

      // Минёры Коалиции: кольцо мин вокруг штаба
      const layers = my.filter((u) => u.kind === 'minelayer');
      layers.forEach((ml, i) => {
        if (ml.mineCd > 0 || ml.state === 'move' || ml.state === 'attackmove') return;
        if (dist(ml.x, ml.z, baseX, baseZ) < 44) {
          this.world.stop([ml]); // ставит мину
        } else {
          const a = (i / Math.max(1, layers.length)) * Math.PI * 2;
          this.world.issueMove([ml], baseX + Math.cos(a) * 27, baseZ + Math.sin(a) * 27, false);
        }
      });

      // Орбита врага: ретранслятор на связи — удар по штабу игрока
      if (this.world.superReady(this.team) && Math.random() < 0.5) {
        const phq = this.world.buildings.find((b) => b.team === enemyTeam && b.kind === 'hq' && b.alive);
        if (phq) this.world.solarStrike(this.team, phq.x, phq.z);
      }

      if (invaders.length >= 2) {
        this.state = 'defend';
      } else if (
        factories[0] &&
        factories[0].queue.length < 1 &&
        this.world.credits[this.team] > 1400 &&
        my.every((u) => u.kind !== 'minelayer')
      ) {
        this.world.queueUnit(factories[0], 'minelayer');
        this.state = 'train';
      } else if (army.length >= 6 && this.world.credits[this.team] > 1700 && Math.random() < 0.4) {
        const f = factories[0];
        if (f && f.queue.length < 1) this.world.queueUnit(f, 'arty');
        this.state = 'train';
      } else if (army.length >= DIFFICULTY[this.world.difficulty].waveSize - (this.world.time > 480 ? 3 : 0) && this.waveTimer <= 0) { // поздняя эскалация: пат к 8-й минуте недопустим
        this.state = 'attack';
        this.waveTimer = 45 * DIFFICULTY[this.world.difficulty].reaction;
      } else {
        this.state = 'train';
      }
    }

    if (this.state === 'attack') {
      const target = this.world.buildings.find((b) => b.team === enemyTeam && b.kind === 'hq' && b.alive)
        ?? this.world.buildings.find((b) => b.team === enemyTeam && b.alive);
      if (target && army.length >= 4) {
        // Концентрированный штурм: волна идёт бить здание, а не перемалываться в чистом поле
        this.world.issueAttack(army, -1, target.id);
        this.world.emit('Противник перешёл в наступление', 'warn');
      }
      this.state = 'train';
    } else if (this.state === 'defend') {
      const invaders = enemies.filter((e) => dist(e.x, e.z, baseX, baseZ) < 48);
      if (invaders.length > 0) {
        let bx = baseX;
        let bz = baseZ;
        let best = Infinity;
        for (const e of invaders) {
          const d = dist(e.x, e.z, baseX, baseZ);
          if (d < best) {
            best = d;
            bx = e.x;
            bz = e.z;
          }
        }
        this.world.issueMove(army, bx, bz, true);
      }
      this.state = 'train';
    }
  }
}
