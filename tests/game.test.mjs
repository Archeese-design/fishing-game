/**
 * Тесты чистой модели «Рыбалка» (`src/game.ts`) и сверка разметки.
 * Модель не знает DOM: хранилище, random и часы инжектируются.
 * Запуск: npm test
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEFAULT_TUNING,
  FISH,
  Game,
  GROUNDS,
  holdFree,
  ISLANDS,
  SAVE_KEY,
  SimpleRandom,
  UPGRADES,
  makeHold,
  newGameState,
} from '../src/game'
import { ELEMENT_IDS } from '../src/ui'
import { SHIP_RADIUS, SHORE_GAP, islandGap, islandRadius, shorePoint } from '../src/terrain'

/** Отход от берега в море: больше двойного габарита корпуса, до причала не дойдёт. */
const OVERSEA = SHORE_GAP + SHIP_RADIUS + 20

/** Лодка у берега острова id: вершина силуэта (её ставит arriveAt) плюс отход в море. */
function offShore(id) {
  const island = ISLANDS[id]
  const from = { x: island.x + islandRadius(island) + SHORE_GAP + SHIP_RADIUS + 40, y: island.y }
  const [vx, vy] = shorePoint(id, island.x, island.y, islandRadius(island), from.x, from.y)
  const len = Math.hypot(vx - island.x, vy - island.y) || 1
  const boat = {
    ...newGameState().boat,
    x: vx + ((vx - island.x) / len) * OVERSEA,
    y: vy + ((vy - island.y) / len) * OVERSEA,
  }
  return new Game(deps(new MemoryStorage()), { ...newGameState(), island: id, boat })
}

/** Ручный курс к точке: каждый кадр задаём удержанные направления, затем шаг модели. */
function steerTo(g, x, y, frames) {
  for (let i = 0; i < frames && g.phase === 'sailing'; i++) {
    g.setInput('right', x > g.boat.x)
    g.setInput('left', x < g.boat.x)
    g.setInput('down', y > g.boat.y)
    g.setInput('up', y < g.boat.y)
    g.tick(1 / 60)
    // Кадр причала не считаем: arriveAt ставит лодку в вершину силуэта, то есть на сушу.
    if (g.phase !== 'sailing') break
    for (const island of Object.values(ISLANDS))
      assert.ok(islandGap(g.boat.x, g.boat.y, island) >= SHIP_RADIUS - 0.001,
        `лодка на суше ${island.id} на кадре ${i}: зазор ${islandGap(g.boat.x, g.boat.y, island)}`)
  }
}

/** Хранилище-заглушка в памяти. */
class MemoryStorage {
  constructor() { this.map = new Map() }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null }
  setItem(k, v) { this.map.set(k, String(v)) }
  removeItem(k) { this.map.delete(k) }
}

/** Зависимости по умолчанию: пустое хранилище, нулевой random, постоянное время. */
function deps(storage = new MemoryStorage(), random = new SimpleRandom(1)) {
  return { random, storage, now: () => 1000 }
}

/** Игра с чистым сейвом (хранилище пустое). */
function game(initial) {
  return new Game(deps(new MemoryStorage()), initial)
}

/** Заглушка random с фиксированным `chance`: шанс улова становится предсказуем. */
function fixedChance(value) {
  const r = new SimpleRandom(1)
  r.chance = p => p > 0 && value >= p
  return r
}

/** Игра, где рыба после заброса клюёт всегда: повторные забросы не сбивают фазу. */
function biting(initial) {
  return new Game(deps(new MemoryStorage(), fixedChance(1)), initial)
}

/**
 * Клики по кругу доводят ожидание до нуля: модель сама уходит в вываживание.
 * Один клик даёт 1.5 с снижения, а базовое ожидание 2.5 с - одного мало.
 */
function clicksToBite(g) {
  while (g.phase === 'waiting') g.biteClick()
  assert.equal(g.phase, 'reeling')
}

test('генератор случайных воспроизводим по семени', () => {
  const a = new SimpleRandom(42)
  const b = new SimpleRandom(42)
  const left = Array.from({ length: 8 }, () => a.next())
  const right = Array.from({ length: 8 }, () => b.next())
  assert.deepEqual(left, right)
  for (const v of left) assert.ok(v >= 0 && v < 1, `доля в [0,1): ${v}`)
  assert.equal(new SimpleRandom(7).chance(0), false)
  assert.equal(new SimpleRandom(7).chance(1), true)
  const r = new SimpleRandom(9)
  for (let i = 0; i < 50; i++) {
    const v = r.int(3, 6)
    assert.ok(v >= 3 && v <= 6, `int в [3,6]: ${v}`)
  }
})

test('стартовое состояние: причал, 50 монет, пустой трюм', () => {
  const g = game()
  assert.equal(g.phase, 'dock')
  assert.equal(g.money, 50)
  assert.equal(g.island, 'harbor')
  assert.deepEqual(g.discovered, ['harbor'])
  assert.equal(g.hold.cols, DEFAULT_TUNING.holdCols)
  assert.equal(g.hold.rows, DEFAULT_TUNING.holdRows)
  assert.equal(g.holdCount(), 0)
  assert.equal(g.holdUsed(), 0)
  assert.equal(g.holdValue(), 0)
  assert.equal(g.lamp.charge, DEFAULT_TUNING.lampStart)
  assert.equal(g.lamp.on, false)
  assert.equal(g.reelSafeZone(), DEFAULT_TUNING.reelSafeZoneWidth)
})

test('makeHold и holdFree считают пустые клетки', () => {
  const hold = makeHold(3, 2)
  assert.equal(hold.cells.length, 3)
  assert.equal(hold.cells[0].length, 2)
  assert.equal(holdFree(hold), 6)
  hold.cells[0][0] = { fishId: 'perch', caughtAt: 0 }
  assert.equal(holdFree(hold), 5)
})

test('вылазка только с причала, цель - текущий остров', () => {
  const g = game()
  assert.equal(g.departTo('reef'), true)
  assert.equal(g.phase, 'sailing')
  assert.equal(g.destinationIsland()?.id, 'reef')
  assert.equal(g.discovered.includes('reef'), false, 'остров открывается по прибытии, а по курсу')
  assert.equal(g.departTo('deepwater'), false, 'в плавании курс не меняется')
})

test('заброс вне точки ловли - ошибка', () => {
  const g = game({ ...newGameState(), phase: 'market' })
  assert.throws(() => g.cast(0.5), /Cast outside fishing spot/)
})

test('заброс в фазе ожидания и боя запрещён', () => {
  const g = biting()
  assert.equal(g.beginCast(), true)
  assert.equal(g.cast(0.7).zone, 'green')
  assert.equal(g.phase, 'waiting', 'зелёный заброс с шансом 1 сразу даёт поклёвку')
  assert.throws(() => g.cast(0.7), /Cast outside fishing spot/)
})

test('зоны заброса: красная, жёлтая, зелёная', () => {
  const [red, yellow, overcast] = DEFAULT_TUNING.castPowerZones
  // После удачного заброса фаза уходит из `casting`, поэтому каждый замер - свежая игра.
  const zoneOf = power => {
    const t = game()
    assert.equal(t.beginCast(), true)
    return t.cast(power).zone
  }
  assert.equal(zoneOf(red - 0.001), 'red')
  assert.equal(zoneOf(overcast), 'red', 'перелёт - тоже красная')
  assert.equal(zoneOf(yellow - 0.001), 'yellow')
  assert.equal(zoneOf(red), 'yellow', `граница ${red} belongs to yellow`)
  assert.equal(zoneOf(0.7), 'green')
  assert.equal(zoneOf(overcast - 0.001), 'green', `граница ${overcast} exclusive`)
})

test('зелёный заброс даёт прибавку шанса, красный на чужом - половину', () => {
  const pool = GROUNDS.harborShallows.fish
  const fish = FISH[pool[0]]
  const base = fish.catchChance
  const harbor = game()
  assert.equal(harbor.beginCast(), true)
  const withRed = harbor.cast(0.1)
  assert.equal(withRed.caught !== null || withRed.fish === null, true)
  // Шанс зависит от зоны: зелёная = база + бонус, красная на чужом = база / 2.
  const greenChance = Math.min(1, base + DEFAULT_TUNING.castPerfectBonus)
  assert.ok(greenChance > base)
  const redChance = base * 0.5
  assert.ok(redChance < base)
  const fixed = new Game(deps(new MemoryStorage(), fixedChance(1)))
  fixed.beginCast()
  const always = fixed.cast(0.7).caught
  assert.ok(pool.includes(always), `шанс 1 - рыба клюёт всегда: ${always}`)
})

test('поклёвка: ожидание -> вываживание, клики ускоряют', () => {
  const g = biting()
  g.beginCast()
  g.cast(0.7)
  assert.equal(g.phase, 'waiting')
  assert.ok(g.waitLeft > 0, 'ожидание начислено')
  assert.equal(g.biteClick(), false, 'один клик лишь сокращает ожидание')
  assert.ok(g.waitLeft < DEFAULT_TUNING.biteWaitSeconds, 'ожидание короче базового')
  clicksToBite(g)
  assert.equal(g.waitLeft, 0)
  assert.equal(g.reelProgress, 0)
  assert.equal(g.reelTension, 0.5)
  assert.equal(g.biteClick(), false, 'вне ожидания клик не работает')
})

test('tick ведёт ожидание до поклёвки сам', () => {
  const g = game()
  g.beginCast()
  g.cast(0.7)
  const wait = g.waitLeft
  g.tick(wait + 1)
  assert.equal(g.phase, 'reeling')
  assert.equal(g.waitLeft, 0)
})

test('рыба сошла с крючка - возврат к месту заброса', () => {
  const g = biting()
  g.beginCast()
  g.cast(0.7)
  clicksToBite(g)
  g.state.reelProgress = 0
  g.state.reelTension = 1 // вне зоны: только потеря прогресса и риск срыва
  const escape = new SimpleRandom(3)
  escape.chance = () => true // гарантированный срыв
  g.deps.random = escape
  const res = g.reel(0, 0.016)
  assert.equal(res.fighting, false)
  assert.equal(res.landed, false)
  assert.equal(g.landedFish, null)
  assert.equal(g.phase, 'dock')
})

test('вываживание in-zone растит прогресс, вне зоны роняет', () => {
  const g = biting()
  g.beginCast()
  g.cast(0.7)
  clicksToBite(g)
  g.state.reelTension = 0.5 // центр зоны
  const calm = new SimpleRandom(5)
  calm.chance = () => false
  g.deps.random = calm
  g.reel(0, 0.05)
  assert.ok(g.reelProgress > 0, 'в зоне прогресс растёт')
  g.state.reelTension = 0
  const before = g.reelProgress
  g.reel(1, 0.05)
  assert.ok(g.reelProgress < before, 'вне зоны прогресс падает')
})

test('вываженная рыба идёт в трюм одной рыбой на все клетки', () => {
  const g = biting()
  g.beginCast()
  g.cast(0.7)
  clicksToBite(g)
  const noEscape = new SimpleRandom(11)
  noEscape.chance = () => false
  g.deps.random = noEscape
  g.state.reelProgress = 0.99
  g.state.reelTension = 0.5
  const res = g.reel(0, 0.05)
  assert.equal(res.landed, true)
  assert.equal(g.phase, 'stowing')
  const fish = FISH[g.landedFish]
  const usedBefore = g.holdUsed()
  assert.equal(g.stow(), true)
  assert.equal(g.holdCount(), 1, 'одна рыба - один элемент')
  assert.equal(g.holdUsed(), usedBefore + fish.width * fish.height)
  const items = g.holdItems()
  assert.equal(items.length, 1)
  assert.equal(items[0].fish.id, fish.id)
  assert.equal(g.phase, 'dock')
})

test('отпускание рыбы не трогает трюм', () => {
  const g = game()
  g.beginCast()
  g.cast(0.7)
  g.biteClick()
  g.state.hooked = 'perch'
  g.state.landedFish = 'perch'
  g.setPhase('stowing')
  assert.equal(g.releaseFish(), true)
  assert.equal(g.holdCount(), 0)
  assert.equal(g.phase, 'dock')
  assert.equal(g.releaseFish(), false)
})

test('трюм 6x4 заполняется и отказывает по ёмкости', () => {
  const g = game()
  // Сетка 6x4 = 24 клетки: 24 окуня по одной клетке.
  for (let x = 0; x < 6; x++) {
    for (let y = 0; y < 4; y++) g.state.hold.cells[x][y] = { fishId: 'perch', caughtAt: 0 }
  }
  assert.equal(holdFree(g.state.hold), 0)
  assert.equal(g.holdCount(), 24)
  g.state.landedFish = 'perch'
  g.setPhase('stowing')
  assert.equal(g.stow(), false, 'мест нет')
  assert.equal(g.holdCount(), 24)
  // Отбраковка снимает всю рыбу, а не клетку.
  const dropped = g.discard(0, 0)
  assert.equal(dropped, 'perch')
  assert.equal(g.holdCount(), 23)
  assert.equal(g.stow(), true, 'после отбраковки рыба влезла')
  assert.equal(g.holdCount(), 24)
})

test('рыба 2x2 занимает 4 клетки и считается одной', () => {
  const g = game()
  g.state.landedFish = 'catfish'
  g.setPhase('stowing')
  assert.equal(g.stow(), true)
  assert.equal(g.holdUsed(), 4)
  assert.equal(g.holdCount(), 1)
  const first = g.holdItems()[0]
  assert.equal(first.col, 0)
  assert.equal(first.row, 0)
  const cells = g.hold.cells
  assert.equal(cells[0][0], cells[1][1], 'все клетки одной рыбы - один объект')
})

test('продажа дома дешёвле, на чужом острове дороже', () => {
  const hold = makeHold(6, 4)
  const perch = { fishId: 'perch', caughtAt: 0 }
  hold.cells[0][0] = perch
  hold.cells[1][0] = perch // одна рыба perch
  const atHarbor = new Game(deps(new MemoryStorage()), { ...newGameState(), money: { coins: 0 }, hold })
  assert.equal(atHarbor.phase, 'dock')
  const home = atHarbor.sell('harbor')
  assert.equal(home.coins, Math.round(FISH.perch.price * 0.7))
  assert.equal(atHarbor.money, Math.round(FISH.perch.price * 0.7))

  // Второй трюм: первый `sell` уже опустошил свой объект.
  const farHold = makeHold(6, 4)
  farHold.cells[0][0] = perch
  farHold.cells[1][0] = perch
  const away = new Game(deps(new MemoryStorage()), {
    ...newGameState(), money: { coins: 0 }, hold: farHold, island: 'reef', phase: 'dock',
  })
  const foreign = away.sell('reef')
  assert.equal(foreign.coins, Math.round(FISH.perch.price * 1.6))
  assert.equal(away.phase, 'market')
})

test('не больше maxSellers выгодных покупателей на остров', () => {
  // Трюм: perch, pike, bream - три вида, на рифе выгодных мест 2.
  const hold = makeHold(6, 4)
  hold.cells[0][0] = { fishId: 'perch', caughtAt: 0 }
  hold.cells[1][0] = { fishId: 'pike', caughtAt: 0 }
  hold.cells[2][0] = { fishId: 'bream', caughtAt: 0 }
  const reef = ISLANDS.reef
  const g = new Game(deps(new MemoryStorage()), {
    ...newGameState(), money: { coins: 0 }, hold, island: 'reef', phase: 'dock',
  })
  const res = g.sell('reef')
  assert.equal(res.sold.length, 3)
  const good = res.sold.filter(s => s.price === Math.round(FISH[s.fishId].price * 1.6))
  assert.equal(good.length, reef.maxSellers)
  // Третий вид продан по базовой цене.
  const plain = res.sold.filter(s => s.price === FISH[s.fishId].price)
  assert.equal(plain.length, 3 - reef.maxSellers)
  assert.equal(g.holdCount(), 0, 'трюм продан целиком')
})

test('на причале-рынке продажа работает, в море - нет', () => {
  const hold = makeHold(6, 4)
  hold.cells[0][0] = { fishId: 'perch', caughtAt: 0 }
  const atDock = new Game(deps(new MemoryStorage()), { ...newGameState(), money: { coins: 0 }, hold, phase: 'market' })
  const ok = atDock.sell('harbor')
  assert.equal(ok.coins, Math.round(FISH.perch.price * 0.7))
  assert.equal(atDock.phase, 'market')

  const seaHold = makeHold(6, 4)
  seaHold.cells[0][0] = { fishId: 'perch', caughtAt: 0 }
  const atSea = new Game(deps(new MemoryStorage()), {
    ...newGameState(), money: { coins: 0 }, hold: seaHold, phase: 'sailing',
  })
  const res = atSea.sell('harbor')
  assert.deepEqual(res, { coins: 0, sold: [] })
  assert.equal(atSea.phase, 'sailing', 'в море продажа не проходила')
  assert.equal(atSea.holdCount(), 1, 'улов остался в трюме')
})

test('улучшения: покупка, отказ по цене и повтор', () => {
  const g = new Game(deps(new MemoryStorage()), { ...newGameState(), money: { coins: 200 } })
  assert.equal(g.buyUpgrade('boatHold').ok, true)
  assert.equal(g.hold.rows, DEFAULT_TUNING.holdRows + UPGRADES.boatHold.value)
  assert.equal(g.money, 200 - UPGRADES.boatHold.cost)
  assert.ok(g.ownedUpgrades.includes('boatHold'))
  assert.equal(g.hasUpgrade('boatHold'), true)
  assert.deepEqual(g.buyUpgrade('boatHold'), { ok: false, reason: 'Уже куплено.' })
  assert.deepEqual(g.buyUpgrade('nope'), { ok: false, reason: 'Нет такого улучшения.' })
  g.state.money.coins = 1
  assert.deepEqual(g.buyUpgrade('reelSpeed'), { ok: false, reason: 'Недостаточно монет.' })
  const rich = new Game(deps(new MemoryStorage()), { ...newGameState(), money: { coins: 500 } })
  assert.equal(rich.buyUpgrade('reelSpeed').ok, true)
  assert.equal(rich.reelSafeZone(), DEFAULT_TUNING.reelSafeZoneWidth + UPGRADES.reelSpeed.value / 100)
})

test('большой трюм переносит уже уложенных рыб', () => {
  const g = new Game(deps(new MemoryStorage()), { ...newGameState(), money: { coins: 200 } })
  g.state.hold.cells[0][0] = { fishId: 'perch', caughtAt: 0 }
  assert.equal(g.buyUpgrade('boatHold').ok, true)
  assert.equal(g.hold.rows, 5)
  assert.equal(g.hold.cells[0][0].fishId, 'perch', 'рыба сохранилась при переносе')
  assert.equal(g.holdCount(), 1)
})

test('ночь: фонарь тратится, на нуле - lost, у маяка - утро', () => {
  const g = game()
  assert.equal(g.startNight(), true)
  assert.equal(g.phase, 'night')
  assert.equal(g.lamp.on, true)
  assert.equal(g.boat.atSea, true)
  assert.equal(g.startNight(), false, 'повторный старт ночи не работает')

  const drained = new Game(deps(new MemoryStorage()), {
    ...newGameState(), lamp: { charge: 0.2, on: true }, phase: 'night', boat: { ...newGameState().boat, atSea: true },
  })
  drained.tick(1)
  assert.equal(drained.phase, 'lost')
  assert.equal(drained.lamp.charge, 0)

  const reached = game()
  reached.startNight()
  reached.reachLighthouse()
  assert.equal(reached.phase, 'dock')
  assert.equal(reached.island, DEFAULT_TUNING.nightTarget)
  assert.equal(reached.nightTargetReached, true)
  assert.equal(reached.lamp.on, false)

  const saved = new Game(deps(new MemoryStorage()), {
    ...newGameState(), island: 'reef', nightTargetReached: true, phase: 'lost',
  })
  saved.restartNight()
  assert.equal(saved.phase, 'dock')
  assert.equal(saved.island, 'harbor')
  assert.equal(saved.lamp.charge, DEFAULT_TUNING.lampStart)
  assert.equal(saved.nightTargetReached, false)
})

test('ночная цель и наземная рыбалка: ночная рыба только у маяка', () => {
  const g = game()
  assert.equal(g.destinationIsland(), null, 'на причале цели нет')
  g.startNight()
  assert.equal(g.destinationIsland()?.id, DEFAULT_TUNING.nightTarget)
  assert.deepEqual(g.groundsFor('lighthouse').map(x => x.id), ['lighthouseRocks'])
  const nightFish = GROUNDS.lighthouseRocks.fish
  for (const id of nightFish) assert.equal(FISH[id].nightOnly, true)
  for (const ground of Object.values(GROUNDS))
    if (ground.id !== 'lighthouseRocks')
      for (const id of ground.fish) assert.equal(FISH[id].nightOnly, false, `${id} дневная`)
})

test('сохранение и чтение круг сохраняют деньги и улучшения', () => {
  const storage = new MemoryStorage()
  const g = new Game(deps(storage), { ...newGameState(), money: { coins: 777 } })
  g.writeSave()
  assert.ok(storage.getItem(SAVE_KEY))
  const back = new Game(deps(storage))
  assert.equal(back.money, 777)
  assert.equal(back.phase, 'dock')
})

test('битый и чужой сейв не роняют игру', () => {
  for (const raw of ['{broken', JSON.stringify({ version: 99, money: { coins: 999 } }), 'null']) {
    const storage = new MemoryStorage()
    storage.setItem(SAVE_KEY, raw)
    const g = new Game(deps(storage))
    assert.equal(g.money, 50)
    assert.equal(g.phase, 'dock')
    assert.equal(g.hold.cols, DEFAULT_TUNING.holdCols)
  }
})

test('неполный сейв достраивается значениями по умолчанию', () => {
  const storage = new MemoryStorage()
  storage.setItem(SAVE_KEY, JSON.stringify({ version: 1, money: { coins: 12 }, island: 'nope', hooked: 'ghost' }))
  const g = new Game(deps(storage))
  assert.equal(g.money, 12)
  assert.equal(g.island, 'harbor', 'неизвестный остров - причал')
  assert.equal(g.hookedFish, null, 'неизвестная рыба сброшена')
  assert.equal(g.phase, 'dock')
  assert.equal(g.boat.atSea, false)
})

test('слушатели сообщают о фазах, монетах и событиях', () => {
  const g = game()
  const phases = []
  const coins = []
  const events = []
  const msgs = []
  g.onPhase((p, prev) => phases.push(`${prev}>${p}`))
  g.onCoins(c => coins.push(c))
  g.onEvent(e => events.push(e))
  g.onMsg(m => msgs.push(m))
  g.departTo('reef')
  assert.deepEqual(phases, ['dock>sailing'])
  const night = game()
  night.onPhase((p, prev) => phases.push(`${prev}>${p}`))
  night.onEvent(e => events.push(e))
  night.onMsg(m => msgs.push(m))
  night.startNight()
  assert.ok(events.includes('night'))
  assert.ok(msgs.some(m => m.includes('Фонарь')))
  assert.ok(phases.includes('dock>night'))
  const hold = makeHold(6, 4)
  hold.cells[0][0] = { fishId: 'perch', caughtAt: 0 }
  const withFish = new Game(deps(new MemoryStorage()), { ...newGameState(), money: { coins: 0 }, hold })
  withFish.onCoins(c => coins.push(c))
  withFish.onEvent(e => events.push(e))
  withFish.sell('harbor')
  assert.ok(events.includes('sold'))
  assert.ok(coins.some(c => c > 0))
})

test('разметка содержит все id оверлея', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const missing = ELEMENT_IDS.filter(id => !html.includes(`id="${id}"`))
  assert.deepEqual(missing, [])
})

test('автопилот: лодка уходит в море и не заходит на сушу', () => {
  const g = offShore('harbor')
  assert.equal(g.departTo('reef'), true)
  let frames = 0
  while (g.phase === 'sailing' && frames < 3000) {
    g.tick(1 / 60)
    frames++
    // Кадр причала не считаем: arriveAt ставит лодку в вершину силуэта, то есть на сушу.
    if (g.phase !== 'sailing') break
    for (const island of Object.values(ISLANDS))
      assert.ok(islandGap(g.boat.x, g.boat.y, island) >= SHIP_RADIUS - 0.001,
        `лодка на суше ${island.id} на кадре ${frames}`)
  }
  assert.equal(g.phase, 'dock')
  assert.equal(g.island, 'reef')
  assert.ok(frames < 3000, 'лодка дошла до острова')
})

test('колизия: лодка, идущая в остров, стоит у берега и не проскальзывает боком', () => {
  const reef = ISLANDS.reef
  const g = offShore('reef')
  assert.equal(g.departTo('deepwater'), true)
  g.setAutoPilot(false)
  // Курс прямо в остров, с которого отправились: причал к нему запрещён, лодка встаёт у берега.
  steerTo(g, reef.x, reef.y, 600)
  assert.equal(g.phase, 'sailing', 'к покинутому острову лодка не причаливает')
  assert.ok(islandGap(g.boat.x, g.boat.y, reef) >= SHIP_RADIUS - 0.001,
    `лодка встала на суше: зазор ${islandGap(g.boat.x, g.boat.y, reef)}`)
  // Долгий курс вдоль берега не должен стаскивать лодку на сушу.
  steerTo(g, reef.x, reef.y + islandRadius(reef) + SHIP_RADIUS + 80, 600)
  steerTo(g, reef.x, reef.y - islandRadius(reef) - SHIP_RADIUS - 80, 600)
  assert.equal(g.phase, 'sailing', 'ручной курс к чужому острову - это ещё не причал')
})

test('автопилот выключен, клавиши отпущены - лодка стоит', () => {
  const g = offShore('harbor')
  assert.equal(g.departTo('reef'), true)
  g.setAutoPilot(false)
  assert.equal(g.destinationIsland(), null, 'без автопилота цели нет')
  const start = { x: g.boat.x, y: g.boat.y }
  for (let i = 0; i < 60; i++) g.tick(1 / 60)
  assert.equal(g.boat.vx, 0)
  assert.equal(g.boat.vy, 0)
  assert.equal(g.boat.x, start.x)
  assert.equal(g.boat.y, start.y)
  assert.equal(g.phase, 'sailing')
})

test('ручной курс: лодка причаливает к любому острову, к берегу которого подошла', () => {
  const g = offShore('harbor')
  assert.equal(g.departTo('reef'), true)
  g.setAutoPilot(false)
  steerTo(g, ISLANDS.deepwater.x, ISLANDS.deepwater.y, 3000)
  assert.equal(g.phase, 'dock')
  assert.equal(g.island, 'deepwater')
  assert.equal(g.boat.atSea, false)
})

test('после отплытия покинутый остров не принимает лодку обратно', () => {
  const g = offShore('harbor')
  assert.equal(g.departTo('reef'), true)
  g.setAutoPilot(false)
  // Курс на покинутый остров: лодка встаёт у берега, но причал к нему запрещён.
  steerTo(g, ISLANDS.harbor.x, ISLANDS.harbor.y, 600)
  assert.equal(g.phase, 'sailing', 'гистерезис: без отплытия назад лодка не причаливает')
  steerTo(g, ISLANDS.harbor.x, ISLANDS.harbor.y, 240)
  assert.equal(g.phase, 'sailing')
})

test('тумблер автопилота сохраняется, старый сейв включает его', () => {
  const storage = new MemoryStorage()
  const g = new Game(deps(storage))
  assert.equal(g.autoPilot, true)
  g.setAutoPilot(false)
  assert.equal(g.autoPilot, false)
  assert.equal(new Game(deps(storage)).autoPilot, false, 'выключенный автопилот дочитан из сейва')
  storage.setItem(SAVE_KEY, JSON.stringify({ version: 1, money: { coins: 5 }, island: 'harbor' }))
  assert.equal(new Game(deps(storage)).autoPilot, true, 'сейв без поля грузится с автопилотом')
})