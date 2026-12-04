/**
 * The Host-side provenance index.
 *
 * Two inputs feed one durable document:
 *
 * - a background sweep of the persisted Session corpus, replaying each log;
 * - the live `session/event` feed, which commits the same records incrementally.
 *
 * Reads (the panel's two columns and the agent tool) are pure lookups over the
 * document, so a slow or failed log read never blocks the UI.
 *
 * @module file-provenance/lib/service
 */

import { clip, createTracker, extractSessionFiles, lastSeqOf, normalizePath } from './extract.js'
import { scanWorkspace } from './scan.js'
import { describe, ProvenanceStore, provenanceFilePath } from './store.js'

/** A full sweep is skipped when it ran this recently (unless forced). */
const SWEEP_MIN_INTERVAL_MS = 60 * 60 * 1000

/** Sessions created inside this window are always replayed during a sweep. */
const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000

/** Parallel log reads during a sweep. */
const SWEEP_CONCURRENCY = 2

/** Title lookups are coalesced into one call this long after the last event. */
const TITLE_DEBOUNCE_MS = 4000

/** Default page size of one `/index` response. */
const DEFAULT_PAGE = 200

/**
 * Read a Session identity and cwd off the live Session object.
 * @param ctx - Host context.
 * @param session - the Session that appended the event.
 * @returns `{ id, cwd }` or undefined.
 */
function identityOf(ctx, session) {
  const id = session?.id ?? session?.header?.id ?? session?.sessionId
  if (id === undefined || id === null || String(id) === '') return undefined
  let cwd = session?.header?.cwd
  if (typeof cwd !== 'string' || cwd === '') {
    try {
      const workingDirectory = ctx.get('workingDirectory')
      const resolved = workingDirectory?.get?.(session)
      if (typeof resolved === 'string') cwd = resolved
    } catch {
      // A Session that is not (or no longer) addressable simply has no cwd.
    }
  }
  return { id: String(id), cwd: typeof cwd === 'string' ? cwd : '' }
}

/**
 * Create the provenance service for one Host context.
 * @param ctx - the plugin's Host context.
 * @returns the service used by routes, the agent tool, and the event feed.
 */
export function createService(ctx) {
  const store = new ProvenanceStore({ file: provenanceFilePath() })
  const trackers = new Map()
  const liveIds = new Set()
  const pendingTitles = new Set()
  let titleTimer
  let loaded = false
  let sweepPromise
  const progress = { state: 'idle', total: 0, done: 0, startedAt: 0, error: '' }

  /**
   * Ensure a tracker exists for one live Session.
   * @param identity - `{ id, cwd }`.
   * @returns the tracker.
   */
  function trackerFor(identity) {
    let tracker = trackers.get(identity.id)
    if (tracker !== undefined) return tracker
    const stored = store.data.sessions[identity.id]
    const cwd = identity.cwd !== '' ? identity.cwd : (stored?.cwd ?? '')
    tracker = createTracker({ id: identity.id, cwd })
    trackers.set(identity.id, tracker)
    liveIds.add(identity.id)
    return tracker
  }

  /**
   * Ask for one Session's title soon.
   * @param id - Session id.
   */
  function scheduleTitle(id) {
    pendingTitles.add(id)
    if (titleTimer !== undefined) return
    titleTimer = setTimeout(() => {
      titleTimer = undefined
      void refreshTitles()
    }, TITLE_DEBOUNCE_MS)
    if (typeof titleTimer?.unref === 'function') titleTimer.unref()
  }

  /**
   * Resolve queued Session titles.
   * @returns completion once stored.
   */
  async function refreshTitles() {
    const ids = [...pendingTitles]
    pendingTitles.clear()
    if (ids.length === 0) return
    try {
      const results = await ctx.sessionQuery.readTitleSnapshots(ids)
      let changed = false
      for (const result of Array.isArray(results) ? results : []) {
        if (result?.status !== 'fulfilled') continue
        const title = result.value?.title?.title
        if (typeof title !== 'string' || title === '') continue
        const session = store.ensureSession(result.sessionId, { title })
        if (session.title !== title) changed = true
      }
      if (changed) store.touch()
    } catch {
      // Titles are cosmetic; a failure here leaves the Session id visible.
    }
  }

  /**
   * Replay one persisted Session into the document.
   * @param record - the SessionRecord from `listSessions`.
   * @param force - replay even when the stored copy looks fresh.
   * @returns completion.
   */
  async function indexOne(record, force) {
    const header = record?.header ?? {}
    const id = String(header.id ?? '')
    if (id === '') return
    if (!force && liveIds.has(id)) return
    const existing = store.data.sessions[id]
    const createdAt = typeof header.createdAt === 'number' ? header.createdAt : 0
    const recent = createdAt > Date.now() - RECENT_WINDOW_MS
    if (!force && existing !== undefined && existing.status === 'ok' && !recent) return
    const meta = {
      id,
      cwd: typeof header.cwd === 'string' ? header.cwd : '',
      parentSession: typeof header.parentSession === 'string' ? header.parentSession : null,
      origin: typeof header.origin === 'string' ? header.origin : null,
      createdAt,
    }
    try {
      const log = await ctx.sessionQuery.readSession(header.id)
      const sessionMeta = {
        ...meta,
        cwd: typeof log?.session?.cwd === 'string' ? log.session.cwd : meta.cwd,
        indexedSeq: lastSeqOf(log?.events),
      }
      const files = extractSessionFiles(log?.events, sessionMeta)
      store.replaceSession(id, sessionMeta, files)
      if (existing === undefined || existing.title === '') scheduleTitle(id)
    } catch (error) {
      store.failSession(id, meta, error)
    }
  }

  /**
   * Walk the persisted corpus in the background.
   * @param options - `{ force }`.
   * @returns completion of this sweep (or the running one).
   */
  async function sweep(options = {}) {
    if (!loaded) return undefined
    if (sweepPromise !== undefined) return sweepPromise
    const force = options.force === true
    if (!force && Date.now() - (store.data.sweepAt ?? 0) < SWEEP_MIN_INTERVAL_MS) return undefined
    sweepPromise = (async () => {
      progress.state = 'running'
      progress.done = 0
      progress.total = 0
      progress.startedAt = Date.now()
      progress.error = ''
      let records = []
      try {
        records = await ctx.sessionQuery.listSessions()
      } catch (error) {
        progress.state = 'error'
        progress.error = describe(error)
        return
      }
      const ordered = (Array.isArray(records) ? records : [])
        .filter((record) => record !== null && typeof record === 'object')
        .sort((left, right) => (right.header?.createdAt ?? 0) - (left.header?.createdAt ?? 0))
      progress.total = ordered.length
      const queue = ordered.slice()
      const workers = []
      for (let index = 0; index < SWEEP_CONCURRENCY; index += 1) {
        workers.push((async () => {
          while (queue.length > 0) {
            const record = queue.shift()
            if (record === undefined) break
            progress.done += 1
            try {
              await indexOne(record, force)
            } catch (error) {
              progress.error = describe(error)
            }
          }
        })())
      }
      await Promise.all(workers)
      store.data.sweepAt = Date.now()
      store.touch()
      progress.state = 'done'
    })().finally(() => {
      sweepPromise = undefined
    })
    return sweepPromise
  }

  /**
   * Aggregate the document into the panel's payload.
   * @param options - `{ sessionId, offset, limit }`.
   * @returns the payload served by `/index` and the `list` tool action.
   */
  function payload(options = {}) {
    const offset = Number.isInteger(options.offset) ? Math.max(options.offset, 0) : 0
    const limit = Number.isInteger(options.limit) ? Math.min(Math.max(options.limit, 1), 5000) : DEFAULT_PAGE
    const filterSession = typeof options.sessionId === 'string' && options.sessionId !== '' ? options.sessionId : undefined
    const sessions = Object.values(store.data.sessions)
    const annotations = store.data.annotations
    const byPath = new Map()

    for (const session of sessions) {
      for (const file of session.files) {
        const key = normalizePath(file.path)
        let row = byPath.get(key)
        if (row === undefined) {
          row = {
            path: file.path,
            display: file.display !== '' ? file.display : file.path,
            insideCwd: file.insideCwd !== false,
            annotatedPurpose: annotations[key]?.purpose ?? '',
            at: 0,
            sessions: [],
          }
          byPath.set(key, row)
        }
        if (typeof file.at === 'number' && file.at > row.at) row.at = file.at
        row.sessions.push({
          id: session.id,
          title: session.title,
          at: file.at,
          action: file.action,
          tool: file.tool,
          purpose: file.purpose,
          purposeKind: file.purposeKind,
        })
      }
    }

    let files = [...byPath.values()]
    if (filterSession !== undefined) files = files.filter((row) => row.sessions.some((entry) => entry.id === filterSession))
    for (const row of files) {
      row.sessions.sort((left, right) => (right.at ?? 0) - (left.at ?? 0))
      row.sessionCount = row.sessions.length
      row.lastAt = row.at
      delete row.at
    }
    files.sort((left, right) => (right.lastAt ?? 0) - (left.lastAt ?? 0))
    const total = files.length
    const page = files.slice(offset, offset + limit)

    return {
      generation: store.data.updatedAt ?? 0,
      updatedAt: store.data.updatedAt ?? 0,
      storeError: store.loadError,
      sweep: {
        state: progress.state,
        total: progress.total,
        done: progress.done,
        startedAt: progress.startedAt,
        error: progress.error,
      },
      sessions: sessions.map((session) => ({
        id: session.id,
        title: session.title,
        cwd: session.cwd,
        parentSession: session.parentSession,
        origin: session.origin,
        createdAt: session.createdAt,
        fileCount: session.files.length,
        status: session.status,
        error: session.error,
      })).sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0)),
      files: page,
      total,
      offset,
      limit,
      filterSession: filterSession ?? null,
    }
  }

  /**
   * Current sweep progress.
   * @returns the status payload.
   */
  function status() {
    return {
      sweep: {
        state: progress.state,
        total: progress.total,
        done: progress.done,
        startedAt: progress.startedAt,
        error: progress.error,
      },
      updatedAt: store.data.updatedAt ?? 0,
      sessions: Object.keys(store.data.sessions).length,
      storeError: store.loadError,
    }
  }

  /**
   * List workspace files that no Session record mentions.
   * @param options - `{ root, maxDepth, limit }`.
   * @returns the unmatched report.
   */
  async function unmatched(options = {}) {
    const root = typeof options.root === 'string' && options.root.trim() !== ''
      ? options.root.trim()
      : (ctx.get('workingDirectory')?.defaultDirectory ?? process.cwd())
    const known = new Set()
    for (const session of Object.values(store.data.sessions)) {
      for (const file of session.files) known.add(normalizePath(file.path))
    }
    const report = await scanWorkspace(ctx.fs, {
      root,
      maxDepth: options.maxDepth,
      limit: options.limit,
    })
    const files = report.files
      .filter((file) => !known.has(normalizePath(file.path)))
      .map((file) => ({
        path: file.path,
        size: file.size,
        annotatedPurpose: store.data.annotations[normalizePath(file.path)]?.purpose ?? '',
      }))
    return {
      root: report.root,
      scanned: report.scanned,
      truncated: report.truncated,
      total: files.length,
      files,
    }
  }

  /**
   * Ask for a new sweep.
   * @param mode - `'sweep'` or `'rebuild'`.
   * @returns the acceptance.
   */
  function refresh(mode) {
    const rebuild = mode === 'rebuild'
    if (rebuild) {
      store.data.sessions = {}
      store.data.sweepAt = 0
      store.touch()
    }
    void sweep({ force: true })
    return { ok: true, accepted: true, mode: rebuild ? 'rebuild' : 'sweep', status: status() }
  }

  /**
   * Record one file's purpose, or clear it when the purpose is empty.
   * @param path - path as the caller spelled it.
   * @param purpose - the purpose text; empty clears the annotation.
   * @param sessionId - annotating Session, when known.
   * @returns the annotation outcome.
   */
  function annotate(path, purpose, sessionId = null) {
    const key = normalizePath(path)
    if (key === '') throw new Error('path is required')
    const text = clip(String(purpose ?? '').trim(), 200)
    if (text === '') {
      const existed = store.unannotate(key)
      return { ok: true, path, purpose: '', cleared: true, existed }
    }
    store.annotate(key, text, sessionId)
    return { ok: true, path, purpose: text, cleared: false }
  }

  /**
   * Execute one agent tool action.
   * @param args - tool arguments.
   * @param exec - tool run context.
   * @returns the JSON result.
   */
  async function runAction(args = {}, exec = {}) {
    const action = typeof args.action === 'string' ? args.action : 'list'
    if (action === 'annotate') {
      const sessionId = exec?.agent?.id === undefined ? null : String(exec.agent.id)
      return annotate(args.path, args.purpose, sessionId)
    }
    if (action === 'refresh') return refresh('sweep')
    if (action === 'rebuild') return refresh('rebuild')
    const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 200) : 40
    const result = payload({
      sessionId: typeof args.sessionId === 'string' ? args.sessionId : undefined,
      offset: 0,
      limit: 5000,
    })
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
    let files = result.files
    if (query !== '') {
      files = files.filter((row) => row.path.toLowerCase().includes(query)
        || row.annotatedPurpose.toLowerCase().includes(query)
        || row.sessions.some((entry) => (entry.purpose ?? '').toLowerCase().includes(query)
          || (entry.title ?? '').toLowerCase().includes(query)))
    }
    files = files.slice(0, limit)
    const answer = {
      ok: true,
      total: result.total,
      shown: files.length,
      sweep: result.sweep,
      sessions: result.sessions.slice(0, 30),
      files,
    }
    if (args.includeUnmatched === true) {
      try {
        const unmatchedReport = await unmatched({})
        answer.unmatched = {
          root: unmatchedReport.root,
          total: unmatchedReport.total,
          truncated: unmatchedReport.truncated,
          sample: unmatchedReport.files.slice(0, 50),
        }
      } catch (error) {
        answer.unmatched = { error: describe(error) }
      }
    }
    return answer
  }

  /**
   * Best purpose available for a Session that has not spoken yet in this
   * process: the newest request purpose already recorded, else its title.
   * @param id - Session id.
   * @returns the fallback purpose, possibly empty.
   */
  function fallbackPurpose(id) {
    const session = store.data.sessions[id]
    if (session === undefined) return ''
    let best = ''
    let bestAt = -1
    for (const file of session.files) {
      if (file.purposeKind !== 'request') continue
      if (typeof file.purpose !== 'string' || file.purpose === '') continue
      if (file.at > bestAt) {
        best = file.purpose
        bestAt = file.at
      }
    }
    return best !== '' ? best : session.title
  }

  /**
   * Handle one committed Session event.
   * @param session - the Session that appended it.
   * @param event - the committed event.
   */
  function onEvent(session, event) {
    if (!loaded) return
    const identity = identityOf(ctx, session)
    if (identity === undefined) return
    const tracker = trackerFor(identity)
    let committed = []
    try {
      committed = tracker.apply(event)
    } catch {
      return
    }
    if (committed.length === 0) return
    const fallback = fallbackPurpose(identity.id)
    const filled = fallback === ''
      ? committed
      : committed.map((record) => (record.purpose === '' ? { ...record, purpose: fallback } : record))
    store.ensureSession(identity.id, { cwd: identity.cwd })
    store.appendFiles(identity.id, filled)
    scheduleTitle(identity.id)
  }

  /**
   * Load the document and start the background sweep.
   * @returns completion once the document is readable.
   */
  async function start() {
    try {
      await store.load()
    } finally {
      loaded = true
    }
    void sweep()
    void refreshTitles()
  }

  /**
   * Flush pending writes.
   * @returns completion once settled.
   */
  async function dispose() {
    if (titleTimer !== undefined) {
      clearTimeout(titleTimer)
      titleTimer = undefined
    }
    await store.dispose()
  }

  return { start, dispose, onEvent, payload, status, unmatched, refresh, annotate, runAction }
}
