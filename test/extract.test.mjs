import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clip,
  createTracker,
  extractSessionFiles,
  insideCwd,
  normalizePath,
  resolveAgainst,
} from '../lib/extract.js'

/** A user message event. */
function userEvent(seq, text, turn = 1) {
  return { type: 'user/message', seq, time: 1_000 + seq, data: { turn, role: 'user', content: [{ type: 'text', text }] } }
}

/** A tool call event. */
function callEvent(seq, name, args, callId = `call-${seq}`) {
  return {
    type: 'tool/call',
    seq,
    time: 2_000 + seq,
    data: { turn: 1, step: 1, callId, name, arguments: JSON.stringify(args) },
  }
}

/** A tool result event. */
function resultEvent(seq, callId, isError = false) {
  return {
    type: 'tool/result',
    seq,
    time: 3_000 + seq,
    data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: callId, content: [], isError } },
  }
}

test('a successful write commits one record with the triggering request', () => {
  const events = [
    userEvent(1, '帮我做一个解包脚本'),
    callEvent(2, 'write', { file_path: 'D:\\work\\a.js', content: 'x' }),
    resultEvent(3, 'call-2'),
  ]
  const records = extractSessionFiles(events, { cwd: 'D:\\work' })
  assert.equal(records.length, 1)
  assert.equal(records[0].path, 'D:\\work\\a.js')
  assert.equal(records[0].action, 'write')
  assert.equal(records[0].purpose, '帮我做一个解包脚本')
  assert.equal(records[0].purposeKind, 'request')
  assert.equal(records[0].insideCwd, true)
})

test('an errored tool result commits nothing', () => {
  const events = [
    userEvent(1, '改一下'),
    callEvent(2, 'edit', { file_path: 'D:\\work\\a.js', old_string: 'a', new_string: 'b' }),
    resultEvent(3, 'call-2', true),
  ]
  assert.deepEqual(extractSessionFiles(events, { cwd: 'D:\\work' }), [])
})

test('a tool call without a result stays pending', () => {
  const events = [
    userEvent(1, '写个文件'),
    callEvent(2, 'write', { file_path: 'D:\\work\\a.js' }),
  ]
  assert.deepEqual(extractSessionFiles(events, { cwd: 'D:\\work' }), [])
})

test('present records the deliverable description', () => {
  const events = [
    userEvent(1, '把手册给我'),
    callEvent(2, 'present', {
      files: [
        { path: 'D:\\work\\手册.md', description: '完整操作手册' },
        { path: 'D:\\work\\对比.png', description: '汉化前后对比图' },
      ],
    }),
    resultEvent(3, 'call-2'),
  ]
  const records = extractSessionFiles(events, { cwd: 'D:\\work' })
  assert.equal(records.length, 2)
  assert.equal(records[0].action, 'present')
  assert.equal(records[0].purpose, '完整操作手册')
  assert.equal(records[0].purposeKind, 'present')
  assert.equal(records[1].purpose, '汉化前后对比图')
})

test('a relative path resolves against the session cwd', () => {
  const events = [
    userEvent(1, '写脚本'),
    callEvent(2, 'write', { file_path: 'tools\\a.js' }),
    resultEvent(3, 'call-2'),
  ]
  const records = extractSessionFiles(events, { cwd: 'D:\\DSHworkregion' })
  assert.equal(records[0].path, 'D:\\DSHworkregion\\tools\\a.js')
})

test('a path outside the cwd is marked as such', () => {
  const events = [
    userEvent(1, '看这个游戏'),
    callEvent(2, 'write', { file_path: 'D:\\GAL\\KRKR\\patch.json' }),
    resultEvent(3, 'call-2'),
  ]
  const records = extractSessionFiles(events, { cwd: 'D:\\DSHworkregion' })
  assert.equal(records[0].insideCwd, false)
})

test('the extra tool map attributes an unlisted tool', () => {
  const events = [
    userEvent(1, '把这个登记一下'),
    callEvent(2, 'bridge_life_artifact', { file: 'D:\\work\\成果.md' }),
    resultEvent(3, 'call-2'),
  ]
  const records = extractSessionFiles(events, { cwd: 'D:\\work' })
  assert.equal(records.length, 1)
  assert.equal(records[0].action, 'other')
  assert.equal(records[0].path, 'D:\\work\\成果.md')
})

test('the newest user request wins for a later write', () => {
  const tracker = createTracker({ cwd: 'D:\\work' })
  tracker.apply(userEvent(1, '第一条请求'))
  tracker.apply(userEvent(2, '第二条请求'))
  tracker.apply(callEvent(3, 'write', { file_path: 'D:\\work\\b.js' }))
  const committed = tracker.apply(resultEvent(4, 'call-3'))
  assert.equal(committed.length, 1)
  assert.equal(committed[0].purpose, '第二条请求')
})

test('two sessions touching one file produce two independent records', () => {
  const first = extractSessionFiles([
    userEvent(1, '第一次'),
    callEvent(2, 'write', { file_path: 'D:\\work\\shared.js' }),
    resultEvent(3, 'call-2'),
  ], { cwd: 'D:\\work' })
  const second = extractSessionFiles([
    userEvent(1, '第二次'),
    callEvent(2, 'edit', { file_path: 'D:\\work\\shared.js' }),
    resultEvent(3, 'call-2'),
  ], { cwd: 'D:\\work' })
  assert.equal(first.length, 1)
  assert.equal(second.length, 1)
  assert.equal(normalizePath(first[0].path), normalizePath(second[0].path))
  assert.notEqual(first[0].action, second[0].action)
})

test('a purpose excerpt is bounded', () => {
  const long = '要'.repeat(400)
  const records = extractSessionFiles([
    userEvent(1, long),
    callEvent(2, 'write', { file_path: 'D:\\work\\c.js' }),
    resultEvent(3, 'call-2'),
  ], { cwd: 'D:\\work' })
  assert.ok(records[0].purpose.length <= 201)
  assert.ok(records[0].purpose.endsWith('…'))
})

test('harness-injected user messages never become a purpose', () => {
  const events = [
    userEvent(1, '真正的请求'),
    userEvent(2, '<system-reminder>\nInstructions from: ~/.dsh/AGENTS.md'),
    userEvent(3, 'Current runtime context. This snapshot supersedes earlier ones.'),
    userEvent(4, 'Time sampled while preparing turn 3, step 1: 2026-11-30T12:28:41+08:00'),
    callEvent(5, 'write', { file_path: 'D:\\work\\injected.js' }),
    resultEvent(6, 'call-5'),
  ]
  const records = extractSessionFiles(events, { cwd: 'D:\\work' })
  assert.equal(records.length, 1)
  assert.equal(records[0].purpose, '真正的请求')
})

test('a message mixing injected context and a real request keeps the request', () => {
  const records = extractSessionFiles([
    {
      type: 'user/message',
      seq: 1,
      time: 1,
      data: {
        turn: 1,
        role: 'user',
        content: [
          { type: 'text', text: 'Current runtime context. Current working directory: "D:\\\\work".' },
          { type: 'text', text: '帮我改一下' },
        ],
      },
    },
    callEvent(2, 'edit', { file_path: 'D:\\work\\mixed.js' }),
    resultEvent(3, 'call-2'),
  ], { cwd: 'D:\\work' })
  assert.equal(records.length, 1)
  assert.equal(records[0].purpose, '帮我改一下')
})

test('present without a description falls back to the request', () => {
  const records = extractSessionFiles([
    userEvent(1, '把这个文件给我'),
    callEvent(2, 'present', { files: [{ path: 'D:\\work\\只有路径.md' }] }),
    resultEvent(3, 'call-2'),
  ], { cwd: 'D:\\work' })
  assert.equal(records.length, 1)
  assert.equal(records[0].action, 'present')
  assert.equal(records[0].purposeKind, 'request')
  assert.equal(records[0].purpose, '把这个文件给我')
})

test('malformed tool arguments are ignored instead of throwing', () => {
  const records = extractSessionFiles([
    userEvent(1, '坏的参数'),
    { type: 'tool/call', seq: 2, time: 2, data: { callId: 'x', name: 'write', arguments: 'not json' } },
    resultEvent(3, 'x'),
  ], { cwd: 'D:\\work' })
  assert.deepEqual(records, [])
})

test('path helpers normalize Windows spellings', () => {
  assert.equal(normalizePath('D:\\Work\\A.JS'), 'd:/work/a.js')
  assert.equal(normalizePath('D:/work/a.js/'), 'd:/work/a.js')
  assert.equal(resolveAgainst('D:\\abs\\x', 'D:\\cwd'), 'D:\\abs\\x')
  assert.equal(resolveAgainst('rel\\x', 'D:\\cwd'), 'D:\\cwd\\rel\\x')
  assert.equal(insideCwd('D:\\cwd\\sub\\a', 'D:\\cwd'), true)
  assert.equal(insideCwd('D:\\cwd2\\a', 'D:\\cwd'), false)
  assert.equal(clip('  a   b  c '), 'a b c')
})
