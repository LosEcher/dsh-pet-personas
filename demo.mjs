import { followCat, petCat } from './src/pet-motion.mjs'
import { createStroke, strokeAllowed } from './src/pet-stroke.mjs'
import { deriveAvatar } from './avatar-state.mjs'
import { createPlayer } from './src/sprite-player.mjs'

const get = id => document.getElementById(id)
const active = id => get(id).querySelector('[aria-pressed=true]').value
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const stateNames = { idle: '空闲', busy: '忙碌', alert: '需留意', sleep: '睡眠', happy: '开心', unknown: '未知' }
const faces = { happy: '开心', worry: '担心', confused: '疑惑', focused: '专注' }
const avatars = new Map()
let selected = 'whale-maid'
let manualReduction = false
let timer
let feedback
let stopFollowing
const strokeReader = createStroke()

async function read(path, type) {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`${path}：${response.status}`)
  return response[type]()
}

async function loadPixel(item) {
  const path = `pixel/art/${item.id}-sheet.atlas`
  const image = new Image()
  image.src = `${path}.png`
  const [atlas] = await Promise.all([read(`${path}.json`, 'json'), image.decode()])
  return { ...item, atlas, image }
}

async function loadPack(mode) {
  const { personas } = await registry
  return Promise.allSettled(personas.map(async ({ id, label, asset }) => {
    const item = { id, name: label.zh, english: label.en }
    if (mode === 'pixel') return loadPixel(item)
    const avatar = document.createElement('span')
    avatar.innerHTML = await read(asset, 'text')
    avatars.set(id, avatar)
    return { ...item, avatar }
  }))
}

function paint(canvas, item, row, col, size) {
  const [width, height] = item.atlas.cell
  const side = Math.round(size * window.devicePixelRatio)
  if (canvas.width !== side || canvas.height !== side) canvas.width = canvas.height = side
  const context = canvas.getContext('2d')
  context.clearRect(0, 0, side, side)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(item.image, col * width, row * height, width, height, 0, 0, side, side)
}

function tile(item) {
  const button = document.createElement('button')
  button.className = 'tile'
  button.value = item.id
  const preview = item.avatar ?? document.createElement('canvas')
  preview.setAttribute('aria-hidden', 'true')
  const label = document.createElement('span')
  label.textContent = item.name
  if (item.english) {
    const english = document.createElement('small')
    english.textContent = item.english
    label.append(english)
  }
  button.append(preview, label)
  return button
}

const registry = read('personas/index.json', 'json')
const packs = {}
let items = []

async function showPack() {
  stopFollowing?.()
  stopFollowing = undefined
  const mode = active('mode')
  clearTimeout(timer)
  clearTimeout(feedback)
  get('stage').replaceChildren()
  get('drawing').replaceChildren()
  get('bubble').textContent = ''
  get('state').textContent = '加载中'
  get('sleep').parentElement.hidden = mode !== 'pixel'
  get('typing').parentElement.hidden = mode !== 'svg'
  items = []
  packs[mode] ??= loadPack(mode).catch(reason => [{ status: 'rejected', reason }])
  const results = await packs[mode]
  if (mode !== active('mode')) return
  items = results.filter(result => result.status === 'fulfilled').map(result => result.value)
  get('error').textContent = results.filter(result => result.status === 'rejected')
    .map(result => `素材加载失败：${result.reason.message}`).join('；')
  get('count').textContent = items.length
  get('stage').replaceChildren(...items.map(tile))
  if (!items.length) {
    get('state').textContent = '素材不可用'
    return
  }
  if (!items.some(item => item.id === selected)) selected = items[0].id
  render()
}

function play(item, pose, poke, reduced, size, strokeEvent) {
  const { states } = item.atlas
  const player = createPlayer({ states, reducedMotion: reduced })
  if (pose.health === 'attention') player.applyEvent('gate.fail')
  else if (pose.health === 'unknown' || pose.activity === 'unknown') player.applyEvent('status.unknown')
  else {
    if (pose.activity === 'busy') player.applyEvent('task.start')
    if (get('sleep').checked) player.applyEvent('idle.sleep')
    if (poke && !reduced) player.applyEvent('pet.poke')
    // 笔划互动只借用 oneshot 行放一次，不改事实（avatar-state 也不改 health/activity/approval）
    if (strokeEvent && !reduced) player.applyEvent(strokeEvent)
  }
  const canvas = document.createElement('canvas')
  get('drawing').replaceChildren(canvas)
  function draw(frame) {
    get('state').textContent = `${item.name} · ${stateNames[frame.state]}`
    paint(canvas, item, frame.row, frame.col, size)
    // 业务上的"需留意"（health=attention）停在 alert 首帧；而笔划互动借 alert 行放一次（oneshot）时要继续走完回落
    if (reduced || document.hidden || (frame.state === 'alert' && pose.health !== 'ok') ||
      states[frame.state].durations.length === 1) return
    timer = setTimeout(() => draw(player.tick(frame.durationMs)), frame.durationMs)
  }
  draw(player.snapshot())
}

function render(poke = false, event, strokeEvent = null) {
  stopFollowing?.()
  stopFollowing = undefined
  clearTimeout(timer)
  clearTimeout(feedback)
  const mode = active('mode')
  const item = items.find(entry => entry.id === selected)
  if (!item) return
  const status = { health: active('health'), activity: active('activity'), approval: active('approval') }
  const reduced = motion.matches || manualReduction
  const options = { reduceMotion: reduced, typing: mode === 'svg' && get('typing').checked, stroke: strokeEvent }
  const pose = deriveAvatar(status, options)
  const size = parseInt(get('size').value, 10)
  get('sleep').disabled = pose.health !== 'ok' || pose.activity !== 'idle'
  if (get('sleep').disabled) get('sleep').checked = false
  get('reduce').disabled = motion.matches
  get('reduce').checked = reduced
  get('system').hidden = !motion.matches
  get('pet').setAttribute('aria-label', `摸摸${item.name}`)
  get('state').parentElement.dataset.health = pose.health
  get('pending').hidden = !pose.mark
  get('drawing').style.setProperty('--size', `${size}px`)
  const sleeping = get('sleep').checked && mode === 'pixel'
  const greeting = item.id === 'cat' ? (sleeping ? '呼噜……' : '喵，我是栗子！')
    : (sleeping ? '抱着小鲸鱼，睡一会儿……' : '嗨，给你带来一朵浪花！')
  get('bubble').textContent = poke ? deriveAvatar(status, { click: true }).bubble : greeting
  if (poke) feedback = setTimeout(() => { get('bubble').textContent = greeting }, 2000)
  for (const [index, button] of Array.from(get('stage').children).entries()) {
    const entry = items[index]
    button.setAttribute('aria-pressed', entry === item)
    if (entry.avatar) {
      const model = deriveAvatar(status, { ...options, persona: entry.id })
      entry.avatar.className = ['av', ...model.classes].join(' ')
      entry.avatar.dataset.persona = entry.id
      entry.avatar.dataset.health = model.health
    } else {
      paint(button.firstChild, entry, entry.atlas.states.idle.row, 0, button.firstChild.clientWidth)
    }
  }
  if (item.avatar) {
    get('state').textContent = `${item.name} · ${faces[pose.face]}`
    const model = item.avatar.cloneNode(true)
    get('drawing').replaceChildren(model)
    if (item.id === 'cat' && pose.face === 'happy' && !reduced && !document.hidden) {
      const svg = model.querySelector('svg')
      stopFollowing = followCat(svg)
      if (poke && event) petCat(svg, event.clientX, event.clientY)
    }
  } else play(item, pose, poke, reduced, size, strokeEvent)
}

function choose(group, button) {
  for (const option of group.children) option.setAttribute('aria-pressed', option === button)
}
for (const group of document.querySelectorAll('.choices')) {
  group.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button || button.ariaPressed === 'true') return
    choose(group, button)
    if (group.id === 'mode') showPack()
    else render()
  })
}
get('stage').addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button) return
  selected = button.value
  render()
})
get('pet').addEventListener('click', event => render(true, event))
// 指针笔划互动（demo 验证入口）：在任意位置快速来回乱划 → 晕（alert 行），慢速画弧 → 呼噜（happy 行）。
// 只对像素图集模式生效；SVG 模式的跟随/摸头是另一条路径。reduce-motion 或 health≠ok 时不受理。
window.addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse' || event.buttons || document.hidden) return
  const strokeEvent = strokeReader.add(event.clientX, event.clientY, event.timeStamp || performance.now())
  if (!strokeEvent) return
  const reduced = motion.matches || manualReduction
  const status = { health: active('health'), activity: active('activity'), approval: active('approval') }
  if (active('mode') !== 'pixel' || get('sleep').checked) return
  if (!strokeAllowed(status, { reduced })) return
  render(false, undefined, strokeEvent)
})
get('reset').addEventListener('click', () => {
  for (const group of document.querySelectorAll('fieldset .choices')) choose(group, group.firstElementChild)
  for (const input of document.querySelectorAll('input')) input.checked = false
  manualReduction = false
  render()
})
get('reduce').addEventListener('change', () => {
  manualReduction = get('reduce').checked
  render()
})
for (const id of ['sleep', 'typing', 'size']) get(id).addEventListener('change', () => render())
motion.addEventListener('change', () => render())
document.addEventListener('visibilitychange', () => render())
window.addEventListener('resize', () => render())
await showPack()
window.__petDemo = { get els() { return Object.fromEntries(avatars) }, render }
