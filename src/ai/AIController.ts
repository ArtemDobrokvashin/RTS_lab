import { World } from '../sim/World';
import { UNIT_DEFS, BUILDING_DEFS } from '../config';
import type { Team } from '../types';
import { isActive } from '../types';
import { dist } from '../util';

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
  private waveTimer = 35;
  private decideTimer = 0;
  private radioTimer = 18;
  private radioIdx = 0;

  constructor(private world: World, private team: Team) {}

  update(dt: number): void {
    const enemyTeam = this.team === 0 ? 1 : 0;
    const my = this.world.units.filter((u) => u.team === this.team && u.alive);
    const myBuildings = this.world.buildings.filter((b) => b.team === this.team && b.alive);
    const hq = myBuildings.find((b) => b.kind === 'hq' && b.alive);
    const baseX = hq ? hq.x : 0;
    const baseZ = hq ? hq.z : 0;

    const harvesters = my.filter((u) => u.kind === 'harvester');
    const army = my.filter((u) => u.kind !== 'harvester');
    const enemies = this.world.units.filter((u) => u.team === enemyTeam && u.alive);

    // Экономика: держим 2–3 сборщика
    const factories = myBuildings.filter((b) => b.kind === 'factory' && isActive(b));
    if (harvesters.length < 3 && factories.length > 0) {
      const f = factories[0];
      if (this.world.credits[this.team] >= UNIT_DEFS.harvester.cost) {
        this.world.queueUnit(f, 'harvester');
      }
    }

    // Производство войск
    for (const b of myBuildings) {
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
      this.decideTimer = 3;
      const invaders = enemies.filter((e) => dist(e.x, e.z, baseX, baseZ) < 48);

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
      } else if (army.length >= 8 && this.waveTimer <= 0) {
        this.state = 'attack';
        this.waveTimer = 55;
      } else {
        this.state = 'train';
      }
    }

    if (this.state === 'attack') {
      const target = this.world.buildings.find((b) => b.team === enemyTeam && b.kind === 'hq' && b.alive)
        ?? this.world.buildings.find((b) => b.team === enemyTeam && b.alive);
      if (target && army.length >= 4) {
        this.world.issueMove(army, target.x, target.z, true);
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
