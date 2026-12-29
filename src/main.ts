import { Game } from './core/Game';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const loading = document.getElementById('loading') as HTMLElement;

function showError(msg: string): void {
  loading.style.display = 'flex';
  loading.innerHTML =
    '<div>Дыхание Песков</div>' +
    '<div style="color:#ff9a7a;font-size:13px;max-width:580px;line-height:1.6;padding:0 16px;white-space:pre-wrap">' +
    msg.replace(/</g, '&lt;') +
    '</div>';
}
window.addEventListener('error', (e) => showError('Ошибка:\n' + (e.message || String(e.error || ''))));
window.addEventListener('unhandledrejection', (e) => showError('Ошибка:\n' + String(e.reason)));

try {
  const game = new Game(canvas);
  (window as unknown as Record<string, unknown>).__gameBooted = true;
  clearTimeout((window as unknown as Record<string, number>).__loadWatchdog);
  loading.style.display = 'none';

  let last = performance.now();
  function frame(now: number): void {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    game.update(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.addEventListener('resize', () => game.renderer.resize());
} catch (err) {
  showError('Не удалось запустить игру:\n\n' + (err instanceof Error ? (err.stack || err.message) : String(err)));
}
