/**
 * Pure event-to-provenance extraction.
 *
 * The session log is the only source of truth: one tracker is fed the events of
 * one Session in ascending seq order and reports the file records it commits.
 * Replaying a persisted log therefore produces exactly the same records a live
 * Session produced, which is what makes a re-scan idempotent.
 *
 * @module file-provenance/lib/extract
 */

/** Tool name used for agent-authored deliverables. */
export const PRESENT_TOOL = 'present'

/** Tools whose single `file_path` argument names the touched file. */
export const WRITE_TOOLS = { write: 'write', edit: 'edit' }

/**
 * Extra tool → argument-key mappings, so a deployment can attribute tools this
 * plugin does not know. A value whose argument is an array of objects is read
 * through {@link PRESENT_TOOL}'s `files[]` shape only for `present`.
 */
export const DEFAULT_EXTRA_PATH_ARGS = Object.freeze({ bridge_life_artifact: 'file' })

/** Longest stored user-request excerpt. */
const PURPOSE_REQUEST_MAX = 200

/** Longest purpose kept on a single record. */
export const PURPOSE_MAX = 200

/** Largest number of unresolved tool calls kept per tracker. */
const PENDING_LIMIT = 400

/**
 * Normalize a path for identity comparison: forward slashes, no trailing
 * separator, lower case. Windows is case-insensitive, and the same file is
 * routinely spelled differently by different tools.
 * @param value - any path spelling.
 * @returns the comparison key.
 */
export function normalizePath(value) {
  return String(value ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()
}

/**
 * Whether a path spelling is already absolute.
 * @param value - path from a tool argument.
 * @returns true for a drive path, UNC path, or POSIX root.
 */
export function isAbsolutePath(value) {
  const path = String(value ?? '')
  if (/^[a-zA-Z]:[\\/]/.test(path)) return true
  if (path.startsWith('\\\\') || path.startsWith('//')) return true
  return path.startsWith('/')
}

/**
 * Resolve a tool-supplied path against the Session cwd.
 * @param raw - path exactly as the tool received it.
 * @param cwd - the owning Session's working directory.
 * @returns the best absolute spelling available.
 */
export function resolveAgainst(raw, cwd) {
  const path = String(raw ?? '').trim()
  if (path === '') return ''
  if (isAbsolutePath(path)) return path
  const base = String(cwd ?? '').replace(/[\\/]+$/, '')
  if (base === '') return path
  const separator = base.includes('\\') ? '\\' : '/'
  return `${base}${separator}${path}`
}

/**
 * Collapse whitespace and bound the length.
 * @param text - arbitrary text.
 * @param max - maximum characters kept.
 * @returns the trimmed, clipped text.
 */
export function clip(text, max = PURPOSE_REQUEST_MAX) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, max)}…`
}

/**
 * Text prefixes the Harness itself appends as extra `user/message` events
 * (workspace instructions, runtime context, and turn timing). They are not
 * user requests and must never become a file's purpose.
 */
const INJECTED_USER_PREFIXES = Object.freeze([
  '<system-reminder>',
  '<command-',
  '<local-command',
  'Current runtime context.',
  'Time sampled while preparing',
])

/**
 * Whether one text block is Harness-injected context rather than a user request.
 * @param text - one text block.
 * @returns true for injected context.
 */
export function isInjectedUserText(text) {
  const value = String(text ?? '').trimStart()
  if (value === '') return true
  return INJECTED_USER_PREFIXES.some((prefix) => value.startsWith(prefix))
}

/**
 * Read the user request of a `user/message` payload, dropping the text blocks
 * the Harness appended around the human's own words.
 * @param data - the event payload.
 * @returns the user's request or an empty string.
 */
export function readUserText(data) {
  if (data === null || typeof data !== 'object') return ''
  const blocks = Array.isArray(data.content)
    ? data.content
    : (Array.isArray(data.message?.content) ? data.message.content : [])
  const texts = []
  for (const block of blocks) {
    if (!block || block.type !== 'text' || typeof block.text !== 'string') continue
    const text = block.text.trim()
    if (text === '' || isInjectedUserText(text)) continue
    texts.push(text)
  }
  return texts.join('\n').trim()
}

/**
 * Parse a `tool/call` argument payload.
 * @param raw - JSON string or already-parsed object.
 * @returns the parsed object, or undefined.
 */
export function parseArguments(raw) {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw === 'object') return raw
  try {
    const parsed = JSON.parse(String(raw))
    return parsed !== null && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether a path lies inside the Session cwd.
 * @param path - absolute file path.
 * @param cwd - Session working directory.
 * @returns true when contained, false otherwise.
 */
export function insideCwd(path, cwd) {
  const normalizedCwd = normalizePath(cwd)
  if (normalizedCwd === '') return false
  const normalizedPath = normalizePath(path)
  return normalizedPath === normalizedCwd || normalizedPath.startsWith(`${normalizedCwd}/`)
}

/**
 * Collect the file touches one tool call names.
 * @param name - tool name.
 * @param args - parsed arguments.
 * @param cwd - Session working directory.
 * @param extraPathArgs - additional tool → argument-key mappings.
 * @returns raw touch candidates.
 */
export function collectTouches(name, args, cwd, extraPathArgs = {}) {
  if (args === undefined || args === null || typeof args !== 'object') return []
  const touches = []
  const push = (rawPath, description) => {
    const resolved = resolveAgainst(rawPath, cwd)
    if (resolved === '') return
    touches.push({ path: resolved, display: resolved, description })
  }

  if (name === PRESENT_TOOL) {
    const files = Array.isArray(args.files) ? args.files : []
    for (const file of files) {
      if (!file || typeof file !== 'object') continue
      push(file.path, typeof file.description === 'string' ? file.description : '')
    }
    return touches
  }

  if (Object.prototype.hasOwnProperty.call(WRITE_TOOLS, name)) {
    push(args.file_path ?? args.path, '')
    return touches
  }

  const key = extraPathArgs[name]
  if (typeof key === 'string' && key !== '') {
    const value = args[key]
    if (typeof value === 'string') push(value, '')
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') push(item, '')
        else if (item && typeof item === 'object') push(item.path ?? item.file, '')
      }
    }
  }
  return touches
}

/**
 * Action label for one tool.
 * @param name - tool name.
 * @returns the record action.
 */
function actionOf(name) {
  if (name === PRESENT_TOOL) return 'present'
  if (name === 'write') return 'write'
  if (name === 'edit') return 'edit'
  return 'other'
}

/**
 * Create a tracker for one Session.
 *
 * `apply(event)` reports committed file records for that event alone, so the
 * live path and the replay path share one implementation.
 * @param meta - Session metadata (`{ id, cwd }`).
 * @param options - `{ extraPathArgs }`.
 * @returns the tracker.
 */
export function createTracker(meta = {}, options = {}) {
  const extraPathArgs = { ...DEFAULT_EXTRA_PATH_ARGS, ...(options.extraPathArgs ?? {}) }
  const pending = new Map()
  let lastUserText = ''
  let turn = 0

  /**
   * Build one committed record.
   * @param touch - the tool's touch.
   * @param purpose - resolved purpose text.
   * @param purposeKind - how the purpose was obtained.
   * @param name - tool name.
   * @param at - commit time.
   * @param seq - commit sequence number.
   * @returns the record.
   */
  const record = (touch, purpose, purposeKind, name, at, seq) => ({
    path: touch.display,
    display: touch.display,
    action: actionOf(name),
    tool: name,
    purpose: clip(purpose, PURPOSE_MAX),
    purposeKind,
    at,
    seq,
    turn,
    insideCwd: insideCwd(touch.display, meta.cwd),
  })

  return {
    /** The Session metadata this tracker was created for. */
    get meta() {
      return meta
    },
    /** The most recent user request seen so far. */
    get lastUserText() {
      return lastUserText
    },
    /**
     * Feed one event.
     * @param event - a committed SessionEvent.
     * @returns the file records this event committed (usually none).
     */
    apply(event) {
      const type = event?.type
      const data = event?.data
      if (type === 'user/message') {
        const text = readUserText(data)
        if (text !== '') lastUserText = text
        if (typeof data?.turn === 'number') turn = data.turn
        return []
      }
      if (type === 'tool/call') {
        if (typeof data?.turn === 'number') turn = data.turn
        const name = String(data?.name ?? '')
        if (name === '') return []
        const touches = collectTouches(name, parseArguments(data?.arguments), meta.cwd, extraPathArgs)
        if (touches.length === 0) return []
        const callId = String(data?.callId ?? `seq-${event?.seq ?? 0}`)
        const at = typeof event?.time === 'number' ? event.time : Date.now()
        const seq = typeof event?.seq === 'number' ? event.seq : -1
        const queue = touches.map((touch) => {
          if (name === PRESENT_TOOL && touch.description !== '') {
            return { touch, name, purpose: touch.description, purposeKind: 'present', at, seq }
          }
          if (name === PRESENT_TOOL) {
            return { touch, name, purpose: lastUserText, purposeKind: 'request', at, seq }
          }
          return { touch, name, purpose: lastUserText, purposeKind: 'request', at, seq }
        })
        pending.set(callId, queue)
        if (pending.size > PENDING_LIMIT) {
          const oldest = pending.keys().next().value
          if (oldest !== undefined) pending.delete(oldest)
        }
        return []
      }
      if (type === 'tool/result') {
        const callId = String(data?.message?.toolCallId ?? data?.callId ?? '')
        if (callId === '') return []
        const queue = pending.get(callId)
        pending.delete(callId)
        if (queue === undefined || queue.length === 0) return []
        const failed = data?.message?.isError === true || data?.error !== undefined
        if (failed) return []
        const at = typeof event?.time === 'number' ? event.time : Date.now()
        const seq = typeof event?.seq === 'number' ? event.seq : -1
        return queue.map((entry) => record(entry.touch, entry.purpose, entry.purposeKind, entry.name, at, seq))
      }
      return []
    },
  }
}

/**
 * Replay one complete Session log.
 * @param events - events in ascending seq order.
 * @param meta - Session metadata (`{ id, cwd }`).
 * @param options - `{ extraPathArgs }`.
 * @returns the committed file records, oldest first.
 */
export function extractSessionFiles(events, meta, options = {}) {
  const tracker = createTracker(meta, options)
  const records = []
  for (const event of Array.isArray(events) ? events : []) {
    const committed = tracker.apply(event)
    for (const item of committed) records.push(item)
  }
  return records
}

/**
 * Highest seq in a log, or -1.
 * @param events - events in ascending seq order.
 * @returns the last seq.
 */
export function lastSeqOf(events) {
  const list = Array.isArray(events) ? events : []
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const seq = list[index]?.seq
    if (typeof seq === 'number') return seq
  }
  return -1
}
