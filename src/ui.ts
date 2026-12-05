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
  UPGRADES,
  type FishId,
  type IslandId,
  type Phase,
  type SteerDir,
} from './game'
import { ICONS, fishSvg } from './art'
import { Chart } from './chart'
import { Sound } from './sound'

/** id разметки, без которых оверлей не работает (проверяются в тестах). */
export const ELEMENT_IDS = [
  'viewport', 'bay', 'visibility',
  'pin', 'location', 'route', 'bearing', 'destination',
  'lamp', 'lamp-icon', 'clock', 'light-level',
  'balance', 'coin-icon', 'balance-value',
  'hold-toggle', 'hold-icon', 'hold-count',
  'map-toggle', 'map-icon',
  'side', 'touch-steer', 'command', 'speaker', 'heading', 'copy', 'actions',
  'chart', 'chart-title', 'chart-close', 'chart-water', 'chart-survey', 'chart-route',
  'chart-dock-pin', 'chart-boat', 'chart-list', 'announcement',
  'fishing', 'fishing-speaker', 'fishing-heading',
  'cast', 'cast-copy', 'cast-track', 'cast-zones', 'cast-needle', 'cast-legend', 'cast-button',
  'waiting', 'bite-ring', 'wait-copy',
  'fight', 'fight-fish', 'fight-name', 'fight-progress', 'reel-track', 'reel-zone', 'reel-marker', 'fight-help',
  'stow', 'stow-fish', 'stow-copy',
  'sound-toggle', 'sound-icon', 'sound-state',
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
/** Скорость набора силы заброса: доля шкалы в секунду. */
const CAST_RAMP = 0.75
/** Центр зелёной зоны - сюда бросает клик по кнопке без удержания. */
const CAST_PERFECT = 0.725
/** После броска игнорируем повторы отпускания, пока стрелка не вернётся в начало. */
const CAST_DEBOUNCE_MS = 500
/** Нажатие короче этого - не набор силы, а бросок в центр зелёной зоны. */
const CAST_TAP_MS = 180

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
  private readonly sound: Sound
  private readonly fishingEl: HTMLElement
  private readonly fishingSpeakerEl: HTMLElement
  private readonly fishingHeadingEl: HTMLElement
  private readonly castEl: HTMLElement
  private readonly castCopyEl: HTMLElement
  private readonly castZonesEl: HTMLElement
  private readonly castNeedleEl: HTMLElement
  private readonly castLegendEl: HTMLElement
  private readonly castButtonEl: HTMLButtonElement
  private readonly waitingEl: HTMLElement
  private readonly biteRingEl: HTMLButtonElement
  private readonly waitCopyEl: HTMLElement
  private readonly fightEl: HTMLElement
  private readonly fightFishEl: HTMLElement
  private readonly fightNameEl: HTMLElement
  private readonly fightProgressEl: HTMLElement
  private readonly reelZoneEl: HTMLElement
  private readonly reelMarkerEl: HTMLElement
  private readonly fightHelpEl: HTMLElement
  private readonly stowEl: HTMLElement
  private readonly stowFishEl: HTMLElement
  private readonly stowCopyEl: HTMLElement
  private readonly soundToggleEl: HTMLButtonElement
  private readonly soundIconEl: HTMLElement
  private readonly soundStateEl: HTMLElement

  private sideMode: SideMode | null = null
  private message: { text: string; at: number } | null = null
  /** Какие направления удерживает человек прямо сейчас (клавиши и тач-стик). */
  private steerHeld: Record<SteerDir, boolean> = { up: false, down: false, left: false, right: false }
  /** Сила заброса 0..1; копится, пока удерживают пробел или кнопку. */
  private castPower = 0
  /** Идёт набор силы - стрелка идёт вверх, отпускание бросает. */
  private castHeld = false
  /** Момент последнего броска: защита от двойного броска одним нажатием. */
  private castReleasedAt = 0
  /** Момент нажатия: отличаем короткий бросок от набора силы. */
  private castPressedAt = 0
  /** Курс стрелки набора: 1 вверх, -1 вниз. */
  private castDir = 1
  /** Усилие вываживания -1..1, которое в последний раз записали в модель. */
  private reelCourse = 0
  /** Полосы шкалы уже построены? Строим один раз на лени. */
  private castZonesReady = false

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
    this.sound = new Sound()
    this.fishingEl = el('fishing')
    this.fishingSpeakerEl = el('fishing-speaker')
    this.fishingHeadingEl = el('fishing-heading')
    this.castEl = el('cast')
    this.castCopyEl = el('cast-copy')
    this.castZonesEl = el('cast-zones')
    this.castNeedleEl = el('cast-needle')
    this.castLegendEl = el('cast-legend')
    this.castButtonEl = el<HTMLButtonElement>('cast-button')
    this.waitingEl = el('waiting')
    this.biteRingEl = el<HTMLButtonElement>('bite-ring')
    this.waitCopyEl = el('wait-copy')
    this.fightEl = el('fight')
    this.fightFishEl = el('fight-fish')
    this.fightNameEl = el('fight-name')
    this.fightProgressEl = el('fight-progress')
    this.reelZoneEl = el('reel-zone')
    this.reelMarkerEl = el('reel-marker')
    this.fightHelpEl = el('fight-help')
    this.stowEl = el('stow')
    this.stowFishEl = el('stow-fish')
    this.stowCopyEl = el('stow-copy')
    this.soundToggleEl = el<HTMLButtonElement>('sound-toggle')
    this.soundIconEl = el('sound-icon')
    this.soundStateEl = el('sound-state')

    this.pinEl.innerHTML = ICONS.pin
    el('coin-icon').innerHTML = ICONS.coin
    el('hold-icon').innerHTML = ICONS.hold
    el('map-icon').innerHTML = ICONS.map
    el('lamp-icon').innerHTML = ICONS.lamp
    this.syncSoundButton()

    this.chart = new Chart(game, (islandId) => this.courseTo(islandId))

    game.onPhase(() => {
      this.message = null
      this.sideMode = null
      this.castHeld = false
      this.render()
    })
    game.onMsg((text) => this.announce(text))
    game.onCoins(() => this.renderHud())
    game.onEvent((event) => this.sound.play(event))

    this.wireSoundButton()
    this.wireCast()
    this.wireBiteRing()

    window.addEventListener('keydown', (event) => {
      this.onSteerKey(event, true)
      this.onKey(event)
    })
    window.addEventListener('keyup', (event) => {
      this.onSteerKey(event, false)
      // Отпускание пробела - бросок: кнопка ловит pointerup, клавиатура шлёт keyup.
      if (event.code === 'Space') this.releaseCast()
    })
    window.addEventListener('blur', () => this.clearSteer())
    this.wireTouchSteer()
    window.addEventListener('resize', () => {
      if (this.sideMode === 'hold') this.renderSide()
    })
    window.setInterval(() => this.game.writeSave(), this.game.tuning.autoSaveIntervalMs)

    this.render()
  }

  // ---------- Каждый кадр ----------

  tick(deltaSeconds: number) {
    this.chart.tick()
    this.advanceCast(deltaSeconds)
    // Модель обнуляет ввод в конце своего tick, поэтому удержание пишем заново каждый кадр.
    this.syncSteer()
    this.syncReel()
    this.renderHudTick()
    this.renderFishing()
    if (this.message && Date.now() - this.message.at >= MESSAGE_MS) {
      this.message = null
      this.renderCommand()
    }
  }

  /** Набор силы заброса: стрелка идёт вверх-вниз, пока удерживают пробел или кнопку. */
  private advanceCast(deltaSeconds: number) {
    if (!this.castHeld || this.game.phase !== 'casting') return
    let power = this.castPower + this.castDir * CAST_RAMP * deltaSeconds
    if (power >= 1) {
      power = 1
      this.castDir = -1
    } else if (power <= 0) {
      power = 0
      this.castDir = 1
    }
    this.castPower = power
  }

  /**
   * Удержания курса: `game.setInput` помнит только текущий кадр,
   * а `tick()` модели сбрасывает ввод, поэтому каждый кадр пишем все удерживаемые клавиши.
   */
  private syncSteer() {
    for (const dir of STEER_DIRS) {
      if (this.steerHeld[dir]) this.game.setInput(dir, true)
    }
  }

  /**
   * Вываживание: тянем (W/↑) или ослабляем (S/↓).
   * Сам `reel()` зовёт модель в своём tick - интерфейс только задаёт усилие.
   */
  private syncReel() {
    if (this.game.phase !== 'reeling') {
      if (this.reelCourse !== 0) {
        this.reelCourse = 0
        this.game.setReelNudge(0)
      }
      return
    }
    const up = this.steerHeld.up
    const down = this.steerHeld.down
    const course = (up ? 1 : 0) - (down ? 1 : 0)
    if (course !== this.reelCourse) this.reelCourse = course
    this.game.setReelNudge(course)
  }

  // ---------- Заброс ----------

  /** Кнопка звука: картинка, подпись и состояние переключателя. */
  private syncSoundButton() {
    const muted = this.sound.isMuted
    this.soundToggleEl.setAttribute('aria-pressed', String(!muted))
    this.soundIconEl.innerHTML = muted ? ICONS.soundOff : ICONS.sound
    this.soundStateEl.textContent = muted ? 'Без звука' : 'Звук'
    this.soundToggleEl.title = muted ? 'Звук выключен - нажми, чтобы включить' : 'Звук включён - нажми, чтобы выключить'
  }

  private wireSoundButton() {
    this.soundToggleEl.addEventListener('click', () => {
      this.sound.toggle()
      this.syncSoundButton()
    })
  }

  /**
   * Заброс: удержание кнопки или пробела копит силу, отпускание бросает.
   * Короткое нажатие - бросок в центр зелёной зоны: точный заброс без долгого удержания.
   */
  private wireCast() {
    this.castButtonEl.addEventListener('pointerdown', () => this.pressCast())
    this.castButtonEl.addEventListener('click', (event) => {
      // Клик приходит и после отпускания мыши, и от клавиатуры на кнопке.
      event.preventDefault()
      this.castTap()
    })
    window.addEventListener('pointerup', () => this.releaseCast())
    window.addEventListener('pointercancel', () => this.cancelCast())
  }

  /** Кольцо поклёвки: клик снимает секунду ожидания. */
  private wireBiteRing() {
    this.biteRingEl.addEventListener('click', () => {
      this.game.biteClick()
      this.renderFishing()
    })
  }

  private pressCast() {
    if (this.game.phase !== 'casting') return
    this.castHeld = true
    this.castPressedAt = Date.now()
    this.castPower = 0
    this.castDir = 1
  }

  private releaseCast() {
    if (!this.castHeld) return
    const tap = Date.now() - this.castPressedAt < CAST_TAP_MS
    this.castHeld = false
    this.throwCast(tap ? CAST_PERFECT : this.castPower)
  }

  private cancelCast() {
    if (!this.castHeld) return
    this.castHeld = false
    this.castPower = 0
  }

  private castTap() {
    if (this.castHeld) return
    this.throwCast(CAST_PERFECT)
  }

  /** Бросок снасти. Защита от двойного броска: отпускание и клик - одно нажатие. */
  private throwCast(power: number) {
    if (this.game.phase !== 'casting') return
    const now = Date.now()
    if (now - this.castReleasedAt < CAST_DEBOUNCE_MS) return
    this.castReleasedAt = now
    this.castPower = 0
    this.castHeld = false
    this.game.cast(Math.min(1, Math.max(0, power)))
    this.renderFishing()
  }

  /** Четыре полосы шкалы и расшивровка зон: строим один раз, лениво. */
  private buildCastScale() {
    if (this.castZonesReady) return
    this.castZonesReady = true
    const zones = DEFAULT_TUNING.castPowerZones
    const edges = [0, zones[0], zones[1], zones[2], 1]
    const kinds = ['bad', 'mid', 'good', 'bad']
    for (let i = 0; i < kinds.length; i++) {
      const band = document.createElement('div')
      band.className = `cast-zone ${kinds[i]}`
      band.style.flexGrow = String(edges[i + 1] - edges[i])
      this.castZonesEl.appendChild(band)
    }
    const legend: Array<[string, string]> = [
      ['bad', 'Красно: переброс или слабый заброс'],
      ['mid', 'Жёлто: обычный шанс'],
      ['good', 'Зелено: лучший шанс и редкая рыба'],
    ]
    for (const [kind, text] of legend) {
      const row = document.createElement('span')
      const swatch = document.createElement('i')
      swatch.className = kind
      row.append(swatch, document.createTextNode(text))
      this.castLegendEl.appendChild(row)
    }
  }

  // ---------- Рыбалка ----------

  /** Слой рыбалки: что показываем в каждой фазе заброса, поклёвки, вываживания и укладки. */
  private renderFishing() {
    const phase = this.game.phase
    const active = phase === 'casting' || phase === 'waiting' || phase === 'reeling' || phase === 'stowing'
    this.fishingEl.hidden = !active
    if (!active) {
      this.castEl.hidden = true
      this.waitingEl.hidden = true
      this.fightEl.hidden = true
      this.stowEl.hidden = true
      return
    }
    const titles: Record<string, [string, string]> = {
      casting: ['Заброс', this.islandName()],
      waiting: ['Поклёвка', this.islandName()],
      reeling: ['Вываживание', this.islandName()],
      stowing: ['Улов на борту', this.islandName()],
    }
    const [fishingSpeaker, fishingHeading] = titles[phase]
    this.fishingSpeakerEl.textContent = fishingSpeaker
    this.fishingHeadingEl.textContent = fishingHeading

    this.castEl.hidden = phase !== 'casting'
    if (phase === 'casting') {
      this.buildCastScale()
      this.castNeedleEl.style.left = `${(this.castPower * 100).toFixed(2)}%`
      this.castCopyEl.textContent = this.castHeld
        ? 'Отпусти - снасть уйдёт в воду.'
        : 'Удерживай Space или кнопку: стрелка ползёт вверх. Отпусти в зелёной зоне.'
    }

    this.waitingEl.hidden = phase !== 'waiting'
    if (phase === 'waiting') {
      this.waitCopyEl.textContent = `Клюёт. Кликай по кругу, чтобы сократить ожидание: ${Math.max(0, this.game.waitLeft).toFixed(1)} с.`
    }

    this.fightEl.hidden = phase !== 'reeling'
    if (phase === 'reeling') {
      const fish = this.game.hookedFish
      this.fightFishEl.innerHTML = fish ? fishSvg(fish) : ''
      this.fightFishEl.classList.toggle('rare', !!fish && fish.price >= 40)
      this.fightNameEl.textContent = fish?.name ?? 'Рыба'
      this.fightProgressEl.textContent = `${Math.round(this.game.reelProgress * 100)}%`
      const zone = this.game.reelSafeZone()
      this.reelZoneEl.style.left = `${((0.5 - zone / 2) * 100).toFixed(2)}%`
      this.reelZoneEl.style.width = `${(zone * 100).toFixed(2)}%`
      const tension = this.game.reelTension
      this.reelMarkerEl.style.left = `${(tension * 100).toFixed(2)}%`
      this.reelMarkerEl.classList.toggle('off', Math.abs(tension - 0.5) > zone / 2)
      this.fightHelpEl.textContent = 'W или ↑ тянут, S или ↓ ослабляют. Держи маркер в светлой зоне.'
    }

    this.stowEl.hidden = phase !== 'stowing'
    if (phase === 'stowing') {
      const landed = this.game.landedFish
      const fish = landed ? this.game.fishById(landed) : undefined
      this.stowFishEl.innerHTML = fish ? fishSvg(fish) : ''
      this.stowFishEl.classList.toggle('rare', !!fish && fish.price >= 40)
      this.stowCopyEl.textContent = fish ? `${fish.name} на борту. В трюм или обратно в воду?` : 'Улов на борту.'
    }
  }

  /** Решение по пойманной рыбе: в трюм или обратно в воду. */
  private stowCatch() {
    if (!this.game.stow()) this.announce('Трюм полон. Отбракуйте что-то или вернитесь домой.')
    this.render()
  }

  private dropCatch() {
    this.game.releaseFish()
    this.render()
  }

  // ---------- Отрисовка ----------

  private render() {
    this.viewport.classList.toggle('lost', this.game.phase === 'lost')
    this.renderHud()
    this.renderCommand()
    // Слой рыбалки едет за фазой: без него он остался бы висеть с прошлой фазы.
    this.renderFishing()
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
    if (!this.game.autoPilot && (phase === 'sailing' || phase === 'night')) {
      // Ручной курс: цели нет, зато виден компасный курс лодки - нос смотрит туда же.
      this.routeEl.hidden = false
      this.destinationEl.textContent = 'Ручной курс'
      this.bearingEl.textContent = headingDeg(boat.angle)
    } else {
      const target = this.targetIsland() ?? this.game.destinationIsland()
      if ((phase === 'sailing' || phase === 'night') && target) {
        this.routeEl.hidden = false
        this.destinationEl.textContent = target.name
        this.bearingEl.textContent = bearing(boat.x, boat.y, target.x, target.y)
      } else {
        this.routeEl.hidden = true
      }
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

  /** Тумблер автопилота. Текст кнопки называет действие, поэтому работает и на тач. */
  private toggleAutoPilot() {
    this.game.setAutoPilot(!this.game.autoPilot)
    this.render()
  }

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
          copy: this.game.autoPilot
            ? 'Автопилот ведёт лодку к острову. Клавиши WASD или стрелки берут курс вручную, отпустишь - автопилот снова поведёт. К причалу можно вернуться в любой момент.'
            : 'Ручной курс: лодка плывёт туда, куда держишь WASD или стрелку, отпустишь - встанет. Подойди к любому острову - причалишь. Клавиша P возвращает автопилот.',
          actions: [
            { label: 'Заброс', kind: 'primary', shortcut: 'E', run: () => this.beginFishing() },
            {
              label: this.game.autoPilot ? 'Выключить автопилот' : 'Включить автопилот',
              shortcut: 'P',
              run: () => this.toggleAutoPilot(),
            },
            { label: 'Вернуться к причалу', kind: 'danger', run: () => this.game.dock() },
            { label: 'Трюм', run: () => this.toggleSide('hold') },
          ],
        }
      case 'casting':
        return {
          speaker: 'Заброс',
          heading: where,
          copy: 'Удерживай кнопку или пробел - стрелка силы ползёт вверх. Отпусти в зелёной зоне: шанс выше и рыба крупнее.',
          actions: [
            { label: 'Домой', kind: 'danger', run: () => this.game.dock() },
          ],
        }
      case 'waiting':
        return {
          speaker: 'Поклёвка',
          heading: where,
          copy: 'Крути кольцо - каждый клик снимает секунду ожидания. Дождёшься сама - поклёвка начнётся всё равно.',
          actions: [
            { label: 'Домой', kind: 'danger', run: () => this.game.dock() },
          ],
        }
      case 'reeling':
        return {
          speaker: 'Вываживание',
          heading: where,
          copy: 'Держи маркер в светлой зоне: W или ↑ тянут, S или ↓ ослабляют. Вне зоны рыба рвёт леску.',
          actions: [
            { label: 'Домой', kind: 'danger', run: () => this.game.dock() },
          ],
        }
      case 'stowing':
        return {
          speaker: 'Улов на борту',
          heading: where,
          copy: 'Рыба в лодке: в трюм или обратно в воду.',
          actions: [
            { label: 'В трюм', kind: 'primary', shortcut: 'E', run: () => this.stowCatch() },
            { label: 'В воду', run: () => this.dropCatch() },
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
          copy: this.game.autoPilot
            ? 'Фонарь тратится каждую секунду. Отпусти клавиши - автопилот сам поведёт лодку к маяку. Дойти надо, пока горит свет.'
            : 'Ручной курс: держи WASD или стрелку, отпустишь - лодка встанет во тьме. Дойди до маяка, пока фонарь горит: чужой причал ночь прервёт. Клавиша P возвращает автопилот.',
          actions: [
            {
              label: this.game.autoPilot ? 'Выключить автопилот' : 'Включить автопилот',
              shortcut: 'P',
              run: () => this.toggleAutoPilot(),
            },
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

  /** Начать заброс с причала или с воды: модель решает, можно ли сейчас ловить. */
  private beginFishing() {
    if (!this.game.beginCast()) this.announce('Забрасывать можно у острова или в море на ходу.')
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
    if (event.code === 'KeyP') {
      // Тумблер автопилота: работает только там, где лодкой правят.
      if (this.game.phase === 'sailing' || this.game.phase === 'night') {
        this.toggleAutoPilot()
        event.preventDefault()
      }
      return
    }
    if (event.code === 'KeyE' && !this.chart.opened) {
      const button = this.actionsEl.querySelector<HTMLButtonElement>('.action:not([disabled])')
      if (button) {
        button.click()
        event.preventDefault()
      }
    }
    if (event.code === 'Space') {
      event.preventDefault()
      // Повторное keydown при удержании пробела шлёт браузер - на силу он влиять не должен.
      if (!event.repeat) this.pressCast()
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

/** Компасный курс лодки в градусах: 0 - нос вверх, отсчёт по часовой. */
function headingDeg(angle: number): string {
  const deg = Math.round(((angle * 180) / Math.PI + 360) % 360)
  return `${String(deg).padStart(3, '0')}°`
}

function bearing(fromX: number, fromY: number, toX: number, toY: number): string {
  const angle = Math.atan2(toY - fromY, toX - fromX)
  const index = Math.round(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8
  return ARROWS[index]
}