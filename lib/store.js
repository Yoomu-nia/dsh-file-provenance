/**
 * Durable provenance store.
 *
 * One JSON document under the DSH home holds every Session's file records plus
 * the agent-written annotations. Writes are debounced and atomic (temporary file
 * then rename) so a crash can never leave a half-written index; a document that
 * fails to parse is quarantined instead of blocking the plugin.
 *
 * @module file-provenance/lib/store
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

/** Document version written by this plugin. */
export const STORE_VERSION = 1

/** Default record budget; oldest records are pruned past it. */
const DEFAULT_LIMIT = 20000

/**
 * Resolve the DSH home directory.
 * @param env - environment to read `DSH_HOME` from.
 * @returns the absolute directory.
 */
export function dshHome(env = process.env) {
  const raw = env.DSH_HOME
  if (typeof raw === 'string' && raw.trim() !== '') {
    const value = raw.trim()
    if (value === '~') return homedir()
    if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2))
    return isAbsolute(value) ? value : join(process.cwd(), value)
  }
  return join(homedir(), '.dsh')
}

/**
 * Path of the provenance document.
 * @returns the absolute file path.
 */
export function provenanceFilePath() {
  return join(dshHome(), 'file-provenance', `index.v${STORE_VERSION}.json`)
}

/**
 * Empty document.
 * @returns a fresh document.
 */
export function emptyDocument() {
  return { version: STORE_VERSION, updatedAt: 0, sweepAt: 0, sessions: {}, annotations: {} }
}

/**
 * Whether a value is a plain object.
 * @param value - candidate.
 * @returns true for a non-array object.
 */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Coerce a persisted document into the current shape, dropping junk.
 * @param raw - parsed JSON.
 * @returns the normalized document.
 */
export function sanitizeDocument(raw) {
  const document = emptyDocument()
  if (!isObject(raw)) return document
  document.updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0
  document.sweepAt = typeof raw.sweepAt === 'number' ? raw.sweepAt : 0
  if (isObject(raw.sessions)) {
    for (const [id, value] of Object.entries(raw.sessions)) {
      if (!isObject(value)) continue
      const files = Array.isArray(value.files) ? value.files.filter(isObject).map((file) => ({
        path: String(file.path ?? ''),
        display: String(file.display ?? file.path ?? ''),
        action: typeof file.action === 'string' ? file.action : 'other',
        tool: typeof file.tool === 'string' ? file.tool : '',
        purpose: String(file.purpose ?? ''),
        purposeKind: typeof file.purposeKind === 'string' ? file.purposeKind : 'request',
        at: typeof file.at === 'number' ? file.at : 0,
        seq: typeof file.seq === 'number' ? file.seq : -1,
        turn: typeof file.turn === 'number' ? file.turn : 0,
        insideCwd: file.insideCwd !== false,
      })).filter((file) => file.path !== '') : []
      document.sessions[id] = {
        id: String(value.id ?? id),
        title: typeof value.title === 'string' ? value.title : '',
        cwd: typeof value.cwd === 'string' ? value.cwd : '',
        parentSession: typeof value.parentSession === 'string' ? value.parentSession : null,
        origin: typeof value.origin === 'string' ? value.origin : null,
        createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
        indexedSeq: typeof value.indexedSeq === 'number' ? value.indexedSeq : -1,
        indexedAt: typeof value.indexedAt === 'number' ? value.indexedAt : 0,
        status: value.status === 'error' ? 'error' : 'ok',
        error: typeof value.error === 'string' ? value.error : '',
        files,
      }
    }
  }
  if (isObject(raw.annotations)) {
    for (const [key, value] of Object.entries(raw.annotations)) {
      if (!isObject(value)) continue
      document.annotations[key] = {
        purpose: String(value.purpose ?? ''),
        at: typeof value.at === 'number' ? value.at : Date.now(),
        sessionId: typeof value.sessionId === 'string' ? value.sessionId : null,
      }
    }
  }
  return document
}

/** Durable JSON store for the file provenance index. */
export class ProvenanceStore {
  #timer
  #saving
  #dirty = false

  /**
   * @param options - `{ file, limit, debounceMs }`.
   */
  constructor(options = {}) {
    this.file = options.file ?? provenanceFilePath()
    this.limit = options.limit ?? DEFAULT_LIMIT
    this.debounceMs = options.debounceMs ?? 3000
    this.data = emptyDocument()
    this.loadError = ''
  }

  /**
   * Read the document from disk; a corrupt file is quarantined.
   * @returns the loaded document.
   */
  async load() {
    try {
      const raw = await readFile(this.file, 'utf8')
      this.data = sanitizeDocument(JSON.parse(raw))
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        this.loadError = describe(error)
        await this.#quarantine()
      }
      this.data = emptyDocument()
    }
    return this.data
  }

  /**
   * Move an unparsable document aside.
   */
  async #quarantine() {
    try {
      await rename(this.file, `${this.file}.bad-${Date.now()}`)
    } catch {
      // A quarantine that fails still leaves the original in place; the caller
      // starts from an empty document either way.
    }
  }

  /**
   * Mark the document changed and schedule a save.
   */
  touch() {
    this.data.updatedAt = Date.now()
    this.#dirty = true
    if (this.#timer !== undefined) return
    this.#timer = setTimeout(() => {
      this.#timer = undefined
      void this.flush()
    }, this.debounceMs)
    if (typeof this.#timer?.unref === 'function') this.#timer.unref()
  }

  /**
   * Write the document now when it changed.
   * @returns completion once the file is published.
   */
  async flush() {
    if (!this.#dirty) return
    if (this.#saving !== undefined) {
      await this.#saving
      if (this.#dirty) return this.flush()
      return
    }
    this.#dirty = false
    this.#saving = (async () => {
      const body = JSON.stringify(this.data)
      try {
        await mkdir(dirname(this.file), { recursive: true })
        const temporary = `${this.file}.${process.pid}.tmp`
        await writeFile(temporary, body, 'utf8')
        await rename(temporary, this.file)
      } catch (error) {
        this.loadError = describe(error)
        this.#dirty = true
      } finally {
        this.#saving = undefined
      }
    })()
    await this.#saving
  }

  /**
   * Ensure one Session record exists and refresh its metadata.
   * @param id - Session id.
   * @param meta - `{ title, cwd, parentSession, origin, createdAt }`.
   * @returns the Session record.
   */
  ensureSession(id, meta = {}) {
    const key = String(id)
    let session = this.data.sessions[key]
    if (session === undefined) {
      session = {
        id: key,
        title: '',
        cwd: '',
        parentSession: null,
        origin: null,
        createdAt: 0,
        indexedSeq: -1,
        indexedAt: 0,
        status: 'ok',
        error: '',
        files: [],
      }
      this.data.sessions[key] = session
    }
    if (typeof meta.title === 'string' && meta.title !== '') session.title = meta.title
    if (typeof meta.cwd === 'string' && meta.cwd !== '') session.cwd = meta.cwd
    if (typeof meta.parentSession === 'string' && meta.parentSession !== '') session.parentSession = meta.parentSession
    if (typeof meta.origin === 'string' && meta.origin !== '') session.origin = meta.origin
    if (typeof meta.createdAt === 'number' && meta.createdAt > 0) session.createdAt = meta.createdAt
    return session
  }

  /**
   * Replace one Session's records with a replay result.
   * @param id - Session id.
   * @param meta - Session metadata, including `indexedSeq`.
   * @param files - the complete record list.
   */
  replaceSession(id, meta, files) {
    const session = this.ensureSession(id, meta)
    session.files = Array.isArray(files) ? files : []
    session.indexedSeq = typeof meta.indexedSeq === 'number' ? meta.indexedSeq : -1
    session.indexedAt = Date.now()
    session.status = 'ok'
    session.error = ''
    this.prune()
    this.touch()
  }

  /**
   * Record one Session's index failure.
   * @param id - Session id.
   * @param meta - Session metadata.
   * @param error - the failure.
   */
  failSession(id, meta, error) {
    const session = this.ensureSession(id, meta)
    session.status = 'error'
    session.error = describe(error)
    session.indexedAt = Date.now()
    this.touch()
  }

  /**
   * Append freshly committed records, skipping ones already known.
   * @param id - Session id.
   * @param records - committed records.
   * @returns how many records were added.
   */
  appendFiles(id, records) {
    const session = this.ensureSession(id)
    const seen = new Set(session.files.map((file) => `${file.seq}:${file.path}:${file.action}`))
    let added = 0
    for (const record of Array.isArray(records) ? records : []) {
      const key = `${record.seq}:${record.path}:${record.action}`
      if (seen.has(key)) continue
      seen.add(key)
      session.files.push(record)
      added += 1
      if (record.seq > session.indexedSeq) session.indexedSeq = record.seq
    }
    if (added > 0) {
      this.prune()
      this.touch()
    }
    return added
  }

  /**
   * Store one agent-written purpose for a path.
   * @param key - normalized path.
   * @param purpose - the purpose text.
   * @param sessionId - the annotating Session.
   */
  annotate(key, purpose, sessionId = null) {
    this.data.annotations[key] = { purpose: String(purpose ?? ''), at: Date.now(), sessionId }
    this.touch()
  }

  /**
   * Remove one path's stored purpose.
   * @param key - normalized path.
   * @returns whether an annotation existed.
   */
  unannotate(key) {
    if (!Object.prototype.hasOwnProperty.call(this.data.annotations, key)) return false
    delete this.data.annotations[key]
    this.touch()
    return true
  }

  /**
   * Drop the oldest records once the document exceeds its budget.
   */
  prune() {
    const sessions = Object.values(this.data.sessions)
    let total = 0
    for (const session of sessions) total += session.files.length
    if (total <= this.limit) return
    let excess = total - this.limit
    const ordered = []
    for (const session of sessions) {
      for (const file of session.files) ordered.push({ session, file })
    }
    ordered.sort((left, right) => (left.file.at ?? 0) - (right.file.at ?? 0))
    for (const entry of ordered) {
      if (excess <= 0) break
      const index = entry.session.files.indexOf(entry.file)
      if (index >= 0) {
        entry.session.files.splice(index, 1)
        excess -= 1
      }
    }
  }

  /**
   * Flush and stop the debounce timer.
   * @returns completion once settled.
   */
  async dispose() {
    if (this.#timer !== undefined) {
      clearTimeout(this.#timer)
      this.#timer = undefined
    }
    await this.flush()
  }
}

/**
 * Human-readable error text.
 * @param error - any thrown value.
 * @returns the message.
 */
export function describe(error) {
  if (error instanceof Error) return error.message
  return String(error)
}
