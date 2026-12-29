import { BUILDING_DEFS, BUILD_ORDER, UNIT_DEFS, FACTION_BUILDINGS, DIFFICULTY, RANK_NAMES } from '../config';
import type { Difficulty } from '../config';
import type { FactionDef } from '../config';
import type { World } from '../sim/World';
import type { Game } from '../core/Game';
import type { Building, FactionId, UnitKind } from '../types';
import { isActive } from '../types';
import type { Minimap } from '../core/Minimap';
import type { MissionDef } from '../story/missions';

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function fmtCd(sec: number): string {
  const t = Math.max(0, Math.ceil(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

interface BriefingOpts {
  missions: MissionDef[];
  missionId: string;
  factions: FactionDef[];
  factionId: FactionId;
  onSelectMission: (id: string) => void;
  onSelectFaction: (id: FactionId) => void;
  difficulty: Difficulty;
  onSelectDifficulty: (d: Difficulty) => void;
  onStart: () => void;
}

export class HUD {
  private game: Game;
  private minimap: Minimap;

  private creditsEl = el('credits');
  private powerEl = el('power');
  private unitCountEl = el('unitcount');
  private unitCapEl = el('unitcap');
  private clockEl = el('clock');
  private objectiveEl = el('objective');
  private msglogEl = el('msglog');
  private selTitleEl = el('sel-title');
  private selBodyEl = el('sel-body');
  private cmdRowEl = el('cmdrow');
  private buildBarEl = el('buildbar');
  private overlayEl = el('overlay');
  private muteBtn = el('mutebtn');
  private saveBtn = el('savebtn');
  private loadBtn = el('loadbtn');
  private superEl = el('super');
  private briefEl = el('briefing');
  private briefOpts: BriefingOpts | null = null;

  private buildButtons: { kind: string; btn: HTMLButtonElement; cost: number }[] = [];
  private lastSig = '';
  private minimapTimer = 0;

  constructor(game: Game) {
    this.game = game;
    this.minimap = game.minimap;
    this.buildBuildBar();
    this.unitCapEl.textContent = '∞';
    this.muteBtn.addEventListener('click', () => this.game.toggleMute());
    this.saveBtn.addEventListener('click', () => this.game.saveGame());
    this.loadBtn.addEventListener('click', () => this.game.loadGame());
  }

  private buildBuildBar(): void {
    this.buildBarEl.innerHTML = '';
    this.buildButtons = [];
    BUILD_ORDER.forEach((kind) => {
      const def = BUILDING_DEFS[kind];
      const btn = document.createElement('button');
      btn.className = 'cmd';
      btn.innerHTML = `${def.name}<span class="cost">${def.cost}</span>`;
      btn.title = def.desc;
      btn.addEventListener('click', () => {
        this.game.audio.ensure();
        this.game.setBuildMode(kind);
      });
      this.buildBarEl.appendChild(btn);
      this.buildButtons.push({ kind, btn, cost: def.cost });
    });
  }

  log(msg: string, kind: 'info' | 'warn' | 'radio' = 'info'): void {
    const div = document.createElement('div');
    div.className = 'msg' + (kind === 'warn' ? ' warn' : kind === 'radio' ? ' radio' : '');
    div.textContent = msg;
    this.msglogEl.appendChild(div);
    while (this.msglogEl.children.length > 6) this.msglogEl.removeChild(this.msglogEl.firstChild!);
    window.setTimeout(() => {
      if (div.parentElement) div.parentElement.removeChild(div);
    }, 9000);
    if (kind === 'radio') this.game.audio.radio();
  }

  setObjective(text: string): void {
    this.objectiveEl.textContent = text;
  }

  hideEnd(): void {
    this.overlayEl.className = '';
  }

  hideBriefing(): void {
    this.briefEl.className = '';
  }

  showOverlay(win: boolean, text: string): void {
    this.overlayEl.className = 'show ' + (win ? 'win' : 'lose');
    const h1 = this.overlayEl.querySelector('h1')!;
    h1.textContent = win ? 'Победа' : 'Поражение';
    const p = this.overlayEl.querySelector('p')!;
    p.textContent = text;
    const btn = this.overlayEl.querySelector('button')!;
    btn.textContent = win ? 'К брифингу миссий' : 'Попробовать ещё раз';
    btn.onclick = () => window.location.reload();
  }

  showBriefing(opts: BriefingOpts): void {
    this.briefOpts = opts;
    this.briefEl.className = 'show';
    this.renderBriefing();
    el<HTMLButtonElement>('brief-load').onclick = () => {
      this.briefEl.className = '';
      this.game.loadGame();
    };
    el<HTMLButtonElement>('brief-start').onclick = () => {
      this.briefEl.className = '';
      opts.onStart();
    };
  }

  refreshBriefing(patch: Partial<BriefingOpts>): void {
    if (!this.briefOpts) return;
    this.briefOpts = { ...this.briefOpts, ...patch };
    this.renderBriefing();
  }

  private renderBriefing(): void {
    const o = this.briefOpts;
    if (!o) return;
    const m = o.missions.find((x) => x.id === o.missionId) ?? o.missions[0];
    this.briefEl.querySelector('h1')!.textContent = m.title;
    this.briefEl.querySelector('p')!.textContent = m.briefing;

    const mBox = el('brief-missions');
    mBox.innerHTML = '';
    for (const mis of o.missions) {
      const b = document.createElement('button');
      b.textContent = mis.locked ? `${mis.title} — скоро` : mis.title;
      b.disabled = !!mis.locked;
      b.classList.toggle('active', mis.id === o.missionId);
      b.addEventListener('click', () => {
        o.onSelectMission(mis.id);
        o.missionId = mis.id;
        this.renderBriefing();
      });
      mBox.appendChild(b);
    }

    const dBox = el('brief-difficulty');
    dBox.innerHTML = '';
    (Object.keys(DIFFICULTY) as unknown as Difficulty[]).forEach((d) => {
      const def = DIFFICULTY[d];
      const b = document.createElement('button');
      b.textContent = def.name;
      b.title = def.desc;
      b.classList.toggle('active', d === o.difficulty);
      b.addEventListener('click', () => {
        o.onSelectDifficulty(d);
        o.difficulty = d;
        this.renderBriefing();
      });
      dBox.appendChild(b);
    });

    const fBox = el('brief-factions');
    fBox.innerHTML = '';
    for (const f of o.factions) {
      const b = document.createElement('button');
      b.textContent = f.name;
      b.title = f.desc;
      b.classList.toggle('active', f.id === o.factionId);
      b.addEventListener('click', () => {
        o.onSelectFaction(f.id);
        o.factionId = f.id;
        this.renderBriefing();
      });
      fBox.appendChild(b);
    }

    el<HTMLButtonElement>('brief-load').style.display = this.game.hasSave() ? '' : 'none';
  }

  private signature(world: World): string {
    const b = this.game.selectedBuilding();
    const us = this.game.selectedUnits();
    const counts: string[] = [];
    const map = new Map<string, number>();
    for (const u of us) map.set(u.kind, (map.get(u.kind) ?? 0) + 1);
    for (const [k, v] of map) counts.push(`${k}:${v}`);
    const q = b ? `${b.id}:${b.kind}:${b.queue.length}:${Math.ceil(b.buildTimer)}:${Math.ceil(Math.max(0, b.onlineUntil - world.time))}` : 'none';
    const sc = world.superCd[0] > 9000 ? 99 : world.superCd[0] <= 0 ? 0 : Math.ceil(world.superCd[0] / 5);
    const sc2 = world.stormCd[0] > 9000 ? 99 : world.stormCd[0] <= 0 ? 0 : Math.ceil(world.stormCd[0] / 5);
    return `${q}|${counts.join(',')}|${this.game.buildMode}|s${sc}|t${sc2}`;
  }

  update(world: World, dt: number): void {
    this.creditsEl.textContent = String(Math.floor(world.credits[0]));
    const net = world.powerProduced[0] - world.powerConsumed[0];
    this.powerEl.textContent = `${world.powerProduced[0]}/${world.powerConsumed[0]}`;
    this.powerEl.style.color = net < 0 ? '#e0563a' : '#35d0c0';
    let count = 0;
    for (const u of world.units) if (u.alive && u.team === 0) count++;
    this.unitCountEl.textContent = String(count);

    const t = Math.floor(world.time);
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    this.clockEl.textContent = `${mm}:${ss}`;

    this.muteBtn.textContent = this.game.audio.isMuted ? '✕' : '♪';

    const fac0 = world.factions[0];
    if (fac0 === 'storm') {
      const scd = world.stormCd[0];
      if (scd > 9000) {
        this.superEl.textContent = '🌪 —';
        this.superEl.style.color = '';
      } else if (scd <= 0) {
        this.superEl.textContent = '🌪 ГОТОВА';
        this.superEl.style.color = '#ffd979';
      } else {
        this.superEl.textContent = `🌪 ${fmtCd(scd)}`;
        this.superEl.style.color = '';
      }
    } else if (fac0 === 'coalition') {
      this.superEl.textContent = '⛭ мины';
      this.superEl.style.color = '';
    } else {
      const scd = world.superCd[0];
      if (scd > 9000) {
        this.superEl.textContent = '☀ —';
        this.superEl.style.color = '';
      } else if (scd <= 0) {
        this.superEl.textContent = '☀ ГОТОВ';
        this.superEl.style.color = '#ffd979';
      } else {
        this.superEl.textContent = `☀ ${fmtCd(scd)}`;
        this.superEl.style.color = '';
      }
    }

    for (const b of this.buildButtons) {
      const active = this.game.buildMode === b.kind;
      b.btn.classList.toggle('active', active);
      const facB = FACTION_BUILDINGS[b.kind as keyof typeof FACTION_BUILDINGS];
      const gated = !!facB && world.factions[0] !== facB;
      b.btn.disabled = gated || (world.credits[0] < b.cost && !active);
      b.btn.style.opacity = gated ? '0.35' : '';
    }

    const sig = this.signature(world);
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.renderSelection(world);
    }

    this.minimapTimer -= dt;
    if (this.minimapTimer <= 0) {
      this.minimapTimer = 0.15;
      this.minimap.draw(world, this.game.camera.target.x, this.game.camera.target.z);
    }
  }

  private renderSelection(world: World): void {
    this.cmdRowEl.innerHTML = '';
    const b = this.game.selectedBuilding();
    const units = this.game.selectedUnits();

    if (b) {
      const def = BUILDING_DEFS[b.kind];
      this.selTitleEl.textContent = def.name;
      const hpFrac = Math.max(0, b.hp / b.maxHp);
      let status: string;
      if (b.underConstruction) {
        const pct = Math.round((1 - b.buildTimer / def.buildTime) * 100);
        status = `Строительство: ${pct}%`;
      } else {
        status = `Прочность: ${Math.ceil(b.hp)} / ${b.maxHp}`;
      }
      if (world.time < b.onlineUntil) {
        status += ` · <span style="color:#ff5a3c">ОТКЛЮЧЕНО ${Math.ceil(b.onlineUntil - world.time)} c (взлом)</span>`;
      }
      let queue = '';
      if (b.queue.length > 0) {
        queue = ` · Очередь: ${b.queue.map((k) => UNIT_DEFS[k].name).join(', ')}`;
      }
      this.selBodyEl.innerHTML = `<span class="hp">${status}</span>${queue}<br><span style="color:#7f918b">${def.desc}</span>`;

      if (def.trains) {
        for (const kind of def.trains) {
          const ud = UNIT_DEFS[kind];
          const btn = document.createElement('button');
          btn.className = 'cmd';
          btn.innerHTML = `${ud.name}<span class="cost">${ud.cost}</span>`;
          btn.title = ud.desc;
          btn.disabled = world.credits[0] < ud.cost || b.underConstruction;
          btn.addEventListener('click', () => {
            this.game.audio.ensure();
            this.game.queueUnit(b, kind);
          });
          this.cmdRowEl.appendChild(btn);
        }
      }

      if (b.kind === 'uplink') {
        const ready = world.superReady(0);
        const btn = document.createElement('button');
        btn.className = 'cmd';
        btn.textContent = ready ? '☀ Солнечный удар' : `☀ Зарядка ${fmtCd(world.superCd[0])}`;
        btn.disabled = !ready || b.underConstruction;
        btn.title = 'Орбитальный удар по площади. После выбора — клик по земле (Esc — отмена).';
        btn.addEventListener('click', () => {
          this.game.audio.ensure();
          this.game.armSuper();
        });
        this.cmdRowEl.appendChild(btn);
      }

      if (b.kind === 'totem') {
        const ready = world.stormReady(0);
        const btn = document.createElement('button');
        btn.className = 'cmd';
        btn.textContent = ready ? '🌪 Песчаная буря' : `🌪 Зарядка ${fmtCd(world.stormCd[0])}`;
        btn.disabled = !ready || b.underConstruction || world.stormTimer > 0;
        btn.title = 'Песчаная буря на 22 секунды: враг замедляется и стреляет хуже.';
        btn.addEventListener('click', () => {
          this.game.audio.ensure();
          this.game.castSandstorm();
        });
        this.cmdRowEl.appendChild(btn);
      }
      return;
    }

    if (units.length > 0) {
      const map = new Map<UnitKind, number>();
      let hp = 0;
      let maxHp = 0;
      let bestRank = 0;
      let kills = 0;
      for (const u of units) {
        map.set(u.kind, (map.get(u.kind) ?? 0) + 1);
        hp += u.hp;
        maxHp += u.maxHp;
        if (u.rank > bestRank) bestRank = u.rank;
        kills += u.kills;
      }
      const rankLine =
        bestRank > 0
          ? `<br><span style="color:#ffd979">${'★'.repeat(bestRank)} ${RANK_NAMES[bestRank]} · убийств в отряде: ${kills}</span>`
          : '';
      const parts: string[] = [];
      for (const [k, v] of map) parts.push(`${UNIT_DEFS[k].name} × ${v}`);
      this.selTitleEl.textContent = `Отряд: ${units.length}`;
      this.selBodyEl.innerHTML =
        `${parts.join(' · ')}${rankLine}<br><span class="hp">Прочность: ${Math.round((hp / Math.max(1, maxHp)) * 100)}%</span>`;

      const stop = document.createElement('button');
      stop.className = 'cmd';
      stop.textContent = 'Стоп (S)';
      stop.addEventListener('click', () => this.game.stopSelected());
      this.cmdRowEl.appendChild(stop);

      const atk = document.createElement('button');
      atk.className = 'cmd';
      atk.textContent = 'Атака (A)';
      atk.addEventListener('click', () => {
        this.game.attackMode = true;
      });
      this.cmdRowEl.appendChild(atk);
      return;
    }

    this.selTitleEl.textContent = 'Ничего не выбрано';
    this.selBodyEl.textContent = 'ЛКМ — выделение, ПКМ — приказ. Потяни рамкой — группа.';
  }
}

export { isActive };
