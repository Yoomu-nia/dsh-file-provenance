/**
 * Same-origin JSON routes the panel reads.
 *
 * Route admission changed across DSH releases, so every handler follows the
 * Host it runs on:
 *
 * - DSH 0.2.2-rc.2 and later (including 0.3) admit a `webServer` route before
 *   dispatch: a route's `auth` defaults to `required`, and handlers receive the
 *   admitted Peer. `connection.requestRejection` was removed there. Every
 *   route here declares `auth: 'required'` and trusts that admission.
 * - DSH 0.2.1-rc.3 through 0.2.2-rc.1 has no route admission, so every handler
 *   delegates to `connection.requestRejection` — the Host's Host/Origin fence
 *   plus its browser session authentication.
 * - A Host with neither (plain Node, unit tests) keeps a loopback-only fence.
 *
 * The connection service is read per request, never captured at activation: it
 * is constructed behind the Host's asynchronous browser-auth setup, so a
 * mount-time read sees nothing and would narrow the fence for the life of the
 * process.
 *
 * Every route is read-only except the refresh trigger, which only asks the Host
 * to rescan.
 *
 * @module file-provenance/lib/routes
 */

/** Route prefix shared with the client bundle. */
export const ROUTE_PREFIX = '/api/dsh-file-provenance'

/** Response body cap for the whole index page. */
const DEFAULT_LIMIT = 200

/**
 * Write one JSON response.
 * @param response - the server response.
 * @param status - HTTP status.
 * @param value - JSON-serializable body.
 */
export function writeJson(response, status, value) {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  response.end(body)
}

/**
 * Whether the request comes from this machine.
 * @param request - the incoming request.
 * @returns true for a loopback peer.
 */
export function isLoopback(request) {
  const address = String(request?.socket?.remoteAddress ?? '')
  return address === '::1'
    || address.startsWith('127.')
    || address.startsWith('::ffff:127.')
    || address === '::ffff:::1'
}

/**
 * Read query parameters from a request URL.
 * @param url - the request URL.
 * @returns a plain parameter map.
 */
export function queryOf(url) {
  const result = {}
  try {
    const parsed = new URL(String(url ?? '/'), 'http://127.0.0.1')
    for (const [key, value] of parsed.searchParams.entries()) result[key] = value
  } catch {
    // A malformed URL simply yields no parameters.
  }
  return result
}

/**
 * Parse a non-negative integer parameter.
 * @param raw - raw parameter.
 * @param fallback - value used when absent or invalid.
 * @param max - upper bound.
 * @returns the bounded integer.
 */
function integerOf(raw, fallback, max) {
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) return fallback
  return Math.min(Math.floor(value), max)
}

/**
 * Read a JSON request body.
 * @param request - the incoming request.
 * @param cap - maximum accepted bytes.
 * @returns the parsed body, or undefined.
 */
async function readJsonBody(request, cap = 16 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > cap) throw new Error('body-too-large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    return undefined
  }
}

/**
 * Build the route table.
 * @param service - the provenance service.
 * @param connectionOf - resolves the Host `connection` service per request;
 *   it is absent on Hosts older than the admission API.
 * @returns one WebRoute per endpoint.
 */
export function createRoutes(service, connectionOf = () => undefined) {
  /**
   * Resolve the Host connection service for one request.
   * @returns the service, or undefined when this Host has none.
   */
  const lookupConnection = () => {
    try {
      return connectionOf()
    } catch {
      return undefined
    }
  }

  /**
   * Guard one request, answering 401/403 itself when refused.
   *
   * A Host that exposes the admission API has the final word — including the
   * decision to admit a non-loopback peer — so this guard does not second-guess
   * it. A Host without it has no fence to apply, and the loopback fence keeps
   * the route closed to every other peer.
   *
   * @param request - incoming request.
   * @param response - server response.
   * @returns whether the handler may continue.
   */
  const allowed = (request, response) => {
    const connection = lookupConnection()
    if (connection !== undefined && connection !== null && typeof connection.requestRejection === 'function') {
      let status
      try {
        status = connection.requestRejection(request)
      } catch {
        // A composition that cannot answer for this request must not open the
        // route: fail closed rather than falling through to the weaker fence.
        status = 403
      }
      if (typeof status === 'number') {
        writeJson(response, status, {
          ok: false,
          error: status === 401 ? 'unauthenticated' : 'untrusted',
        })
        return false
      }
      return true
    }
    // DSH 0.2.2-rc.2+ removed requestRejection and moved admission into
    // WebServer itself (routes default to `auth: 'required'`). The handler only
    // runs after that check, so a second, narrower loopback fence here would
    // wrongly refuse peers the Host admitted.
    if (connection !== undefined && connection !== null && typeof connection.admit === 'function') return true
    if (isLoopback(request)) return true
    writeJson(response, 403, { ok: false, error: 'forbidden' })
    return false
  }

  const index = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/index`,
    auth: 'required',
    handler(request, response) {
      if (request.method !== 'GET') return writeJson(response, 405, { ok: false, error: 'method-not-allowed' })
      if (!allowed(request, response)) return
      const query = queryOf(request.url)
      try {
        const payload = service.payload({
          sessionId: typeof query.sessionId === 'string' && query.sessionId !== '' ? query.sessionId : undefined,
          offset: integerOf(query.offset, 0, 100000),
          limit: integerOf(query.limit, DEFAULT_LIMIT, 5000),
        })
        writeJson(response, 200, payload)
      } catch (error) {
        writeJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    },
  }

  const status = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/status`,
    auth: 'required',
    handler(request, response) {
      if (request.method !== 'GET') return writeJson(response, 405, { ok: false, error: 'method-not-allowed' })
      if (!allowed(request, response)) return
      try {
        writeJson(response, 200, service.status())
      } catch (error) {
        writeJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    },
  }

  const unmatched = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/unmatched`,
    auth: 'required',
    handler(request, response) {
      if (request.method !== 'GET') return writeJson(response, 405, { ok: false, error: 'method-not-allowed' })
      if (!allowed(request, response)) return
      const query = queryOf(request.url)
      const root = typeof query.root === 'string' && query.root !== '' ? query.root : undefined
      void service.unmatched({
        root,
        maxDepth: integerOf(query.maxDepth, undefined, 12),
        limit: integerOf(query.limit, undefined, 10000),
      }).then(
        (payload) => writeJson(response, 200, payload),
        (error) => writeJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) }),
      )
    },
  }

  const refresh = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/refresh`,
    auth: 'required',
    handler(request, response) {
      if (request.method !== 'POST') return writeJson(response, 405, { ok: false, error: 'method-not-allowed' })
      if (!allowed(request, response)) return
      void readJsonBody(request).then(
        (body) => {
          if (body === undefined) return writeJson(response, 400, { ok: false, error: 'invalid-json' })
          const mode = body.mode === 'rebuild' ? 'rebuild' : 'sweep'
          try {
            writeJson(response, 200, service.refresh(mode))
          } catch (error) {
            writeJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
          }
        },
        (error) => writeJson(response, 413, { ok: false, error: error instanceof Error ? error.message : String(error) }),
      )
    },
  }

  const annotate = {
    kind: 'exact',
    path: `${ROUTE_PREFIX}/annotate`,
    auth: 'required',
    handler(request, response) {
      if (request.method !== 'POST') return writeJson(response, 405, { ok: false, error: 'method-not-allowed' })
      if (!allowed(request, response)) return
      void readJsonBody(request).then(
        (body) => {
          if (body === undefined) return writeJson(response, 400, { ok: false, error: 'invalid-json' })
          const path = typeof body.path === 'string' ? body.path.trim() : ''
          if (path === '') return writeJson(response, 400, { ok: false, error: 'path-required' })
          const purpose = typeof body.purpose === 'string' ? body.purpose : ''
          try {
            writeJson(response, 200, service.annotate(path, purpose, null))
          } catch (error) {
            writeJson(response, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
          }
        },
        (error) => writeJson(response, 413, { ok: false, error: error instanceof Error ? error.message : String(error) }),
      )
    },
  }

  return [index, status, unmatched, refresh, annotate]
}
