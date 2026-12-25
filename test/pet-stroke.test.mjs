import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createStroke, createStrokeBinding, strokeAllowed, STROKE } from '../src/pet-stroke.mjs'
import { createPlayer, DEFAULT_TABLES, validateTables } from '../src/sprite-player.mjs'
import { deriveAvatar } from '../avatar-state.mjs'

const atlas = name => JSON.parse(readFileSync(new URL(`../pixel/art/${name}-sheet.atlas.json`, import.meta.url)))

/** 一段折返轨迹的采样点：从 (x0,y0) 沿 dir 方向走 len 的弦长，bend 给垂直方向的二次曲线鼓起。 */
function legPoints(x0, y0, dir, leg, substeps) {
  const bent = leg.bend || 0
  const x1 = x0 + dir * leg.len
  const y1 = y0
  const cx = x0 + dir * leg.len / 2
  const cy = y0 + bent
  const points = []
  for (let i = 1; i <= substeps; i++) {
    const s = i / substeps
    const u = 1 - s
    points.push({
      x: u * u * x0 + 2 * u * s * cx + s * s * x1,
      y: u * u * y0 + 2 * u * s * cy + s * s * y1,
    })
  }
  return { points, x1, y1 }
}

/** 喂一条由 legs 组成的轨迹（每段后自动反向）；返回非空事件与结束状态。 */
function trace(stroke, legs, { x0 = 100, y0 = 100, t0 = 0, substeps = 10 } = {}) {
  let x = x0, y = y0, t = t0, dir = 1
  const events = []
  const push = value => { if (value) events.push({ value, t }) }
  push(stroke.add(x, y, t))
  for (const leg of legs) {
    const { points, x1, y1 } = legPoints(x, y, dir, leg, substeps)
    const dt = leg.dur / substeps
    for (const p of points) {
      t += dt
      push(stroke.add(p.x, p.y, t))
    }
    x = x1
    y = y1
    dir = -dir
  }
  return { events, t, x, y }
}

const DIZZY_LEG = { len: 80, dur: 60 }
const PURR_LEG = { len: 70, dur: 180, bend: 40 }

test('快速笔直来回乱划 → pet.dizzy（一次性，不重复发）', () => {
  const stroke = createStroke()
  // 5 段动作才会收出 4 段折返；事件在收齐时触发一次
  const { events } = trace(stroke, [1, 2, 3, 4, 5].map(() => DIZZY_LEG))
  assert.equal(events.length, 1, JSON.stringify(events))
  assert.equal(events[0].value, 'pet.dizzy')
})

test('慢速带弧度的来回画弧 → pet.purr', () => {
  const stroke = createStroke()
  const { events } = trace(stroke, [1, 2, 3, 4].map(() => PURR_LEG))
  assert.equal(events.length, 1, JSON.stringify(events))
  assert.equal(events[0].value, 'pet.purr')
})

test('负向控制：太短/太少/太慢/太直都不触发', () => {
  // 只有 2 段折返（3 段闭合）→ 不够 dizzy 的 4 段
  assert.equal(trace(createStroke(), [1, 2, 3].map(() => DIZZY_LEG)).events.length, 0)
  // 微小抖动（远小于 minLen / 采样步长）
  assert.equal(trace(createStroke(), [1, 2, 3, 4, 5].map(() => ({ len: 6, dur: 80 }))).events.length, 0)
  // 慢速直线来回：速度够慢但不够"弯" → 不算 purr，也不算 dizzy
  assert.equal(trace(createStroke(), [1, 2, 3, 4].map(() => ({ len: 70, dur: 180 }))).events.length, 0)
  // 3 段很快的来回：速度超出 purr 上限、段数又不够 dizzy → 不发
  assert.equal(trace(createStroke(), [1, 2, 3, 4].map(() => DIZZY_LEG)).events.length, 0)
  // 均匀度不够：长短悬殊（200 vs 50 且都在下限之上）
  const ragged = [200, 50, 200, 50, 200].map(len => ({ len, dur: 60 }))
  assert.equal(trace(createStroke(), ragged).events.length, 0)
})

test('冷却：触发后 cooldownMs 内的移动不再触发、也不攒链；冷却过后可再次触发', () => {
  const stroke = createStroke()
  const first = trace(stroke, [1, 2, 3, 4, 5].map(() => DIZZY_LEG))
  assert.equal(first.events.length, 1)
  const end = first.t
  // 冷却期内继续乱划：0 事件
  const during = trace(stroke, [1, 2, 3, 4, 5].map(() => DIZZY_LEG), { t0: end + 20, x0: first.x, y0: first.y })
  assert.equal(during.events.length, 0)
  assert.ok(during.t < end + STROKE.cooldownMs + 100)
  // 冷却之后（中间有静默间隔）再来一轮完整动作 → 又能发一次
  const after = trace(stroke, [1, 2, 3, 4, 5].map(() => DIZZY_LEG), { t0: end + STROKE.cooldownMs + 50, x0: first.x, y0: first.y })
  assert.equal(after.events.length, 1)
})

test('静默期：两段之间停顿超过 quietMs 就断链', () => {
  const stroke = createStroke()
  // 前两段折返
  const a = trace(stroke, [1, 2].map(() => DIZZY_LEG), { t0: 0 })
  // 停顿 1 秒后再来三段：链已断，只有后 2 段闭合，不够 dizzy
  const b = trace(stroke, [1, 2, 3].map(() => DIZZY_LEG), { t0: a.t + 1000, x0: a.x, y0: a.y })
  assert.equal(b.events.length, 0)
})

test('非法输入与 reset：NaN/时间倒流/重复点都不炸、不产生事件', () => {
  const stroke = createStroke()
  assert.equal(stroke.add(NaN, 0, 0), null)
  assert.equal(stroke.add(0, 0, Infinity), null)
  assert.equal(stroke.add(100, 100, 0), null)
  assert.equal(stroke.add(100, 100, 10), null) // 采样步长 0 < minStep
  assert.equal(stroke.add(180, 100, 20), null)
  assert.equal(stroke.add(100, 100, 10), null) // 时间倒流
  stroke.reset()
  assert.equal(trace(stroke, [1, 2, 3, 4, 5].map(() => DIZZY_LEG)).events.length, 1, 'reset 后重新可用')
})

test('reduceMotion：创建时或逐次传入 reduced 一律不发事件', () => {
  assert.equal(trace(createStroke({ reduced: true }), [1, 2, 3, 4, 5].map(() => DIZZY_LEG)).events.length, 0)
  const stroke = createStroke()
  let x = 100, dir = 1, t = 0
  for (let leg = 0; leg < 5; leg++) {
    for (let i = 1; i <= 10; i++) {
      t += 6
      x += dir * 8
      assert.equal(stroke.add(x, 100, t, { reduced: true }), null)
    }
    dir = -dir
  }
})

test('strokeAllowed：只认 health=ok，且拒 reduceMotion / 不可见 / 摸头动画中', () => {
  assert.equal(strokeAllowed({ health: 'ok' }), true)
  assert.equal(strokeAllowed({ health: 'ok' }, { reduced: false, visible: true }), true)
  assert.equal(strokeAllowed({ health: 'attention' }), false)
  assert.equal(strokeAllowed({ health: 'unknown' }), false)
  assert.equal(strokeAllowed({}), false)
  assert.equal(strokeAllowed({ health: 'ok' }, { reduced: true }), false)
  assert.equal(strokeAllowed({ health: 'ok' }, { visible: false }), false)
  assert.equal(strokeAllowed({ health: 'ok' }, { hidden: true }), false)
  assert.equal(strokeAllowed({ health: 'ok' }, { greeting: true }), false)
  assert.equal(strokeAllowed({ health: 'ok', activity: 'busy' }), true, '忙时也能被逗一下：互动不是状态结论')
})

test('接入 sprite-player：两类事件都在 oneshot 表里，借现有行放一次就回落，不动区间栈/事实', () => {
  for (const name of ['cat', 'whale-maid']) {
    const { states } = atlas(name)
    assert.deepEqual(validateTables(DEFAULT_TABLES, states), [], `${name} 状态图含新事件后仍合格`)
    for (const [event, row] of [['pet.dizzy', 'alert'], ['pet.purr', 'happy']]) {
      assert.equal(DEFAULT_TABLES.oneshot[event], row)
      const player = createPlayer({ states })
      assert.equal(player.applyEvent('task.start'), true) // 开一个 busy 区间做底
      const depth = player.baseDepth()
      assert.equal(player.applyEvent(event), true)
      let snap = player.tick(1)
      assert.equal(snap.state, row, `${event} 应显示 ${row} 行`)
      assert.equal(snap.oneshot, row)
      assert.equal(player.baseDepth(), depth, '区间栈不受影响')
      assert.equal(snap.sticky, null, 'sticky 不受影响')
      // 放完一轮自动回落到底下区间（busy）
      let guard = 0
      do { snap = player.tick(states[row].durations[snap.col] + 1) } while (snap.oneshot && ++guard < 20)
      assert.equal(snap.oneshot, null)
      assert.equal(snap.state, 'busy')
    }
  }
  // 未知事件仍被忽略（不是什么都当互动）
  assert.equal(createPlayer().applyEvent('pet.unknown'), false)
})

test('接入 avatar-state：笔划只产出 petAction，不改事实、不改表情', () => {
  const status = { health: 'ok', activity: 'idle', approval: 'none' }
  const dizzy = deriveAvatar(status, { stroke: 'pet.dizzy' })
  assert.equal(dizzy.petAction, 'dizzy')
  assert.deepEqual({ health: dizzy.health, activity: dizzy.activity, approval: dizzy.approval }, status)
  assert.equal(dizzy.face, 'happy', '表情仍只由 health 决定')
  assert.equal(deriveAvatar(status, { stroke: 'purr' }).petAction, 'purr')
  // 事实为 unknown/attention 时 petAction 不改表情，也不把未知说成开心
  const unknown = deriveAvatar({ health: 'unknown' }, { stroke: 'pet.dizzy' })
  assert.equal(unknown.petAction, 'dizzy')
  assert.equal(unknown.face, 'confused')
  assert.equal(deriveAvatar({ health: 'attention' }, { stroke: 'pet.purr' }).face, 'worry')
  // 非法/缺省/reduceMotion → null
  assert.equal(deriveAvatar(status, { stroke: 'banana' }).petAction, null)
  assert.equal(deriveAvatar(status).petAction, null)
  assert.equal(deriveAvatar(status, { stroke: 'pet.dizzy', reduceMotion: true }).petAction, null)
  assert.equal(deriveAvatar(status, { stroke: 'pet.purr', reduceMotion: true }).petAction, null)
})

// ── 接线层 createStrokeBinding：监听/触发/冷却/卸载/门槛（用假 target，不需要 DOM） ──

function fakeTarget() {
  const listeners = new Map()
  return {
    listeners,
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push({ fn, opts })
    },
    removeEventListener(type, fn) {
      listeners.set(type, (listeners.get(type) ?? []).filter(entry => entry.fn !== fn))
    },
    emit(type, event) {
      for (const entry of [...(listeners.get(type) ?? [])]) entry.fn(event)
    },
  }
}

/** 用假 target 的 pointermove 事件喂一条折返轨迹。 */
function emitTrace(target, legs, { x0 = 100, y0 = 100, t0 = 0, substeps = 10 } = {}) {
  let x = x0, y = y0, t = t0, dir = 1
  target.emit('pointermove', { pointerType: 'mouse', buttons: 0, clientX: x, clientY: y, timeStamp: t })
  for (const leg of legs) {
    const { points, x1, y1 } = legPoints(x, y, dir, leg, substeps)
    const dt = leg.dur / substeps
    for (const p of points) {
      t += dt
      target.emit('pointermove', { pointerType: 'mouse', buttons: 0, clientX: p.x, clientY: p.y, timeStamp: t })
    }
    x = x1
    y = y1
    dir = -dir
  }
  return t
}

test('createStrokeBinding：passive 监听一次、喂出 pet.dizzy、stop 移除监听并幂等', () => {
  const target = fakeTarget()
  const events = []
  const binding = createStrokeBinding({
    target,
    view: { hidden: false },
    onEvent: name => events.push(name),
  })
  assert.equal(target.listeners.get('pointermove').length, 1)
  assert.deepEqual(target.listeners.get('pointermove')[0].opts, { passive: true })
  emitTrace(target, [1, 2, 3, 4, 5].map(() => DIZZY_LEG))
  assert.deepEqual(events, ['pet.dizzy'])
  binding.stop()
  binding.stop() // 幂等
  assert.equal(target.listeners.get('pointermove').length, 0)
  emitTrace(target, [1, 2, 3, 4, 5].map(() => DIZZY_LEG), { t0: 10_000 })
  assert.deepEqual(events, ['pet.dizzy'], 'stop 之后不再触发')
})

test('createStrokeBinding：只认 mouse/未按键、页面可见、canFire 通过；canFire 可挂 reduce-motion', () => {
  const target = fakeTarget()
  const events = []
  let gate = true
  const binding = createStrokeBinding({ target, view: { hidden: false }, canFire: () => gate, onEvent: name => events.push(name) })
  const emit = (x, y, t, extra = {}) => target.emit('pointermove', { pointerType: 'mouse', buttons: 0, clientX: x, clientY: y, timeStamp: t, ...extra })
  // 非 mouse / 按住键 → 忽略
  let t = 0
  for (let k = 0; k < 5; k++) {
    for (let i = 0; i < 4; i++) {
      t += 6
      emit((k % 2 ? 100 : 300) + (k % 2 ? i * 30 : -i * 30), 500, t, { pointerType: 'touch' })
      emit((k % 2 ? 100 : 300) + (k % 2 ? i * 30 : -i * 30), 500, t, { buttons: 1 })
    }
  }
  assert.equal(events.length, 0)
  // canFire=false（模拟 reduce-motion 或挂件不可见）→ 忽略
  gate = false
  emitTrace(target, [1, 2, 3, 4, 5].map(() => DIZZY_LEG), { t0: 5000 })
  assert.equal(events.length, 0)
  // 重新允许 → 又能触发
  gate = true
  emitTrace(target, [1, 2, 3, 4, 5].map(() => DIZZY_LEG), { t0: 20000 })
  assert.deepEqual(events, ['pet.dizzy'])
  binding.stop()
})

test('createStrokeBinding：document.hidden 时不采样；没有 target 时返回空 stop 不抛', () => {
  const target = fakeTarget()
  const events = []
  const binding = createStrokeBinding({ target, view: { hidden: true }, onEvent: name => events.push(name) })
  emitTrace(target, [1, 2, 3, 4, 5].map(() => DIZZY_LEG))
  assert.equal(events.length, 0)
  binding.stop()
  const empty = createStrokeBinding({ target: null })
  assert.equal(typeof empty.stop, 'function')
  empty.stop()
})

test('createStrokeBinding 接入播放器：事件只走 oneshot，放完回落，栈深度不变（不改业务事实）', () => {
  const { states } = atlas('cat')
  const player = createPlayer({ states })
  const target = fakeTarget()
  const seen = []
  const binding = createStrokeBinding({
    target, view: { hidden: false },
    onEvent: name => {
      seen.push(name)
      player.applyEvent(name)
    },
  })
  player.applyEvent('task.start')
  const depth = player.baseDepth()
  emitTrace(target, [1, 2, 3, 4, 5].map(() => DIZZY_LEG))
  assert.deepEqual(seen, ['pet.dizzy'])
  assert.equal(player.snapshot().state, 'alert')
  assert.equal(player.snapshot().oneshot, 'alert')
  assert.equal(player.baseDepth(), depth)
  let snap = player.tick(1)
  let guard = 0
  do { snap = player.tick(states.alert.durations[snap.col] + 1) } while (snap.oneshot && ++guard < 20)
  assert.equal(snap.oneshot, null)
  assert.equal(snap.state, 'busy')
  binding.stop()
})
