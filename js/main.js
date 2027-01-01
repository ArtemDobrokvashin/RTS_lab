// Точка входа: фиксированный шаг 1/30 с, отрисовка 426 x 240 без сглаживания.

import { FIXED_DT, MAX_DT } from './config.js';
import { SIM } from './sim.js';
import { RENDER } from './render.js';
import { INPUT } from './input.js';
import { AUDIO } from './audio.js';

const canvas = document.getElementById('screen');
RENDER.init(canvas);
INPUT.init();

window.addEventListener('resize', () => RENDER.resize());

let last = performance.now();
let acc = 0;

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (!Number.isFinite(dt) || dt < 0) dt = 0;
  if (dt > MAX_DT) dt = MAX_DT;

  if (RENDER.screen === 'game') {
    acc += dt;
    let steps = 0;
    while (acc >= FIXED_DT && steps < 4) {
      INPUT.update(FIXED_DT);
      SIM.update(FIXED_DT);
      acc -= FIXED_DT;
      steps++;
    }
    if (steps === 4) acc = 0;
  } else {
    acc = 0;
  }
  RENDER.draw();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Горячие клавиши и отладка не требуют внешних зависимостей.
window.__RTS = { SIM, RENDER, INPUT, AUDIO };
