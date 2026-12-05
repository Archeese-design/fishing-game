/**
 * Чистая модель игры «Рыбалка».
 * Правила здесь без Phaser и без DOM: хранилище и генератор случайности инжектируются,
 * поэтому тесты могут прогонять сценарии детерминированно.
 * Все сущности, которые попадают в сохранение, имеют стабильные строковые ID.
 */

import { SHORE_GAP, WORLD_H, WORLD_W, blockedByIsland, clamp, islandGap, islandRadius, shorePoint } from './terrain';

export type Phase =
  | 'dock'
  | 'sailing'
  | 'casting'
  | 'waiting'
  | 'reeling'
  | 'stowing'
  | 'market'
  | 'night'
  | 'lost';

/**
 * События модели - для звука и анимаций в интерфейсе.
 * Модель не знает ни WebAudio, ни DOM: она только сообщает, что произошло.
 */
export type GameEvent =
  | 'set-sail'
  | 'cast-red' | 'cast-yellow' | 'cast-green'
  | 'bite' | 'landed' | 'escaped'
  | 'sold' | 'upgrade' | 'discard'
  | 'night' | 'lighthouse' | 'lost';

export type FishId = string;
export type IslandId = string;
export type UpgradeId = string;
export type GroundId = string;

/** Направление ручного курса лодки: клавиши и тач-стик передают его в модель. */
export type SteerDir = 'up' | 'down' | 'left' | 'right';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Рыба: id, имя, цена за штуку, размер в клетках трюма, шанс уловить, сложность вываживания, ночная. */
export interface Fish {
  id: FishId;
  name: string;
  price: number;
  width: number;
  height: number;
  catchChance: number;
  difficulty: number;
  nightOnly: boolean;
}

export interface Island {
  id: IslandId;
  name: string;
  x: number;
  y: number;
  /** Точки ловли вокруг острова. */
  spots: number;
  /** Максимум выгодных покупателей на острове. */
  maxSellers: number;
  home: boolean;
}

export interface Ground {
  id: GroundId;
  island: IslandId;
  /** Рыбы, которые водятся на этом грунте. */
  fish: FishId[];
  depth: 'shallow' | 'deep';
}

export interface Upgrade {
  id: UpgradeId;
  name: string;
  kind: 'boat' | 'rod' | 'reel' | 'bait';
  cost: number;
  effect: string; // человекочитаемое описание для UI
  value: number; // числовое влияние на модель
  /** Для катушки - ширина зоны вываживания, для удочки - дистанция заброса и т.д. */
  applies: string[];
}

export interface Tune {
  lampDrain: number; // процент заряда в секунду ночью
  lampStart: number; // стартовый заряд фонаря
  nightTarget: IslandId; // остров с маячком
  holdCols: number;
  holdRows: number;
  castPowerZones: [number, number, number]; // красная / жёлтая / зелёная границы (0..1)
  castPerfectBonus: number; // бонус к шансу улова при зелёной зоне
  biteClickReduction: number; // снижение ожидания на один клик
  biteWaitSeconds: number; // базовое ожидание поклёвки, сек
  biteWaitPerDifficulty: number; // прибавка ожидания за сложность рыбы, сек
  reelSafeZoneWidth: number; // базовая ширина безопасной зоны вываживания (0..1)
  reelGain: number; // прогресс вытаскивания в секунду, пока маркер в зоне
  reelLoss: number; // потеря прогресса в секунду, когда маркер вне зоны
  reelEscapeScale: number; // шанс схода рыбы за секунду вне зоны, множитель к сложности
  reelNudgeSpeed: number; // скорость маркера от клавиши игрока (0..1 в секунду)
  reelTensionSpeed: number; // базовая скорость рыбацкого рывка (0..1 в секунду)
  reelDriftSwitch: number; // шанс сменить направление рывка за секунду
  sailSpeed: number;
  autoSaveIntervalMs: number;
}

export const DEFAULT_TUNING: Tune = {
  // 0.45%/с при старте 100 - около 3.7 минуты ночи (по доку: фонарь на 3-5 минут)
  lampDrain: 0.45,
  lampStart: 100,
  nightTarget: 'lighthouse',
  holdCols: 6,
  holdRows: 4,
  castPowerZones: [0.30, 0.60, 0.85],
  castPerfectBonus: 0.40,
  biteClickReduction: 1.5,
  biteWaitSeconds: 2.5,
  biteWaitPerDifficulty: 0.35,
  reelSafeZoneWidth: 0.25,
  reelGain: 0.34,
  reelLoss: 0.5,
  reelEscapeScale: 0.12,
  reelNudgeSpeed: 1.5,
  reelTensionSpeed: 0.9,
  reelDriftSwitch: 0.8,
  sailSpeed: 120,
  autoSaveIntervalMs: 10000,
};

export const UPGRADES: Record<UpgradeId, Upgrade> = {
  boatHold: {
    id: 'boatHold', name: 'Большой трюм', kind: 'boat', cost: 150,
    effect: '+1 строка в трюме', value: 1, applies: ['holdRows'],
  },
  rodReach: {
    id: 'rodReach', name: 'Длинная удочка', kind: 'rod', cost: 100,
    effect: 'Заброс дальше', value: 5, applies: ['castDistance'],
  },
  reelSpeed: {
    id: 'reelSpeed', name: 'Быстрая катушка', kind: 'reel', cost: 120,
    effect: 'Широкая зона вываживания', value: 8, applies: ['reelSafeZone'],
  },
  baitNight: {
    id: 'baitNight', name: 'Ночная приманка', kind: 'bait', cost: 200,
    effect: '+ шанс ночной рыбы', value: 15, applies: ['nightOdds'],
  },
};

export const FISH: Record<FishId, Fish> = {
  perch: { id: 'perch', name: 'Окунь', price: 8, width: 1, height: 1, catchChance: 0.6, difficulty: 2, nightOnly: false },
  pike: { id: 'pike', name: 'Щука', price: 20, width: 2, height: 1, catchChance: 0.35, difficulty: 5, nightOnly: false },
  bream: { id: 'bream', name: 'Плотва', price: 6, width: 1, height: 1, catchChance: 0.7, difficulty: 1, nightOnly: false },
  catfish: { id: 'catfish', name: 'Сом', price: 45, width: 2, height: 2, catchChance: 0.15, difficulty: 8, nightOnly: false },
  nightperch: { id: 'nightperch', name: 'Ночной окунь', price: 12, width: 1, height: 1, catchChance: 0.4, difficulty: 3, nightOnly: true },
  moonfish: { id: 'moonfish', name: 'Лунная рыба', price: 60, width: 1, height: 2, catchChance: 0.1, difficulty: 10, nightOnly: true },
};

export const ISLANDS: Record<IslandId, Island> = {
  harbor: { id: 'harbor', name: 'Старый причал', x: 300, y: 300, spots: 4, maxSellers: 1, home: true },
  reef: { id: 'reef', name: 'Риф', x: 1800, y: 900, spots: 3, maxSellers: 2, home: false },
  deepwater: { id: 'deepwater', name: 'Глубины', x: 700, y: 2400, spots: 2, maxSellers: 2, home: false },
  lighthouse: { id: 'lighthouse', name: 'Остров маяка', x: 3400, y: 1100, spots: 2, maxSellers: 1, home: false },
};

export const GROUNDS: Record<GroundId, Ground> = {
  harborShallows: { id: 'harborShallows', island: 'harbor', fish: ['perch', 'bream'], depth: 'shallow' },
  reefEdge: { id: 'reefEdge', island: 'reef', fish: ['pike', 'perch'], depth: 'deep' },
  deepHole: { id: 'deepHole', island: 'deepwater', fish: ['catfish', 'pike'], depth: 'deep' },
  lighthouseRocks: { id: 'lighthouseRocks', island: 'lighthouse', fish: ['nightperch', 'moonfish'], depth: 'deep' },
};

/** Экземпляр выловленной рыбы в трюме. */
export interface StowedFish {
  fishId: FishId;
  /** Когда поймано (ms от начала игры, только для порядка). */
  caughtAt: number;
}

/** Состояние трюма: cellules - индексы (col,row) -> StowedFish или null. */
export interface Hold {
  cols: number;
  rows: number;
  cells: (StowedFish | null)[][];
}

/** Элемент улова для интерфейса: рыба и её верхняя левая клетка в сетке. */
export interface HoldItem {
  col: number;
  row: number;
  fish: Fish;
}

export function makeHold(cols: number, rows: number): Hold {
  return { cols, rows, cells: Array.from({ length: cols }, () => Array(rows).fill(null)) };
}

export function holdFree(hold: Hold): number {
  let free = 0;
  for (const col of hold.cells) for (const cell of col) if (!cell) free += 1;
  return free;
}

/** Текст итога заброса: три зоны различаются словами, перелёт - особым случаем. */
function zoneMessage(zone: 'red' | 'yellow' | 'green', overcast: boolean): string {
  if (overcast) return 'Переброс. Снасть легла слишком близко.';
  if (zone === 'red') return 'Слабый заброс. Рыба на крючке.';
  if (zone === 'yellow') return 'Неплохой заброс.';
  return 'Точный заброс!';
}

export interface MarketOffer {
  island: IslandId;
  fishId: FishId;
  price: number;
  /** true если выгодно продать на этом острове (не на родине). */
  goodBuyer: boolean;
}

/** Результат заброса: какая зона, поймана ли рыба, какая. */
export interface CastResult {
  zone: 'red' | 'yellow' | 'green';
  power: number; // 0..1
  caught: FishId | null;
  fish: Fish | null;
}

export interface ReelResult {
  /** true - бой продолжается, false - рыба уже выловлена или сошла. */
  fighting: boolean;
  landed: boolean;
  fishId: FishId | null;
  /** Позиция маркера натяжения (0..1). */
  tension: number;
  /** Прогресс вытаскивания (0..1). */
  progress: number;
}

export interface SellResult {
  coins: number;
  sold: { fishId: FishId; price: number }[];
}

export interface BuyResult {
  ok: boolean;
  upgrade?: Upgrade;
  reason?: string;
}

export interface PlayerMoney {
  coins: number;
}

export interface Lamp {
  charge: number; // 0..100
  on: boolean;
}

export interface Boat {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  atSea: boolean;
}

export interface GameState {
  version: number;
  phase: Phase;
  money: PlayerMoney;
  hold: Hold;
  lamp: Lamp;
  boat: Boat;
  island: IslandId; // текущий остров (домашний причал)
  /** Автопилот ведёт лодку сам. Выключен - курс только от клавиш и тач-стика. */
  autoPilot: boolean;
  discovered: IslandId[];
  ownedUpgrades: UpgradeId[];
  nightTargetReached: boolean;
  /** Рыба, зацепившаяся после заброса (до вываживания). */
  hooked: FishId | null;
  /** Остаток ожидания поклёвки, сек: клики по кругам его сокращают. */
  waitLeft: number;
  /** Выловленная рыба ждёт укладки в трюм (фаза stowing). */
  landedFish: FishId | null;
  /** Из какой фазы начали рыбалку: туда возвращаемся после укладки или отпускания. */
  fishingFrom: Phase | null;
  /** Прогресс вытаскивания рыбы (0..1): растёт в безопасной зоне, падает вне её. */
  reelProgress: number;
  /** Позиция маркера натяжения (0..1): рывай рыбы против курса игрока. */
  reelTension: number;
  /** Текущее направление рывка рыбы (-1..1). */
  reelDrift: number;
  lastSavedAt: number;
}

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'fishing-save-v1';

export function newGameState(): GameState {
  return {
    version: SAVE_VERSION,
    phase: 'dock',
    money: { coins: 50 },
    hold: makeHold(DEFAULT_TUNING.holdCols, DEFAULT_TUNING.holdRows),
    lamp: { charge: DEFAULT_TUNING.lampStart, on: false },
    boat: { x: ISLANDS.harbor.x, y: ISLANDS.harbor.y, vx: 0, vy: 0, angle: 0, atSea: false },
    island: 'harbor',
    autoPilot: true,
    discovered: ['harbor'],
    ownedUpgrades: [],
    nightTargetReached: false,
    hooked: null,
    waitLeft: 0,
    landedFish: null,
    fishingFrom: null,
    reelProgress: 0,
    reelTension: 0.5,
    reelDrift: 0,
    lastSavedAt: Date.now(),
  };
}

/** Простой детерминированный генератор (mulberry32) для тестов и синхронной игры. */
export class SimpleRandom {
  private seed: number;
  constructor(seed: number) { this.seed = seed >>> 0; }
  next(): number {
    this.seed = (this.seed + 0x6D2B79F5) | 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 1);
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
  }
  /** Случайное целое в [min, max]. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  /** true с вероятностью p (0..1). */
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(items: T[]): T {
    return items[this.int(0, items.length - 1)];
  }
}

export interface GameDependencies {
  random: SimpleRandom;
  storage: StorageLike;
  now: () => number;
}

export class Game {
  private state: GameState;
  private deps: GameDependencies;
  /** Удержанные направления ручного курса (клавиатура и тач-стик). */
  private input: Record<SteerDir, boolean> = { up: false, down: false, left: false, right: false };
  /** Курс игрока в текущем кадре боя; сбрасывается в `tick`, в сохранение не идёт. */
  private reelNudge = 0;
  /**
   * С какого острова ушла лодка при ручном курсе. Нужен, чтобы сразу после
   * отплытия она не причалила обратно к тому же берегу. В сохранение не идёт:
   * прибытие перезаписывает его.
   */
  private freeSailFrom: IslandId | null = null;
  /** Слушатели фаз (ui.ts подписывается на них). */
  private onPhaseChange: Array<(phase: Phase, prev: Phase) => void> = [];
  private onMessage: Array<(text: string) => void> = [];
  private onCoinsChange: Array<(coins: number) => void> = [];
  /** Слушатели событий (звук и вспышки в интерфейсе). */
  private onEventChange: Array<(event: GameEvent) => void> = [];

  constructor(deps: GameDependencies, initial?: Partial<GameState>) {
    this.deps = deps;
    const loaded = this.tryLoad();
    this.state = loaded ? loaded : newGameState();
    if (initial) Object.assign(this.state, initial);
    this.state.lastSavedAt = this.deps.now();
  }

  /** Подписка на смену фазы. */
  onPhase(cb: (phase: Phase, prev: Phase) => void) { this.onPhaseChange.push(cb); }
  onMsg(cb: (text: string) => void) { this.onMessage.push(cb); }
  onCoins(cb: (coins: number) => void) { this.onCoinsChange.push(cb); }
  /** Подписка на события модели: звук, вспышки, подсказки. */
  onEvent(cb: (event: GameEvent) => void) { this.onEventChange.push(cb); }

  private emitPhase(prev: Phase) {
    for (const cb of this.onPhaseChange) cb(this.state.phase, prev);
  }
  private emitEvent(event: GameEvent) { for (const cb of this.onEventChange) cb(event); }
  private emitMsg(text: string) { for (const cb of this.onMessage) cb(text); }
  private emitCoins() { for (const cb of this.onCoinsChange) cb(this.state.money.coins); }

  // ---------- Сохранение / загрузка ----------

  private tryLoad(): GameState | null {
    try {
      const raw = this.deps.storage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== SAVE_VERSION) return null;
      // defensive: пересобираем известные ключи
      return {
        version: SAVE_VERSION,
        phase: this.validPhase(parsed.phase) ? parsed.phase : 'dock',
        money: { coins: typeof parsed.money?.coins === 'number' ? parsed.money.coins : 50 },
        hold: this.validHold(parsed.hold) ? parsed.hold : makeHold(DEFAULT_TUNING.holdCols, DEFAULT_TUNING.holdRows),
        lamp: { charge: typeof parsed.lamp?.charge === 'number' ? parsed.lamp.charge : DEFAULT_TUNING.lampStart, on: !!parsed.lamp?.on },
        boat: {
          x: typeof parsed.boat?.x === 'number' ? parsed.boat.x : ISLANDS.harbor.x,
          y: typeof parsed.boat?.y === 'number' ? parsed.boat.y : ISLANDS.harbor.y,
          vx: 0, vy: 0, angle: 0, atSea: false,
        },
        island: ISLANDS[parsed.island as IslandId] ? parsed.island : 'harbor',
        autoPilot: parsed.autoPilot !== false,
        discovered: Array.isArray(parsed.discovered) ? parsed.discovered.filter((i: string) => ISLANDS[i as IslandId]) : ['harbor'],
        ownedUpgrades: Array.isArray(parsed.ownedUpgrades) ? parsed.ownedUpgrades.filter((u: string) => UPGRADES[u as UpgradeId]) : [],
        nightTargetReached: !!parsed.nightTargetReached,
        hooked: typeof parsed.hooked === 'string' && FISH[parsed.hooked as FishId] ? parsed.hooked : null,
        waitLeft: typeof parsed.waitLeft === 'number' && parsed.waitLeft > 0 ? parsed.waitLeft : 0,
        landedFish: typeof parsed.landedFish === 'string' && FISH[parsed.landedFish as FishId] ? parsed.landedFish : null,
        fishingFrom: this.validPhase(parsed.fishingFrom) ? parsed.fishingFrom : null,
        reelProgress: this.num(parsed.reelProgress, 0),
        reelTension: this.num(parsed.reelTension, 0.5),
        reelDrift: this.num(parsed.reelDrift, 0),
        lastSavedAt: this.deps.now(),
      };
    } catch {
      // битый или чужой сейв - чистый старт, не роняем игру
      return null;
    }
  }

  private validPhase(p: unknown): p is Phase {
    return typeof p === 'string' && ['dock','sailing','casting','waiting','reeling','stowing','market','night','lost'].includes(p as Phase);
  }
  private validHold(h: unknown): h is Hold {
    if (!h || typeof h !== 'object') return false;
    const hh = h as Hold;
    return typeof hh.cols === 'number' && typeof hh.rows === 'number' && Array.isArray(hh.cells);
  }
  /** Число из сейва или запасное значение: битый сейв не должен ломать игру. */
  private num(v: unknown, fallback: number): number {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }

  private save() {
    this.state.lastSavedAt = this.deps.now();
    try {
      this.deps.storage.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch {
      // хранилище заблокировано - игра продолжается в рамках сессии
    }
  }

  /** Сохранить явно (после значимого действия и по таймеру из ui.ts). */
  writeSave() { this.save(); }

  // ---------- Геттеры ----------

  get phase() { return this.state.phase; }
  get money() { return this.state.money.coins; }
  get hold() { return this.state.hold; }
  get lamp() { return this.state.lamp; }
  get boat() { return this.state.boat; }
  get island() { return this.state.island; }
  get discovered() { return [...this.state.discovered]; }
  get ownedUpgrades() { return [...this.state.ownedUpgrades]; }
  get nightTargetReached() { return this.state.nightTargetReached; }
  /** Автопилот ведёт лодку сам. Выключен - курс только от клавиш и тач-стика. */
  get autoPilot() { return this.state.autoPilot; }
  /** Остаток ожидания поклёвки, сек (0 - пора вываживать). */
  get waitLeft() { return this.state.waitLeft; }
  /** Выловленная рыба ждёт укладки в трюм. */
  get landedFish() { return this.state.landedFish; }
  /** Рыба на крючке прямо сейчас. */
  get hookedFish(): Fish | null {
    return this.state.hooked ? FISH[this.state.hooked] ?? null : null;
  }
  /** Прогресс вытаскивания (0..1): 1 - рыба в лодке. */
  get reelProgress() { return this.state.reelProgress; }
  /** Позиция маркера натяжения (0..1) на шкале боя. */
  get reelTension() { return this.state.reelTension; }
  get tuning() { return DEFAULT_TUNING; }

  /** Ширина безопасной зоны вываживания (0..1): база плюс улучшение катушки. */
  reelSafeZone(): number {
    const base = DEFAULT_TUNING.reelSafeZoneWidth;
    const bonus = this.hasUpgrade('reelSpeed') ? 0.08 : 0;
    return clamp(base + bonus, 0.05, 1);
  }

  currentIsland(): Island | undefined { return ISLANDS[this.state.island]; }

  /** Ручной курс:direction удерживается (true) или отпущена (false). */
  setInput(direction: SteerDir, active: boolean) {
    this.input[direction] = active;
  }

  /**
   * Включить или выключить автопилот. При выключении лодка без удержанного
   * направления стоит на месте: автопилот больше не выбирает цель за игрока.
   */
  setAutoPilot(on: boolean) {
    if (this.state.autoPilot === on) return;
    this.state.autoPilot = on;
    this.emitMsg(on ? 'Автопилот включён.' : 'Автопилот выключен. Курс только на клавишах.');
    this.writeSave();
  }

  /**
   * Курс в бою: -1 - отдавать шнур, +1 - тянуть на себя.
   * Он не сохраняется: интерфейс пишет его каждый кадр, а `tick` обнуляет,
   * поэтому залипшая клавиша не может зажать маркер у края шкалы.
   */
  setReelNudge(course: number) {
    this.reelNudge = Math.max(-1, Math.min(1, course));
  }

  /**
   * Остров, к которому лодка идёт сейчас: ночью - маяк, в плавании - выбранный остров.
   * null, когда лодка стоит и автопилоту некуда идти.
   */
  destinationIsland(): Island | null {
    if (!this.state.autoPilot) return null;
    if (this.state.phase === 'night') {
      return ISLANDS[this.tuning.nightTarget] ?? null;
    }
    if (this.state.phase === 'sailing') {
      return this.currentIsland() ?? null;
    }
    return null;
  }
  upgradeById(id: UpgradeId): Upgrade | undefined { return UPGRADES[id]; }
  fishById(id: FishId): Fish | undefined { return FISH[id]; }
  groundsFor(island: IslandId): Ground[] {
    return Object.values(GROUNDS).filter(g => g.island === island);
  }

  // ---------- Фазы: причал ----------

  /**
   * Начать вылазку на остров. Курс можно задать на любой остров карты:
   * «открытым» он становится по прибытии, иначе с причала не уйти никогда.
   */
  departTo(islandId: IslandId): boolean {
    if (this.state.phase !== 'dock') return false;
    const target = ISLANDS[islandId];
    if (!target) return false;
    this.freeSailFrom = this.state.island;
    this.state.island = islandId;
    this.state.boat.atSea = true;
    this.setPhase('sailing');
    this.emitEvent('set-sail');
    this.emitMsg(`Курс на ${target.name}.`);
    this.writeSave();
    return true;
  }

  /** Вернуться на причал. */
  dock() {
    if (this.state.phase === 'dock') return;
    this.state.boat.atSea = false;
    this.state.island = 'harbor';
    this.teleportHome();
    this.setPhase('dock');
    this.emitMsg('Вернулись к причалу.');
    this.writeSave();
  }

  /** Мгновенно поставить лодку к берегу причала: модель и карта не расходятся. */
  private teleportHome() {
    const home = ISLANDS.harbor;
    const [x, y] = shorePoint(home.id, home.x, home.y, islandRadius(home), this.state.boat.x, this.state.boat.y);
    this.state.boat.x = x;
    this.state.boat.y = y;
    this.state.boat.vx = 0;
    this.state.boat.vy = 0;
  }

  /** Открыть остров как обнаруженный. */
  discover(islandId: IslandId) {
    if (ISLANDS[islandId] && !this.state.discovered.includes(islandId)) {
      this.state.discovered.push(islandId);
      this.writeSave();
    }
  }

  private setPhase(next: Phase) {
    const prev = this.state.phase;
    if (prev === next) return;
    this.state.phase = next;
    this.emitPhase(prev);
  }

  // ---------- Заброс ----------

  /**
   * Начало заброса: модель входит в фазу набора силы.
   * Силу набирает интерфейс (удержание), модель только фиксирует намерение.
   * false - забрасывать негде: в пути, в бою или уже на причале-рынке.
   */
  beginCast(): boolean {
    const from = this.state.phase;
    if (from !== 'dock' && from !== 'sailing') return false;
    this.state.fishingFrom = from;
    this.setPhase('casting');
    return true;
  }

  cast(power: number): CastResult {
    if (
      this.state.phase !== 'dock' &&
      this.state.phase !== 'sailing' &&
      this.state.phase !== 'casting'
    ) {
      // заброс возможен только на стоянке у острова
      throw new Error('Cast outside fishing spot');
    }
    // набор силы - отдельная фаза: возвращаемся туда, откуда заброс начинали
    const from = this.state.phase === 'casting' ? this.state.fishingFrom ?? 'dock' : this.state.phase;
    const zones = DEFAULT_TUNING.castPowerZones;
    // Перелёт считаем красной зоной: снасть легла дальше точки ловли.
    const overcast = power >= zones[2];
    let zone: 'red' | 'yellow' | 'green';
    if (power < zones[0] || overcast) zone = 'red';
    else if (power < zones[1]) zone = 'yellow';
    else zone = 'green';

    const ground = this.groundsFor(this.state.island)[0];
    const pool = ground ? ground.fish : Object.keys(FISH);
    const fishDef = this.pickFish(pool, zone);
    if (!fishDef) return { zone, power, caught: null, fish: null };

    let chance = fishDef.catchChance;
    if (zone === 'green') chance = Math.min(1, chance + DEFAULT_TUNING.castPerfectBonus);
    // красная зона снижает шанс вдвое, но на своей отмели рыба клюёт и на слабый заброс
    else if (zone === 'red' && this.state.island !== 'harbor') chance *= 0.5;

    const caught = this.deps.random.chance(chance) ? fishDef.id : null;
    // зацепленную рыбу храним в состоянии, чтобы вываживание и сохранение не теряли её
    this.state.hooked = caught;
    this.state.fishingFrom = from;
    this.emitEvent(zone === 'green' ? 'cast-green' : zone === 'yellow' ? 'cast-yellow' : 'cast-red');
    if (caught) {
      this.state.waitLeft = this.biteWaitFor(fishDef);
      this.setPhase('waiting');
      this.emitMsg(`${zoneMessage(zone, overcast)} Клюёт: ${fishDef.name}.`);
    } else {
      this.state.waitLeft = 0;
      this.setPhase(from);
      this.emitMsg(`${zoneMessage(zone, overcast)} Рыба не клюёт.`);
    }
    this.writeSave();
    return { zone, power, caught, fish: caught ? fishDef : null };
  }

  /**
   * Рыба с грунта: в жёлтой и красной зоне тянет по общему шансу улова,
   * в зелёной - наоборот, к редкой (малый catchChance) и крупной.
   * Поэтому точный заброс заметно чаще выводит на ценную рыбу.
   */
  private pickFish(pool: FishId[], zone: 'red' | 'yellow' | 'green'): Fish | null {
    const fishes = pool.map(id => FISH[id]).filter(Boolean);
    if (fishes.length === 0) return null;
    if (fishes.length === 1) return fishes[0];
    const weights = fishes.map(fish =>
      zone === 'green'
        ? (1 - fish.catchChance + 0.15) * (1 + fish.difficulty / 10)
        : fish.catchChance,
    );
    const total = weights.reduce((sum, w) => sum + w, 0);
    let roll = this.deps.random.next() * total;
    for (let i = 0; i < fishes.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return fishes[i];
    }
    return fishes[fishes.length - 1];
  }

  /** Ожидание поклёвки: база плюс сложность рыбы. */
  private biteWaitFor(fish: Fish): number {
    return DEFAULT_TUNING.biteWaitSeconds + fish.difficulty * DEFAULT_TUNING.biteWaitPerDifficulty;
  }

  // ---------- Ожидание поклёвки ----------

  /**
   * Клик по кругу сокращает время ожидания.
   * Возвращает true, если клик довёл ожидание до нуля и поклёвка уже началась.
   */
  biteClick(): boolean {
    if (this.state.phase !== 'waiting') return false;
    this.state.waitLeft -= DEFAULT_TUNING.biteClickReduction;
    if (this.state.waitLeft > 0) return false;
    this.state.waitLeft = 0;
    this.startBite();
    return true;
  }

  /** Перейти к вываживанию (по окончании ожидания или по кликам). */
  private startBite() {
    this.setPhase('reeling');
    this.emitEvent('bite');
    this.emitMsg('Поклёвка! Вываживай.');
    // бой начинается с чистого листа: прогресс и маркер натяжения сброшены
    this.state.reelProgress = 0;
    this.state.reelTension = 0.5;
    this.state.reelDrift = 0;
    this.reelNudge = 0;
    this.writeSave();
  }

  // ---------- Вываживание ----------

  /**
   * Шаг вываживания: `nudge` - курс игрока (-1..1, тянуть на себя/отдавать), `dt` - секунды.
   * Маркер натяжения гуляет по шкале: рыба тянет в свою сторону, игрок - в свою.
   * Пока маркер в целевой зоне, прогресс растёт; вне зоны падает и есть шанс срыва.
   * Возвращается каждый кадр - интерфейс рисует по нему шкалу боя.
   */
  reel(nudge: number, deltaSeconds: number): ReelResult {
    // длинный кадр (например, после сворачивания) не должен прыгать через весь бой
    const dt = Math.max(0, Math.min(deltaSeconds, 0.05));
    if (this.state.phase !== 'reeling') {
      return { fighting: false, landed: false, fishId: null, tension: 0, progress: 0 };
    }
    const hooked = this.state.hooked;
    const fish = hooked ? FISH[hooked] : null;
    const difficulty = fish ? fish.difficulty : 4;
    const escapeChance = fish ? clamp(fish.difficulty / 12, 0.15, 0.9) : 0.5;

    // рыба меняет сторону рывка в случайный момент - держать одну клавишу недостаточно
    if (this.deps.random.chance(DEFAULT_TUNING.reelDriftSwitch * dt)) {
      this.state.reelDrift = this.deps.random.next() * 2 - 1;
    }
    const driftSpeed = DEFAULT_TUNING.reelTensionSpeed * (0.4 + difficulty / 10);
    const course = clamp(nudge, -1, 1);
    this.state.reelTension = clamp(
      this.state.reelTension
        + this.state.reelDrift * driftSpeed * dt
        + course * DEFAULT_TUNING.reelNudgeSpeed * dt,
      0,
      1,
    );

    const zone = this.reelSafeZone();
    const inZone = Math.abs(this.state.reelTension - 0.5) <= zone / 2;
    let progress = this.state.reelProgress;
    if (inZone) {
      progress += DEFAULT_TUNING.reelGain * dt;
    } else {
      progress -= DEFAULT_TUNING.reelLoss * dt;
      // на нулевом прогресе шнур перетягивается вдвое быстрее
      const pressure = progress <= 0 ? 2 : 1;
      if (this.deps.random.chance(escapeChance * DEFAULT_TUNING.reelEscapeScale * dt * pressure)) {
        return this.finishReel(null);
      }
    }
    progress = clamp(progress, 0, 1);
    this.state.reelProgress = progress;
    if (progress >= 1) return this.finishReel(hooked);
    return { fighting: true, landed: false, fishId: null, tension: this.state.reelTension, progress };
  }

  /** Конец боя: рыба либо в лодке (`landedFish`), либо сошла с крючка. */
  private finishReel(fishId: FishId | null): ReelResult {
    this.state.hooked = null;
    this.state.waitLeft = 0;
    this.state.landedFish = fishId;
    this.state.reelProgress = 0;
    this.state.reelTension = 0.5;
    this.state.reelDrift = 0;
    if (fishId) {
      this.emitEvent('landed');
      this.emitMsg(`Выважено: ${FISH[fishId].name}.`);
    } else {
      this.emitEvent('escaped');
      this.emitMsg('Рыба сошла с крючка.');
    }
    this.setPhase(this.state.landedFish ? 'stowing' : this.state.fishingFrom ?? 'dock');
    this.writeSave();
    return { fighting: false, landed: !!fishId, fishId, tension: this.state.reelTension, progress: 0 };
  }

  /** Отпустить выловленную рыбу: освободить место в трюме не получится. */
  releaseFish(): boolean {
    if (this.state.phase !== 'stowing' || !this.state.landedFish) return false;
    const fish = FISH[this.state.landedFish];
    this.state.landedFish = null;
    this.setPhase(this.state.fishingFrom ?? 'dock');
    this.emitEvent('discard');
    this.emitMsg(fish ? `Отпущено: ${fish.name}.` : 'Отпущено.');
    this.writeSave();
    return true;
  }

  // ---------- Трюм ----------

  /** Положить выловленную рыбу в трюм (firstFit). Возвращает true если поместилось. */
  stow(): boolean {
    if (this.state.phase !== 'stowing' || !this.state.landedFish) return false;
    const fish = FISH[this.state.landedFish];
    if (!fish) return false;
    const placed = this.firstFit(fish);
    if (!placed) {
      this.emitMsg('Трюм полон. Отбракуйте что-то или вернитесь домой.');
      return false;
    }
    this.state.landedFish = null;
    this.emitMsg(`В трюм: ${fish.name}.`);
    this.setPhase(this.state.fishingFrom ?? 'dock');
    this.writeSave();
    return true;
  }

  private firstFit(fish: Fish): boolean {
    const hold = this.state.hold;
    for (let c = 0; c + fish.width <= hold.cols; c++) {
      for (let r = 0; r + fish.height <= hold.rows; r++) {
        let ok = true;
        for (let dc = 0; dc < fish.width && ok; dc++)
          for (let dr = 0; dr < fish.height; dr++)
            if (hold.cells[c + dc][r + dr]) ok = false;
        if (ok) {
          // Все клетки одной рыбы ссылаются на один объект: так трюм переживает
          // подсчёты по идентичности (рыба 2x2 - это одна рыба, а не четыре).
          const entry: StowedFish = { fishId: fish.id, caughtAt: this.deps.now() };
          for (let dc = 0; dc < fish.width; dc++)
            for (let dr = 0; dr < fish.height; dr++)
              hold.cells[c + dc][r + dr] = entry;
          return true;
        }
      }
    }
    return false;
  }

  /** Отбраковать рыбу из указанной клетки: снимается вся рыба, а не одна клетка. */
  discard(col: number, row: number): FishId | null {
    const hold = this.state.hold;
    if (col < 0 || col >= hold.cols || row < 0 || row >= hold.rows) return null;
    const cell = hold.cells[col][row];
    if (!cell) return null;
    for (let c = 0; c < hold.cols; c++)
      for (let r = 0; r < hold.rows; r++)
        if (hold.cells[c][r] === cell) hold.cells[c][r] = null;
    this.emitEvent('discard');
    this.emitMsg('Отбраковано.');
    this.writeSave();
    return cell.fishId;
  }

  /** Улов в трюме: один элемент на рыбу, координата - верхняя левая клетка. */
  holdItems(): HoldItem[] {
    const seen = new Set<StowedFish>();
    const items: HoldItem[] = [];
    for (let c = 0; c < this.state.hold.cols; c++) {
      for (let r = 0; r < this.state.hold.rows; r++) {
        const cell = this.state.hold.cells[c][r];
        if (!cell || seen.has(cell)) continue;
        seen.add(cell);
        const fish = FISH[cell.fishId];
        if (fish) items.push({ col: c, row: r, fish });
      }
    }
    return items;
  }

  /** Занятые клетки трюма. */
  holdUsed(): number {
    let n = 0;
    for (const col of this.state.hold.cells) for (const cell of col) if (cell) n += 1;
    return n;
  }

  /** Общая стоимость улова в трюме (по рыбам, не по клеткам). */
  holdValue(): number {
    let total = 0;
    for (const item of this.holdItems()) total += item.fish.price;
    return total;
  }

  /** Сколько рыб в трюме (рыба 2x2 считается одной). */
  holdCount(): number {
    const seen = new Set<StowedFish>();
    let n = 0;
    for (const col of this.state.hold.cells)
      for (const cell of col) if (cell && !seen.has(cell)) { seen.add(cell); n += 1; }
    return n;
  }

  // ---------- Продажа ----------

  /** Продать весь трюм. Дома дешевле, на чужом острове дороже, максимум maxSellers выгодных покупателей. */
  sell(targetIsland?: IslandId): SellResult {
    if (this.state.phase !== 'dock' && this.state.phase !== 'market') {
      return { coins: 0, sold: [] };
    }
    const target = targetIsland ?? this.state.island;
    const home = this.state.island === 'harbor';
    const sold: { fishId: FishId; price: number }[] = [];
    let coins = 0;

    const hold = this.state.hold;
    // Собираем рыбу по видам: одна рыба любого размера - один экземпляр
    const byKind = new Map<FishId, number>();
    for (const item of this.holdItems()) byKind.set(item.fish.id, (byKind.get(item.fish.id) ?? 0) + 1);

    let goodBuyers = 0;
    const maxSellers = ISLANDS[target as IslandId]?.maxSellers ?? 0;

    for (const [fishId, count] of byKind) {
      const fish = FISH[fishId];
      if (!fish) continue;
      const basePrice = fish.price;
      // на чужом острове дороже, но только для первых maxSellers видов
      const good = goodBuyers < maxSellers && target !== 'harbor';
      if (good) goodBuyers += 1;
      const price = good ? Math.round(basePrice * 1.6) : home ? Math.round(basePrice * 0.7) : basePrice;
      const total = price * count;
      coins += total;
      sold.push({ fishId, price });
      // очищаем клетки этого вида
      for (let c = 0; c < hold.cols; c++)
        for (let r = 0; r < hold.rows; r++)
          if (hold.cells[c][r]?.fishId === fishId) hold.cells[c][r] = null;
    }

    this.state.money.coins += coins;
    this.setPhase('market');
    this.emitEvent('sold');
    this.emitMsg(`Продано на ${coins} монет.`);
    this.emitCoins();
    this.writeSave();
    return { coins, sold };
  }

  // ---------- Улучшения ----------

  buyUpgrade(id: UpgradeId): BuyResult {
    const up = UPGRADES[id];
    if (!up) return { ok: false, reason: 'Нет такого улучшения.' };
    if (this.state.ownedUpgrades.includes(id)) return { ok: false, reason: 'Уже куплено.' };
    if (this.state.money.coins < up.cost) return { ok: false, reason: 'Недостаточно монет.' };

    this.state.money.coins -= up.cost;
    this.state.ownedUpgrades.push(id);
    this.applyUpgradeEffect(up);
    this.emitEvent('upgrade');
    this.emitCoins();
    this.emitMsg(`Куплено: ${up.name}.`);
    this.writeSave();
    return { ok: true, upgrade: up };
  }

  private applyUpgradeEffect(up: Upgrade) {
    if (up.kind === 'boat' && up.applies.includes('holdRows')) {
      const rows = this.state.hold.rows + up.value;
      const newHold = makeHold(this.state.hold.cols, rows);
      // переносим существующий улов
      for (let c = 0; c < this.state.hold.cols; c++)
        for (let r = 0; r < this.state.hold.rows; r++)
          if (this.state.hold.cells[c][r]) newHold.cells[c][r] = this.state.hold.cells[c][r];
      this.state.hold = newHold;
    }
    // остальные эффекты влияют на расчёты в фазах (код смотрит ownedUpgrades)
  }

  hasUpgrade(id: UpgradeId): boolean { return this.state.ownedUpgrades.includes(id); }

  // ---------- Ночь ----------

  /** Начать ночную вылазку. */
  startNight() {
    if (this.state.phase !== 'dock') return false;
    this.state.lamp.charge = DEFAULT_TUNING.lampStart;
    this.state.lamp.on = true;
    this.state.boat.atSea = true;
    this.state.nightTargetReached = false;
    this.setPhase('night');
    this.emitEvent('night');
    this.emitMsg('Ночь. Фонарь горит. Цель - остров маяка.');
    this.writeSave();
    return true;
  }

  /** Потратить заряд фонаря (вызывается из ui.ts каждый тик). Возвращает false при нуле. */
  drainLamp(deltaSeconds: number): boolean {
    if (this.state.phase !== 'night' || !this.state.lamp.on) return true;
    this.state.lamp.charge = Math.max(0, this.state.lamp.charge - DEFAULT_TUNING.lampDrain * deltaSeconds);
    if (this.state.lamp.charge <= 0) {
      this.state.lamp.charge = 0;
      this.setPhase('lost');
      this.emitEvent('lost');
      this.emitMsg('Фонарь погас. Вы потеряны в темноте.');
      this.writeSave();
      return false;
    }
    return true;
  }

  /** Добраться до острова маяка - победа ночи. Лодку к берегу ставит `arriveAt`. */
  reachLighthouse() {
    if (this.state.phase !== 'night') return;
    this.state.lamp.on = false;
    this.state.nightTargetReached = true;
    this.state.boat.atSea = false;
    this.state.island = this.tuning.nightTarget;
    this.setPhase('dock');
    this.emitEvent('lighthouse');
    this.emitMsg('Достигли маяка. Утро.');
    this.writeSave();
  }

  /** Рестарт после проигрыша ночи. */
  restartNight() {
    this.state.lamp.charge = DEFAULT_TUNING.lampStart;
    this.state.nightTargetReached = false;
    this.state.lamp.on = false;
    this.state.boat.atSea = false;
    this.state.island = 'harbor';
    this.teleportHome();
    this.setPhase('dock');
    this.writeSave();
  }

  // ---------- Игровой цикл / тик ----------

  /**
   * Вызывается каждый кадр/тикет из ui.ts или main.ts.
   * В плавании и ночью лодка плывёт: сначала тратится фонарь, затем шаг курса.
   * В остальных фазах ввод сбрасывается, чтобы лодка не уезжала сама.
   */
  tick(deltaSeconds: number) {
    const phase = this.state.phase;
    if (phase === 'waiting') {
      // клики по кругам лишь ускоряют: без них поклёвка наступает сама
      this.state.waitLeft -= deltaSeconds;
      if (this.state.waitLeft <= 0) {
        this.state.waitLeft = 0;
        this.startBite();
      }
      return;
    }
    if (phase === 'sailing' || phase === 'night') {
      if (phase === 'night' && !this.drainLamp(deltaSeconds)) return;
      this.sail(deltaSeconds);
      return;
    }
    if (phase === 'reeling') {
      // рыба тянет в свою сторону каждый кадр: бой живёт сам, без кликов
      this.reel(this.reelNudge, deltaSeconds);
    }
    this.input = { up: false, down: false, left: false, right: false };
    this.reelNudge = 0;
  }

  /**
   * Шаг плавания: автопилот ведёт к цели, удержанное направление задаёт курс вручную.
   * Лодка никогда не выходит за габариты мира, не заходит на сушу острова и
   * причаливает, когда корпус подошёл к берегу на `SHORE_GAP`.
   */
  private sail(dt: number) {
    const boat = this.state.boat;
    let dx = 0;
    let dy = 0;

    const target = this.destinationIsland();
    if (this.input.left) dx -= 1;
    if (this.input.right) dx += 1;
    if (this.input.up) dy -= 1;
    if (this.input.down) dy += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
    } else if (target) {
      dx = target.x - boat.x;
      dy = target.y - boat.y;
      const len = Math.hypot(dx, dy);
      if (len > 0.0001) {
        dx /= len;
        dy /= len;
      } else {
        dx = 0;
        dy = 0;
      }
    }

    if (dx !== 0 || dy !== 0) {
      // Компасный угол: 0 - нос вверх, положительный по часовой. Текстура лодки,
      // заброс (castPoint) и маркер на карте считают угол от того же направления.
      boat.angle = Math.atan2(dx, -dy);
      const speed = DEFAULT_TUNING.sailSpeed * dt;
      const islands = Object.values(ISLANDS);
      const stepX = clamp(boat.x + dx * speed, 0, WORLD_W);
      const stepY = clamp(boat.y + dy * speed, 0, WORLD_H);
      // Боком вдоль берега не залипаем: пробуем полный шаг, затем только X, затем только Y.
      if (!blockedByIsland(stepX, stepY, boat.x, boat.y, islands)) {
        boat.x = stepX;
        boat.y = stepY;
      } else if (!blockedByIsland(stepX, boat.y, boat.x, boat.y, islands)) {
        boat.x = stepX;
      } else if (!blockedByIsland(boat.x, stepY, boat.x, boat.y, islands)) {
        boat.y = stepY;
      }
      boat.vx = dx * speed;
      boat.vy = dy * speed;
    } else {
      boat.vx = 0;
      boat.vy = 0;
    }

    if (!this.state.autoPilot) {
      // Ручной курс: причаливаем к любому острову, к берегу которого подошли,
      // кроме того, с которого отправились - иначе отплытие было бы невозможным.
      const near = Object.values(ISLANDS)
        .filter(i => i.id !== this.freeSailFrom && islandGap(boat.x, boat.y, i) <= SHORE_GAP)
        .sort((a, b) => Math.hypot(a.x - boat.x, a.y - boat.y) - Math.hypot(b.x - boat.x, b.y - boat.y))[0];
      if (near) this.arriveAt(near);
    } else if (target && islandGap(boat.x, boat.y, target) <= SHORE_GAP) {
      this.arriveAt(target);
    }
  }

  /** Причал: встать к берегу цели, остановиться и перейти в фазу «причал». */
  private arriveAt(target: Island) {
    const [x, y] = shorePoint(target.id, target.x, target.y, islandRadius(target), this.state.boat.x, this.state.boat.y);
    this.state.boat.x = x;
    this.state.boat.y = y;
    this.state.boat.vx = 0;
    this.state.boat.vy = 0;
    this.state.boat.atSea = false;
    this.input = { up: false, down: false, left: false, right: false };
    this.discover(target.id);
    this.state.island = target.id;
    this.freeSailFrom = target.id;
    if (this.state.phase === 'night') {
      if (target.id === this.tuning.nightTarget) {
        this.reachLighthouse();
        return;
      }
      // Ручной курс ночью: причал к чужому острову - ночь прервана, не победа.
      this.state.lamp.on = false;
      this.setPhase('dock');
      this.emitMsg(`Причалили к ${target.name}. Ночь прервана.`);
      this.writeSave();
      return;
    }
    this.setPhase('dock');
    this.emitMsg(`Причалили к ${target.name}.`);
    this.writeSave();
  }

  /** Новая игра (сброс с подтверждением снаружи). */
  newGame() {
    this.state = newGameState();
    this.state.lastSavedAt = this.deps.now();
    this.setPhase('dock');
    this.emitMsg('Новая игра.');
    this.writeSave();
  }
}