/**
 * Процедурная графика: всё рисуется кодом, внешних ассетов нет.
 * Здесь - инлайн-SVG для дом-оверлея (иконки, рыбы, контуры островов).
 * Текстуры Phaser добавляет `main.ts`, используя те же формы.
 */
import { islandPoints } from './terrain';

/** Иконки интерфейса: берут цвет из `currentColor`. */
export const ICONS = {
  pin: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21.5s6.8-6.4 6.8-11.2a6.8 6.8 0 1 0-13.6 0C5.2 15.1 12 21.5 12 21.5z"/><circle cx="12" cy="10.2" r="2.4"/></svg>',
  coin: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="12" r="4.4" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".65"/></svg>',
  hold: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 12 4l8.5 4.5v8L12 21l-8.5-4.5z"/><path d="M3.5 8.5 12 13l8.5-4.5M12 13v8"/></svg>',
  map: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 3.5 6.5v13L9 17l6 2.5 5.5-2.5v-13L15 6.5z"/><path d="M9 4v13M15 6.5v13"/></svg>',
  lamp: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6M10 3v3M12 6a5 5 0 0 0-3 4.6V15h6v-4.4A5 5 0 0 0 12 6z"/><path d="M9.5 15v5h5v-5"/></svg>',
  sound: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h3l4-3.5v13L7 15H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z"/><path d="M15.5 9.5a4 4 0 0 1 0 5"/><path d="M18 7a7.5 7.5 0 0 1 0 10"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h3l4-3.5v13L7 15H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z"/><path d="M16 10l4.5 4.5M20.5 10l-4.5 4.5"/></svg>',
} as const;

export type IconName = keyof typeof ICONS;

/** Силуэт рыбы для сетки трюма; ночная рыба светится. */
export function fishSvg(fish: { name: string; nightOnly: boolean }): string {
  const glow = fish.nightOnly ? '#e8dcc0' : '#e8e0d0';
  const fin = fish.nightOnly ? 'rgba(232,220,192,.55)' : 'rgba(42,74,87,.9)';
  return `<svg viewBox="0 0 32 24" aria-hidden="true" focusable="false">
    <path d="M2 12c4-6 10-8 14-8s10 2 14 8c-4 6-10 8-14 8s-10-2-14-8z" fill="${fin}" opacity=".35"/>
    <path d="M4 12c3.4-4.6 8.4-6.6 12-6.6S24.6 7.4 28 12c-3.4 4.6-8.4 6.6-12 6.6S7.4 16.6 4 12z" fill="${glow}"/>
    <path d="M16 5.4c1.6-2.4 3.6-3 4.6-2.6.4 1.6-.6 3.4-2.2 4.6z" fill="${glow}"/>
    <path d="M16 18.6c1.6 2.4 3.6 3 4.6 2.6.4-1.6-.6-3.4-2.2-4.6z" fill="${glow}"/>
    <circle cx="9" cy="11" r="1.35" fill="#0a1418"/>
  </svg>`;
}

/**
 * Замкнутый контур острова: неровная окружность с детерминированным шумом.
 * Координаты - в системе мира, чтобы одной картой накрыть все острова.
 */
export function islandPath(id: string, cx: number, cy: number, radius: number): string {
  const points = islandPoints(id, cx, cy, radius);
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i <= points.length; i++) {
    const [x, y] = points[i % points.length];
    const [px, py] = points[i - 1];
    const mx = (px + x) / 2;
    const my = (py + y) / 2;
    d += ` Q ${px.toFixed(1)} ${py.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  return `${d} Z`;
}

/** Контур берега тем же силуэтом, чуть больше: обводка «нанесена на карту». */
export function islandCoastPath(id: string, cx: number, cy: number, radius: number): string {
  return islandPath(id + ':coast', cx, cy, radius * 1.16);
}