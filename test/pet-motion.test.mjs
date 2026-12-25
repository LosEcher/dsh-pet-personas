import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createMotion, motionAllowed, createLure, winterOutfit, GAZE, gazeAim, createGaze } from '../src/pet-motion.mjs'
import { normalize, updateProfile } from '../src/pet-prefs.mjs'

for (const persona of ['cat', 'whale-maid']) {
  test(`${persona} 独立动作表、冷却、最近两次去重`, () => {
    const stem = new URL(`../pixel/art/${persona}-sheet.atlas.json`, import.meta.url)
    const { poses, cell } = JSON.parse(readFileSync(stem))
    assert.deepEqual(poses.atlas, [poses.durations.length * cell[0], poses.actions.length * cell[1]])
    assert.equal(new Set(poses.actions).size, 4)
    for (const [name, durations] of Object.entries(poses.timings)) {
      assert.ok(poses.actions.includes(name))
      assert.equal(durations.length, poses.durations.length)
      assert.ok(durations.every(ms => Number.isInteger(ms) && ms > 0))
    }
    if (persona === 'cat') assert.ok(poses.timings.chase[2] < poses.durations[2])
    else assert.ok(poses.timings.chin[2] > poses.durations[2])
    const bytes = readFileSync(new URL(`${persona}-sheet.poses.webp`, stem))
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
    assert.ok(bytes.length < 40960)
    const motion = createMotion(poses, () => 0)
    assert.equal(motion.delay('off'), null)
    assert.equal(motion.delay('normal'), 25000)
    assert.equal(motion.delay('active'), 15000)
    assert.deepEqual([0, 25000, 50000, 75000, 100000, 180000].map(ms => motion.pick(ms)), [0, 1, 2, 3, null, 0])
    assert.equal(motion.pick(500000), 1)
    assert.equal(motion.pick(900000), 2)
  })
}

test('仅在明确空闲且可见时允许动作', () => {
  const status = { health: 'ok', activity: 'idle', approval: 'none' }
  const options = { state: 'idle', visible: true }
  assert.ok(motionAllowed(status, options))
  for (const patch of [{ health: 'unknown' }, { health: 'attention' }, { activity: 'busy' }, { approval: 'pending' }, { approval: 'unknown' }]) {
    assert.equal(motionAllowed({ ...status, ...patch }, options), false)
  }
  for (const patch of [{ visible: false }, { interacting: true }, { alert: true }, { reduced: true }, { state: 'sleep' }]) {
    assert.equal(motionAllowed(status, { ...options, ...patch }), false)
  }
  assert.equal(normalize({ idleMotion: 'bad' }).idleMotion, 'normal')
  assert.equal(normalize({ idleMotion: 'off' }).idleMotion, 'off')
})


test('栗子的节日装扮使用本地月份，切换角色时独立保存', () => {
  const december = new Date(2026, 11, 31, 23, 59)
  const january = new Date(2027, 0, 1)
  assert.equal(winterOutfit('auto', december), true)
  assert.equal(winterOutfit('auto', january), false)
  assert.equal(winterOutfit('classic', december), false)
  assert.equal(winterOutfit('winter', january), true)
  const cat = normalize({ persona: 'cat', outfit: 'invalid' })
  assert.equal(cat.outfit, 'auto')
  const whale = updateProfile(updateProfile(cat, { outfit: 'classic' }), { persona: 'whale-maid' })
  assert.equal(whale.outfit, undefined)
  assert.equal(updateProfile(whale, { persona: 'cat' }).outfit, 'classic')
})

test('单向经过、微小抖动和冷却期间不扑，左右折返各扑一次', () => {
  const lure = createLure()
  const sweep = (xs, time) => xs.filter((x, i) => lure.move(x, time + i * 16)).length
  assert.equal(sweep([.1, .4, .7, .69, .71], 0), 0)
  assert.equal(sweep([.4, .1], 100), 1)
  assert.equal(sweep([.8, .2, .5], 500), 0)
  assert.equal(sweep([.8, .2, .5], 1400), 1)
  assert.equal(sweep([.1, .7], 3000), 0)
  assert.equal(sweep([.1], 3600), 0)
  lure.reset()
  assert.equal(sweep([.8, .79], 3700), 0)
})

// ── 视线/次级运动：弹簧机（纯函数） ────────────────────────────────────

test('gazeAim：tanh 归一化、左右对称、有界，近场增益明显大于远场', () => {
  assert.deepEqual(gazeAim(0, 0), { near: true, turn: 0, x: 0, y: 0 })
  const left = gazeAim(-120, 20)
  const right = gazeAim(120, 20)
  assert.equal(left.near, false)
  assert.equal(right.near, false)
  assert.ok(Math.abs(left.turn + right.turn) < 1e-12, '左右对称')
  assert.ok(Math.abs(left.x + right.x) < 1e-12)
  for (const v of [left, right, gazeAim(30, -20), gazeAim(9999, -9999)]) {
    for (const key of ['turn', 'x', 'y']) {
      assert.ok(Number.isFinite(v[key]) && Math.abs(v[key]) <= 1, `${key} 应落在 [-1,1]: ${v[key]}`)
      assert.ok(Math.abs(v[key]) < 1 || Math.abs(v[key]) === 1, '饱和到 ±1 也算合法')
    }
  }
  // 近场（精灵面部附近）同样像素位移带来更大偏转：近场斜率 / 远场斜率 > 1.5
  const near = gazeAim(40, -20)
  const far = gazeAim(160, -20)
  assert.equal(near.near, true)
  assert.ok(near.turn / 40 > (far.turn / 160) * 1.5, `近场增益不足: ${near.turn / 40} vs ${far.turn / 160}`)
  // 近场盒子的边界：|dx|<=66 且 -81<=dy<=0
  assert.equal(gazeAim(66, -81).near, true)
  assert.equal(gazeAim(66, 0).near, true)
  assert.equal(gazeAim(67, -20).near, false)
  assert.equal(gazeAim(20, 1).near, false)
  assert.equal(gazeAim(20, -82).near, false)
})

test('createGaze：头部一阶弹簧 τ≈55ms（渐进、无超调），躯干二阶弹簧滞后，耳尾次级摆动随后收敛', () => {
  const gaze = createGaze()
  const target = gazeAim(80, -20)
  assert.ok(target.turn > .2)
  gaze.aim(80, -20)
  assert.equal(gaze.settled(), false)
  const first = gaze.step(16)
  assert.ok(first.head.turn > 0 && first.head.turn < target.turn, '16ms 后应只走了一部分')
  // 时间常数：走满 55ms 时应达到目标的 ~63%
  gaze.step(55 - 16)
  const s = gaze.snapshot()
  const ratio = s.head.turn / target.turn
  assert.ok(Math.abs(ratio - (1 - Math.exp(-1))) < .03, `τ≈55ms 不成立: ${ratio}`)
  assert.ok(Math.abs(s.body) < Math.abs(s.head.turn), '躯干应滞后于头/眼')
  assert.ok(Math.abs(s.sway) > 1e-4, '头/躯干时差应驱动次级摆动')
  // 连续推进到收敛：不超调（留 1% 容差）、单调逼近、不动点稳定
  let prev = s.head.turn
  let settled = false
  for (let i = 0; i < 120; i++) {
    const snap = gaze.step(16)
    assert.ok(snap.head.turn <= target.turn * 1.01, `头部超调: ${snap.head.turn} > ${target.turn}`)
    assert.ok(snap.head.turn >= prev - 1e-9, '头部应单调逼近')
    prev = snap.head.turn
    if (gaze.settled()) { settled = true; break }
  }
  assert.equal(settled, true, '~2s 内应收敛并停表')
  const done = gaze.snapshot()
  assert.ok(Math.abs(done.head.turn - target.turn) < GAZE.settleEpsilon)
  assert.ok(Math.abs(done.head.x - target.x) < GAZE.settleEpsilon)
  assert.ok(Math.abs(done.body - target.turn) < GAZE.settleEpsilon)
  assert.ok(Math.abs(done.sway) < 5e-3)
  // 瞳孔输出保持在单位圆内，且方向与目标一致
  assert.ok(Math.hypot(done.pupil.x, done.pupil.y) <= 1.9)
  assert.ok(done.pupil.x > 0, '向右上看 → 瞳孔向右')
  assert.ok(done.pupil.y < 0, '向上看 → 瞳孔向上（SVG y 向下）')
})

test('createGaze：dt 边界（0/负/超大）稳静，reset 清空并立刻 settled', () => {
  const gaze = createGaze()
  gaze.aim(60, -30)
  const before = gaze.snapshot()
  assert.deepEqual(gaze.step(0).head, before.head)
  assert.deepEqual(gaze.step(-5).head, before.head)
  const huge = gaze.step(1e9) // dt 封顶 64ms，不应炸/NaN
  for (const v of [huge.head.x, huge.head.y, huge.head.turn, huge.body, huge.sway]) assert.ok(Number.isFinite(v))
  assert.equal(gaze.settled(), false)
  gaze.reset()
  assert.equal(gaze.settled(), true)
  const zero = gaze.snapshot()
  assert.deepEqual(zero.head, { x: 0, y: 0, turn: 0 })
  assert.equal(zero.body, 0)
  assert.equal(zero.sway, 0)
  assert.deepEqual(zero.pupil, { x: 0, y: 0 })
})

test('createGaze：pause 后重新瞄准，不依赖上一次的瞬态（reset 后可用）', () => {
  const gaze = createGaze()
  gaze.aim(90, -20)
  for (let i = 0; i < 200; i++) gaze.step(16)
  assert.equal(gaze.settled(), true)
  gaze.reset()
  gaze.aim(-90, -20)
  for (let i = 0; i < 4; i++) gaze.step(16)
  const mid = gaze.snapshot()
  assert.ok(mid.head.turn < 0 && Math.abs(mid.head.turn) < Math.abs(gazeAim(-90, -20).turn), '左转应渐进而非瞬移')
})
