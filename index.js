/**
 * dsh-bili-account-bridge 0.2.0 —— host 半端
 * 分选、共用状态、对齐各自只有一个入口：selection.mjs / shared-state.mjs / reconciler.mjs。
 */
import { resolvePaths } from './lib/paths.mjs'
import { createReconciler } from './lib/reconciler.mjs'
import { loadConfig, saveConfig, patchConfig } from './lib/config.mjs'
import { readLexicon, saveLexicon, scoreText, LEXICON_VERSION } from './lib/lexicon-store.mjs'
import { decide, normalizeLexicon } from './lib/selection.mjs'
import { detectHosts, readGuards, describeGuards } from './lib/hosts.mjs'
import { cacheDirOf, appendDecision, usage as cacheUsage, sweep as cacheSweep, readSweepState, readDecisions } from './lib/cache.mjs'
import { claim as claimSlot, listClaims, releaseClaim } from './lib/claims.mjs'
import { createSharedState } from './lib/shared-state.mjs'
import fs from 'node:fs'
import path from 'node:path'

const VERSION = (() => {
  try { return String(JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version || '') } catch { return '' }
})()

function bootMark(msg) {
  try {
    const p = resolvePaths()
    fs.mkdirSync(p.dir, { recursive: true })
    fs.appendFileSync(path.join(p.dir, 'boot.log'), new Date().toISOString() + ' ' + msg + '\n')
  } catch {}
}

// DSH 0.4 的兼容守卫：Context 的 getter / 服务形状变化时只降级对应接口，不拖垮整个 profile。
function hostService(ctx, name) {
  try { return ctx && typeof ctx.get === 'function' ? ctx.get(name) : undefined } catch { return undefined }
}
function effectRunner(ctx) {
  return typeof ctx.effect === 'function' ? ctx.effect.bind(ctx) : (fn) => {
    const dispose = fn()
    return typeof dispose === 'function' ? dispose : () => {}
  }
}

export { hostService, effectRunner }

const textOutput = {
  schema: { type: 'object', properties: {}, additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
}
const schema = (properties = {}, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false })
const safe = (v) => {
  if (v === undefined || v === null) return v
  try { return JSON.parse(JSON.stringify(v)) } catch { return String(v) }
}
const json = (res, code, obj) => {
  try { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }) } catch {}
  try { res.end(JSON.stringify(obj)) } catch {}
}
const readBody = (req, limit = 64 * 1024) => new Promise((resolve, reject) => {
  let size = 0
  const chunks = []
  req.on('data', (c) => {
    size += c.length
    if (size > limit) { reject(new Error('body too large')); req.destroy(); return }
    chunks.push(c)
  })
  req.on('end', () => {
    try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') : {}) }
    catch { reject(new Error('请求体不是有效 JSON')) }
  })
  req.on('error', reject)
})

export default {
  name: 'dsh-bili-account-bridge',
  inject: ['webServer', 'tools'],
  apply(ctx) {
    try {
      bootMark('apply:enter v' + VERSION)
      const paths = resolvePaths()
      const log = (...a) => { try { console.log('[bili-bridge]', ...a) } catch {} }
      const web = (() => { try { return ctx.webServer || hostService(ctx, 'webServer') } catch { return hostService(ctx, 'webServer') } })()
      const toolsService = (() => { try { return ctx.tools || hostService(ctx, 'tools') } catch { return hostService(ctx, 'tools') } })()
      const runEffect = effectRunner(ctx)
      const webReady = !!(web && typeof web.register === 'function')
      const toolsReady = !!(toolsService && typeof toolsService.register === 'function')
      if (!webReady) {
        log('webServer.register unavailable (DSH API drift); routes disabled')
        bootMark('apply:routes-disabled')
      }
      if (!toolsReady) {
        log('tools.register unavailable (DSH API drift); tools disabled')
        bootMark('apply:tools-disabled')
      }
      bootMark('apply:compat dsh0.4 web=' + webReady + ' tools=' + toolsReady)
      const rec = createReconciler({ paths, log, onTick: (snap, trigger) => recordTick(snap, trigger) })
      const shared = rec.shared
      const loaded = loadConfig(paths.config)
      let cfg = loaded.config
      if (loaded.error) bootMark('config:fallback ' + loaded.error)
      if (loaded.migrated) {
        try { cfg = saveConfig(paths.config, cfg); bootMark('config:rewritten-v3') } catch (e) { bootMark('config:migrate-save-fail ' + (e?.message || e)) }
      }
      const storedLexicon = readLexicon()
      if (storedLexicon.error) bootMark('lexicon:read-fail ' + storedLexicon.error)
      else if (storedLexicon.migrated) {
        try { saveLexicon(storedLexicon.lexicon, storedLexicon.file); bootMark('lexicon:rewritten-v' + LEXICON_VERSION) } catch (e) { bootMark('lexicon:migrate-save-fail ' + ((e && e.message) || e)) }
      }
      bootMark('apply:ready')

      const storageOf = () => ({ dir: cacheDirOf(paths, cfg), retentionDays: cfg.storage.retentionDays })
      let lastSweep = null
      function runSweep(reason) {
        const s = storageOf()
        try {
          lastSweep = cacheSweep(s.dir, { retentionDays: s.retentionDays, reason })
          bootMark('storage:sweep ' + reason + ' removed=' + lastSweep.removedCount)
        } catch (e) { bootMark('storage:sweep-fail ' + reason + ' :: ' + ((e && e.message) || e)) }
        return lastSweep
      }
      function storageStatus() {
        const s = storageOf()
        const all = readDecisions(s.dir, 400)
        const isDecision = (x) => x && (x.kind === 'route' || x.kind === 'tool-route' || x.kind === 'lexicon-test')
        return {
          dir: s.dir, retentionDays: s.retentionDays, usage: cacheUsage(s.dir), lastSweep: lastSweep || readSweepState(s.dir),
          recent: all.filter(isDecision).slice(0, 8),
          recentProcess: all.slice(0, 24),
        }
      }
      function appendAudit(entry) {
        try { return appendDecision(storageOf().dir, entry) } catch { return false }
      }
      function recordTick(snap, trigger) {
        const s = snap || {}
        const sides = {}
        for (const side of ['whale', 'dafeiyu']) {
          const x = s.sides && s.sides[side]
          if (!x) continue
          sides[side] = {
            exists: x.exists === true, verified: x.verified === true, uid: x.uid || '', uname: x.uname || '',
            fingerprint: x.fingerprint || '', verifyError: x.verifyError || '', error: x.error || '',
          }
        }
        const blockers = (s.guards && Array.isArray(s.guards.blockers)) ? s.guards.blockers.map((b) => ({ side: b.side, kind: b.kind, message: b.message })) : []
        const notes = (s.guards && Array.isArray(s.guards.notes)) ? s.guards.notes.map((n) => ({ side: n.side, kind: n.kind, message: n.message })) : []
        appendAudit({
          kind: 'sync', trigger: String(trigger || 'auto'),
          text: String(s.message || s.status || '').slice(0, 200),
          content: {
            status: s.status || '', message: s.message || '', paused: s.paused === true, boundUid: s.boundUid || '',
            sides,
            conflict: s.conflict ? { kind: s.conflict.kind || '', message: s.conflict.message || '', accounts: s.conflict.accounts || [] } : null,
            blockers, notes,
          },
        })
      }
      function recordSelection(kind, text, out) {
        const raw = String(text == null ? '' : text)
        const w = out?.scores?.whale || {}
        const d = out?.scores?.dafeiyu || {}
        appendAudit({
          kind, text: raw.slice(0, 200), content: raw.slice(0, 8000),
          channel: out?.input?.channel || '', sender: out?.input?.sender || '',
          decision: out?.decision || '', selected: out?.selected || '', target: out?.target || '',
          reason: out?.reason?.code || '', reasonMessage: out?.reason?.message || '',
          ruleId: out?.rule?.id || '', score: Math.max(w.score || 0, d.score || 0),
          scores: { whale: w.score || 0, dafeiyu: d.score || 0 },
          hits: {
            whale: (out?.hits?.whale || []).slice(0, 40).map((x) => x.word),
            dafeiyu: (out?.hits?.dafeiyu || []).slice(0, 40).map((x) => x.word),
          },
        })
        try { shared.saveSelection(out) } catch (e) { log('保存最近分选失败：' + (e?.message || e)) }
      }
      async function adoptRecorded(args) {
        const out = await rec.adopt(args)
        if (out && out.adopted) {
          appendAudit({
            kind: 'adopt', text: String(out.message || '').slice(0, 200),
            content: {
              adopted: out.adopted, from: out.from || '', to: out.to || '', mirrored: out.mirrored === true,
              reason: out.reason || '', blocked: out.blocked || '', note: out.note || '',
              status: out.status || '', message: out.message || '',
            },
          })
        }
        return out
      }
      const currentLexicon = () => readLexicon().lexicon
      function select(text, options = {}) {
        const lex = options.lexicon ? normalizeLexicon(options.lexicon) : currentLexicon()
        return decide({ text, channel: options.channel, sender: options.sender }, cfg, { lexicon: lex, channel: options.channel, sender: options.sender })
      }
      runSweep('startup')

      /** 与养鱼同一套信任判定：回环直接信；否则问 connection；拿不到就拒。 */
      function trusted(req) {
        const host = String(req.headers?.host ?? '').toLowerCase()
        const h = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0]
        if (h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1') return true
        try {
          const conn = hostService(ctx, 'connection')
          if (conn && typeof conn.isTrusted === 'function') return conn.isTrusted(req) === true
        } catch {}
        return false
      }
      function fenced(req, res) {
        if (!trusted(req)) { json(res, 403, { ok: false, error: '不受信任的访问来源' }); return true }
        try {
          const conn = hostService(ctx, 'connection')
          if (conn && typeof conn.requestRejection === 'function') {
            const code = conn.requestRejection(req)
            if (code !== undefined && code !== null && code !== false) { res.statusCode = typeof code === 'number' ? code : 403; res.end(); return true }
          }
        } catch {}
        return false
      }

      const disposers = []
      function route(pathname, handler) {
        if (!webReady) return
        try {
          const off = web.register({
            kind: 'exact', path: pathname,
            handler: async (req, res) => {
              if (fenced(req, res)) return
              try { await handler(req, res) } catch (e) { json(res, 400, { ok: false, error: String(e?.message || e) }) }
            },
          })
          if (typeof off === 'function') disposers.push(off)
          else bootMark('route:no-disposer ' + pathname)
        } catch (e) {
          const error = String((e && e.stack) || e)
          log('route register failed: ' + pathname + ' :: ' + error)
          bootMark('route:throw ' + pathname + ' :: ' + error)
        }
      }

      const publicStatus = () => {
        const hosts = detectHosts(paths.dshHome)
        const guards = readGuards(paths)
        return {
          ok: true, version: VERSION, ...rec.status(), hosts, guards, guardsSummary: describeGuards(guards),
          storage: storageStatus(), lastSelection: shared.get().lastSelection, config: cfg,
          display: { settings: cfg.showInSettings !== false, sidebar: cfg.showInSidebar !== false, pluginsTab: cfg.showInPluginsTab === true },
        }
      }

      route('/dsh-bili-bridge/api/status', async (req, res) => {
        if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
        json(res, 200, publicStatus())
      })

      route('/dsh-bili-bridge/api/hosts', async (req, res) => {
        if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
        const hosts = detectHosts(paths.dshHome, { force: /[?&]force=1\b/.test(String(req.url || '')) })
        const guards = readGuards(paths)
        json(res, 200, { ok: true, version: VERSION, ...hosts, guards, summary: describeGuards(guards) })
      })

      route('/dsh-bili-bridge/api/config', async (req, res) => {
        if (req.method === 'GET') { json(res, 200, { ok: true, paused: rec.isPaused(), config: cfg, file: paths.config }); return }
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        try {
          if (body.patch !== undefined) cfg = saveConfig(paths.config, patchConfig(cfg, body.patch))
          json(res, 200, { ok: true, paused: rec.isPaused(), config: cfg })
        } catch (e) { json(res, 400, { ok: false, error: '配置没写进去：' + String(e?.message || e) }) }
      })

      // 同步开关属于共用运行时状态，不再混进 config.json。
      route('/dsh-bili-bridge/api/sync', async (req, res) => {
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        if (typeof body.paused !== 'boolean') { json(res, 400, { ok: false, error: 'paused 必须是布尔值' }); return }
        rec.setPaused(body.paused)
        json(res, 200, publicStatus())
      })

      route('/dsh-bili-bridge/api/heal', async (req, res) => {
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        json(res, 200, await rec.tick({ force: body.force !== false, reason: 'manual-heal' }))
      })

      route('/dsh-bili-bridge/api/adopt', async (req, res) => {
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        json(res, 200, await adoptRecorded({ uid: body.uid, confirm: body.confirm === true }))
      })

      route('/dsh-bili-bridge/api/route', async (req, res) => {
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        const out = select(body.text, body)
        recordSelection('route', body.text, out)
        json(res, 200, out)
      })

      route('/dsh-bili-bridge/api/lexicon', async (req, res) => {
        if (req.method === 'GET') {
          const r = readLexicon()
          json(res, 200, { ok: !r.error, file: r.file, lexicon: r.lexicon, error: r.error })
          return
        }
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        try {
          const r = saveLexicon(body.lexicon ?? body)
          json(res, 200, { ok: true, file: r.file, lexicon: r.lexicon })
        } catch (e) { json(res, 400, { ok: false, error: '词库没写进去：' + String(e?.message || e) }) }
      })

      route('/dsh-bili-bridge/api/lexicon/test', async (req, res) => {
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        const lexicon = body.lexicon ? normalizeLexicon(body.lexicon) : currentLexicon()
        const decision = select(body.text, { ...body, lexicon })
        recordSelection('lexicon-test', body.text, decision)
        json(res, 200, { ok: true, whale: scoreText(body.text, 'whale', lexicon), dafeiyu: scoreText(body.text, 'dafeiyu', lexicon), decision })
      })

      route('/dsh-bili-bridge/api/storage', async (req, res) => {
        if (req.method === 'GET') { json(res, 200, { ok: true, ...storageStatus() }); return }
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        const patch = {}
        if (body.dir !== undefined) patch.dir = String(body.dir).trim()
        if (body.retentionDays !== undefined) patch.retentionDays = Number(body.retentionDays)
        try {
          cfg = saveConfig(paths.config, patchConfig(cfg, { storage: patch }))
          json(res, 200, { ok: true, config: cfg, swept: runSweep('config'), ...storageStatus() })
        } catch (e) { json(res, 400, { ok: false, error: '配置没写进去：' + String(e?.message || e) }) }
      })

      route('/dsh-bili-bridge/api/storage/sweep', async (req, res) => {
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        json(res, 200, { ok: true, swept: runSweep('manual'), ...storageStatus() })
      })

      route('/dsh-bili-bridge/api/claims', async (req, res) => {
        if (req.method === 'GET') { const s = storageOf(); json(res, 200, { ok: true, file: s.dir, claims: listClaims(s.dir) }); return }
        if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
        const body = await readBody(req)
        const s = storageOf()
        if (body.release === true) { json(res, 200, { ok: true, ...releaseClaim(s.dir, { key: body.key, side: body.side }) }); return }
        json(res, 200, claimSlot(s.dir, { key: body.key, side: body.side, ttlMs: body.ttlMs }))
      })

      runEffect(() => {
        const off = rec.start({ intervalMs: 10000, watch: true })
        return () => { try { off() } catch {} }
      }, 'bili-bridge: watch both credential files')
      runEffect(() => () => { for (const d of disposers) { try { d?.() } catch {} } }, 'bili-bridge: routes')
      bootMark('apply:routes ' + disposers.length)

      // 当前 DSH 的 ctx.tools.register(tool: ToolDefinition) 直接接收 {name,description,parameters:<JSON Schema>,output,execute}。
      // 不再经过旧版的 defineTool 适配层（那会把作者 DSL 当成 JSON Schema，或把扁平参数直接交给当前注册表）。
      const tools = []
      const addTool = (def) => {
        if (!toolsReady) return
        try {
          const off = toolsService.register({ ...def, output: textOutput, execute: async (args) => safe(await def.execute(args && typeof args === 'object' ? args : {})) })
          tools.push(off)
          bootMark('tool:ok ' + def.name)
        } catch (e) { bootMark('tool:throw ' + def.name + ' :: ' + ((e && e.stack) || e)) }
      }

      addTool({
        name: 'bili_bridge_status',
        description: '看 B站桥状态：绑定的 uid、养鱼/大肥鱼两侧账号与能否写入、是否冲突、宿主版本与启用状态、共用状态 revision，以及最近的本地处理记录。只读。',
        parameters: schema(),
        async execute() { return publicStatus() },
      })

      addTool({
        name: 'bili_bridge_route',
        description: '只读分选：按优先级规则 → 双侧词命中数 → 默认目标，输出 route/silent/disabled/blocked、selected、原因与分数。只决定交给哪一侧，不改宿主的处理方式，也不代表宿主已接入或会自动执行。',
        parameters: schema({
          text: { type: 'string', description: '待判断原文' },
          channel: { type: 'string', enum: ['dm', 'comment', 'dynamic', 'live', 'other'], description: '渠道，默认 dm' },
          sender: { type: 'string', enum: ['owner', 'other', 'unknown'], description: '发送者身份，默认 unknown' },
        }, ['text']),
        async execute(args) {
          const out = select(args.text, args)
          recordSelection('tool-route', args.text, out)
          return out
        },
      })

      addTool({
        name: 'bili_bridge_config',
        description: '读 / 改 0.2.0 配置。patch 可含 selection{enabled,defaultTarget,caseInsensitive}、storage{dir,retentionDays}、uiStyle(native|classic) 和三个入口显示位。规则和词都在 gate-lexicon；处理方式选项已移除。',
        parameters: schema({
          patch: { type: 'object', additionalProperties: true, description: '部分更新；省略则只读' },
        }),
        async execute(args) {
          if (args.patch && typeof args.patch === 'object') {
            cfg = saveConfig(paths.config, patchConfig(cfg, args.patch))
            return { ok: true, changed: true, config: cfg, file: paths.config }
          }
          return { ok: true, config: cfg, file: paths.config }
        },
      })

      addTool({
        name: 'bili_bridge_heal',
        description: '按当前凭据与宿主安全闸对齐一次。不传 confirm:true 不执行、只返回当前状态和只读闸门；传 confirm:true 才尝试对齐。',
        parameters: schema({ confirm: { type: 'boolean', description: '确认允许写入时传 true' } }),
        async execute(args) {
          if (args.confirm !== true) {
            const guards = readGuards(paths)
            return { ...rec.status(), guards, guardsSummary: describeGuards(guards), dryRun: true }
          }
          return rec.tick({ force: true, reason: 'manual-heal' })
        },
      })

      addTool({
        name: 'bili_bridge_adopt',
        description: '冲突后由主人定夺账号 uid。必须 confirm:true；若目标侧受宿主保护，桥会拒绝写入。',
        parameters: schema({ uid: { type: 'string', description: 'B站 mid（数字）' }, confirm: { type: 'boolean', description: '明确确认换号才传 true' } }, ['uid']),
        async execute(args) { return adoptRecorded({ uid: args.uid, confirm: args.confirm === true }) },
      })

      addTool({
        name: 'bili_bridge_hosts',
        description: '探测养鱼/大肥鱼已装版本、当前 DSH profile 是否启用（bundles 与 cordis.patch）、是否认桥的契约字符串，以及它们自己的安全闸与暂停文件。只读。',
        parameters: schema(),
        async execute() {
          const guards = readGuards(paths)
          return { ok: true, version: VERSION, ...detectHosts(paths.dshHome, { force: true }), guards, summary: describeGuards(guards) }
        },
      })

      addTool({
        name: 'bili_gate_lexicon',
        description: '读写桥内统一的词库（只影响桥内分选/试句）。同一份 entries 里，普通词是 {id,kind:"word",word,side}，规则是 {id,kind:"rule",enabled,priority,when:{prefix,contains,excludes,channels,sender},target,note}。规则先按优先级匹配，未命中时比较两侧命中词数。给 text 只试判；给 lexicon 整份替换。宿主不读它。',
        parameters: schema({
          text: { type: 'string', description: '可选：只试判这段文本' },
          side: { type: 'string', enum: ['whale', 'dafeiyu'], description: '试判时只展示该侧分值' },
          lexicon: { type: 'object', additionalProperties: true, description: "可选：{entries:[...]}；普通词 {id,kind:'word',word,side:'whale'|'dafeiyu'}；规则 {id,kind:'rule',enabled,priority,when:{prefix,contains,excludes,channels,sender},target:'whale'|'dafeiyu'|'none',note}。规范版本 4。" },
        }),
        async execute(args) {
          if (typeof args.text === 'string') {
            const lex = args.lexicon ? normalizeLexicon(args.lexicon) : currentLexicon()
            return { ok: true, ...(args.side ? scoreText(args.text, args.side, lex) : { whale: scoreText(args.text, 'whale', lex), dafeiyu: scoreText(args.text, 'dafeiyu', lex) }), decision: select(args.text, { lexicon: lex }) }
          }
          if (args.lexicon && typeof args.lexicon === 'object') {
            const r = saveLexicon(args.lexicon)
            return { ok: true, changed: true, file: r.file, lexicon: r.lexicon }
          }
          const r = readLexicon()
          return { ok: !r.error, file: r.file, lexicon: r.lexicon, error: r.error }
        },
      })

      addTool({
        name: 'bili_bridge_storage',
        description: '查看/修改本地处理记录目录与保留天数，或立刻清理本插件日志（分选、同步处理与人工接管，含内容）。仅写本机文件。0 天 = 不按时长删。',
        parameters: schema({
          dir: { type: 'string', description: '可选：日志目录' },
          retentionDays: { type: 'number', description: '可选：0–3650 天' },
          sweep: { type: 'boolean', description: '可选：立刻清理' },
        }),
        async execute(args) {
          const patch = {}
          if (typeof args.dir === 'string') patch.dir = args.dir.trim()
          if (args.retentionDays !== undefined) patch.retentionDays = Number(args.retentionDays)
          if (Object.keys(patch).length) { cfg = saveConfig(paths.config, patchConfig(cfg, { storage: patch })); runSweep('config') }
          if (args.sweep === true) runSweep('manual')
          return { ok: true, config: cfg.storage, ...storageStatus() }
        },
      })

      addTool({
        name: 'bili_bridge_claim',
        description: '桥内协作占位：同一 key 只让一侧接手，默认 10 分钟过期。给 key 占位、release:true 释放、不给 key 列清单。只写桥本地缓存。',
        parameters: schema({
          key: { type: 'string', description: '可选：rpid / 私信 id / 原文等' },
          side: { type: 'string', enum: ['whale', 'dafeiyu'], description: '可选：占位一侧' },
          ttlMs: { type: 'number', description: '可选：毫秒' },
          release: { type: 'boolean', description: '可选：释放自己的占位' },
        }),
        async execute(args) {
          const s = storageOf()
          if (args.release === true) return { ok: true, ...releaseClaim(s.dir, { key: args.key, side: args.side }) }
          if (!args.key) return { ok: true, claims: listClaims(s.dir) }
          return claimSlot(s.dir, { key: args.key, side: args.side, ttlMs: args.ttlMs })
        },
      })

      runEffect(() => () => { for (const d of tools) { try { typeof d === 'function' && d() } catch {} } }, 'bili-bridge: tools')
      bootMark('apply:done tools=' + tools.length)
    } catch (e) {
      bootMark('apply:throw :: ' + ((e && e.stack) || e))
      throw e
    }
  },
}
