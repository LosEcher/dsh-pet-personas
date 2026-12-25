import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const root = 'pixel/art/cat-winter-dsh'

test('圣诞栗子候选包默认隐藏并保留宿主必填事件池', () => {
  const config = JSON.parse(readFileSync(`${root}/cat-winter-config.json`, 'utf8'))
  const manifest = JSON.parse(readFileSync(`${root}/cat-winter-manifest.json`, 'utf8'))
  assert.equal(config.pets[0].id, 'cat-winter')
  assert.equal(config.pets[0].display, 'none')
  assert.equal(config.pets[0].workStatusEnabled, false)
  const { idle, turn, drag, clicks, categories, sleep, events, moves } = config.animations
  assert.deepEqual(events.balance, ['待机'])
  assert.deepEqual(events.workStatus, ['待机', '忙碌', '待机', '警觉', '开心', '警觉'])
  assert.deepEqual(drag, ['悬空'])
  assert.deepEqual(sleep, [{ start: ['哈欠'], loop: ['睡觉'], end: ['伸展'] }])
  assert.equal(config.animationWeights.move, 0)
  assert.deepEqual(moves.actions, [])
  const referenced = [...idle, ...turn, ...drag, ...clicks, ...categories.flatMap(group => group.actions),
    ...sleep.flatMap(set => Object.values(set).flat()), ...Object.values(events).flat()]
  const names = Object.entries(manifest.actions).filter(([key]) => key !== 'unknown').map(([, action]) => action.name)
  assert.deepEqual(new Set(referenced), new Set(names))
  assert.equal(manifest.license, 'Apache-2.0')
  for (const file of ['LICENSE', 'NOTICE']) {
    assert.deepEqual(readFileSync(root + '/' + file), readFileSync('third_party/cindy/' + file))
  }
  assert.deepEqual(manifest.video, { size: 512, fps: 25, codec: 'vp9-alpha', crf: 32 })
  assert.equal(Object.keys(manifest.actions).length, 14)
})

test('宿主用动作名查找 WebM，帧时长与栗子图集一致', () => {
  const meta = JSON.parse(readFileSync('pixel/art/cat-sheet.atlas.json', 'utf8'))
  const manifest = JSON.parse(readFileSync(`${root}/cat-winter-manifest.json`, 'utf8'))
  const files = new Set(readdirSync(`${root}/cat-winter-animation`))
  assert.equal(files.size, 14)
  for (const [key, action] of Object.entries(manifest.actions)) {
    const durations = meta.states[key]?.durations ?? meta.reactions.timings[key] ?? meta.poses.timings[key] ?? meta.poses.durations
    assert.deepEqual(action.durations, durations)
    assert.equal(action.frames, durations.length)
    assert.equal(action.file, `${action.name}.webm`)
    assert.ok(files.has(action.file), action.file)
    const bytes = readFileSync(`${root}/cat-winter-animation/${action.file}`)
    assert.equal(bytes.subarray(0, 4).toString('hex'), '1a45dfa3', action.file)
    assert.ok(bytes.includes(Buffer.from('V_VP9')), action.file)
  }
})
