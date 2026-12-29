# Дыхание Песков

Браузерная двухслойная RTS в духе **Red Alert 2: Yuri's Revenge × Commandos**.
Пустыня, энергоресурс **«Светоч»**, базы и стелс-диверсии, псионика и чёрный юмор.

📖 Концепт, фракции, кампании и механики — в [`docs/GDD.md`](docs/GDD.md).

## Стек

`TypeScript + Vite + Three.js (WebGL2) + WebAudio API`

## Запуск

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # продакшн-сборка
```

## Управление

- **ЛКМ** — выделить юнита/здание; **ЛКМ + рамка** — группу; **двойной клик** — все того же типа.
- **ПКМ** — приказ (движение / атака по цели).
- **A** — режим атаки, **S** — стоп, **B** — меню стройки.
- **WASD / стрелки** — камера, **Q/E** — поворот, **колесо** — зум.
- **M** — звук вкл/выкл.

## Структура

```
src/
  config.ts            баланс, описания юнитов и зданий
  types.ts             общие типы симуляции
  util.ts              математика + spatial hash
  sim/
    Grid.ts            сетка мира
    Pathfinding.ts     flow-field (группы) + A*
    World.ts           симуляция: юниты, здания, экономика, бой
  ai/
    AIController.ts    базовый ИИ (Patrol -> Attack -> Defend)
  core/
    Game.ts            оркестрация, выбор, приказы, победа/поражение
    Camera.ts           RTS-камера
    Input.ts           мышь/клавиатура
    Renderer.ts        Three.js-рендер, инстансинг, частицы
    Minimap.ts         мини-карта
  ui/
    HUD.ts             DOM-интерфейс
  audio/
    Audio.ts           процедурный звук (WebAudio)
```
