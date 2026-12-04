/**
 * Browser half of the File Provenance plugin.
 *
 * One sidebar entry, one page, one file list:
 * a scope selector (the current Session, all Sessions, or one chosen Session),
 * a search box that matches file names as well as paths, purposes and Session
 * titles, and a workspace scan for files no Session record mentions.
 *
 * The component reads only Host JSON through the plugin's own loopback routes;
 * it derives the "current Session" exactly the way the shell does.
 *
 * @module dsh-file-provenance/client
 */
window.__ModuleLoader__.load({
  id: 'dsh-file-provenance',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace owned by this plugin. */
    const NS = 'file-provenance'
    /** Document-relative Host route base (sub-path deployments keep working). */
    const API = 'api/dsh-file-provenance'
    /** Rows rendered per "show more" step. */
    const PAGE_SIZE = 80
    /** Aggregated file rows requested per load. */
    const ROW_LIMIT = 2000
    /** Remembered last-viewed Session. */
    const REMEMBER_KEY = 'dsh.file-provenance.lastSession'

    const DICT = {
      zh: {
        'panel.title': '文件出处',
        'panel.subtitle': '工作区文件 ↔ 会话归属',
        'scope.label': '范围',
        'scope.current': '当前会话',
        'scope.all': '所有会话',
        'scope.currentHint': '当前会话写入 / 交付的文件',
        'scope.allHint': '所有会话里文件的归属',
        'search.placeholder': '搜索文件名 / 路径 / 用途',
        'action.write': '写入',
        'action.edit': '编辑',
        'action.present': '交付',
        'action.other': '其它',
        'filter.all': '全部文件',
        'filter.inside': '仅工作区内',
        'filter.unmatched': '仅未归属',
        'group.file': '按文件',
        'group.session': '按会话',
        'refresh': '刷新',
        'rebuild': '重建索引',
        'openSession': '打开会话',
        'session.unknown': '（未知会话）',
        'file.unmatched': '无归属',
        'file.multiSession': '{n} 个会话',
        'file.annotated': '标注',
        'empty.current': '该会话还没有写入文件的记录。',
        'empty.currentHint': '在这个会话里新建或修改文件后，这里会自动出现。',
        'empty.all': '还没有索引到文件记录。',
        'empty.allHint': '点「重建索引」可以回溯全部历史会话。',
        'empty.unmatched': '没有未归属文件。',
        'empty.filtered': '没有匹配的记录。',
        'scan.unmatched': '扫描工作区',
        'scanning': '正在扫描…',
        'loading': '正在加载…',
        'error.title': '无法加载数据',
        'error.retry': '重试',
        'error.route': '宿主接口不可用（路由未挂载或被鉴权拦截）',
        'sweep.running': '正在建立索引 {done}/{total}',
        'sweep.error': '索引出错：{error}',
        'count.files': '{n} 个文件',
        'count.sessions': '{n} 个会话',
        'count.unmatched': '{n} 个未归属',
        'count.found': '找到 {n} 个文件',
        'truncated': '仅显示前 {n} 项',
        'more': '显示更多',
        'badge.subagent': '子会话',
        'note.scanRoot': '扫描目录：{root}',
        'purpose.present': '交付说明',
        'purpose.request': '触发请求',
        'purpose.annotation': '人工标注',
        'sessionCount': '{n} 个文件',
        'annotate.add': '添加备注',
        'annotate.edit': '编辑',
        'annotate.none': '（暂无备注）',
        'annotate.placeholder': '这个文件是干什么用的？',
        'annotate.save': '保存',
        'annotate.cancel': '取消',
        'annotate.hint': '留空保存 = 删除备注',
        'annotate.failed': '保存失败：{error}',
      },
      en: {
        'panel.title': 'File Provenance',
        'panel.subtitle': 'Workspace files ↔ owning Sessions',
        'scope.label': 'Scope',
        'scope.current': 'Current session',
        'scope.all': 'All sessions',
        'scope.currentHint': 'Files this Session wrote or delivered',
        'scope.allHint': 'Files with the Sessions that touched them',
        'search.placeholder': 'Search file name / path / purpose',
        'action.write': 'write',
        'action.edit': 'edit',
        'action.present': 'deliverable',
        'action.other': 'other',
        'filter.all': 'All files',
        'filter.inside': 'In workspace',
        'filter.unmatched': 'Unattributed',
        'group.file': 'By file',
        'group.session': 'By session',
        'refresh': 'Refresh',
        'rebuild': 'Rebuild index',
        'openSession': 'Open session',
        'session.unknown': '(unknown session)',
        'file.unmatched': 'unattributed',
        'file.multiSession': '{n} sessions',
        'file.annotated': 'annotated',
        'empty.current': 'This session has not written any file yet.',
        'empty.currentHint': 'Files created or edited here will appear automatically.',
        'empty.all': 'No file records indexed yet.',
        'empty.allHint': 'Rebuild the index to replay every past Session.',
        'empty.unmatched': 'No unattributed files.',
        'empty.filtered': 'No matching records.',
        'scan.unmatched': 'Scan workspace',
        'scanning': 'Scanning…',
        'loading': 'Loading…',
        'error.title': 'Cannot load data',
        'error.retry': 'Retry',
        'error.route': 'Host route unavailable (not mounted or blocked by auth)',
        'sweep.running': 'Indexing {done}/{total}',
        'sweep.error': 'Index error: {error}',
        'count.files': '{n} files',
        'count.sessions': '{n} sessions',
        'count.unmatched': '{n} unattributed',
        'count.found': '{n} files found',
        'truncated': 'Showing the first {n} items',
        'more': 'Show more',
        'badge.subagent': 'subagent',
        'note.scanRoot': 'Scanning {root}',
        'purpose.present': 'deliverable note',
        'purpose.request': 'triggering request',
        'purpose.annotation': 'annotation',
        'sessionCount': '{n} files',
        'annotate.add': 'Add note',
        'annotate.edit': 'Edit',
        'annotate.none': '(no note yet)',
        'annotate.placeholder': 'What is this file for?',
        'annotate.save': 'Save',
        'annotate.cancel': 'Cancel',
        'annotate.hint': 'Save empty to remove the note',
        'annotate.failed': 'Save failed: {error}',
      },
    }

    const CSS = `
.fp-root { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 15px; }
.fp-head { display: flex; align-items: center; gap: 14px; padding: 14px 20px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex: none; flex-wrap: wrap; }
.fp-head-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.fp-head-title strong { font-size: 17px; font-weight: 600; }
.fp-head-title span { font-size: 13.5px; color: var(--dsw-alias-label-secondary); }
.fp-stats { display: flex; gap: 12px; margin-left: auto; font-size: 13.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.fp-btn { display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 13px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 14.5px; cursor: pointer; }
.fp-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.fp-btn:disabled { opacity: .55; cursor: default; }
.fp-toolbar { display: flex; gap: 8px; padding: 12px 20px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex: none; flex-wrap: wrap; align-items: center; }
.fp-toolbar.plain { border-bottom: none; padding: 8px 20px 0; }
.fp-input { flex: 1 1 240px; min-width: 180px; height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 14.5px; }
.fp-input::placeholder { color: var(--dsw-alias-label-secondary); }
.fp-select { height: 36px; max-width: 300px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 14.5px; }
.fp-hint { font-size: 13px; color: var(--dsw-alias-label-secondary); }
.fp-scroll { flex: 1; min-height: 0; overflow: auto; padding: 8px 14px 28px; }
.fp-group-title { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 10px 6px 6px; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); }
.fp-group-title button { border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; cursor: pointer; padding: 0; text-transform: none; letter-spacing: 0; }
.fp-group-title button:hover { text-decoration: underline; }
.fp-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 8px; border: 1px solid transparent; }
.fp-row:hover { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l1); }
.fp-row-head { display: flex; align-items: center; gap: 12px; min-width: 0; width: 100%; }
.fp-head-btn { flex: 1 1 40%; min-width: 0; display: block; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.fp-head-btn.static { cursor: default; }
.fp-file-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.fp-name-line { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.fp-name { font-weight: 600; font-size: 15.5px; white-space: nowrap; max-width: 60%; overflow: hidden; text-overflow: ellipsis; }
.fp-name mark { background: transparent; color: var(--dsw-alias-brand-primary); font-weight: 700; }
.fp-path { color: var(--dsw-alias-label-secondary); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; max-width: 100%; }
.fp-badges { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
.fp-note-cell { flex: 1 1 34%; min-width: 0; font-size: 13.5px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fp-note-cell.empty { color: var(--dsw-alias-label-secondary); }
.fp-row-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.fp-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.fp-icon-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.fp-icon-btn.active { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-border-l1); }
.fp-badge { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px; font-size: 12px; line-height: 1; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.fp-badge.write { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.fp-badge.edit { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
.fp-badge.present { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.fp-badge.unmatched { color: var(--dsw-alias-state-idle-primary); }
.fp-badge.sub { color: var(--dsw-alias-state-idle-primary); }
.fp-entries { display: flex; flex-direction: column; gap: 6px; padding: 4px 0 2px 12px; border-left: 2px solid var(--dsw-alias-border-l1); margin-left: 4px; }
.fp-entry { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: baseline; }
.fp-session { border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 13.5px; cursor: pointer; padding: 0; text-align: left; }
.fp-session:hover { text-decoration: underline; }
.fp-purpose { width: 100%; font-size: 13px; color: var(--dsw-alias-label-secondary); line-height: 1.55; word-break: break-word; }
.fp-purpose b { color: var(--dsw-alias-label-primary); font-weight: 600; }
.fp-note-edit { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 1 1 34%; min-width: 0; }
.fp-note-input { flex: 1 1 200px; min-width: 140px; height: 34px; }
.fp-note-actions { display: flex; gap: 6px; }
.fp-note-error { width: 100%; font-size: 12.5px; color: var(--dsw-alias-state-error-primary); }
@media (max-width: 760px) { .fp-row-head { flex-wrap: wrap; } .fp-note-cell, .fp-note-edit { flex-basis: 100%; } }
.fp-time { font-size: 12.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.fp-empty { padding: 44px 18px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 1.8; }
.fp-error { margin: 10px 20px; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); font-size: 13.5px; line-height: 1.5; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.fp-progress { padding: 6px 20px; font-size: 12.5px; color: var(--dsw-alias-label-secondary); border-bottom: 1px solid var(--dsw-alias-border-l1); display: flex; align-items: center; gap: 8px; }
.fp-bar { flex: 1; height: 3px; border-radius: 2px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.fp-bar i { display: block; height: 100%; background: var(--dsw-alias-brand-primary); }
.fp-foot { display: flex; justify-content: center; align-items: center; gap: 8px; padding: 14px 10px; }
`

    /**
     * Active locale id. The snapshot carries `active`; an unknown or missing
     * value falls back to Chinese, the language this operator reads. The
     * English dictionary stays registered for anyone else.
     * @param {object} ctx - client context.
     * @returns {string}
     */
    function localeId(ctx) {
      try {
        const snapshot = ctx.locale?.getLocale?.() ?? ctx.locale?.getSnapshot?.()
        const raw = typeof snapshot === 'string'
          ? snapshot
          : (snapshot?.active ?? snapshot?.current ?? snapshot?.id ?? snapshot?.locale ?? snapshot?.code ?? '')
        const tag = String(raw).toLowerCase()
        if (tag.startsWith('en')) return 'en'
        return 'zh'
      } catch {
        return 'zh'
      }
    }

    /**
     * Build a translate function over the plugin's own dictionaries.
     * @param {object} ctx - client context.
     * @returns {(key: string, params?: object) => string}
     */
    function localize(ctx) {
      return (key, params) => {
        const id = localeId(ctx)
        const text = DICT[id]?.[key] ?? DICT.en[key] ?? key
        if (params === undefined) return text
        return text.replace(/\{(\w+)\}/g, (match, name) => (params[name] === undefined ? match : String(params[name])))
      }
    }

    /**
     * Split a path into its final segment and the rest.
     * @param {string} path - file path.
     * @returns {{name: string, dir: string}}
     */
    function splitPath(path) {
      const text = String(path ?? '')
      const index = Math.max(text.lastIndexOf('\\'), text.lastIndexOf('/'))
      if (index < 0) return { name: text, dir: '' }
      return { name: text.slice(index + 1), dir: text.slice(0, index) }
    }

    /**
     * Compact absolute timestamp.
     * @param {number} value - epoch milliseconds.
     * @returns {string}
     */
    function formatTime(value) {
      if (typeof value !== 'number' || value <= 0) return ''
      const date = new Date(value)
      const now = new Date()
      const pad = (n) => String(n).padStart(2, '0')
      const sameDay = date.getFullYear() === now.getFullYear()
        && date.getMonth() === now.getMonth()
        && date.getDate() === now.getDate()
      const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
      if (sameDay) return clock
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`
    }

    /**
     * Byte size in a compact unit.
     * @param {number|null} value - bytes.
     * @returns {string}
     */
    function formatSize(value) {
      if (typeof value !== 'number' || value < 0) return ''
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      return `${(value / (1024 * 1024)).toFixed(1)} MB`
    }

    /**
     * Human message of a thrown value.
     * @param {unknown} error - thrown value.
     * @returns {string}
     */
    function messageOf(error) {
      return error instanceof Error ? error.message : String(error)
    }

    /**
     * Fetch one plugin JSON route, trying the document-relative path first.
     * @param {string} path - path below the API base.
     * @param {object} [options] - fetch options.
     * @returns {Promise<object>}
     */
    async function getJson(path, options = {}) {
      const candidates = []
      try {
        candidates.push(new URL(path, document.baseURI).toString())
      } catch {
        // A page without a usable base URI falls back to the root-absolute path.
      }
      candidates.push(`/${path}`)
      let lastError
      for (const url of candidates) {
        try {
          const response = await fetch(url, {
            method: options.method ?? 'GET',
            credentials: 'same-origin',
            headers: Object.assign({ accept: 'application/json' }, options.headers ?? {}),
            body: options.body,
            signal: options.signal,
          })
          if (!response.ok) {
            lastError = new Error(`HTTP ${response.status}`)
            continue
          }
          return await response.json()
        } catch (error) {
          lastError = error
        }
      }
      throw lastError ?? new Error('unreachable')
    }

    /**
     * The Session retained by the main conversation view — the shell's own
     * definition of "the Session the user is looking at".
     * @param {object} state - sessions store snapshot.
     * @returns {string|undefined}
     */
    function selectMainViewSession(state) {
      const rows = state?.byId
      if (rows === undefined || rows === null) return undefined
      for (const row of Object.values(rows)) {
        if (row === null || row === undefined) continue
        if ((row.retainedBy?.mainView ?? 0) > 0) return row.id
      }
      return undefined
    }

    /**
     * Read the remembered Session id.
     * @returns {string}
     */
    function readRemembered() {
      try {
        return window.localStorage.getItem(REMEMBER_KEY) ?? ''
      } catch {
        return ''
      }
    }

    /**
     * Remember the last viewed Session id.
     * @param {string} id - Session id.
     */
    function writeRemembered(id) {
      try {
        window.localStorage.setItem(REMEMBER_KEY, id)
      } catch {
        // Private mode simply loses the hint.
      }
    }

    /**
     * Subscribe a component to locale changes.
     * @param {object} ctx - client context.
     */
    function useLocaleTick(ctx) {
      const [, setTick] = React.useState(0)
      React.useEffect(() => {
        const service = ctx.locale
        if (service === undefined || typeof service.subscribe !== 'function') return undefined
        const off = service.subscribe(() => setTick((value) => value + 1))
        return typeof off === 'function' ? off : undefined
      }, [ctx])
    }

    /**
     * One action badge.
     * @param {object} props - `{ kind, text }`.
     * @returns {object}
     */
    function Badge(props) {
      return h('span', { className: `fp-badge ${props.kind ?? ''}` }, props.text)
    }

    /**
     * A file name with the search hit emphasized.
     * @param {object} props - `{ name, query }`.
     * @returns {object}
     */
    function NameText(props) {
      const { name, query } = props
      const index = query === '' ? -1 : name.toLowerCase().indexOf(query)
      if (index < 0) return h('span', { className: 'fp-name' }, name)
      return h('span', { className: 'fp-name' },
        name.slice(0, index),
        h('mark', null, name.slice(index, index + query.length)),
        name.slice(index + query.length),
      )
    }

    /**
     * One attribution entry inside an expanded file row.
     * @param {object} props - `{ entry, t, openSession }`.
     * @returns {object}
     */
    function SessionEntry(props) {
      const { entry, t, openSession } = props
      const label = entry.title !== '' && entry.title !== undefined ? entry.title : t('session.unknown')
      const purposeText = entry.purpose !== '' && entry.purpose !== undefined ? entry.purpose : ''
      return h('div', { className: 'fp-entry' },
        h(Badge, { kind: entry.action, text: t(`action.${entry.action}`) }),
        h('button', {
          type: 'button',
          className: 'fp-session',
          title: entry.id,
          onClick: () => openSession(entry.id),
        }, label),
        h('span', { className: 'fp-time' }, formatTime(entry.at)),
        purposeText === '' ? null : h('div', { className: 'fp-purpose' },
          h('b', null, `${t('purpose.request')}：`),
          purposeText,
        ),
      )
    }

    /**
     * Pencil glyph for the row's note action.
     * @param {object} props - `{ size }`.
     * @returns {object}
     */
    function PencilIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 17
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block' },
      },
        h('path', {
          d: 'M4 20h4.2L19.4 8.8a2.1 2.1 0 0 0 0-3l-1.2-1.2a2.1 2.1 0 0 0-3 0L4 15.8V20Z',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinejoin: 'round',
        }),
        h('path', { d: 'M13.6 6.2 17.8 10.4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
      )
    }

    /**
     * The note cell of one row: read mode shows the note text, edit mode shows
     * the inline editor. An empty save removes the note.
     * @param {object} props - `{ row, t, note }`.
     * @returns {object}
     */
    function NoteCell(props) {
      const { row, t, note } = props
      const has = typeof row.annotatedPurpose === 'string' && row.annotatedPurpose !== ''
      if (note === undefined || note.editing !== true) {
        return h('div', {
          className: `fp-note-cell${has ? '' : ' empty'}`,
          title: has ? row.annotatedPurpose : t('annotate.none'),
        }, has ? row.annotatedPurpose : t('annotate.none'))
      }
      return h(React.Fragment, null,
        h('div', { className: 'fp-note-edit' },
          h('input', {
            className: 'fp-input fp-note-input',
            type: 'text',
            value: note.draft,
            placeholder: t('annotate.placeholder'),
            maxLength: 200,
            autoFocus: true,
            onChange: (event) => note.change(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                note.save()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                note.cancel()
              }
            },
          }),
          h('div', { className: 'fp-note-actions' },
            h('button', {
              type: 'button',
              className: 'fp-btn',
              disabled: note.busy === true,
              onClick: note.save,
            }, t('annotate.save')),
            h('button', { type: 'button', className: 'fp-btn', onClick: note.cancel }, t('annotate.cancel')),
          ),
          h('span', { className: 'fp-hint' }, t('annotate.hint')),
          note.error !== '' && note.error !== undefined
            ? h('div', { className: 'fp-note-error' }, t('annotate.failed', { error: note.error }))
            : null,
        ),
      )
    }

    /**
     * One file row.
     * @param {object} props - row data plus handlers.
     * @returns {object}
     */
    function FileRow(props) {
      const { row, t, open, toggle, openSession, query, focusSession, note } = props
      const parts = splitPath(row.display)
      const badges = []
      let entries = []
      if (row.unmatched === true) {
        badges.push(h(Badge, { key: 'none', kind: 'unmatched', text: t('file.unmatched') }))
        const size = formatSize(row.size)
        if (size !== '') badges.push(h(Badge, { key: 'size', kind: 'sub', text: size }))
      } else {
        const focused = focusSession === undefined
          ? row.sessions
          : row.sessions.filter((entry) => entry.id === focusSession)
        entries = focused.length > 0 ? focused : row.sessions
        const actions = new Set(entries.map((entry) => entry.action))
        for (const action of ['write', 'edit', 'present', 'other']) {
          if (actions.has(action)) badges.push(h(Badge, { key: action, kind: action, text: t(`action.${action}`) }))
        }
        if (row.sessionCount > 1) badges.push(h(Badge, { key: 'multi', kind: 'sub', text: t('file.multiSession', { n: row.sessionCount }) }))
      }
      if (row.annotatedPurpose !== '' && row.annotatedPurpose !== undefined) {
        badges.push(h(Badge, { key: 'ann', kind: 'sub', text: t('file.annotated') }))
      }
      const hasNote = typeof row.annotatedPurpose === 'string' && row.annotatedPurpose !== ''
      const editing = note !== undefined && note.editing === true
      const expandable = entries.length > 0
      const summary = h('span', { className: 'fp-file-main' },
        h('span', { className: 'fp-name-line' },
          h(NameText, { name: parts.name, query }),
          badges.length > 0 ? h('span', { className: 'fp-badges' }, badges) : null,
        ),
        h('span', { className: 'fp-path', title: row.display }, parts.dir),
      )
      const head = h('div', { className: 'fp-row-head' },
        expandable
          ? h('button', {
            type: 'button',
            className: 'fp-head-btn',
            onClick: toggle,
            'aria-expanded': open ? 'true' : 'false',
          }, summary)
          : h('div', { className: 'fp-head-btn static' }, summary),
        h(NoteCell, { row, t, note }),
        note === undefined
          ? null
          : h('div', { className: 'fp-row-actions' },
            h('button', {
              type: 'button',
              className: `fp-icon-btn${editing ? ' active' : ''}`,
              title: hasNote ? t('annotate.edit') : t('annotate.add'),
              'aria-label': hasNote ? t('annotate.edit') : t('annotate.add'),
              onClick: (event) => {
                event.stopPropagation()
                if (editing) note.cancel()
                else note.start()
              },
            }, h(PencilIcon, null))),
      )
      return h('div', { className: 'fp-row' }, head,
        open && expandable
          ? h('div', { className: 'fp-entries' }, entries.map((entry) => h(SessionEntry, {
            key: `${entry.id}:${entry.at}:${entry.action}`,
            entry,
            t,
            openSession,
          })))
          : null,
      )
    }

    /**
     * The plugin's own page.
     * @param {object} props - slot props plus `{ ctx, t }`.
     * @returns {object}
     */
    function Panel(props) {
      const { ctx, t, useSessions } = props
      useLocaleTick(ctx)
      const currentSession = useSessions === undefined ? undefined : useSessions(selectMainViewSession)

      const [choice, setChoice] = React.useState('current')
      const [index, setIndex] = React.useState({ state: 'loading', payload: null, error: '' })
      const [unmatched, setUnmatched] = React.useState({ state: 'idle', payload: null, error: '' })
      const [query, setQuery] = React.useState('')
      const [filter, setFilter] = React.useState('all')
      const [groupBy, setGroupBy] = React.useState('file')
      const [expanded, setExpanded] = React.useState({})
      const [visible, setVisible] = React.useState(PAGE_SIZE)
      const [token, setToken] = React.useState(0)
      const [noteEdit, setNoteEdit] = React.useState({ path: '', draft: '', busy: false, error: '' })

      const remembered = React.useRef(readRemembered())
      React.useEffect(() => {
        if (typeof currentSession !== 'string' || currentSession === '') return
        remembered.current = currentSession
        writeRemembered(currentSession)
      }, [currentSession])

      const sessions = index.payload?.sessions ?? []
      const newestSession = sessions.length > 0 ? sessions[0].id : ''
      const autoSessionId = currentSession ?? remembered.current ?? newestSession
      const allScope = choice === 'all'
      const effectiveSessionId = allScope ? '' : (choice === 'current' ? autoSessionId : choice)
      const scopeKey = allScope ? 'all' : `s:${effectiveSessionId}`
      const scopeSummary = sessions.find((session) => session.id === effectiveSessionId) ?? null

      /**
       * Reload the file rows for the current scope.
       * @param {AbortSignal} [signal] - cancellation.
       */
      const load = React.useCallback(async (signal) => {
        setIndex((previous) => ({
          state: previous.payload === null ? 'loading' : 'refreshing',
          payload: previous.payload,
          error: '',
        }))
        try {
          const url = scopeKey === 'all'
            ? `${API}/index?limit=${ROW_LIMIT}`
            : `${API}/index?sessionId=${encodeURIComponent(effectiveSessionId)}&limit=${ROW_LIMIT}`
          const payload = await getJson(url, { signal })
          if (signal?.aborted === true) return
          setIndex({ state: 'ready', payload, error: '' })
        } catch (error) {
          if (signal?.aborted === true) return
          setIndex((previous) => ({ state: 'error', payload: previous.payload, error: messageOf(error) }))
        }
      }, [scopeKey, effectiveSessionId])

      React.useEffect(() => {
        if (!allScope && effectiveSessionId === '') {
          setIndex({ state: 'idle', payload: null, error: '' })
          return undefined
        }
        const controller = new AbortController()
        void load(controller.signal)
        const onFocus = () => {
          if (document.visibilityState === 'visible') void load()
        }
        window.addEventListener('focus', onFocus)
        return () => {
          controller.abort()
          window.removeEventListener('focus', onFocus)
        }
      }, [load, token, allScope, effectiveSessionId])

      const sweepRunning = index.payload?.sweep?.state === 'running'
      React.useEffect(() => {
        if (!sweepRunning) return undefined
        const timer = setInterval(() => { void load() }, 3000)
        return () => clearInterval(timer)
      }, [sweepRunning, load])

      /**
       * Ask the Host to rescan, then reload.
       * @param {'sweep'|'rebuild'} mode - scan kind.
       */
      const triggerRefresh = React.useCallback(async (mode) => {
        try {
          await getJson(`${API}/refresh`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ mode }),
          })
        } catch {
          // A failed trigger still reloads whatever the Host already has.
        }
        setToken((value) => value + 1)
      }, [])

      const sessionCwd = scopeSummary?.cwd ?? ''
      /**
       * Scan the workspace for files no Session record mentions.
       * @returns {Promise<void>}
       */
      const loadUnmatched = React.useCallback(async () => {
        setUnmatched({ state: 'loading', payload: null, error: '' })
        try {
          const suffix = sessionCwd === '' ? '' : `?root=${encodeURIComponent(sessionCwd)}`
          const payload = await getJson(`${API}/unmatched${suffix}`)
          setUnmatched({ state: 'ready', payload, error: '' })
        } catch (error) {
          setUnmatched({ state: 'error', payload: null, error: messageOf(error) })
        }
      }, [sessionCwd])

      React.useEffect(() => {
        if (filter === 'unmatched' && unmatched.state === 'idle') void loadUnmatched()
      }, [filter, unmatched.state, loadUnmatched])

      /**
       * Open one Session in the conversation column.
       * @param {string} sessionId - target Session.
       */
      const openSession = React.useCallback((sessionId) => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        try {
          ctx.get('uiWorkspace')?.openSession?.(sessionId)
        } catch {
          // Jumping is a convenience; the list stays usable without it.
        }
        try {
          ctx.get('layout')?.selectPanel?.('conversation')
        } catch {
          // Same.
        }
      }, [ctx])

      const toggleRow = React.useCallback((key) => {
        setExpanded((previous) => ({ ...previous, [key]: previous[key] !== true }))
      }, [])

      /**
       * Open the note editor for one row, pre-filled with its current note.
       * @param {object} row - the row being annotated.
       */
      const startNote = React.useCallback((row) => {
        setNoteEdit({ path: row.display, draft: row.annotatedPurpose ?? '', busy: false, error: '' })
      }, [])

      /**
       * Reflect one keystroke of the note draft.
       * @param {string} value - current input value.
       */
      const changeNote = React.useCallback((value) => {
        setNoteEdit((previous) => ({ ...previous, draft: value, error: '' }))
      }, [])

      /** Close the note editor without saving. */
      const cancelNote = React.useCallback(() => {
        setNoteEdit({ path: '', draft: '', busy: false, error: '' })
      }, [])

      /** Persist the note; an empty draft removes it. */
      const saveNote = React.useCallback(async () => {
        const path = noteEdit.path
        if (path === '') return
        setNoteEdit((previous) => ({ ...previous, busy: true, error: '' }))
        try {
          await getJson(`${API}/annotate`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path, purpose: noteEdit.draft }),
          })
          setNoteEdit({ path: '', draft: '', busy: false, error: '' })
          setToken((value) => value + 1)
          if (unmatched.state === 'ready') void loadUnmatched()
        } catch (error) {
          setNoteEdit((previous) => ({ ...previous, busy: false, error: messageOf(error) }))
        }
      }, [noteEdit.path, noteEdit.draft, unmatched.state, loadUnmatched])

      /**
       * The note editor face for one row.
       * @param {object} row - target row.
       * @returns {object}
       */
      const noteOf = (row) => ({
        editing: noteEdit.path === row.display,
        draft: noteEdit.draft,
        busy: noteEdit.busy,
        error: noteEdit.path === row.display ? noteEdit.error : '',
        start: () => startNote(row),
        change: changeNote,
        save: saveNote,
        cancel: cancelNote,
      })

      const queryLower = query.trim().toLowerCase()
      const rows = index.payload?.files ?? []
      const unmatchedRows = unmatched.payload?.files ?? []

      /**
       * Whether one row matches the search box. File-name hits are the primary
       * intent; full paths, purposes and Session titles also match.
       * @param {object} row - aggregated file row.
       * @returns {boolean}
       */
      const matches = (row) => {
        if (queryLower === '') return true
        const name = splitPath(row.display).name.toLowerCase()
        if (name.includes(queryLower)) return true
        if (String(row.display ?? '').toLowerCase().includes(queryLower)) return true
        if (String(row.annotatedPurpose ?? '').toLowerCase().includes(queryLower)) return true
        return row.sessions.some((entry) => String(entry.purpose ?? '').toLowerCase().includes(queryLower)
          || String(entry.title ?? '').toLowerCase().includes(queryLower))
      }

      const matched = filter === 'unmatched'
        ? []
        : rows.filter((row) => (filter === 'inside' && row.insideCwd === false ? false : matches(row)))
      const matchedUnmatched = unmatchedRows
        .filter((row) => queryLower === '' || splitPath(row.path).name.toLowerCase().includes(queryLower)
          || String(row.path).toLowerCase().includes(queryLower))
        .map((row) => ({
          path: row.path,
          display: row.path,
          size: row.size,
          insideCwd: true,
          annotatedPurpose: row.annotatedPurpose ?? '',
          sessionCount: 0,
          sessions: [],
          unmatched: true,
        }))

      const shown = matched.slice(0, visible)
      const shownUnmatched = matchedUnmatched.slice(0, visible)
      const foundCount = queryLower === '' ? (index.payload?.total ?? matched.length) : matched.length

      const groups = []
      if (groupBy === 'session' && filter !== 'unmatched') {
        const map = new Map()
        for (const row of matched) {
          for (const entry of row.sessions) {
            let group = map.get(entry.id)
            if (group === undefined) {
              group = { id: entry.id, title: entry.title, rows: [], lastAt: 0 }
              map.set(entry.id, group)
            }
            group.rows.push(row)
            if ((entry.at ?? 0) > group.lastAt) group.lastAt = entry.at ?? 0
          }
        }
        for (const group of map.values()) groups.push(group)
        groups.sort((left, right) => right.lastAt - left.lastAt)
      }

      const sweep = index.payload?.sweep ?? { state: 'idle', done: 0, total: 0, error: '' }

      const scopeOptions = [
        h('option', { key: 'current', value: 'current' },
          `${t('scope.current')}${scopeSummary === null ? '' : ` · ${scopeSummary.title !== '' ? scopeSummary.title : t('session.unknown')}`}`),
        h('option', { key: 'all', value: 'all' }, `${t('scope.all')} · ${t('count.sessions', { n: sessions.length })}`),
      ]
      for (const session of sessions) {
        scopeOptions.push(h('option', { key: session.id, value: session.id },
          `${session.title !== '' ? session.title : t('session.unknown')} · ${t('sessionCount', { n: session.fileCount })}`))
      }

      const header = h('header', { className: 'fp-head' },
        h('div', { className: 'fp-head-title' },
          h('strong', null, t('panel.title')),
          h('span', null, t('panel.subtitle')),
        ),
        h('div', { className: 'fp-stats' },
          h('span', null, t('count.files', { n: index.payload?.total ?? 0 })),
          h('span', null, t('count.sessions', { n: sessions.length })),
        ),
        h('button', { type: 'button', className: 'fp-btn', onClick: () => { void triggerRefresh('sweep') } }, t('refresh')),
        h('button', { type: 'button', className: 'fp-btn', title: t('rebuild'), onClick: () => { void triggerRefresh('rebuild') } }, t('rebuild')),
      )

      const progress = sweep.state === 'running'
        ? h('div', { className: 'fp-progress' },
          h('span', null, t('sweep.running', { done: sweep.done, total: sweep.total })),
          h('span', { className: 'fp-bar' }, h('i', { style: { width: `${sweep.total > 0 ? Math.round((sweep.done / sweep.total) * 100) : 0}%` } })),
        )
        : (sweep.state === 'error' && sweep.error !== ''
          ? h('div', { className: 'fp-error' }, t('sweep.error', { error: sweep.error }))
          : null)

      const errorBanner = index.state === 'error'
        ? h('div', { className: 'fp-error' },
          h('span', null, `${t('error.title')}：${index.error === '' ? t('error.route') : index.error}`),
          h('button', { type: 'button', className: 'fp-btn', onClick: () => { void triggerRefresh('sweep') } }, t('error.retry')),
        )
        : null

      const toolbar = h('div', { className: 'fp-toolbar' },
        h('input', {
          className: 'fp-input',
          type: 'search',
          value: query,
          placeholder: t('search.placeholder'),
          onChange: (event) => { setQuery(event.target.value); setVisible(PAGE_SIZE) },
        }),
        h('select', {
          className: 'fp-select',
          value: choice,
          title: t('scope.label'),
          onChange: (event) => {
            setChoice(event.target.value)
            setExpanded({})
            setVisible(PAGE_SIZE)
          },
        }, scopeOptions),
        h('select', {
          className: 'fp-select',
          value: filter,
          onChange: (event) => { setFilter(event.target.value); setVisible(PAGE_SIZE) },
        },
        h('option', { value: 'all' }, t('filter.all')),
        h('option', { value: 'inside' }, t('filter.inside')),
        h('option', { value: 'unmatched' }, t('filter.unmatched')),
        ),
        h('select', {
          className: 'fp-select',
          value: groupBy,
          disabled: filter === 'unmatched',
          onChange: (event) => setGroupBy(event.target.value),
        },
        h('option', { value: 'file' }, t('group.file')),
        h('option', { value: 'session' }, t('group.session')),
        ),
        h('button', {
          type: 'button',
          className: 'fp-btn',
          disabled: allScope || effectiveSessionId === '',
          onClick: () => openSession(effectiveSessionId),
        }, t('openSession')),
        filter === 'unmatched'
          ? h('button', { type: 'button', className: 'fp-btn', onClick: () => { void loadUnmatched() } },
            unmatched.state === 'loading' ? t('scanning') : t('scan.unmatched'))
          : null,
      )

      const scopeLine = h('div', { className: 'fp-toolbar plain' },
        h('span', { className: 'fp-hint' },
          allScope
            ? t('scope.allHint')
            : `${t('scope.currentHint')}${scopeSummary === null ? '' : ` · ${scopeSummary.title !== '' ? scopeSummary.title : scopeSummary.id}`}`),
        h('span', { className: 'fp-hint', style: { marginLeft: 'auto' } },
          filter === 'unmatched'
            ? (unmatched.payload !== null ? t('note.scanRoot', { root: unmatched.payload.root }) : '')
            : (queryLower === '' ? '' : t('count.found', { n: foundCount }))),
      )

      let body
      if (filter === 'unmatched') {
        if (unmatched.state === 'loading') body = h('div', { className: 'fp-empty' }, t('scanning'))
        else if (unmatched.state === 'error') body = h('div', { className: 'fp-empty' }, `${t('error.title')}：${unmatched.error}`)
        else if (shownUnmatched.length === 0) body = h('div', { className: 'fp-empty' }, t('empty.unmatched'))
        else {
          body = h('div', null,
            shownUnmatched.map((row) => h(FileRow, {
              key: `u:${row.path}`,
              row,
              t,
              open: expanded[`u:${row.path}`] === true,
              toggle: () => toggleRow(`u:${row.path}`),
              openSession,
              query: queryLower,
              note: noteOf(row),
            })),
            matchedUnmatched.length > shownUnmatched.length
              ? h('div', { className: 'fp-foot' }, h('button', {
                type: 'button',
                className: 'fp-btn',
                onClick: () => setVisible((value) => value + PAGE_SIZE),
              }, t('more')))
              : null,
          )
        }
      } else if (index.state === 'loading' && index.payload === null) {
        body = h('div', { className: 'fp-empty' }, t('loading'))
      } else if (groupBy === 'session') {
        body = groups.length === 0
          ? h('div', { className: 'fp-empty' }, queryLower === '' ? t('empty.all') : t('empty.filtered'))
          : h('div', null, groups.map((group) => h('div', { key: group.id },
            h('div', { className: 'fp-group-title' },
              h('span', null, `${group.title !== '' ? group.title : t('session.unknown')} · ${t('sessionCount', { n: group.rows.length })}`),
              h('button', { type: 'button', onClick: () => openSession(group.id) }, t('openSession')),
            ),
            group.rows.map((row) => h(FileRow, {
              key: `${group.id}:${row.display}`,
              row,
              t,
              open: expanded[`g:${group.id}:${row.display}`] === true,
              toggle: () => toggleRow(`g:${group.id}:${row.display}`),
              openSession,
              query: queryLower,
              focusSession: group.id,
              note: noteOf(row),
            })),
          )))
      } else {
        body = matched.length === 0
          ? h('div', { className: 'fp-empty' },
            queryLower !== ''
              ? t('empty.filtered')
              : (allScope
                ? h('div', null, h('div', null, t('empty.all')), h('div', null, t('empty.allHint')))
                : h('div', null, h('div', null, t('empty.current')), h('div', null, t('empty.currentHint')))))
          : h('div', null,
            shown.map((row) => h(FileRow, {
              key: `r:${row.display}`,
              row,
              t,
              open: expanded[`r:${row.display}`] === true,
              toggle: () => toggleRow(`r:${row.display}`),
              openSession,
              query: queryLower,
              note: noteOf(row),
            })),
            matched.length > shown.length
              ? h('div', { className: 'fp-foot' },
                h('button', { type: 'button', className: 'fp-btn', onClick: () => setVisible((value) => value + PAGE_SIZE) }, t('more')),
                h('span', { className: 'fp-hint' }, t('truncated', { n: shown.length })),
              )
              : null,
          )
      }

      return h('div', { className: 'fp-root' },
        h('style', null, CSS),
        header,
        progress,
        errorBanner,
        toolbar,
        scopeLine,
        h('div', { className: 'fp-scroll' }, body),
      )
    }

    /**
     * Sidebar entry icon.
     * @param {object} props - `{ size, active }`.
     * @returns {object}
     */
    function PanelIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 18
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block', color: props?.active === true ? 'var(--dsw-alias-brand-primary)' : 'currentColor' },
      },
        h('path', {
          d: 'M7.5 3.5h6.2L18 7.8V15c0 1.2-1 2.2-2.2 2.2H7.5c-1.2 0-2.2-1-2.2-2.2V5.7c0-1.2 1-2.2 2.2-2.2Z',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinejoin: 'round',
        }),
        h('path', { d: 'M13.4 3.6v4.4h4.4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round' }),
        h('circle', { cx: 8.4, cy: 19.4, r: 1.7, fill: 'currentColor' }),
        h('circle', { cx: 15.9, cy: 19.4, r: 1.7, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', { d: 'M10.1 19.4h4.1', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = localize(ctx)
        try {
          ctx.effect(() => ctx.locale.register(NS, 'zh', DICT.zh), 'file-provenance: locale zh')
          ctx.effect(() => ctx.locale.register(NS, 'en', DICT.en), 'file-provenance: locale en')
        } catch (error) {
          console.error('[file-provenance] locale registration failed', error)
        }

        const register = (slot, options, component, label) => {
          const install = () => ctx.slots.inject(slot, () => ctx.slots.register(Object.assign({ name: slot }, options), component))
          try {
            if (typeof ctx.effect === 'function') ctx.effect(install, `file-provenance: ${label}`)
            else install()
          } catch (error) {
            console.error(`[file-provenance] ${label} registration failed`, error)
          }
        }

        register('main', { key: 'file-provenance' }, (slotProps) => h(Panel, Object.assign({}, slotProps, { ctx, t })), 'panel')
        register('sidebar.panellist', {
          id: 'file-provenance',
          order: 30,
          label: () => t('panel.title'),
        }, PanelIcon, 'sidebar entry')
      },
    }
  },
})
