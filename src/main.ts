import Phaser from 'phaser'
import './style.css'
import { Game, ISLANDS, SimpleRandom, type StorageLike } from './game'
import { Interface } from './ui'
import { WORLD_W, WORLD_H, islandPoints, islandRadius } from './terrain'

/**
 * Хранилище вокруг localStorage: приватный режим и переполнение не должны ронять игру.
 */
function browserStorage(): StorageLike {
  return {
    getItem(key: string): string | null {
      try { return window.localStorage.getItem(key); } catch { return null; }
    },
    setItem(key: string, value: string): void {
      try { window.localStorage.setItem(key, value); } catch { /* нет доступа - играем без сохранения */ }
    },
    removeItem(key: string): void {
      try { window.localStorage.removeItem(key); } catch { /* нечего удалять */ }
    },
  };
}

/** Лодка сверху: корпус, палуба, фонарь на носу. Весь текстурный набор - кодом. */
function boatTexture(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 48
  const g = canvas.getContext('2d')
  if (!g) return canvas
  g.translate(32, 24)
  // полоса пены за кормой
  g.fillStyle = 'rgba(127,212,193,.20)'
  g.beginPath()
  g.ellipse(0, 15, 24, 6, 0, 0, Math.PI * 2)
  g.fill()
  // корпус
  g.fillStyle = '#f1e7d4'
  g.beginPath()
  g.moveTo(0, -21)
  g.quadraticCurveTo(11, -11, 10, 10)
  g.quadraticCurveTo(0, 18, -10, 10)
  g.quadraticCurveTo(-11, -11, 0, -21)
  g.fill()
  // внутренняя палуба
  g.fillStyle = '#31515f'
  g.beginPath()
  g.moveTo(0, -14)
  g.quadraticCurveTo(7, -6, 6, 9)
  g.quadraticCurveTo(0, 15, -6, 9)
  g.quadraticCurveTo(-7, -6, 0, -14)
  g.fill()
  // фонарь на носу
  g.fillStyle = '#ffd479'
  g.beginPath()
  g.arc(0, -16, 2.8, 0, Math.PI * 2)
  g.fill()
  return canvas
}

/** Дальность заброса от лодки до точки ловли, в мировых пикселях. */
const CAST_REACH = 46

/** Фазы, где в воде висят леска и поплавок. */
const TACKLE_PHASES = new Set(['casting', 'waiting', 'reeling'])

/** Контур острова точками Phaser: те же вершины, что и на карте. */
function islandPolygon(id: string, cx: number, cy: number, radius: number): Phaser.Math.Vector2[] {
  return islandPoints(id, cx, cy, radius).map(([x, y]) => new Phaser.Math.Vector2(x, y));
}

/**
 * Единственная сцена игры: владеет текстурами и рисует море.
 * Правила живут в `game.ts`, дом-оверлей - в `ui.ts`, этот файл только связывает их.
 */
class Water extends Phaser.Scene {
  /** Имя `model`, а не `game`: у Phaser.Scene уже есть свойство `game` (экземпляр Phaser.Game). */
  private readonly model: Game
  private readonly ui: Interface
  private boat: Phaser.GameObjects.Image | null = null
  /** Слой лески и поплавка: рисуется кодом каждый кадр, без текстур. */
  private tackle: Phaser.GameObjects.Graphics | null = null
  /** Точка заброса: держим, пока идёт рыбалка, иначе рыба ушла бы вместе с лодкой. */
  private floatAt: { x: number; y: number } | null = null
  /** Брызги с моментом появления: старые удаляются, круг расширяется и гаснет. */
  private splashes: Array<{ x: number; y: number; at: number }> = []

  constructor() {
    super('water')
    this.model = new Game({
      random: new SimpleRandom(Date.now() >>> 0),
      storage: browserStorage(),
      now: () => Date.now(),
    })
    this.ui = new Interface(this.model)
  }

  create() {
    this.cameras.main.setBackgroundColor(0x0f2233)
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H)
    this.textures.addCanvas('boat', boatTexture())
    this.drawWater()
    this.drawIslands()
    this.boat = this.add.image(this.model.boat.x, this.model.boat.y, 'boat')
    this.tackle = this.add.graphics().setDepth(1)
    // События модели ведут картинку: звук уже слушает ui.ts, этот подписчик - только брызги.
    this.model.onEvent((event) => this.onSceneEvent(event))
    this.scale.on('resize', this.resize, this)
  }

  update(_time: number, delta: number) {
    const seconds = delta / 1000;
    this.model.tick(seconds);
    this.ui.tick(seconds);
    this.syncBoat();
    this.syncTackle();
  }

  /** Лодка и камеру идут за моделью: картинка не знает правил, а правила - картинки. */
  private syncBoat() {
    const boat = this.model.boat;
    this.boat?.setPosition(boat.x, boat.y);
    this.boat?.setRotation(boat.angle);
    this.cameras.main.centerOn(boat.x, boat.y);
  }

  /** Мелкая рябь: редкие линии, чтобы вода не была flat-заливкой. */
  private drawWater() {
    const g = this.add.graphics().setDepth(-2)
    g.lineStyle(1, 0x7fd4c1, 0.07)
    const step = 260
    for (let y = step; y < WORLD_H; y += step) {
      for (let x = 0; x < WORLD_W; x += 60) {
        const wave = Math.sin((x + y) * 0.02) * 9
        g.lineBetween(x, y + wave, x + 46, y + wave * 0.6)
      }
    }
  }

  /** Острова: для каждого - контур берега (больше) и земля (меньше), теми же вершинами, что на карте. */
  private drawIslands() {
    const g = this.add.graphics().setDepth(-1)
    for (const island of Object.values(ISLANDS)) {
      const radius = islandRadius(island)
      g.fillStyle(0x2a6a55, 1)
      g.fillPoints(islandPolygon(island.id + ':coast', island.x, island.y, radius * 1.16), true, true)
      g.fillStyle(0x1c4a3b, 1)
      g.fillPoints(islandPolygon(island.id, island.x, island.y, radius), true, true)
      // маяк на ночном острове - ориентир, виден издалека
      if (island.id === this.model.tuning.nightTarget) {
        g.fillStyle(0xf1e7d4, 1)
        g.fillRect(island.x - 5, island.y - 34, 10, 34)
        g.fillStyle(0xffd479, 1)
        g.fillCircle(island.x, island.y - 38, 6)
      }
      if (island.home) {
        g.fillStyle(0x8a7a5e, 1)
        g.fillRect(island.x - 26, island.y - 5, 52, 10)
      }
    }
  }

  /** Брызги по событиям рыбалки: заброс в любую зону и поклёвка. */
  private onSceneEvent(event: string) {
    if (event === 'bite' || event.startsWith('cast-')) this.splash(this.castPoint())
  }

  /** Точка заброса: впереди лодки по её курсу, нос смотрит вверх в текстуре. */
  private castPoint(): { x: number; y: number } {
    const boat = this.model.boat
    return {
      x: boat.x + Math.sin(boat.angle) * CAST_REACH,
      y: boat.y - Math.cos(boat.angle) * CAST_REACH,
    };
  }

  private splash(point: { x: number; y: number }) {
    this.splashes.push({ x: point.x, y: point.y, at: this.time.now })
    if (this.splashes.length > 8) this.splashes.shift()
  }

  /** Леска и поплавок живут только в фазах рыбалки: в остальные кадры слой пуст. */
  private syncTackle() {
    const fishing = TACKLE_PHASES.has(this.model.phase)
    if (!fishing) {
      this.floatAt = null
      this.splashes.length = 0
      this.tackle?.clear()
      return
    }
    if (!this.floatAt) this.floatAt = this.castPoint()
    this.drawTackle()
  }

  private drawTackle() {
    const g = this.tackle
    const drop = this.floatAt
    const boat = this.model.boat
    if (!g || !drop) return
    g.clear()
    const now = this.time.now
    const progress = this.model.phase === 'reeling' ? this.model.reelProgress : 0
    // Вываживание тянет поплавок к лодке: видно, что рыба идёт наверх.
    const fx = boat.x + (drop.x - boat.x) * (1 - progress * 0.7)
    const fy = boat.y + (drop.y - boat.y) * (1 - progress * 0.7)
    const bob = Math.sin(now / 220) * 1.5
    // леска от удилища до поплавка
    g.lineStyle(1, 0xe8e2d2, 0.6)
    g.lineBetween(boat.x, boat.y - 8, fx, fy + bob)
    // поплавок: красное днище, светлая верхняя часть
    g.fillStyle(0x8f4436, 1)
    g.fillCircle(fx, fy + bob, 4.5)
    g.fillStyle(0xf1e7d4, 1)
    g.fillCircle(fx, fy + bob - 2.6, 4.5)
    // волна на воде: в ожидании круг растёт и гаснет по кругу
    const ring = this.model.phase === 'waiting' ? 10 + ((now / 240) % 3) * 3 : 9
    g.lineStyle(1, 0x7fd4c1, 0.35)
    g.strokeCircle(fx, fy, ring)
    // брызги: расширяются и тают за 0.7 с
    for (const s of this.splashes) {
      const age = (now - s.at) / 700
      if (age > 1) continue
      g.lineStyle(1.5, 0x7fd4c1, 0.5 * (1 - age))
      g.strokeCircle(s.x, s.y, 6 + age * 30)
    }
    this.splashes = this.splashes.filter((s) => now - s.at < 700)
  }

  /** При смене размера холст меняется, камера просто продолжает идти за лодкой. */
  private resize() {
    this.cameras.main.setZoom(1)
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  backgroundColor: '#0f2233',
  parent: 'bay',
  scene: [Water],
  scale: { mode: Phaser.Scale.RESIZE, width: 1100, height: 620 },
  banner: false,
})