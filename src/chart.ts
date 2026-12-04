/**
 * Морская карта: SVG-диалог выбора курса.
 * Острова рисуются процедурными контурами из `art.ts`, лодка и маршрут - поверх.
 */
import { Game, ISLANDS, type IslandId } from './game'
import { islandCoastPath, islandPath } from './art'
import { WORLD_W, WORLD_H, islandRadius } from './terrain'

function pctX(x: number): number {
  return (x / WORLD_W) * 100
}
function pctY(y: number): number {
  return (y / WORLD_H) * 100
}

export class Chart {
  private readonly game: Game
  private readonly root: HTMLElement
  private readonly toggle: HTMLButtonElement
  private readonly water: HTMLElement
  private readonly svg: SVGSVGElement
  private readonly survey: SVGGElement
  private readonly route: SVGLineElement
  private readonly boatMarker: HTMLElement
  private readonly list: HTMLElement
  private readonly dockPin: HTMLButtonElement
  private extraPins: HTMLButtonElement[] = []
  private readonly onPick: (islandId: IslandId) => void
  private target: IslandId | null = null
  private isOpen = false

  constructor(game: Game, onPick: (islandId: IslandId) => void) {
    this.game = game
    this.onPick = onPick
    this.root = document.getElementById('chart') as HTMLElement
    this.toggle = document.getElementById('map-toggle') as HTMLButtonElement
    this.water = document.getElementById('chart-water') as HTMLElement
    this.svg = this.water.querySelector('svg') as SVGSVGElement
    this.survey = this.water.querySelector('#chart-survey') as SVGGElement
    this.route = this.water.querySelector('#chart-route') as SVGLineElement
    this.boatMarker = document.getElementById('chart-boat') as HTMLElement
    this.list = document.getElementById('chart-list') as HTMLElement
    this.dockPin = document.getElementById('chart-dock-pin') as HTMLButtonElement

    this.svg.setAttribute('viewBox', `0 0 ${WORLD_W} ${WORLD_H}`)
    this.toggle.addEventListener('click', () => this.toggleOpen())
    ;(document.getElementById('chart-close') as HTMLButtonElement).addEventListener('click', () => this.close())

    this.dockPin.style.left = `${pctX(ISLANDS.harbor.x)}%`
    this.dockPin.style.top = `${pctY(ISLANDS.harbor.y)}%`
    this.dockPin.addEventListener('click', () => this.pick('harbor'))

    this.buildPins()
    this.render()
  }

  /** Создать кнопки-пины для всех островов, кроме причала. */
  private buildPins() {
    for (const pin of this.extraPins) pin.remove()
    this.extraPins = []
    for (const island of Object.values(ISLANDS)) {
      if (island.home) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'chart-pin'
      button.textContent = island.name.charAt(0)
      button.title = island.name
      button.setAttribute('aria-label', `Курс на ${island.name}`)
      button.dataset.islandId = island.id
      button.style.left = `${pctX(island.x)}%`
      button.style.top = `${pctY(island.y)}%`
      button.addEventListener('click', () => this.pick(island.id))
      this.water.appendChild(button)
      this.extraPins.push(button)
    }
  }

  /** Выбор курса: запомнить, закрыть карту и передать остров наружу. */
  private pick(islandId: IslandId) {
    this.target = islandId
    this.close()
    this.onPick(islandId)
  }

  toggleOpen() {
    if (this.isOpen) this.close()
    else this.open()
  }

  open() {
    this.isOpen = true
    this.root.hidden = false
    this.toggle.setAttribute('aria-expanded', 'true')
    this.render()
  }

  close() {
    this.isOpen = false
    this.root.hidden = true
    this.toggle.setAttribute('aria-expanded', 'false')
  }

  /** Открыта ли карта прямо сейчас. */
  get opened(): boolean {
    return this.isOpen
  }

  /** Перерисовать острова, доступные курсы и список. */
  private render() {
    let land = ''
    let coast = ''
    const discovered = this.game.discovered
    for (const island of Object.values(ISLANDS)) {
      const r = islandRadius(island)
      land += `<path class="chart-land" d="${islandPath(island.id, island.x, island.y, r)}"/>`
      coast += `<path class="chart-coast" d="${islandCoastPath(island.id, island.x, island.y, r)}"/>`
    }
    this.survey.innerHTML = land + coast

    for (const pin of this.extraPins) {
      const id = pin.dataset.islandId as IslandId | undefined
      const island = id ? ISLANDS[id] : undefined
      pin.disabled = false
      pin.title = island ? island.name : 'Остров'
    }

    const rows: string[] = []
    for (const island of Object.values(ISLANDS)) {
      const label = island.home ? 'Домой' : 'Курс'
      rows.push(
        `<div class="notice">` +
          `<div><strong>${island.name}</strong><span>${island.spots} точек ловли · покупателей: ${island.maxSellers}</span></div>` +
          `<button type="button" class="action" data-course="${island.id}">${label}</button>` +
        `</div>`,
      )
    }
    this.list.innerHTML = `<p>Курс проложит лодка. Побывали на островах: ${discovered.length} из ${Object.keys(ISLANDS).length}.</p>${rows.join('')}`
    this.list.querySelectorAll<HTMLButtonElement>('button[data-course]').forEach(button => {
      const id = button.dataset.course as IslandId
      button.addEventListener('click', () => this.pick(id))
    })
    this.tick()
  }

  /** Позиция лодки и линия курса обновляются каждый тик. */
  tick() {
    const boat = this.game.boat
    this.boatMarker.style.left = `${pctX(boat.x)}%`
    this.boatMarker.style.top = `${pctY(boat.y)}%`
    this.boatMarker.style.setProperty('--angle', `${boat.angle}rad`)
    const target = this.target ? ISLANDS[this.target] : null
    if (target) {
      this.route.setAttribute('x1', String(boat.x))
      this.route.setAttribute('y1', String(boat.y))
      this.route.setAttribute('x2', String(target.x))
      this.route.setAttribute('y2', String(target.y))
      this.route.removeAttribute('hidden')
    } else {
      this.route.setAttribute('hidden', '')
    }
  }
}