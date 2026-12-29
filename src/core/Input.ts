import type { Game } from './Game';

export class Input {
  keys = new Set<string>();
  mouseX = 0;
  mouseY = 0;

  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dom: HTMLElement;
  private game: Game;

  constructor(dom: HTMLElement, game: Game) {
    this.dom = dom;
    this.game = game;

    dom.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    dom.addEventListener('dblclick', this.onDblClick);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.keys.clear());

    const mm = document.getElementById('minimap') as HTMLCanvasElement | null;
    if (mm) {
      mm.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        const jump = (ev: MouseEvent) => {
          const r = mm.getBoundingClientRect();
          const w = this.game.minimap.toWorld(ev.clientX - r.left, ev.clientY - r.top);
          this.game.camera.jumpTo(w.x, w.z);
        };
        jump(e);
        const move = (ev: MouseEvent) => jump(ev);
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      });
    }
  }

  private onMouseDown = (e: MouseEvent): void => {
    this.game.audio.ensure();
    if (e.target !== this.dom) return;
    if (e.button === 0) {
      const g = this.game.groundFromClient(e.clientX, e.clientY);
      if (this.game.buildMode) {
        if (g) this.game.tryPlace(g.x, g.z);
        return;
      }
      if (this.game.superMode) {
        if (g) this.game.castSuper(g.x, g.z);
        return;
      }
      if (this.game.attackMode) {
        if (g) this.game.commandAttackMove(g.x, g.z);
        this.game.attackMode = false;
        return;
      }
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
    } else if (e.button === 2) {
      const g = this.game.groundFromClient(e.clientX, e.clientY);
      if (g) this.game.commandAt(g.x, g.z);
    } else if (e.button === 1) {
      e.preventDefault();
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    this.mouseX = e.clientX;
    this.mouseY = e.clientY;
    if (this.dragging) {
      this.game.updateSelBox(
        Math.min(this.dragStartX, e.clientX),
        Math.min(this.dragStartY, e.clientY),
        Math.abs(e.clientX - this.dragStartX),
        Math.abs(e.clientY - this.dragStartY),
      );
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button !== 0 || !this.dragging) return;
    this.dragging = false;
    this.game.hideSelBox();
    const dx = Math.abs(e.clientX - this.dragStartX);
    const dy = Math.abs(e.clientY - this.dragStartY);
    const additive = e.shiftKey;
    const g = this.game.groundFromClient(e.clientX, e.clientY);
    if (!g) return;
    if (dx < 6 && dy < 6) {
      this.game.selectAt(g.x, g.z, additive);
    } else {
      const g2 = this.game.groundFromClient(this.dragStartX, this.dragStartY);
      if (g2) this.game.selectBox(g2.x, g2.z, g.x, g.z, additive);
    }
  };

  private onDblClick = (e: MouseEvent): void => {
    const g = this.game.groundFromClient(e.clientX, e.clientY);
    if (!g) return;
    const u = this.game.world.pickUnit(g.x, g.z, 0);
    if (u) this.game.selectAllOfType(u.kind);
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.game.camera.zoom(e.deltaY);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    this.game.audio.ensure();
    this.keys.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    switch (e.code) {
      case 'Escape':
        if (this.game.buildMode) this.game.setBuildMode(null);
        else this.game.clearSelection();
        this.game.attackMode = false;
        this.game.superMode = false;
        break;
      case 'KeyA':
        if (!e.repeat) {
          this.game.attackMode = true;
          this.game.superMode = false;
        }
        break;
      case 'KeyS':
        this.game.stopSelected();
        break;
      case 'KeyH':
        this.game.holdSelected();
        break;
      case 'KeyM':
        this.game.toggleMute();
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
      case 'Digit4':
      case 'Digit5':
        this.game.hotkeyBuild(Number(e.code.slice(-1)) - 1);
        break;
      case 'Digit6':
        this.game.hotkeyBuild(5);
        break;
      case 'Digit7':
        this.game.hotkeyBuild(6);
        break;
      case 'Digit8':
        this.game.hotkeyBuild(7);
        break;
      case 'Digit9':
        this.game.hotkeyBuild(8);
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };
}
