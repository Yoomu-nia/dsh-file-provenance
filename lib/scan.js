/**
 * Workspace directory scan used by the panel's "unattributed files" view.
 *
 * The scan is bounded twice: by directory depth and by the number of entries it
 * may visit, so pointing it at a huge tree cannot stall the Host. It reports
 * only names and sizes and never reads file contents.
 *
 * @module file-provenance/lib/scan
 */

/** Directory names never descended into. */
export const DEFAULT_IGNORE = Object.freeze([
  'node_modules',
  '.git',
  '.pnpm',
  '.svn',
  '.hg',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  '.dsh-plugins',
  '.idea',
  '.vscode',
])

/** Default traversal depth below the root. */
export const DEFAULT_MAX_DEPTH = 4

/** Default number of reported files. */
export const DEFAULT_LIMIT = 2000

/** Hard ceiling on visited entries, independent of the reported limit. */
const VISIT_CEILING = 40000

/**
 * Walk a directory tree and report its files.
 * @param fsService - the Host filesystem service (`ctx.fs`).
 * @param options - `{ root, maxDepth, limit, ignore, signal }`.
 * @returns `{ root, scanned, truncated, files }`; `files` holds `{ path, size }`.
 */
export async function scanWorkspace(fsService, options = {}) {
  const root = String(options.root ?? '').trim()
  const maxDepth = Number.isInteger(options.maxDepth) ? Math.min(Math.max(options.maxDepth, 0), 12) : DEFAULT_MAX_DEPTH
  const limit = Number.isInteger(options.limit) ? Math.min(Math.max(options.limit, 1), 10000) : DEFAULT_LIMIT
  const ignore = new Set((options.ignore ?? DEFAULT_IGNORE).map((name) => String(name).toLowerCase()))
  const signal = options.signal
  const files = []
  let scanned = 0
  let visited = 0
  let truncated = false

  let start
  try {
    start = await fsService.resolve(root, signal === undefined ? undefined : { signal })
  } catch (error) {
    throw new Error(`cannot resolve ${root}: ${error instanceof Error ? error.message : String(error)}`)
  }

  const queue = [{ target: start, depth: 0, display: start.displayPath ?? root }]
  while (queue.length > 0) {
    if (signal?.aborted === true) break
    const current = queue.shift()
    let entries
    try {
      entries = await fsService.listDir(current.target, signal)
    } catch {
      continue
    }
    for (const entry of entries) {
      visited += 1
      if (visited > VISIT_CEILING) {
        truncated = true
        break
      }
      const name = String(entry.name ?? '')
      if (name === '' || ignore.has(name.toLowerCase())) continue
      const display = entry.target?.displayPath ?? joinDisplay(current.display, name)
      if (entry.type === 'directory') {
        if (current.depth + 1 <= maxDepth) queue.push({ target: entry.target, depth: current.depth + 1, display })
        continue
      }
      scanned += 1
      if (files.length < limit) files.push({ path: display, size: typeof entry.size === 'number' ? entry.size : null })
      else truncated = true
    }
    if (visited > VISIT_CEILING) break
  }

  return { root: start.displayPath ?? root, scanned, truncated, files }
}

/**
 * Join one directory display path with a child name.
 * @param directory - parent display path.
 * @param name - child name.
 * @returns the child display path.
 */
function joinDisplay(directory, name) {
  if (directory.endsWith('\\') || directory.endsWith('/')) return `${directory}${name}`
  const separator = directory.includes('\\') ? '\\' : '/'
  return `${directory}${separator}${name}`
}
