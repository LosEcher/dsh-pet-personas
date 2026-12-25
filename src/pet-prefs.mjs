/**
 * pet-prefs.mjs — 挂件偏好的**唯一读写口**（persona / 尺寸 / 久坐阈值 / 文案开关 / 位置）。
 *
 * 为什么纯函数 + 注入 storage：这些偏好要在两个宿主（web GUI 与 dsh-os）里都可用，
 * 又必须能在 node 里单测 —— 所以不直接摸 `localStorage`，由调用方传进来。
 *
 * 三条纪律：
 *   · **读要容错**：损坏/旧版本/被别的键污染一律回落默认，不抛（挂件不该因为一个脏值白屏）。
 *   · **写要收敛**：只写白名单键，值一律 clamp（尺寸/阈值），避免手改 localStorage 造出 500px 的宠物。
 *   · 版本号进存储：将来改结构时能识别"这是旧值"，而不是把旧值当新值误读。
 */
export const PREFS_KEY = 'os-seams.pet.prefs.v1'

const commonDefaults = { size: 48, idleMs: 90_000, voice: true, announcementMode: 'important', idleMotion: 'normal', tone: 'auto' }
const PROFILE_DEFAULTS = Object.freeze({
  'whale-maid': Object.freeze({ ...commonDefaults, chatter: true }),
  cat: Object.freeze({ ...commonDefaults, chatter: false, outfit: 'auto' }),
})

export const DEFAULT_PREFS = Object.freeze({
  persona: 'whale-maid',
  ...PROFILE_DEFAULTS['whale-maid'],
  profiles: PROFILE_DEFAULTS,
  corner: 'br',
  offset: null,
})

const PERSONAS = ['cat', 'whale-maid']
const SIZES = [40, 48, 56, 64]
const IDLE = [30_000, 60_000, 90_000, 180_000, 600_000]
const CORNERS = ['tl', 'tr', 'bl', 'br']
const TONES = ['auto', 'plain', 'playful']

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback)
/**
 * 档位量的两种脏值要分开处理（混着做会产生"手改坏了却悄悄变成别的值"）：
 *   · **非法/越界**（非数字、NaN、< min、> max）⇒ 回默认，让人一眼看出"没生效"；
 *   · **合法但不在档位上**（比如手写 50）⇒ 取最近的一档（50→48），不打断。
 */
const pickInRange = (value, allowed, min, max, fallback) => {
  const n = Number(value)
  if (!Number.isFinite(n) || n < min || n > max) return fallback
  return allowed.reduce((best, v) => (Math.abs(v - n) < Math.abs(best - n) ? v : best), allowed[0])
}
const clampNum = (v, min, max, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function profileOf(raw, persona) {
  const base = PROFILE_DEFAULTS[persona]
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    ...(persona === 'cat' ? { outfit: pick(source.outfit, ['auto', 'classic', 'winter'], base.outfit) } : {}),
    size: pickInRange(source.size, SIZES, 32, 96, base.size),
    idleMs: pickInRange(source.idleMs, IDLE, 15_000, 3_600_000, base.idleMs),
    chatter: typeof source.chatter === 'boolean' ? source.chatter : base.chatter,
    voice: typeof source.voice === 'boolean' ? source.voice : base.voice,
    idleMotion: pick(source.idleMotion, ['off', 'normal', 'active'], base.idleMotion),
    announcementMode: pick(source.announcementMode, ['off', 'important', 'all'], base.announcementMode),
    tone: pick(source.tone, TONES, base.tone),
  }
}

/** 任意输入 → 合法偏好。位置和当前形象是共性，外观与语气按形象保存。 */
export function normalize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const persona = pick(src.persona, PERSONAS, DEFAULT_PREFS.persona)
  // 旧存档只有一份扁平偏好，归到保存时选中的形象。
  const stored = src.profiles && typeof src.profiles === 'object' ? src.profiles : { [persona]: src }
  const profiles = Object.fromEntries(PERSONAS.map(id => [id, profileOf(stored[id], id)]))
  const active = profiles[persona]
  const offset = src.offset && typeof src.offset === 'object'
    ? { x: clampNum(src.offset.x, -4000, 4000, 0), y: clampNum(src.offset.y, -4000, 4000, 0) }
    : null
  return { persona, ...active, profiles, corner: pick(src.corner, CORNERS, DEFAULT_PREFS.corner), offset }
}

/** 切换形象只切换选择。角色字段由 profileOf 筛选，位置由挂件共用。 */
export function updateProfile(raw, patch) {
  const current = normalize(raw)
  const persona = pick(patch.persona, PERSONAS, current.persona)
  const profile = profileOf({ ...current.profiles[persona], ...patch }, persona)
  return normalize({
    ...current, ...patch, persona,
    profiles: { ...current.profiles, [persona]: profile },
  })
}

/** 读：storage 可以是 null（SSR/无 window），JSON 坏了也回落默认。 */
export function loadPrefs(storage) {
  if (!storage || typeof storage.getItem !== 'function') return { ...DEFAULT_PREFS }
  try {
    return normalize(JSON.parse(storage.getItem(PREFS_KEY) ?? 'null'))
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

/** 写：只写规范化后的值；storage 不可写（隐私模式/配额满）静默失败但返回是否成功。 */
export function savePrefs(storage, prefs) {
  if (!storage || typeof storage.setItem !== 'function') return false
  try {
    const { persona, profiles, corner, offset } = normalize(prefs)
    storage.setItem(PREFS_KEY, JSON.stringify({ persona, profiles, corner, offset }))
    return true
  } catch {
    return false
  }
}

/**
 * 拖动后的位置：存成"相对某角的偏移"，这样窗口尺寸变化时不会飞到屏幕外。
 * 返回**落点坐标**（左上角），调用方直接用作 style.left/top。
 *
 * ⚠️ `size` 是**精灵**的边长，`width/height` 才是挂件**实际占位**（sprite + 文字药丸的整块）。
 * 只按 `size` 贴角会漏算标签宽度 ⇒ 2026-11-01 实测：默认 br 角落右缘 1529 / 视口 1400，
 * 可见文字（设计里认定的主信号）被切掉 129px。两者缺省都与 size 相同，旧调用方语义不变。
 */
export function resolvePosition({ corner, offset, viewport, size, width, height, margin = 16 }) {
  const { w, h } = viewport
  const bw = Math.max(0, Number(width) || size)
  const bh = Math.max(0, Number(height) || size)
  // 窗口比挂件还窄时贴 0：宁可压住左边，也不能算出负坐标（负值等于"不定位"）
  const maxX = Math.max(0, w - bw - margin)
  const maxY = Math.max(0, h - bh - margin)
  const base = {
    tl: { x: margin, y: margin },
    tr: { x: maxX, y: margin },
    bl: { x: margin, y: maxY },
    br: { x: maxX, y: maxY },
  }[corner] ?? { x: maxX, y: maxY }
  if (!offset) return { x: Math.max(0, base.x), y: Math.max(0, base.y) }
  return {
    x: Math.min(Math.max(0, base.x + offset.x), Math.max(0, w - bw)),
    y: Math.min(Math.max(0, base.y + offset.y), Math.max(0, h - bh)),
  }
}
