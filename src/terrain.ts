/**
 * Геометрия мира: чистые расчёты без Phaser и без DOM.
 * Один источник правды для габаритов мира, радиусов островов и силуэтов -
 * карта (`chart.ts`), SVG-арт (`art.ts`) и сцена (`main.ts`) берут отсюда,
 * поэтому лодка причаливает ровно к тому берегу, который нарисован.
 */

/** Габариты мира в условных единицах. */
export const WORLD_W = 3600
export const WORLD_H = 2700

/** Зазор между берегом и точкой прибытия лодки. */
export const SHORE_GAP = 46

/** Остров с размером, достаточным для геометрии (без импорта из game.ts - циклов нет). */
export interface IslandShape {
  spots: number
  maxSellers: number
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

/** Радиус острова: одна формула на карту, силуэт и прибытие. */
export function islandRadius(island: IslandShape): number {
  return 60 + island.spots * 22 + island.maxSellers * 8
}

/** Детерминированный ГПСЧ по строковому seed: один остров - один силуэт. */
export function seeded(seedText: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619)
  let seed = h >>> 0
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

/** 16 точек контура острова вокруг центра. */
export function islandPoints(
  id: string,
  cx: number,
  cy: number,
  radius: number,
): Array<[number, number]> {
  const rand = seeded(id)
  const points: Array<[number, number]> = []
  const count = 16
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2
    const r = radius * (0.72 + rand() * 0.56)
    points.push([cx + Math.cos(angle) * r * 1.12, cy + Math.sin(angle) * r * 0.86])
  }
  return points
}

/** Точка на берегу: вершина контура, ближайшая к лодке. */
export function shorePoint(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  fromX: number,
  fromY: number,
): [number, number] {
  const points = islandPoints(id, cx, cy, radius)
  let best = points[0]
  let bestDist = Infinity
  for (const point of points) {
    const dx = point[0] - fromX
    const dy = point[1] - fromY
    const dist = dx * dx + dy * dy
    if (dist < bestDist) {
      bestDist = dist
      best = point
    }
  }
  return best
}