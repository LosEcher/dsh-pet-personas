/**
 * pet-stroke.mjs — 指针轨迹 → 情绪动作（纯函数状态机，无 DOM、无定时器、可单测）。
 *
 * 动机：桌宠/光标宠物的互动不止点一下。把鼠标"快速乱划"和"慢悠悠画弧"翻译成两种情绪动作，
 * 是公开作品 catcursor.space 给过的一个好思路（它的 cat controller 里有折返段 / 单向性 / 速度 /
 * 均匀度这组概念）。这里**只借鉴思路**：阈值、公式、状态机都为我们的宠物自定，未复制其代码
 * 或参数表；识别结果也不碰任何业务事实，只作为一次性互动动作交给 sprite-player 的 oneshot。
 *
 * 两类动作（事件名见 STROKE.events，对应 DEFAULT_TABLES.oneshot）：
 *   dizzy — 快速、笔直、来回均匀地乱划（像把猫转晕）：≥4 段折返，总时长 ≤withinMs，平均速度够快，
 *           每段够直、够长、够匀；
 *   purr  — 慢速、带弧度的来回画圈（像逗猫打呼噜）：≥3 段折返，速度落在慢档，至少一段明显弯曲。
 *
 * 纪律：
 *   · 只有 health=ok 且未 reduce-motion、挂件可见时才该生效（strokeAllowed 供消费端判定）；
 *   · 触发后进入冷却（cooldownMs），冷却期间的移动不累计，也不补发；
 *   · 两段之间静默超过 quietMs 就断链，避免把"上午划一下、下午划一下"拼成一次；
 *   · 输入非法（NaN/Infinity/时间倒流/采样步长过小）一律当没发生。
 */

export const STROKE = Object.freeze({
  minStep: 2.5,        // px：小于它的抖动不算移动
  quietMs: 360,        // ms：两段间隔超过它就断链
  cooldownMs: 1600,    // ms：触发一次后的冷却
  windowMs: 2600,      // ms：一整条链最多跨多久
  minLeg: 6,           // px：够长才算"一段"（更短的只累积 path）
  maxLegs: 24,         // 只保留最近 N 段
  straightLimit: 1.35, // path/chord 超过它就不算"笔直"（画圆弧的绕路比）
  arcMin: 1.12,        // purr 要求至少一段的 path/chord 超过它（证明"带弧度"）
  dizzy: Object.freeze({
    strokes: 4,
    withinMs: 900,
    minLen: 50,        // px：每段最短
    minSpeed: 900,     // px/s：整条链平均速度下限
    eachSpeed: 320,    // px/s：每一段的速度下限
    even: 0.3,         // 最短段/最长段 的均匀度下限
  }),
  purr: Object.freeze({
    strokes: 3,
    minLen: 8,
    maxLen: 220,
    maxDurMs: 380,     // 单段最久
    minSpeed: 40,      // px/s
    maxSpeed: 800,     // px/s
    even: 0.35,
    minTotal: 60,      // px：整条链总路程
  }),
  events: Object.freeze({ dizzy: 'pet.dizzy', purr: 'pet.purr' }),
})

const events = STROKE.events

/**
 * 笔划读取器。
 * @param {{reduced?: boolean}} [options] reduced=true 时永远返回 null（减少动效下不做笔划互动）。
 * @returns {{add(x:number,y:number,t:number,opts?:{reduced?:boolean}): ('pet.dizzy'|'pet.purr'|null), reset(): void}}
 */
export function createStroke(options = {}) {
  const reduced = Boolean(options.reduced)
  let cooldownUntil = -Infinity
  let legs = []
  let anchor = null // 当前段的起点（折返点） {x,y,t}
  let last = null   // 上一个采样点 {x,y,t}
  let path = 0      // 当前段累计路程（px）

  function clear() {
    legs = []
    anchor = null
    last = null
    path = 0
  }

  function reset() {
    clear()
    cooldownUntil = -Infinity
  }

  function closing() {
    const legLen = Math.hypot(last.x - anchor.x, last.y - anchor.y)
    legs.push({
      len: legLen,
      dur: Math.max(1, last.t - anchor.t),
      straight: Math.max(1, path / Math.max(1, legLen)),
      t0: anchor.t,
      t1: last.t,
    })
    if (legs.length > STROKE.maxLegs) legs.shift()
  }

  function dizzy() {
    const cfg = STROKE.dizzy
    if (legs.length < cfg.strokes) return false
    const chain = legs.slice(-cfg.strokes)
    const totalDur = chain[chain.length - 1].t1 - chain[0].t0 // ms
    if (totalDur <= 0 || totalDur > cfg.withinMs) return false
    const lens = chain.map(l => l.len)
    if (lens.some(len => len < cfg.minLen)) return false
    if (chain.some(l => l.len / l.dur * 1000 < cfg.eachSpeed)) return false
    if (chain.some(l => l.straight > STROKE.straightLimit)) return false
    const totalLen = lens.reduce((a, b) => a + b, 0)
    if (totalLen / totalDur * 1000 < cfg.minSpeed) return false
    if (Math.min(...lens) / Math.max(...lens) < cfg.even) return false
    return true
  }

  function purr() {
    const cfg = STROKE.purr
    if (legs.length < cfg.strokes) return false
    const chain = legs.slice(-cfg.strokes)
    const totalDur = chain[chain.length - 1].t1 - chain[0].t0 // ms
    if (totalDur <= 0 || totalDur > STROKE.windowMs) return false
    if (chain.some(l => l.len < cfg.minLen || l.len > cfg.maxLen || l.dur > cfg.maxDurMs)) return false
    const lens = chain.map(l => l.len)
    const totalLen = lens.reduce((a, b) => a + b, 0)
    if (totalLen < cfg.minTotal) return false
    const avg = totalLen / totalDur * 1000
    if (avg < cfg.minSpeed || avg > cfg.maxSpeed) return false
    if (Math.min(...lens) / Math.max(...lens) < cfg.even) return false
    return chain.some(l => l.straight > STROKE.arcMin)
  }

  function finish(t) {
    const event = dizzy() ? events.dizzy : purr() ? events.purr : null
    if (!event) return null
    cooldownUntil = t + STROKE.cooldownMs
    clear()
    return event
  }

  function add(x, y, t, opts = {}) {
    if (reduced || opts.reduced) return null
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(t)) return null
    if (t < cooldownUntil) { last = { x, y, t }; anchor = { x, y, t }; legs = []; path = 0; return null }
    if (!last) { last = { x, y, t }; anchor = { x, y, t }; path = 0; return null }
    const dt = t - last.t
    if (dt < 0) return null
    if (dt > STROKE.quietMs) { clear(); last = { x, y, t }; anchor = { x, y, t }; return null }
    const stepDx = x - last.x
    const stepDy = y - last.y
    const step = Math.hypot(stepDx, stepDy)
    if (step < STROKE.minStep) return null // 采样点太近：不更新 last，避免把慢速微动攒成步长
    const legDx = last.x - anchor.x
    const legDy = last.y - anchor.y
    const legLen = Math.hypot(legDx, legDy)
    if (legLen >= STROKE.minLeg && stepDx * legDx + stepDy * legDy < 0) {
      // 折返：上一段在这里收尾，当前点成为新一段的起点
      closing()
      anchor = { x: last.x, y: last.y, t: last.t }
      path = step
      last = { x, y, t }
      return finish(t)
    }
    path += step
    last = { x, y, t }
    return null
  }

  return { add, reset }
}

/**
 * 把笔划读取器接到事件源上（默认 window 的 pointermove，passive、只读、不 preventDefault）。
 * 返回 { stop }：stop 幂等，移除监听并重置读取器；组件卸载/销毁时必须调。
 *
 * 为什么要单独一层：消费端（Web 浮层、DSH OS 桌面）的挂载/卸载/隐藏/减少动效守卫各不相同，
 * 但“监听 → 过滤指针事件 → 喂采样 → 发事件”这段必须只写一遍、可单测（传一个假 target 即可）。
 *
 * @param {{
 *   target?: EventTarget, stroke?: ReturnType<typeof createStroke>,
 *   view?: {{hidden?: boolean}}, now?: (event: any) => number,
 *   canFire?: (event: any) => boolean, onEvent?: (event: string, event: any) => void,
 * }} [options]
 */
export function createStrokeBinding(options = {}) {
  const target = options.target ?? (typeof window !== 'undefined' ? window : null)
  if (!target || typeof target.addEventListener !== 'function') return { stop() {} }
  const stroke = options.stroke ?? createStroke()
  const view = options.view ?? (typeof document !== 'undefined' ? document : null)
  const nowOf = options.now ?? (event => Number(event?.timeStamp) > 0
    ? event.timeStamp
    : (typeof performance !== 'undefined' ? performance.now() : Date.now()))
  const canFire = options.canFire ?? (() => true)
  const onEvent = options.onEvent
  let stopped = false

  function onPointerMove(event) {
    if (stopped || !event) return
    if (event.pointerType !== 'mouse' || event.buttons) return
    if (view?.hidden) return
    if (!canFire(event)) return
    const eventName = stroke.add(event.clientX, event.clientY, nowOf(event))
    if (eventName) onEvent?.(eventName, event)
  }

  target.addEventListener('pointermove', onPointerMove, { passive: true })
  return {
    stop() {
      if (stopped) return
      stopped = true
      target.removeEventListener('pointermove', onPointerMove)
      stroke.reset()
    },
  }
}

/**
 * 消费端门槛：只在"判得清且没毛病（health=ok）+ 没开减少动效 + 挂件可见 + 不在摸头动画里"时受理。
 * 只读 status.health，不追加任何事实要求（busy 时也能被逗一下——那是互动，不是状态结论）。
 */
export function strokeAllowed(status, options = {}) {
  return status?.health === 'ok' && !options.reduced &&
    options.visible !== false && !options.hidden && !options.greeting
}
