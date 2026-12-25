// 动作与业务播放器互相独立。换角色重建，暂停时保留每个动作的冷却。
export function createMotion(spec, random = Math.random) {
  const history = new Map()
  const recent = []
  return {
    delay(mode) {
      const range = spec?.delays?.[mode]
      if (!Array.isArray(range)) return null
      return range[0] + Math.floor(random() * (range[1] - range[0]))
    },
    pick(now) {
      const available = spec.actions.filter(name => !recent.includes(name) &&
        (!history.has(name) || now - history.get(name) >= spec.cooldown))
      if (!available.length) return null
      const name = available[Math.floor(random() * available.length)]
      history.set(name, now)
      recent.push(name)
      if (recent.length > 2) recent.shift()
      return spec.actions.indexOf(name)
    },
  }
}

export function motionAllowed(status, options) {
  return status?.health === 'ok' && status.activity === 'idle' && status.approval === 'none' &&
    options.visible && !options.alert && !options.interacting && !options.reduced && options.state === 'idle'
}

export function winterOutfit(outfit, date = new Date()) {
  return outfit === 'winter' || (outfit === 'auto' && date.getMonth() === 11)
}

// 只认精灵区域内的一次折返。坐标按精灵宽度归一化，方向由出爪时的位置决定。
export function createLure() {
  let start, previous, lastAt, cooldown = 0
  return {
    reset() { start = previous = undefined },
    move(x, now) {
      if (now < cooldown) return false
      if (previous === undefined || now - lastAt > 320) start = previous = x
      lastAt = now
      const outward = previous - start
      const returning = previous - x
      if (Math.abs(outward) >= .22 && Math.abs(returning) >= .12 && outward * returning > 0) {
        cooldown = now + 1200
        start = previous = undefined
        return true
      }
      if (Math.abs(outward) < .22 || outward * returning <= 0) previous = x
      return false
    },
  }
}

// ── 视线 / 次级运动（纯函数，可在 node 里单测；followCat 只负责把它接到 DOM） ──
//
// 思路来自公开的光标宠物作品（例如 catcursor.space 的"头/眼/躯干分层滞后"）：目光目标
// 用 tanh 映射成 [-1,1] 的归一过量，再分别经过**快弹簧（头/眼，τ≈55ms）**、**二阶弹簧（躯干，
// 略欠阻尼、滞后约 130ms）** 与 **次级摆动（耳/尾，τ≈120ms）**。数值、公式与实现均为本仓自写，
// 没有复用对方代码或参数表。
//
// 近场增益：指针离精灵面部越近，同样的像素位移带来的偏转越大（贴近时更"盯人"）；远场用更
// 平的斜率，避免满屏乱飞时头甩得太夸张。
export const GAZE = Object.freeze({
  near: Object.freeze({ halfWidth: 66, top: -81, bottom: 0 }),
  headTauMs: 55,
  bodyStiffness: 170,
  bodyDamping: 22,
  swayTauMs: 120,
  settleEpsilon: 0.002,
})

/** 指针相对面部中心的像素位移 → 归一化偏转 {turn, x, y, near}。纯函数。 */
export function gazeAim(dx, dy) {
  const near = Math.abs(dx) <= GAZE.near.halfWidth && dy >= GAZE.near.top && dy <= GAZE.near.bottom
  return {
    near,
    turn: Math.tanh(dx / (near ? 57 : 110)),
    x: Math.tanh(dx / (near ? 25 : 60)),
    y: Math.tanh(dy / (near ? 30 : 85)),
  }
}

/**
 * 注视弹簧机（无 DOM、无定时器）：`aim(dx,dy)` 设目标，`step(dtMs)` 推进一步。
 *   head  — 头/眼弹簧（一阶，τ=headTauMs），驱动瞳孔与 `[data-depth>=4]` 的眼组；
 *   body  — 头身/躯干二阶弹簧（稍欠阻尼，滞后），驱动其余 `[data-depth]` 层；
 *   sway  — 次级摆动 = 头与躯干的"时差"再过一阶低通，驱动耳/尾的跟摆。
 */
export function createGaze() {
  let target = { x: 0, y: 0, turn: 0, near: false }
  let head = { x: 0, y: 0, turn: 0 }
  let body = 0
  let velocity = 0
  let sway = 0

  function aim(dx, dy) {
    target = gazeAim(dx, dy)
    return target
  }

  function snapshot() {
    const distance = Math.max(1, Math.hypot(head.x, head.y))
    return {
      head: { ...head },
      body,
      sway,
      near: target.near,
      pupil: { x: 1.65 * head.x / distance, y: .92 * head.y / distance },
    }
  }

  function step(dtMs) {
    const dt = Math.min(64, Math.max(0, Number(dtMs) || 0)) / 1000
    if (!dt) return snapshot()
    const kh = 1 - Math.exp(-dt / (GAZE.headTauMs / 1000))
    head = {
      x: head.x + (target.x - head.x) * kh,
      y: head.y + (target.y - head.y) * kh,
      turn: head.turn + (target.turn - head.turn) * kh,
    }
    for (let remaining = dt; remaining > 1e-6;) {
      const h = Math.min(remaining, 0.008)
      velocity += (GAZE.bodyStiffness * (target.turn - body) - GAZE.bodyDamping * velocity) * h
      body += velocity * h
      remaining -= h
    }
    const ks = 1 - Math.exp(-dt / (GAZE.swayTauMs / 1000))
    sway += ((head.turn - body) - sway) * ks
    return snapshot()
  }

  function settled() {
    const eps = GAZE.settleEpsilon
    return Math.abs(head.x - target.x) < eps && Math.abs(head.y - target.y) < eps &&
      Math.abs(head.turn - target.turn) < eps && Math.abs(body - target.turn) < eps &&
      Math.abs(velocity) < eps * 8 && Math.abs(sway - (head.turn - body)) < eps
  }

  function reset() {
    target = { x: 0, y: 0, turn: 0, near: false }
    head = { x: 0, y: 0, turn: 0 }
    body = 0
    velocity = 0
    sway = 0
  }

  return { aim, step, settled, reset, snapshot }
}

// 从 Cindy WinterCatArt / winterCatPet (Apache-2.0) 适配到方形 DSH 视口。
// 用变换后的面部中心，拖到面朝左时目光也会镜像跟随。
// 行为约定不变：返回 stop()；pointermove 才激活；reduce-motion 时完全不驱动（保持静态）。
export function followCat(svg) {
  const layers = Array.from(svg.querySelectorAll('[data-depth]')).map(el => {
    const depth = Number(el.dataset.depth) || 0
    return { el, depth, side: Number(el.dataset.side) || 0, eye: depth >= 4 }
  })
  const pupils = svg.querySelectorAll('.winter-pupil')
  const pose = svg.querySelector('.cat-pose')
  const tail = svg.querySelector('.winter-tail-sweep') || svg.querySelector('.av-tail')
  const ears = Array.from(svg.querySelectorAll('.winter-cat-ear'))
  const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  const gaze = createGaze()
  let frame = 0
  let running = false
  let last = 0
  let pointer = null
  let dirty = false
  let untransitioned = false

  const reduced = () => Boolean(motion && motion.matches)

  function write() {
    if (svg.dataset.greeting) return // 摸头/蹭脸用 WAAPI 改这些部件，别抢
    const s = gaze.snapshot()
    for (const layer of layers) {
      const turn = layer.eye ? s.head.turn : s.body
      const offset = layer.depth * turn - layer.side * 2 * turn * turn
      const width = 1 - Math.max(0, layer.side * turn) * .26
      layer.el.style.transform = 'translateX(' + offset.toFixed(3) + 'px) scaleX(' + width.toFixed(4) + ')'
    }
    for (const pupil of pupils) {
      pupil.setAttribute('cx', s.pupil.x.toFixed(3))
      pupil.setAttribute('cy', s.pupil.y.toFixed(3))
    }
    if (tail) tail.style.transform = s.sway ? 'translateX(' + Math.max(-5, Math.min(5, s.sway * 7)).toFixed(2) + 'px)' : ''
    for (const ear of ears) ear.style.transform = s.sway ? 'rotate(' + (s.sway * 7).toFixed(2) + 'deg)' : ''
  }

  function loop(now) {
    frame = 0
    if (!running) return
    const dt = last ? Math.min(64, now - last) : 16
    last = now
    if (dirty) {
      dirty = false
      if (pointer) {
        const matrix = pose.getScreenCTM()
        if (matrix) {
          const center = new DOMPoint(37, 38).matrixTransform(matrix)
          gaze.aim((pointer.x - center.x) * Math.sign(matrix.a), pointer.y - center.y)
        }
      }
    }
    gaze.step(dt)
    write()
    if (gaze.settled() && !dirty) { running = false; last = 0; return }
    frame = requestAnimationFrame(loop)
  }

  function start() {
    if (running || reduced()) return
    running = true
    last = 0
    if (!untransitioned) {
      untransitioned = true
      for (const layer of layers) layer.el.style.transition = 'none' // 弹簧已经负责平滑，别叠加 CSS 过渡
    }
    frame = requestAnimationFrame(loop)
  }

  function move(event) {
    if (event.buttons || event.pointerType !== 'mouse' || document.hidden || svg.dataset.greeting) return
    if (reduced()) return
    pointer = { x: event.clientX, y: event.clientY }
    dirty = true
    start()
  }

  function reset() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    running = false
    last = 0
    dirty = false
    pointer = null
    gaze.reset()
    if (untransitioned) {
      untransitioned = false
      for (const layer of layers) layer.el.style.transition = ''
    }
    write()
    if (tail) tail.style.transform = ''
    for (const ear of ears) ear.style.transform = ''
  }

  window.addEventListener('pointermove', move)
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', reset)
  motion?.addEventListener?.('change', reset)
  return () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('blur', reset)
    document.removeEventListener('visibilitychange', reset)
    motion?.removeEventListener?.('change', reset)
    reset()
  }
}

export function petCat(svg, clientX, clientY) {
  const matrix = svg.querySelector('.cat-pose').getScreenCTM()
  if (!matrix || !matrix.a) return
  const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
  const side = x < 37 ? -1 : 1
  const greeting = y < 28 ? 'nuzzle' : y < 63 ? 'cheek' : 'knead'
  svg.dataset.greeting = greeting
  const animations = []
  function move(selector, duration, beats) {
    const part = svg.querySelector(selector)
    for (const animation of part.getAnimations()) {
      if (animation.id === 'cat-pet') animation.cancel()
    }
    const keyframes = [[0, 0, 0, 0], ...beats, [1, 0, 0, 0]].map(([offset, dx, dy, angle]) => ({
      offset, transform: 'translate(' + dx * side + 'px,' + dy + 'px) rotate(' + angle * side + 'deg)',
      easing: 'cubic-bezier(.35,0,.24,1)',
    }))
    animations.push(part.animate(keyframes, { id: 'cat-pet', duration }))
  }
  if (greeting === 'knead') {
    move(side < 0 ? '.paw-left' : '.paw-right', 1380, [[.12, 0, -3.6, 0], [.24, 0, .8, 0], [.47, 0, 0, 0], [.61, 0, -2.8, 0], [.76, 0, .7, 0]])
    move(side < 0 ? '.paw-right' : '.paw-left', 1380, [[.22, 0, 0, 0], [.35, 0, -3.1, 0], [.49, 0, .9, 0], [.7, 0, 0, 0]])
    move('.winter-head', 1460, [[.24, 1.4, 2.3, 2.3], [.49, -1, 2.6, -1.8], [.73, .9, 2, 1.6]])
  } else {
    const rub = greeting === 'cheek'
    move(side < 0 ? '.ear-left' : '.ear-right', rub ? 950 : 680, [[.13, 0, 0, rub ? 5 : 12], [.38, 0, 0, rub ? 11 : 5], [.72, 0, 0, -1.5]])
    move('.winter-head', rub ? 1260 : 970, [[.13, .8, 0, 1.2], [.37, rub ? 3 : 2.2, -.4, rub ? 6.5 : 4.5], [.55, rub ? 3.2 : 2.4, .4, rub ? 7 : 4.8], [.73, 2.5, 2, 4]])
    move('.winter-tail-sweep', rub ? 1310 : 1050, [[.22, 0, 0, 0], [.57, 0, 0, -6], [.8, 0, 0, -3.2]])
  }
  Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
    if (!svg.getAnimations({ subtree: true }).some(animation => animation.id === 'cat-pet')) delete svg.dataset.greeting
  })
}
