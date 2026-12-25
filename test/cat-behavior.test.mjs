import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readPng } from '../tools/png-alpha.mjs'

const meta = JSON.parse(readFileSync('pixel/art/cat-behavior.atlas.json', 'utf8'))
const png = readPng('pixel/art/cat-behavior.atlas.png')

test('原创猫行为图集包含可生成的动作状态', () => {
  assert.equal(meta.role, 'behavior-candidate')
  assert.deepEqual(meta.atlas, [png.width, png.height])
  assert.deepEqual(meta.cell, [96, 96])
  assert.equal(png.channels, 4)
  assert.deepEqual(Object.keys(meta.states), [
    'idle', 'walk', 'run', 'crouch', 'stretch', 'groom', 'sleep', 'pounce', 'alert',
    'yawn', 'knead', 'tail-flick',
  ])
  assert.deepEqual(meta.actions, ['sit', 'walk', 'run', 'crouch', 'stretch', 'groom', 'sleep', 'pounce', 'alert',
    'yawn', 'knead', 'tail-flick'])
  assert.equal(meta.source, 'tools/draw-cat-behavior.py')
  assert.equal(meta.license, 'MIT')
  assert.equal(meta.atlas[0] % meta.cell[0], 0)
  assert.equal(meta.atlas[1] % meta.cell[1], 0)
})

test('位移与帧一一对应，落地后停住，原地动作不漂移', () => {
  assert.deepEqual(meta.motion, { unitsPerCell: 48, facing: 'left', ground: 44 })
  const travel = { walk: 20, run: 32, pounce: 28 }
  for (const [state, { advance, durations }] of Object.entries(meta.states)) {
    assert.equal(advance.length, durations.length, state)
    assert.ok(advance.every(value => Number.isInteger(value) && value >= 0), state)
    assert.equal(advance.reduce((sum, value) => sum + value, 0), travel[state] ?? 0, state)
  }
  assert.deepEqual(meta.states.pounce.advance.slice(-2), [0, 0])
  const scene = readFileSync('pixel/art/cat-behavior.window.gif')
  assert.equal(scene.subarray(0, 6).toString(), 'GIF89a')
  assert.deepEqual([scene.readUInt16LE(6), scene.readUInt16LE(8)], [720, 288])
})

test('DSH 候选包保持隐藏并声明透明 VP9 动作', () => {
  const manifest = JSON.parse(readFileSync('pixel/art/cat-behavior-dsh/cat-behavior-manifest.json', 'utf8'))
  const config = JSON.parse(readFileSync('pixel/art/cat-behavior-dsh/cat-behavior-config.json', 'utf8'))
  assert.equal(manifest.license, 'MIT')
  assert.deepEqual(manifest.video, { size: 512, fps: 25, codec: 'vp9-alpha', crf: 32 })
  assert.deepEqual(Object.keys(manifest.actions), Object.keys(meta.states))
  assert.equal(config.pets.length, 1)
  assert.equal(config.pets[0].id, 'cat-behavior')
  assert.equal(config.pets[0].display, 'none')
  assert.equal(config.pets[0].whisperEnabled, false)
  assert.equal(config.pets[0].balanceEnabled, false)
  assert.equal(config.pets[0].workStatusEnabled, false)
  const animations = config.animations
  assert.deepEqual(animations.events.balance, [manifest.actions.idle.name], '关闭余额查询也要保留宿主必填的动作池')
  const stationary = [...animations.idle, ...animations.turn, ...animations.drag, ...animations.clicks,
    ...animations.categories.flatMap(group => group.actions), ...Object.values(animations.events).flat()]
  const references = [...stationary, ...animations.moves.actions.map(action => action.name)]
  assert.deepEqual(new Set(references), new Set(Object.values(manifest.actions).map(action => action.name)))
  for (const [state, action] of Object.entries(manifest.actions)) {
    const { advance } = meta.states[state]
    const move = animations.moves.actions.find(item => item.name === action.name)
    assert.equal(Boolean(move), advance.some(Boolean), state)
    if (move) {
      assert.ok(!stationary.includes(action.name), state)
      const distance = Math.round(advance.reduce((sum, step) => sum + step, 0) * 462 / meta.motion.unitsPerCell)
      assert.deepEqual(move.params, { minDist: distance, maxDist: distance,
        leadSec: state === 'pounce' ? 0.35 : 0, tailSec: state === 'pounce' ? 0.35 : 0 })
    }
    assert.equal(action.frames, meta.states[state].durations.length)
    assert.deepEqual(action.durations, meta.states[state].durations)
    assert.equal(action.file, `${action.name}.webm`)
    const webm = readFileSync(`pixel/art/cat-behavior-dsh/cat-behavior-animation/${action.file}`)
    assert.equal(webm.subarray(0, 4).toString('hex'), '1a45dfa3')
    assert.ok(webm.includes('webm') && webm.includes('V_VP9'), action.file)
  }
})

function lowestPixel(state, frame, start, end, color) {
  const [width, height] = meta.cell
  const top = meta.states[state].row * height
  for (let row = height - 1; row >= 0; row--) {
    for (let column = start; column < end; column++) {
      const offset = ((top + row) * png.width + frame * width + column) * png.channels
      if (png.data[offset + 3] === 255 && (!color || png.data.readUIntBE(offset, 3) === color)) return row
    }
  }
  return -1
}

test('踩奶两只前爪轮流着地，甩尾的白尾尖先上扬再回落', () => {
  const left = frame => lowestPixel('knead', frame, 28, 32)
  const right = frame => lowestPixel('knead', frame, 42, 46)
  assert.ok(left(2) >= 86 && right(2) < 80)
  assert.ok(right(6) >= 86 && left(6) < 80)
  const tip = frame => lowestPixel('tail-flick', frame, 68, 92, 0xfff6d9)
  assert.ok(tip(3) >= 0 && tip(0) - tip(3) >= 12 && tip(7) - tip(3) >= 12)
})

test('哈欠收嘴，扑跃和跑步离地后重新着地', () => {
  const mouth = frame => lowestPixel('yawn', frame, 36, 46, 0x9f4a4c)
  assert.ok(mouth(3) > mouth(0) && mouth(3) > mouth(5))
  for (const [state, apex, landing] of [['run', 1, 2], ['pounce', 3, 6]]) {
    assert.ok(lowestPixel(state, apex, 0, 96) < 80)
    assert.ok(lowestPixel(state, landing, 0, 96) >= 86)
  }
})

test('每帧去掉半透明阴影后，头部、身体与爪子保持相连', () => {
  const [width, height] = meta.cell
  for (const [state, spec] of Object.entries(meta.states)) {
    assert.equal(meta.actions[spec.row], spec.action)
    assert.ok(spec.durations.length > 1 && spec.durations.every(ms => Number.isInteger(ms) && ms > 0 && ms % 10 === 0),
      `${state} 的 GIF 帧时长须为 10 毫秒的正整数倍`)
    for (let col = 0; col < spec.durations.length; col += 1) {
      const left = col * width
      const top = spec.row * height
      const solid = new Set()
      for (let row = top; row < top + height; row++) {
        for (let column = left; column < left + width; column++) {
          const index = row * png.width + column
          if (png.data[index * 4 + 3] === 255) solid.add(index)
        }
      }
      assert.ok(solid.size > 0)
      const pending = [solid.values().next().value]
      while (pending.length) {
        const index = pending.pop()
        if (!solid.delete(index)) continue
        pending.push(index - 1, index + 1, index - png.width, index + png.width)
      }
      assert.equal(solid.size, 0, `${state} 第 ${col + 1} 帧轮廓断开`)
    }
  }
})
