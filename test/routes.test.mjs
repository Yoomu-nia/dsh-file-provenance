import assert from 'node:assert/strict'
import test from 'node:test'

import { createRoutes } from '../lib/routes.js'

/** A service stub: the guard tests never touch the index. */
const service = {
  status: () => ({ ok: true, sessions: 0 }),
}

/**
 * Pick one route out of the table.
 * @param routes - the route table.
 * @param suffix - final path segment.
 * @returns the route.
 */
function routeOf(routes, suffix) {
  const route = routes.find((entry) => entry.path.endsWith(`/${suffix}`))
  assert.ok(route, `route ${suffix} must exist`)
  return route
}

/**
 * A minimal request: the guard reads `socket.remoteAddress` and `headers`.
 * @param options - overrides.
 * @returns a request-shaped object.
 */
function requestOf({ method = 'GET', url = '/', remoteAddress = '127.0.0.1', headers = {} } = {}) {
  return { method, url, headers, socket: { remoteAddress } }
}

/** A minimal response that records the status and body it was handed. */
function responseOf() {
  const record = { status: 0, body: '' }
  return {
    record,
    writeHead(status) {
      record.status = status
    },
    end(body) {
      record.body = typeof body === 'string' ? body : ''
    },
  }
}

/**
 * Invoke one route.
 * @param route - the route.
 * @param request - the request.
 * @returns the recorded response.
 */
function call(route, request) {
  const response = responseOf()
  route.handler(request, response)
  return response.record
}

test('an admitted request reaches the handler', () => {
  const routes = createRoutes(service, () => ({ requestRejection: () => undefined }))
  const record = call(routeOf(routes, 'status'), requestOf())
  assert.equal(record.status, 200)
  assert.equal(JSON.parse(record.body).ok, true)
})

test('a refused request is answered with the status the Host returned', () => {
  const routes = createRoutes(service, () => ({ requestRejection: () => 401 }))
  const record = call(routeOf(routes, 'status'), requestOf())
  assert.equal(record.status, 401)
  assert.equal(JSON.parse(record.body).error, 'unauthenticated')

  const forbidden = createRoutes(service, () => ({ requestRejection: () => 403 }))
  const denied = call(routeOf(forbidden, 'status'), requestOf())
  assert.equal(denied.status, 403)
  assert.equal(JSON.parse(denied.body).error, 'untrusted')
})

test('a guard that throws fails closed', () => {
  const routes = createRoutes(service, () => ({
    requestRejection: () => {
      throw new Error('no peer')
    },
  }))
  const record = call(routeOf(routes, 'status'), requestOf())
  assert.equal(record.status, 403)
  assert.equal(JSON.parse(record.body).ok, false)
})

test('a Host without the admission API keeps the loopback fence', () => {
  const routes = createRoutes(service)
  assert.equal(call(routeOf(routes, 'status'), requestOf()).status, 200)

  const remote = call(routeOf(routes, 'status'), requestOf({ remoteAddress: '192.168.1.9' }))
  assert.equal(remote.status, 403)
  assert.equal(JSON.parse(remote.body).error, 'forbidden')
})

test('a Host that admits routes itself is trusted, remote or not', () => {
  // DSH 0.2.2-rc.2+ removed requestRejection and checks `auth` before the
  // handler runs; a second loopback fence would refuse an admitted remote peer.
  const routes = createRoutes(service, () => ({ admit: () => ({ peer: {} }) }))
  const record = call(routeOf(routes, 'status'), requestOf({ remoteAddress: '192.168.1.9' }))
  assert.equal(record.status, 200)
})

test('every route declares the host-required admission policy', () => {
  for (const route of createRoutes(service)) assert.equal(route.auth, 'required')
})

test('an unavailable connection service is read per request, never cached', () => {
  let host
  const routes = createRoutes(service, () => host)
  const route = routeOf(routes, 'status')

  assert.equal(call(route, requestOf()).status, 200)
  host = { requestRejection: () => 403 }
  assert.equal(call(route, requestOf()).status, 403)
})

test('a throwing service lookup cannot open the route to a remote peer', () => {
  const routes = createRoutes(service, () => {
    throw new Error('context disposed')
  })
  const record = call(routeOf(routes, 'status'), requestOf({ remoteAddress: '10.0.0.4' }))
  assert.equal(record.status, 403)
})

test('every route shares the same guard', () => {
  const routes = createRoutes(service, () => ({ requestRejection: () => 403 }))
  for (const route of routes) {
    // Send the method each route accepts, so the guard — not the method check —
    // is what answers.
    const method = route.path.endsWith('/refresh') || route.path.endsWith('/annotate') ? 'POST' : 'GET'
    const record = call(route, requestOf({ method, url: route.path }))
    assert.equal(record.status, 403, `${route.path} must not answer an unadmitted request`)
  }
})
