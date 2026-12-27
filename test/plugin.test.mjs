// 整插件集成：真实 apply() + 当前 DSH 形状的 ctx 假件 + 回环 HTTP 假请求。
// 全程使用临时家目录；不会碰真实账号，也不会对真实宿主开写。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { makeHome } from './helpers.mjs'

const home = makeHome()
const savedEnv = { ...process.env }
Object.assign(process.env, home.env)
const { default: plugin } = await import('../index.js')
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

const PREFIX = '/dsh-bili-bridge/api/'
const ROUTES = ['status', 'hosts', 'config', 'sync', 'heal', 'adopt', 'route', 'lexicon', 'lexicon/test', 'storage', 'storage/sweep', 'claims']
const TOOLS = ['bili_bridge_status', 'bili_bridge_route', 'bili_bridge_config', 'bili_bridge_heal', 'bili_bridge_adopt', 'bili_bridge_hosts', 'bili_gate_lexicon', 'bili_bridge_storage', 'bili_bridge_claim']

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('0.2.0 plugin registers current DSH routes/tools and works end to end in a temp home', async (t) => {
  const routes = new Map()
  const tools = new Map()
  const disposers = []
  const ctx = {
    webServer: {
      register(spec) {
        assert.equal(spec.kind, 'exact')
        assert.equal(typeof spec.handler, 'function')
        routes.set(spec.path, spec)
        return () => routes.delete(spec.path)
      },
    },
    tools: {
      register(def) {
        assert.equal(typeof def.name, 'string')
        tools.set(def.name, def)
        return () => tools.delete(def.name)
      },
    },
    effect(fn) {
      const off = fn()
      if (typeof off === 'function') disposers.push(off)
    },
    get() { return undefined },
  }

  t.after(async () => {
    await delay(30)
    for (const off of disposers.reverse()) { try { off() } catch {} }
    await delay(20)
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key]
    Object.assign(process.env, savedEnv)
    home.cleanup()
  })

  assert.deepEqual(plugin.inject, ['webServer', 'tools'])
  plugin.apply(ctx)

  assert.equal(routes.size, 12)
  assert.deepEqual([...routes.keys()].sort(), ROUTES.map((r) => PREFIX + r).sort())
  assert.equal(tools.size, 9)
  assert.deepEqual([...tools.keys()].sort(), [...TOOLS].sort())

  for (const def of tools.values()) {
    assert.equal(def.parameters.type, 'object')
    assert.equal(def.parameters.additionalProperties, false)
    assert.equal(typeof def.execute, 'function')
    assert.equal(def.output.schema.type, 'object')
    const rendered = def.output.render({}, { hello: 1 })
    assert.equal(rendered[0].type, 'text')
    assert.deepEqual(JSON.parse(rendered[0].text), { hello: 1 })
  }

  async function call(route, { method = 'GET', body } = {}) {
    const spec = routes.get(PREFIX + route)
    assert.ok(spec, 'route exists: ' + route)
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body))
    const req = Readable.from(payload ? [payload] : [])
    Object.assign(req, { method, headers: { host: '127.0.0.1:59016' }, url: PREFIX + route })
    let done
    const ended = new Promise((resolve) => { done = resolve })
    const res = {
      statusCode: 200,
      body: '',
      headers: {},
      writeHead(code, headers) { this.statusCode = code; Object.assign(this.headers, headers || {}) },
      end(chunk) { if (chunk !== undefined) this.body += String(chunk); done() },
    }
    await spec.handler(req, res)
    await ended
    assert.match(String(res.headers['Content-Type'] || res.headers['content-type'] || ''), /application\/json/)
    return { code: res.statusCode, body: JSON.parse(res.body) }
  }

  // 当前 DSH 的真实工具注册签名：register(toolDefinition) -> dispose。
  const statusTool = tools.get('bili_bridge_status')
  const toolStatus = await statusTool.execute({})
  assert.equal(toolStatus.ok, true)
  assert.equal(toolStatus.version, '0.2.0')
  assert.equal(toolStatus.version, pkg.version)

  const first = await call('status')
  assert.equal(first.code, 200)
  assert.equal(first.body.ok, true)
  assert.equal(first.body.version, '0.2.0')
  assert.ok('config' in first.body && 'guards' in first.body && 'storage' in first.body)
  assert.ok(!JSON.stringify(first.body).toLowerCase().includes('sessdata'))
  assert.equal(first.body.display.settings, true)
  assert.equal(first.body.display.sidebar, true)
  assert.equal(first.body.display.pluginsTab, false)

  const hosts = await call('hosts')
  assert.equal(hosts.code, 200)
  assert.equal(hosts.body.ok, true)
  assert.ok(hosts.body.guards && typeof hosts.body.summary === 'string')
  assert.equal(hosts.body.guards.dafeiyuPristine, true)
  assert.equal(hosts.body.hosts.whale.present, false)
  assert.equal(hosts.body.hosts.dafeiyu.present, false)
  assert.equal(hosts.body.hosts.whale.enabled, false)
  assert.equal(hosts.body.hosts.dafeiyu.enabled, false)
  assert.equal(hosts.body.hosts.whale.status, 'missing')
  assert.equal(hosts.body.hosts.dafeiyu.status, 'missing')

  // 暂停属于共用运行时状态，不落进 config.json。
  const paused = await call('sync', { method: 'POST', body: { paused: true } })
  assert.equal(paused.code, 200)
  assert.equal(paused.body.paused, true)
  const badPause = await call('sync', { method: 'POST', body: { paused: 'yes' } })
  assert.equal(badPause.code, 400)
  assert.equal(badPause.body.ok, false)

  const cfgGet = await call('config')
  assert.equal(cfgGet.code, 200)
  assert.ok(path.resolve(cfgGet.body.file).toLowerCase().startsWith(path.resolve(home.root).toLowerCase()))
  assert.equal(cfgGet.body.paused, true)
  const cfgPost = await call('config', { method: 'POST', body: { patch: {
    selection: {
      enabled: true, defaultTarget: 'dafeiyu', caseInsensitive: false,
    },
    uiStyle: 'classic', showInSettings: false, showInSidebar: true, showInPluginsTab: true,
  } } })
  assert.equal(cfgPost.code, 200)
  assert.equal(cfgPost.body.ok, true)
  assert.deepEqual(Object.keys(cfgPost.body.config.selection).sort(), ['caseInsensitive', 'defaultTarget', 'enabled'])
  assert.equal(cfgPost.body.config.selection.caseInsensitive, false)
  assert.equal(cfgPost.body.config.uiStyle, 'classic')
  assert.equal(cfgPost.body.config.showInSettings, false)
  assert.equal(cfgPost.body.config.showInPluginsTab, true)
  assert.equal(cfgPost.body.config.selection.enabled, true)
  assert.ok(!JSON.stringify(cfgPost.body.config).includes('routing'))
  // 规则已经并入统一词库：selection.rules 不再是写入入口。
  const oldRulesPatch = await call('config', { method: 'POST', body: { patch: { selection: { rules: [] } } } })
  assert.equal(oldRulesPatch.code, 400)
  assert.match(oldRulesPatch.body.error, /已移除/)
  const oldModePatch = await call('config', { method: 'POST', body: { patch: { selection: { defaultMode: 'reply' } } } })
  assert.equal(oldModePatch.code, 400)
  assert.match(oldModePatch.body.error, /已移除/)
  const rulePost = await call('lexicon', { method: 'POST', body: { lexicon: { entries: [
    { id: 'r1', kind: 'rule', enabled: true, priority: 5, when: { contains: ['养鱼'] }, target: 'whale', mode: 'both', note: '测试规则' },
  ] } } })
  assert.equal(rulePost.code, 200)
  assert.equal(rulePost.body.lexicon.entries.length, 1)
  assert.equal(rulePost.body.lexicon.entries[0].kind, 'rule')
  assert.equal(rulePost.body.lexicon.entries[0].id, 'r1')
  assert.equal('mode' in rulePost.body.lexicon.entries[0], false)
  const cfgEmptyPatch = await call('config', { method: 'POST', body: { patch: { showInSettings: false, showInSidebar: false, showInPluginsTab: false } } })
  assert.equal(cfgEmptyPatch.code, 400)
  assert.equal(cfgEmptyPatch.body.ok, false)
  await call('config', { method: 'POST', body: { patch: { showInSidebar: true } } })

  const routed = await call('route', { method: 'POST', body: { text: '这里有养鱼提示', channel: 'dm' } })
  assert.equal(routed.code, 200)
  assert.equal(routed.body.ok, true)
  assert.equal(routed.body.decision, 'route')
  assert.equal(routed.body.selected, 'whale')
  assert.equal(routed.body.target, 'whale')
  assert.equal('mode' in routed.body, false)
  assert.equal('mode' in routed.body.rule, false)
  assert.equal(routed.body.rule.id, 'r1')
  assert.equal(routed.body.reason.code, 'rule')
  const blocked = await call('route', { method: 'POST', body: { text: '   ' } })
  assert.equal(blocked.body.decision, 'blocked')
  assert.equal(blocked.body.selected, null)
  // 原文内容只保存在本地记录里：超过 UI 预览的 200 字也要完整留下。
  const longText = '养鱼'.repeat(250)
  const longRouted = await call('route', { method: 'POST', body: { text: longText } })
  assert.equal(longRouted.body.selected, 'whale')
  assert.equal(longRouted.body.rule.id, 'r1')

  const lexGet = await call('lexicon')
  assert.equal(lexGet.code, 200)
  assert.equal(lexGet.body.ok, true)
  assert.ok(Array.isArray(lexGet.body.lexicon.entries))
  const lexPost = await call('lexicon', { method: 'POST', body: { lexicon: { threshold: 0.6, entries: [
    { word: '跑一次', side: 'whale', weight: 0.1 },
    { word: '养一条鱼', side: 'dafeiyu', weight: 1 },
    { word: '安装', side: 'both', weight: 1 },
  ] } } })
  assert.equal(lexPost.code, 200)
  assert.equal(lexPost.body.ok, true)
  assert.equal(lexPost.body.lexicon.entries.length, 2)
  assert.equal('threshold' in lexPost.body.lexicon, false)
  assert.ok(lexPost.body.lexicon.entries.every((e) => !('weight' in e)))
  assert.ok(lexPost.body.lexicon.entries.every((e) => e.kind === 'word' && typeof e.id === 'string'))
  const lexTest = await call('lexicon/test', { method: 'POST', body: { text: '跑一次', lexicon: { threshold: 0.5, entries: [{ word: '跑一次', side: 'whale', weight: 1 }] } } })
  assert.equal(lexTest.code, 200)
  assert.equal(lexTest.body.ok, true)
  assert.equal(lexTest.body.whale.score, 1)
  assert.equal(lexTest.body.whale.count, 1)
  assert.equal(lexTest.body.decision.decision, 'route')
  assert.equal(lexTest.body.decision.selected, 'whale')
  // 保存后的词库：跑一次(养鱼) vs 养一条鱼(大肥鱼)。再追加一个养鱼词，用 2:1 验证命中词数规则。
  const lexMore = await call('lexicon', { method: 'POST', body: { lexicon: { entries: [
    { id: 'r1', kind: 'rule', enabled: true, priority: 5, when: { contains: ['养鱼'] }, target: 'whale', mode: 'both', note: '测试规则' },
    { word: '跑一次', side: 'whale' }, { word: '安装', side: 'whale' }, { word: '养一条鱼', side: 'dafeiyu' },
  ] } } })
  assert.equal(lexMore.code, 200)
  assert.equal('mode' in lexMore.body.lexicon.entries[0], false)
  const lexCount = await call('lexicon/test', { method: 'POST', body: { text: '跑一次 安装 养一条鱼', lexicon: lexMore.body.lexicon } })
  assert.equal(lexCount.code, 200)
  assert.equal(lexCount.body.whale.score, 2)
  assert.equal(lexCount.body.dafeiyu.score, 1)
  assert.equal(lexCount.body.decision.target, 'whale')
  assert.equal(lexCount.body.decision.reason.code, 'lexicon')

  const storage = await call('storage')
  assert.equal(storage.code, 200)
  assert.equal(storage.body.ok, true)
  assert.ok(path.resolve(storage.body.dir).toLowerCase().startsWith(path.resolve(home.root).toLowerCase()))
  const routeRecord = storage.body.recentProcess.find((x) => x.kind === 'route' && x.content === longText)
  assert.ok(routeRecord, '完整原文写入本地处理记录')
  assert.equal(routeRecord.text.length, 200)
  assert.equal(routeRecord.selected, 'whale')
  assert.equal(routeRecord.ruleId, 'r1')
  assert.equal(storage.body.recent.every((x) => ['route', 'tool-route', 'lexicon-test'].includes(x.kind)), true)
  assert.ok(fs.readdirSync(storage.body.dir).some((name) => name.startsWith('decisions-')))
  const swept = await call('storage/sweep', { method: 'POST' })
  assert.equal(swept.code, 200)
  assert.equal(swept.body.ok, true)
  const claims = await call('claims')
  assert.equal(claims.code, 200)
  assert.equal(claims.body.ok, true)
  const claimed = await call('claims', { method: 'POST', body: { key: 'm-integration', side: 'whale' } })
  assert.equal(claimed.body.ok, true)
  assert.equal(claimed.body.claimed, true)
  assert.equal(claimed.body.holder.side, 'whale')
  const released = await call('claims', { method: 'POST', body: { key: 'm-integration', side: 'whale', release: true } })
  assert.equal(released.body.ok, true)

  const healOff = await call('heal', { method: 'POST', body: { force: false } })
  assert.equal(healOff.code, 200)
  assert.ok(healOff.body.ok)
  const adoptNo = await call('adopt', { method: 'POST', body: { uid: '10001' } })
  assert.equal(adoptNo.body.ok, false)
  assert.equal(adoptNo.body.needConfirm, true)
  assert.equal(fs.existsSync(home.paths.whale), false)
  assert.equal(fs.existsSync(home.paths.dafeiyu), false)

  // 工具直接调用：确认参数、返回值可序列化，且只读工具不会真的写两侧账号。
  const routesBeforeTool = [...routes.keys()].sort()
  const toolRoute = await tools.get('bili_bridge_route').execute({ text: '再来一条养鱼' })
  assert.equal(toolRoute.selected, 'whale')
  assert.equal(toolRoute.decision, 'route')
  const toolCfg = await tools.get('bili_bridge_config').execute({ patch: { uiStyle: 'native', showInSettings: true, showInSidebar: false, showInPluginsTab: true } })
  assert.equal(toolCfg.ok, true)
  assert.equal(toolCfg.config.uiStyle, 'native')
  assert.equal(toolCfg.config.showInSidebar, false)
  const toolHeal = await tools.get('bili_bridge_heal').execute({})
  assert.equal(toolHeal.dryRun, true)
  assert.ok(toolHeal.guards)
  const toolAdopt = await tools.get('bili_bridge_adopt').execute({ uid: '10001' })
  assert.equal(toolAdopt.needConfirm, true)
  assert.equal((await tools.get('bili_bridge_hosts').execute({})).ok, true)
  const toolLex = await tools.get('bili_gate_lexicon').execute({ text: '跑一次' })
  assert.equal(toolLex.ok, true)
  assert.ok(toolLex.decision)
  const toolStorage = await tools.get('bili_bridge_storage').execute({ sweep: true })
  assert.equal(toolStorage.ok, true)
  const toolClaim = await tools.get('bili_bridge_claim').execute({})
  assert.equal(toolClaim.ok, true)
  assert.ok(Array.isArray(toolClaim.claims))
  assert.deepEqual([...routes.keys()].sort(), routesBeforeTool)

  // 恢复自动同步。暂停时 heal tool 不得写；resume 后的自动一轮没有凭据，也不会对任何一侧写。
  const resumed = await call('sync', { method: 'POST', body: { paused: false } })
  assert.equal(resumed.code, 200)
  assert.equal(resumed.body.paused, false)
  await delay(80)
  assert.equal(fs.existsSync(home.paths.whale), false)
  assert.equal(fs.existsSync(home.paths.dafeiyu), false)
  const after = await call('status')
  assert.equal(after.body.version, pkg.version)
  assert.equal(after.body.paused, false)
  assert.equal(after.body.config.uiStyle, 'native')
  assert.equal(after.body.lastSelection?.selected, 'whale')
  assert.equal(after.body.display.sidebar, false)
  // busy 时 heal 会直接返回当前快照、不产生新一轮处理；恢复后的自动一轮一定会落一条 sync 记录。
  const syncRecord = after.body.storage.recentProcess.find((x) => x.kind === 'sync' && x.trigger === 'resume')
  assert.ok(syncRecord, '每次同步/对齐处理也写入同一条本地记录：' + JSON.stringify(after.body.storage.recentProcess.map((x) => [x.kind, x.trigger])))
  assert.equal(typeof syncRecord.text, 'string')
  assert.equal(typeof syncRecord.content.status, 'string')
  assert.equal(typeof syncRecord.content.message, 'string')
  assert.equal(syncRecord.content.paused, false)
  assert.equal(JSON.stringify(after.body.storage).includes('sessdata'), false)

  // 请求方法与信任边界。
  assert.equal((await call('route')).code, 405)
  assert.equal((await call('heal', { method: 'POST', body: { force: false } })).code, 200)
  const reqUntrusted = Readable.from([])
  Object.assign(reqUntrusted, { method: 'GET', headers: { host: 'evil.example' }, url: PREFIX + 'status' })
  let code = 0
  let raw = ''
  await routes.get(PREFIX + 'status').handler(reqUntrusted, { writeHead(c) { code = c }, end(s) { raw += String(s || '') } })
  assert.equal(code, 403)
  assert.equal(JSON.parse(raw).ok, false)

  // 旧工具适配层不再是依赖；新输出形状已经是当前 DSH 的 JSON Schema + render。
  const source = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.ok(!source.includes('hostdeps.mjs'))
  assert.ok(source.includes('toolsService.register('))
  assert.ok(source.includes('web.register('))
  assert.ok(source.includes('hostService(ctx,'))
  assert.ok(source.includes("kind: 'exact'"))
  assert.ok(pkg.engines && /^>=0\.3\.0-rc\./.test(pkg.engines.dsh || ''))
})
