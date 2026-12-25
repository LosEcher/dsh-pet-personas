/**
 * followCat 的 DOM 驱动层测试（用最小假 DOM，不引 jsdom）：
 *   · 弹簧机接上后：pointermove 触发 rAF，逐帧改写 [data-depth] 与瞳孔，收敛后自动停表（无 rAF 泄漏）；
 *   · stop()：移除监听、取消待执行 rAF、恢复 transition、把姿态复位；
 *   · reduce-motion：完全不驱动（不排 rAF、不写 transform / 瞳孔）；
 *   · visibilitychange（页面隐藏）：复位并停表。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { followCat, GAZE } from '../src/pet-motion.mjs'

function fakeEnv({ reduced = false } = {}) {
  const win = new Map()
  const docMap = new Map()
  let nextId = 0
  let now = 0
  const raf = new Map()
  function listeners(map) {
    return {
      add(t, fn) { if (!map.has(t)) map.set(t, []); map.get(t).push(fn) },
      remove(t, fn) { map.set(t, (map.get(t) ?? []).filter(f => f !== fn)) },
      emit(t, ev) { for (const fn of [...(map.get(t) ?? [])]) fn(ev) },
      count(t) { return (map.get(t) ?? []).length },
    }
  }
  const winL = listeners(win)
  const docL = listeners(docMap)
  const window = { addEventListener: winL.add, removeEventListener: winL.remove }
  const doc = { hidden: false, addEventListener: docL.add, removeEventListener: docL.remove }
  const env = {
    win: winL, doc: docL, window, document: doc,
    setReduced(value) { env.reduced = value },
    reduced,
    rafCount: () => raf.size,
    step(ms = 16) {
      now += ms
      const pending = [...raf.entries()]
      raf.clear()
      for (const [, fn] of pending) fn(now)
    },
    install() {
      globalThis.window = window
      globalThis.document = doc
      globalThis.matchMedia = () => ({ matches: env.reduced, addEventListener() {}, removeEventListener() {} })
      globalThis.requestAnimationFrame = fn => { const id = ++nextId; raf.set(id, fn); return id }
      globalThis.cancelAnimationFrame = id => { raf.delete(id) }
      globalThis.DOMPoint = class DOMPoint {
        constructor(x, y) { this.x = x; this.y = y }
        matrixTransform(m) { return { x: this.x * m.a + m.e, y: this.y * m.d + m.f } }
      }
    },
  }
  return env
}

function makeEl(depth = '', side = '') {
  return { dataset: depth === '' ? {} : { depth, side }, style: { transform: '', transition: '' } }
}

function fakeSvg() {
  const layers = [makeEl('1.6'), makeEl('1.1'), makeEl('5.8', '-1'), makeEl('5.8', '1')]
  const pupils = Array.from({ length: 8 }, () => ({
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v },
  }))
  const tail = makeEl()
  const ears = [makeEl(), makeEl()]
  const pose = { getScreenCTM: () => ({ a: 1, d: 1, e: 0, f: 0 }) }
  const svg = {
    dataset: {},
    querySelectorAll(sel) {
      if (sel === '[data-depth]') return layers
      if (sel === '.winter-pupil') return pupils
      if (sel === '.winter-cat-ear') return ears
      return []
    },
    querySelector(sel) {
      if (sel === '.cat-pose') return pose
      if (sel === '.winter-tail-sweep' || sel === '.av-tail') return tail
      return null
    },
  }
  return { svg, layers, pupils, tail, ears }
}

const mouse = (x, y) => ({ pointerType: 'mouse', buttons: 0, clientX: x, clientY: y })

test('followCat：弹簧驱动 rAF（头眼快、躯干滞后），收敛后自动停表，无 rAF 泄漏', () => {
  const env = fakeEnv()
  env.install()
  const { svg, layers, pupils, tail, ears } = fakeSvg()
  const stop = followCat(svg)
  assert.equal(env.win.count('pointermove'), 1)
  assert.equal(env.win.count('blur'), 1)
  assert.equal(env.doc.count('visibilitychange'), 1)

  env.win.emit('pointermove', mouse(400, 200))
  assert.equal(env.rafCount(), 1, 'pointermove 应排一帧 rAF')
  // pointermove 不应同步写 DOM（把计算放进帧里）
  assert.equal(layers[0].style.transform, '')

  // 第一帧：目标已设，头/眼开始动，但还没到目标（弹簧，不是瞬移）
  env.step(16)
  const eyeFirst = layers[2].style.transform
  const bodyFirst = layers[0].style.transform
  assert.match(eyeFirst, /^translateX\(-?\d+\.\d+px\) scaleX\(1\.\d+\)$/)
  assert.match(bodyFirst, /^translateX\(-?\d+\.\d+px\) scaleX\(1(\.\d+)?\)$/)
  assert.ok(pupils[0].attrs.cx !== undefined && Number.isFinite(Number(pupils[0].attrs.cx)))
  assert.ok(ears[0].style.transform === '' || ears[0].style.transform.startsWith('rotate('))
  assert.equal(layers[0].style.transition, 'none', '弹簧自己负责平滑，不叠加 CSS 过渡')

  // 逐帧推进到收敛：帧数有限，收敛后 rAF 队列为空（自动停表）
  let frames = 1
  let lastBody = bodyFirst
  while (env.rafCount() > 0 && frames < 400) {
    env.step(16)
    frames += 1
    lastBody = layers[0].style.transform
  }
  assert.ok(env.rafCount() === 0, `收敛后应停表，实际仍有 ${env.rafCount()} 帧排队（frames=${frames}）`)
  assert.ok(frames < 400)
  assert.notEqual(lastBody, bodyFirst, '躯干应随时间继续靠近目标')
  assert.ok(tail.style.transform === '' || tail.style.transform.includes('translateX'))

  // stop：移除监听、复位 transform、恢复 transition
  stop()
  assert.equal(env.win.count('pointermove'), 0)
  assert.equal(env.win.count('blur'), 0)
  assert.equal(env.doc.count('visibilitychange'), 0)
  assert.equal(env.rafCount(), 0)
  assert.equal(layers[0].style.transition, '')
  assert.match(layers[0].style.transform, /^translateX\(0\.000px\) scaleX\(1\.0000\)$/)
  assert.equal(tail.style.transform, '')
})

test('followCat：reduce-motion 下完全不驱动（不排 rAF、不写 transform/瞳孔）', () => {
  const env = fakeEnv({ reduced: true })
  env.install()
  const { svg, layers, pupils } = fakeSvg()
  const stop = followCat(svg)
  for (let i = 0; i < 5; i++) env.win.emit('pointermove', mouse(500 + i * 10, 180))
  assert.equal(env.rafCount(), 0)
  assert.equal(layers[0].style.transform, '')
  assert.equal(layers[2].style.transform, '')
  assert.deepEqual(pupils[0].attrs, {})
  stop()
})

test('followCat：非 mouse / 按住键 / greeting / 页面隐藏 都不驱动；visibilitychange 复位并停表', () => {
  const env = fakeEnv()
  env.install()
  const { svg, layers } = fakeSvg()
  const stop = followCat(svg)
  env.win.emit('pointermove', { pointerType: 'touch', buttons: 0, clientX: 400, clientY: 200 })
  env.win.emit('pointermove', { pointerType: 'mouse', buttons: 1, clientX: 400, clientY: 200 })
  assert.equal(env.rafCount(), 0)
  svg.dataset.greeting = 'cheek'
  env.win.emit('pointermove', mouse(400, 200))
  assert.equal(env.rafCount(), 0, '摸头动画期间不抢')
  delete svg.dataset.greeting

  env.win.emit('pointermove', mouse(400, 200))
  env.step(16)
  assert.equal(env.rafCount(), 1)
  assert.notEqual(layers[0].style.transform, 'translateX(0.000px) scaleX(1.0000)')
  env.doc.emit('visibilitychange', {})
  assert.equal(env.rafCount(), 0, '隐藏时停表')
  assert.match(layers[0].style.transform, /^translateX\(0\.000px\) scaleX\(1\.0000\)$/)
  stop()
})

test('GAZE 常量可调但默认值合理（τ55ms / 二阶弹簧 / 次级摆动）', () => {
  assert.equal(GAZE.headTauMs, 55)
  assert.ok(GAZE.bodyStiffness > 0 && GAZE.bodyDamping > 0)
  assert.ok(GAZE.swayTauMs > GAZE.headTauMs)
})
