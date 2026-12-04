   /**
 * DOM-оверлей «Рыбалка»: HUD, панель команд, боковая панель, карта, ввод.
 * Здесь только отображение и ввод - правила живут в `game.ts`.
 * Каждое действие идёт через модель и потом перерисовывает панель,
 * поэтому быстрые клики не ломают состояние.
 */
import {
  DEFAULT_TUNING,
  FISH,
  Game,
  ISLANDS,
  UPGRADES,
  type FishId,
  type IslandId,
  type Phase,
  type SteerDir,
} from './game'
import { ICONS, fishSvg } from './art'
import { Chart } from './chart'

/** id разметки, без которых оверлей не работает (проверяются в тестах). */
export const ELEMENT_IDS = [
  'viewport', 'bay', 'visibility', 'vignette',
  'pin', 'location', 'route', 'bearing', 'destination',
  'lamp', 'lamp-icon', 'clock', 'light-level',
  'balance', 'coin-icon', 'balance-value',
  'hold-toggle', 'hold-icon', 'hold-count',
  'map-toggle', 'map-icon',
  'side', 'touch-steer', 'command', 'speaker', 'heading', 'copy', 'actions',
  'chart', 'chart-title', 'chart-close', 'chart-water', 'chart-survey', 'chart-route',
  'chart-dock-pin', 'chart-boat', 'chart-list', 'announcement',
] as const

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Нет элемента #${id} в разметке`)
  return node as T
}

/** Кнопка панели команд. */
interface Action {
  label: string
  kind?: 'primary' | 'danger'
  shortcut?: string
  disabled?: boolean
  run: () => void
}

/** Вид панели команд для фазы. */
interface View {
  speaker: string
  heading: string
  copy: string
  actions: Action[]
}

type SideMode = 'hold' | 'market' | 'upgrades'

/** Клавиши курса - по физическому коду, поэтому работают в любой раскладке. */
const STEER_KEYS: Record<string, SteerDir> = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
}
const STEER_DIRS: readonly SteerDir[] = ['up', 'down', 'left', 'right']

/** Сколько миллисекунд показываем сообщение модели вместо текста фазы. */
const MESSAGE_MS = 4200
/** Заряд фонаря ниже этой доли считается тревожным. */
const LAMP_LOW = 0.25

export class Interface {
  private readonly game: Game
  private readonly viewport: HTMLElement
  private readonly pinEl: HTMLElement
  private readonly locationEl: HTMLElement
  private readonly routeEl: HTMLElement
  private readonly bearingEl: HTMLElement
  private readonly destinationEl: HTMLElement
  private readonly lampEl: HTMLElement
  private readonly clockEl: HTMLElement
  private readonly lightLevelEl: HTMLElement
  private readonly balanceEl: HTMLElement
  private readonly balanceValueEl: HTMLElement
  private readonly holdToggleEl: HTMLButtonElement
  private readonly holdCountEl: HTMLElement
  private readonly sideEl: HTMLElement
  private readonly speakerEl: HTMLElement
  private readonly headingEl: HTMLElement
  private readonly copyEl: HTMLElement
  private readonly actionsEl: HTMLElement
  private readonly announcementEl: HTMLElement
  private readonly steerEl: HTMLElement
  private readonly chart: Chart

  private sideMode: SideMode | null = null
  private message: { text: string; at: number } | null = null
  /** Какие направления удерживает человек прямо сейчас (клавиши и тач-стик). */
  private steerHeld: Record<SteerDir, boolean> = { up: false, down: false, left: false, right: false }

  constructor(game: Game) {
    this.game = game
    this.viewport = el('viewport')
    this.pinEl = el('pin')
    this.locationEl = el('location')
    this.routeEl = el('route')
    this.bearingEl = el('bearing')
    this.destinationEl = el('destination')
    this.lampEl = el('lamp')
    this.clockEl = el('clock')
    this.lightLevelEl = el('light-level')
    this.balanceEl = el('balance')
    this.balanceValueEl = el('balance-value')
    this.holdToggleEl = el<HTMLButtonElement>('hold-toggle')
    this.holdCountEl = el('hold-count')
    this.sideEl = el('side')
    this.speakerEl = el('speaker')
    this.headingEl = el('heading')
    this.copyEl = el('copy')
    this.actionsEl = el('actions')
    this.announcementEl = el('announcement')
    this.steerEl = el('touch-steer')

    this.pinEl.innerHTML = ICONS.pin
    el('coin-icon').innerHTML = ICONS.coin
    el('hold-icon').innerHTML = ICONS.hold
    el('map-icon').innerHTML = ICONS.map
    el('lamp-icon').innerHTML = ICONS.lamp

    this.chart = new Chart(game, (islandId) => this.courseTo(islandId))

    game.onPhase(() => {
      this.message = null
      this.sideMode = null
      this.render()
    })
    game.onMsg((text) => this.announce(text))
    game.onCoins(() => this.renderHud())

    window.addEventListener('keydown', (event) => {
      this.onSteerKey(event, true)
      this.onKey(event)
    })
    window.addEventListener('keyup', (event) => this.onSteerKey(event, false))
    window.addEventListener('blur', () => this.clearSteer())
    this.wireTouchSteer()
    window.addEventListener('resize', () => {
      if (this.sideMode === 'hold') this.renderSide()
    })
    window.setInterval(() => this.game.writeSave(), this.game.tuning.autoSaveIntervalMs)

    this.render()
  }

  // ---------- Каждый кадр ----------

  tick(_deltaSeconds: number) {
    this.chart.tick()
    this.renderHudTick()
    if (this.message && Date.now() - this.message.at >= MESSAGE_MS) {
      this.message = null
      this.renderCommand()
    }
  }

  // ---------- Отрисовка ----------

  private render() {
    this.viewport.classList.toggle('lost', this.game.phase === 'lost')
    this.renderHud()
    this.renderCommand()
    this.renderSide()
  }

  private renderHud() {
    this.balanceValueEl.textContent = String(this.game.money)
    this.holdCountEl.textContent = String(this.game.holdCount())
    this.balanceEl.hidden = false
    this.holdToggleEl.hidden = false
    this.holdToggleEl.setAttribute('aria-pressed', String(this.sideMode === 'hold'))
    this.locationEl.textContent = this.islandName()
  }

  /** Часть HUD, которая меняется каждый кадр: фонарь, курс, заполнение трюма. */
  private renderHudTick() {
    const phase = this.game.phase
    const night = phase === 'night' || phase === 'lost'
    this.lampEl.hidden = !night
    if (night) {
      const lamp = this.game.lamp
      const share = Math.max(0, lamp.charge) / DEFAULT_TUNING.lampStart
      const seconds = Math.ceil(lamp.charge / DEFAULT_TUNING.lampDrain)
      this.clockEl.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
      this.lightLevelEl.style.transform = `scaleX(${share.toFixed(3)})`
      this.lampEl.classList.toggle('low', share <= LAMP_LOW)
    }
    const boat = this.game.boat
    const target = this.targetIsland()
    if (phase === 'sailing' && target) {
      this.routeEl.hidden = false
      this.destinationEl.textContent = target.name
      this.bearingEl.textContent = bearing(boat.x, boat.y, target.x, target.y)
    } else {
      this.routeEl.hidden = true
    }
    const count = this.game.holdCount()
    if (this.holdCountEl.textContent !== String(count)) {
      this.holdCountEl.textContent = String(count)
    }
    // Локация тоже меняется на ходу: в море - «Море», у острова - его название.
    const place = this.islandName()
    if (this.locationEl.textContent !== place) this.locationEl.textContent = place
    this.renderSteer()
  }

  /**
   * Тач-стик виден только там, где лодкой правят: в море на ходу и ночью,
   * и только при закрытой карте (карта сама принимает ввод). Пока стик скрыт,
   * удержание направления сбрасывается, иначе лодка поедет «по инерции».
   */
  private renderSteer() {
    const visible =
      !this.chart.opened &&
      this.sideMode === null &&
      (this.game.phase === 'sailing' || this.game.phase === 'night')
    this.steerEl.hidden = !visible
    if (!visible) this.clearSteer()
  }

  /** Нажатие/отпускание клавиши курса: WASD и стрелки, по `event.code`. */
  private onSteerKey(event: KeyboardEvent, active: boolean) {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
    const dir = STEER_KEYS[event.code]
    if (!dir) return
    event.preventDefault()
    this.steerHeld[dir] = active
    this.game.setInput(dir, active)
  }

  private clearSteer() {
    for (const dir of STEER_DIRS) {
      if (this.steerHeld[dir]) {
        this.steerHeld[dir] = false
        this.game.setInput(dir, false)
      }
    }
  }

  /** Тач-стик: удержание кнопки держит курс, отпускание - возвращает автопилоту. */
  private wireTouchSteer() {
    for (const button of this.steerEl.querySelectorAll<HTMLButtonElement>('button[data-steer]')) {
      const dir = button.dataset.steer as SteerDir
      const press = (active: boolean) => (event: Event) => {
        event.preventDefault()
        button.classList.toggle('active', active)
        this.steerHeld[dir] = active
        this.game.setInput(dir, active)
      }
      button.addEventListener('pointerdown', press(true))
      button.addEventListener('pointerup', press(false))
      button.addEventListener('pointercancel', press(false))
      button.addEventListener('pointerleave', press(false))
    }
  }

  private renderCommand() {
    const view = this.viewFor(this.game.phase)
    this.speakerEl.textContent = view.speaker
    this.headingEl.textContent = view.heading
    this.copyEl.textContent = this.copyText(view)
    this.actionsEl.replaceChildren()
    for (const action of view.actions) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = action.kind ? `action ${action.kind}` : 'action'
      button.disabled = action.disabled ?? false
      button.textContent = action.label
      if (action.shortcut) {
        const kbd = document.createElement('span')
        kbd.className = 'shortcut'
        kbd.textContent = action.shortcut
        button.appendChild(kbd)
      }
      button.addEventListener('click', () => {
        if (button.disabled) return
        action.run()
        this.render()
      })
      this.actionsEl.appendChild(button)
    }
  }

  private renderSide() {
    this.sideEl.replaceChildren()
    if (!this.sideMode) {
      this.sideEl.hidden = true
      return
    }
    this.sideEl.hidden = false
    const header = document.createElement('div')
    header.className = 'side-header'
    const titles: Record<SideMode, [string, string]> = {
      hold: ['Трюм', 'Клетка занята одной рыбой любого размера. Нажми на рыбу, чтобы отбраковать.'],
      market: ['Торговля', 'Дома дешевле, на чужом острове дороже - но только для первых видов улова.'],
      upgrades: ['Мастерская', 'Улучшения меняют числа в модели: трюм, заброс, зона вываживания, ночь.'],
    }
    const [title, note] = titles[this.sideMode]
    const text = document.createElement('div')
    const h3 = document.createElement('h3')
    h3.textContent = title
    const p = document.createElement('p')
    p.textContent = note
    text.append(h3, p)
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'action close'
    close.textContent = '×'
    close.setAttribute('aria-label', 'Закрыть панель')
    close.addEventListener('click', () => {
      this.sideMode = null
      this.render()
    })
    header.append(text, close)
    this.sideEl.appendChild(header)
    if (this.sideMode === 'hold') this.renderHold()
    if (this.sideMode === 'market') this.renderMarket()
    if (this.sideMode === 'upgrades') this.renderUpgrades()
  }

  private renderHold() {
    const hold = this.game.hold
    const grid = document.createElement('div')
    grid.className = 'grid'
    grid.style.gridTemplateRows = `repeat(${hold.rows}, ${this.rowHeight()}px)`
    for (let c = 0; c < hold.cols; c++) {
      for (let r = 0; r < hold.rows; r++) {
        const cell = document.createElement('div')
        cell.className = 'cell'
        grid.appendChild(cell)
      }
    }
    for (const item of this.game.holdItems()) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = item.fish.price >= 40 ? 'fish-item rare' : 'fish-item'
      button.style.gridColumn = `${item.col + 1} / span ${item.fish.width}`
      button.style.gridRow = `${item.row + 1} / span ${item.fish.height}`
      button.innerHTML = fishSvg(item.fish)
      button.title = `${item.fish.name} · ${item.fish.price} монет`
      button.setAttribute('aria-label', `Отбраковать ${item.fish.name}`)
      button.addEventListener('click', () => {
        this.game.discard(item.col, item.row)
        this.render()
      })
      grid.appendChild(button)
    }
    this.sideEl.appendChild(grid)
    const help = document.createElement('p')
    help.className = 'grid-help'
    help.textContent =
      `Рыб: ${this.game.holdCount()} · клетка ${this.game.holdUsed()} из ${hold.cols * hold.rows} · улов на ${this.game.holdValue()} монет`
    this.sideEl.appendChild(help)
  }

  private renderMarket() {
    const island = this.game.currentIsland()
    const home = island?.home ?? true
    const counts = this.countsByKind()
    const maxSellers = island?.maxSellers ?? 0
    let index = 0
    for (const [fishId, count] of counts) {
      const fish = FISH[fishId]
      if (!fish) continue
      const good = !home && index < maxSellers
      index += 1
      const here = good ? Math.round(fish.price * 1.6) : home ? Math.round(fish.price * 0.7) : fish.price
      const row = document.createElement('div')
      row.className = 'notice'
      const text = document.createElement('div')
      const strong = document.createElement('strong')
      strong.textContent = `${fish.name} ×${count}`
      const span = document.createElement('span')
      span.textContent = `дома ${Math.round(fish.price * 0.7)} · здесь ${here}${good ? ' · выгодный покупатель' : ''}`
      text.append(strong, span)
      const value = document.createElement('span')
      value.className = 'value'
      value.textContent = `${here * count} монет`
      row.append(text, value)
      this.sideEl.appendChild(row)
    }
    if (counts.size === 0) {
      const empty = document.createElement('p')
      empty.textContent = 'Трюм пуст - продавать нечего.'
      this.sideEl.appendChild(empty)
    }
    const sell = document.createElement('button')
    sell.type = 'button'
    sell.className = 'action primary side-action'
    sell.textContent = 'Продать улов'
    sell.disabled = counts.size === 0
    sell.addEventListener('click', () => {
      const result = this.game.sell()
      if (result.coins === 0) this.announce('Улов пуст.')
      this.render()
    })
    this.sideEl.appendChild(sell)
  }

  private renderUpgrades() {
    for (const upgrade of Object.values(UPGRADES)) {
      const owned = this.game.hasUpgrade(upgrade.id)
      const enough = this.game.money >= upgrade.cost
      const row = document.createElement('div')
      row.className = 'notice'
      const text = document.createElement('div')
      const strong = document.createElement('strong')
      strong.textContent = upgrade.name
      const span = document.createElement('span')
      span.textContent = `${upgrade.effect} · ${upgrade.cost} монет`
      text.append(strong, span)
      const value = document.createElement('span')
      value.className = 'value'
      value.textContent = owned ? 'куплено' : `${upgrade.cost}`
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'action'
      button.textContent = owned ? 'Есть' : 'Купить'
      button.disabled = owned || !enough
      button.addEventListener('click', () => {
        const result = this.game.buyUpgrade(upgrade.id)
        if (!result.ok) this.announce(result.reason ?? 'Не вышло.')
        this.render()
      })
      row.append(text, value, button)
      this.sideEl.appendChild(row)
    }
    const fresh = document.createElement('button')
    fresh.type = 'button'
    fresh.className = 'action danger side-action'
    fresh.textContent = 'Новая игра'
    fresh.addEventListener('click', () => {
      if (!window.confirm('Начать новый день? Прогресс и монеты сбросятся.')) return
      this.game.newGame()
      this.render()
    })
    this.sideEl.appendChild(fresh)
  }

  // ---------- Вид панели команд ----------

  private viewFor(phase: Phase): View {
    const island = this.game.currentIsland()
    const where = island?.name ?? 'Море'
    switch (phase) {
      case 'dock': {
        // С уловом на борту главное дело - торговля: она же открывает фазу «магазин».
        const catchOnBoard = this.game.holdCount()
        const selling: Action[] =
          catchOnBoard > 0
            ? [{ label: 'Продать улов', kind: 'primary', shortcut: 'E', run: () => this.sellCatch() }]
            : []
        return {
          speaker: 'Причал',
          heading: where,
          copy: 'День начинается тут: выбери остров, набери улов и продай его выгоднее, чем дома.',
          actions: [
            ...selling,
            { label: 'Вылазка', kind: 'primary', shortcut: 'E', run: () => this.chart.open() },
            { label: 'Трюм', run: () => this.toggleSide('hold') },
            { label: 'Магазин', run: () => this.toggleSide('upgrades') },
            { label: 'Ночь', kind: 'danger', run: () => this.startNight() },
          ],
        }
      }
      case 'sailing':
        return {
          speaker: 'Море',
          heading: where,
          copy: 'Автопилот ведёт лодку к острову. Клавиши WASD или стрелки берут курс вручную, отпустишь - автопилот снова поведёт. К причалу можно вернуться в любой момент.',
          actions: [
            { label: 'Вернуться к причалу', kind: 'danger', run: () => this.game.dock() },
            { label: 'Трюм', run: () => this.toggleSide('hold') },
          ],
        }
      case 'market':
        return {
          speaker: 'Торговля',
          heading: where,
          copy: 'На чужом острове платят дороже, но выгодных покупателей не больше, чем точек на острове.',
          actions: [
            { label: 'Продать улов', kind: 'primary', shortcut: 'E', run: () => this.sellCatch() },
            { label: 'Трюм', run: () => this.toggleSide('hold') },
            { label: 'Домой', run: () => this.game.dock() },
          ],
        }
      case 'night':
        return {
          speaker: 'Ночь',
          heading: 'Остров маяка',
          copy: 'Фонарь тратится каждую секунду. Отпусти клавиши - автопилот сам поведёт лодку к маяку. Дойти надо, пока горит свет.',
          actions: [
            { label: 'Вернуться к причалу', kind: 'danger', run: () => this.game.dock() },
            { label: 'Трюм', run: () => this.toggleSide('hold') },
          ],
        }
      case 'lost':
        return {
          speaker: 'Темнота',
          heading: 'Потерялись',
          copy: 'Фонарь погас. Ночь закончилась, лодка цела - утром новый день.',
          actions: [
            { label: 'Новый день', kind: 'primary', shortcut: 'E', run: () => this.game.restartNight() },
          ],
        }
      default:
        return {
          speaker: 'Море',
          heading: where,
          copy: 'Дело идёт на воде.',
          actions: [
            { label: 'Домой', kind: 'danger', run: () => this.game.dock() },
          ],
        }
    }
  }

  private copyText(view: View): string {
    if (this.message && Date.now() - this.message.at < MESSAGE_MS) return this.message.text
    return view.copy
  }

  // ---------- Действия ----------

  private courseTo(islandId: IslandId) {
    if (this.game.phase !== 'dock') {
      this.announce('Сначала вернитесь к причалу.')
      return
    }
    if (!this.game.departTo(islandId)) this.announce('Этот курс сейчас недоступен.')
    this.render()
  }

  private startNight() {
    if (!this.game.startNight()) this.announce('Ночь начинается только с причала.')
    this.render()
  }

  private sellCatch() {
    const result = this.game.sell()
    if (result.coins === 0) this.announce('Улов пуст.')
    this.render()
  }

  private toggleSide(mode: SideMode) {
    this.sideMode = this.sideMode === mode ? null : mode
    this.render()
  }

  private announce(text: string) {
    if (!text) return
    this.message = { text, at: Date.now() }
    this.announcementEl.textContent = text
    this.renderCommand()
  }

  // ---------- Ввод ----------

  /** Командные клавиши: по физическому коду, чтобы работали в любой раскладке. */
  private onKey(event: KeyboardEvent) {
    const target = event.target
    if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
    if (event.code === 'Escape') {
      if (this.chart.opened) this.chart.close()
      else if (this.sideMode) this.toggleSide(this.sideMode)
      return
    }
    if (event.code === 'KeyI') {
      this.toggleSide('hold')
      event.preventDefault()
      return
    }
    if (event.code === 'KeyM') {
      this.chart.toggleOpen()
      this.renderSteer()
      event.preventDefault()
      return
    }
    if (event.code === 'KeyE' && !this.chart.opened) {
      const button = this.actionsEl.querySelector<HTMLButtonElement>('.action:not([disabled])')
      if (button) {
        button.click()
        event.preventDefault()
      }
    }
  }

  // ---------- Мелочи ----------

  private islandName(): string {
    if (this.game.boat.atSea) return 'Море'
    return this.game.currentIsland()?.name ?? 'Море'
  }

  private targetIsland() {
    const island = this.game.currentIsland()
    if (!island) return undefined
    return island.home ? undefined : island
  }

  private countsByKind(): Map<FishId, number> {
    const counts = new Map<FishId, number>()
    for (const item of this.game.holdItems()) {
      counts.set(item.fish.id, (counts.get(item.fish.id) ?? 0) + 1)
    }
    return counts
  }

  /** Высота клетки трюма: 40px на широком экране, 30px на телефоне (как в CSS). */
  private rowHeight(): number {
    return window.matchMedia('(max-width: 660px)').matches ? 30 : 40
  }
}

/** Стрелка курса: восемь направлений по углу на остров. */
const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'] as const

function bearing(fromX: number, fromY: number, toX: number, toY: number): string {
  const angle = Math.atan2(toY - fromY, toX - fromX)
  const index = Math.round(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8
  return ARROWS[index]
}