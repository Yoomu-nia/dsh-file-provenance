import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { ProvenanceStore, sanitizeDocument } from '../lib/store.js'

/** A scratch directory inside the current working directory. */
async function scratch() {
  return mkdtemp(join(process.cwd(), '.tmp-note-store-'))
}

test('a note can be added, removed and reports whether it existed', async () => {
  const dir = await scratch()
  const file = join(dir, 'index.json')
  const store = new ProvenanceStore({ file, debounceMs: 60_000 })
  await store.load()

  store.annotate('d:/work/a.js', '主脚本', 'session-x')
  assert.equal(store.data.annotations['d:/work/a.js'].purpose, '主脚本')
  assert.equal(store.unannotate('d:/work/a.js'), true)
  assert.equal(store.unannotate('d:/work/a.js'), false)

  store.annotate('d:/work/b.js', '入口', null)
  await store.flush()
  const saved = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(Object.keys(saved.annotations).length, 1)
  assert.equal(saved.annotations['d:/work/b.js'].purpose, '入口')

  await store.dispose()
  await rm(dir, { recursive: true, force: true })
})

test('a corrupt note record is normalized away', () => {
  const document = sanitizeDocument({
    annotations: {
      'd:/keep': { purpose: 'p', at: 5, sessionId: 's' },
      'd:/drop': null,
      'd:/empty': { purpose: 42 },
    },
    sessions: {},
  })
  assert.equal(document.annotations['d:/keep'].purpose, 'p')
  assert.equal(document.annotations['d:/drop'], undefined)
  assert.equal(document.annotations['d:/empty'].purpose, '42')
})
