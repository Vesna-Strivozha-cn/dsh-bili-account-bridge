// v4 启动集成：处理方式与 selection.rules 全部退出；规则只能住在统一的 gate-lexicon。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome, putJson } from './helpers.mjs'

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('启动即重写 v3 配置和 v4 词库：丢弃旧处理方式/旧 rules，只保留统一词库里的规则与词', async (t) => {
  const home = makeHome()
  const savedEnv = { ...process.env }
  Object.assign(process.env, home.env)

  const lexFile = path.join(home.env.DSH_HOME, 'gate-lexicon.json')
  putJson(home.paths.config, {
    version: 2,
    selection: {
      enabled: true, defaultTarget: 'none', defaultMode: 'reply', useLexicon: true, caseInsensitive: true,
      rules: [
        { id: 'old-a', enabled: true, priority: 9, when: { contains: ['安装'] }, target: 'whale', mode: 'action', note: '应该被丢弃' },
        { id: 'old-b', enabled: true, priority: 3, when: { contains: ['下载'] }, target: 'whale', mode: 'reply', note: '应该被丢弃' },
      ],
    },
    storage: { dir: '', retentionDays: 7 },
    uiStyle: 'native', showInSettings: true, showInSidebar: true, showInPluginsTab: false,
  })
  putJson(lexFile, {
    version: 3,
    entries: [
      { id: 'keep-rule', kind: 'rule', priority: 5, when: { prefix: '请', contains: ['安装'] }, target: 'whale', mode: 'action', note: '词库里的规则' },
      { word: '安装', side: 'dafeiyu' },
      { word: '下载', side: 'whale' },
    ],
  })

  const { default: plugin } = await import('../index.js')
  const routes = new Map()
  const tools = new Map()
  const disposers = []
  plugin.apply({
    webServer: { register(spec) { routes.set(spec.path, spec); return () => routes.delete(spec.path) } },
    tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) } },
    effect(fn) { const off = fn(); if (typeof off === 'function') disposers.push(off) },
    get() { return undefined },
  })
  t.after(async () => {
    await delay(30)
    for (const off of disposers.reverse()) { try { off() } catch {} }
    await delay(30)
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key]
    Object.assign(process.env, savedEnv)
    try { fs.rmSync(home.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }) } catch {}
  })

  // config 升到 v3：旧 rules、defaultMode、useLexicon 不再进入规范配置。
  const cfg = JSON.parse(fs.readFileSync(home.paths.config, 'utf8'))
  assert.equal(cfg.version, 3)
  assert.deepEqual(cfg.selection, { enabled: true, defaultTarget: 'none', caseInsensitive: true })
  assert.equal('rules' in cfg.selection, false)
  assert.equal('defaultMode' in cfg.selection, false)
  assert.equal('useLexicon' in cfg.selection, false)
  assert.equal(cfg.showInSidebar, true)

  // 词库升到 v4：旧规则行保留并去掉 mode；普通词有统一 kind/id。
  const lex = JSON.parse(fs.readFileSync(lexFile, 'utf8'))
  assert.equal(lex.version, 4)
  assert.equal(lex.entries.length, 3)
  const rules = lex.entries.filter((e) => e.kind === 'rule')
  const words = lex.entries.filter((e) => e.kind === 'word')
  assert.equal(rules.length, 1)
  assert.equal(rules[0].id, 'keep-rule')
  assert.equal('mode' in rules[0], false)
  assert.equal(words.length, 2)
  assert.deepEqual(words.map((e) => e.word).sort(), ['下载', '安装'].sort())
  assert.ok(words.every((e) => typeof e.id === 'string' && e.id.length > 0))
  assert.equal(new Set(lex.entries.map((e) => e.id)).size, lex.entries.length)

  // 用当前注册的工具真实分选：词库内规则命中 whale；旧 config.rules 已被丢弃，不抢词库的判定。
  const routed = await tools.get('bili_bridge_route').execute({ text: '请安装' })
  assert.equal(routed.selected, 'whale')
  assert.equal(routed.rule.id, 'keep-rule')
  assert.equal('mode' in routed, false)
  assert.equal('mode' in routed.rule, false)
  const lexical = await tools.get('bili_bridge_route').execute({ text: '安装' })
  assert.equal(lexical.rule, null)
  assert.equal(lexical.selected, 'dafeiyu')
  assert.equal(lexical.reason.code, 'lexicon')

  const testLex = await tools.get('bili_gate_lexicon').execute({ text: '请安装' })
  assert.equal(testLex.ok, true)
  assert.equal(testLex.decision.selected, 'whale')
  assert.equal(testLex.decision.rule.id, 'keep-rule')
  assert.equal('mode' in testLex.decision, false)

})
