/**
 * Host half of the File Provenance plugin.
 *
 * It owns the durable index, the loopback JSON routes the panel reads, and the
 * `file_provenance` agent tool. The client half only renders.
 *
 * @module dsh-file-provenance
 */

import { createRoutes } from './lib/routes.js'
import { createService } from './lib/service.js'
import { describe } from './lib/store.js'

/** Required Host services; the plugin stays inactive without them. */
export const inject = ['sessionQuery', 'webServer', 'fs', 'tools']

/** Agent tool name. */
export const TOOL_NAME = 'file_provenance'

/**
 * Model-facing schema of the agent tool.
 * @returns the tool definition.
 * @param service - the provenance service.
 */
function toolDefinition(service) {
  return {
    name: TOOL_NAME,
    description:
      'Inspect or annotate the workspace file provenance index: which Session created or edited which file, '
      + 'and why. action=list queries records (optionally by Session, query text, or with unattributed workspace '
      + 'files), action=annotate records one purpose for one path, action=refresh rescans Session logs, '
      + 'action=rebuild discards the index and rescans everything. Use annotate after delivering a significant '
      + 'file so the user sees why it exists.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'annotate', 'refresh', 'rebuild'],
          description: 'Operation to perform.',
        },
        query: {
          type: 'string',
          description: 'Case-insensitive filter over file path, purpose, and Session title.',
        },
        sessionId: {
          type: 'string',
          description: 'Only report files this Session touched.',
        },
        path: {
          type: 'string',
          description: 'File path to annotate (absolute, or relative to the current Session cwd).',
        },
        purpose: {
          type: 'string',
          description: 'One short sentence describing what the file is for.',
        },
        includeUnmatched: {
          type: 'boolean',
          description: 'Also scan the workspace for files no Session record mentions.',
        },
        limit: {
          type: 'number',
          description: 'Maximum records returned (1-200, default 40).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    isConcurrencySafe() {
      return false
    },
    async execute(args, exec) {
      return service.runAction(args ?? {}, exec ?? {})
    },
  }
}

/**
 * Activate the plugin.
 * @param ctx - the Host context for the plugin row.
 */
export function apply(ctx) {
  const service = createService(ctx)

  ctx.on('session/event', (session, event) => {
    try {
      service.onEvent(session, event)
    } catch (error) {
      console.error('[file-provenance] event handling failed:', describe(error))
    }
  })

  // DSH 0.3 admits routes in WebServer itself (`auth` defaults to `required`);
  // the connection service only remains a fallback for DSH 0.2.1-rc.3–0.2.2-rc.1,
  // where `requestRejection` did that job. It is read per request, never here:
  // the Host constructs it behind its asynchronous browser-auth setup, so a
  // mount-time read would freeze `undefined` for the life of the process. It is
  // deliberately not a hard `inject`, so a Host without it still activates.
  const routes = createRoutes(service, () => ctx.get('connection'))
  for (const route of routes) {
    ctx.effect(() => ctx.webServer.register(route), `file-provenance: route ${route.path}`)
  }

  ctx.effect(() => ctx.tools.register(toolDefinition(service)), 'file-provenance: tool')

  ctx.effect(() => () => {
    void service.dispose().catch((error) => {
      console.error('[file-provenance] store flush failed:', describe(error))
    })
  }, 'file-provenance: store')

  void service.start().catch((error) => {
    console.error('[file-provenance] start failed:', describe(error))
  })
}
