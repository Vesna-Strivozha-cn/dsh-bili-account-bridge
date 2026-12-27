// 客户端模块无浏览器的加载/挂载契约测试：真正执行 client.js，只替换 React 与 slots。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const tick = () => new Promise((resolve) => setImmediate(resolve))

function loadClient(config, { failFirst = false } = {}) {
  let definition = null
  const fetchCalls = []
  const timers = []
  let fail = failFirst
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { definition = def } } },
    console,
    setTimeout(fn) { timers.push(fn); return timers.length },
    clearTimeout() {},
    fetch: async (url) => {
      fetchCalls.push(url)
      if (fail) { fail = false; throw new Error('transient network error') }
      return { ok: true, json: async () => ({ ok: true, config }) }
    },
  }
  vm.createContext(sandbox)
  new vm.Script(source, { filename: 'client.js' }).runInContext(sandbox)
  assert.ok(definition, 'client module registered through window.__ModuleLoader__.load')
  assert.equal(definition.id, 'dsh-bili-account-bridge')
  const ReactStub = {
    createElement() { return null }, useCallback(fn) { return fn }, useEffect() {},
    useMemo(fn) { return fn() }, useState(value) { return [value, () => {}] },
  }
  let required = []
  const exports = definition.factory((id) => { required.push(id); assert.equal(id, 'react'); return ReactStub })
  return { definition, exports, sandbox, fetchCalls, timers, required }
}

function createSlots() {
  const mounted = new Map()
  const calls = []
  const cleanups = []
  const ctx = {
    slots: {
      inject(slot, callback) {
        calls.push('inject:' + slot)
        const off = callback()
        return typeof off === 'function' ? off : () => {}
      },
      register(spec, Comp) {
        const key = spec.name + ':' + (spec.id || spec.key || '')
        calls.push('mount:' + key)
        mounted.set(key, { spec, Comp })
        return () => { calls.push('unmount:' + key); mounted.delete(key) }
      },
    },
    effect(fn) {
      const off = fn()
      if (typeof off === 'function') cleanups.push(off)
      return off
    },
  }
  return { ctx, mounted, calls, cleanups }
}

test('client registers in the current module loader shape and keeps only slots as injection', () => {
  const { definition, exports, required } = loadClient({})
  assert.deepEqual(definition.id, 'dsh-bili-account-bridge')
  assert.deepEqual(required, ['react'])
  assert.deepEqual(Array.from(exports.inject), ['slots'])
  for (const name of ['apply', 'BridgePanel', 'SettingsPage', 'BridgeHome', 'BridgeSection', 'BridgeIcon']) {
    assert.equal(typeof exports[name], 'function', 'export ' + name)
  }
  assert.ok(source.includes('window.__ModuleLoader__.load('))
  assert.ok(source.includes('React = require("react")'))
  // 界面只保留现有原生样式和普通按钮，不再放拨动开关；入口位置仍由服务端配置决定。
  assert.equal(source.includes('function Switch'), false)
  assert.equal(source.includes('h(Switch'), false)
  assert.equal(source.includes('bbx-switch'), false)
  assert.equal(source.includes('bbx-check'), false)
  assert.equal(source.includes('uiStyle'), false)
  assert.equal(source.includes('label: "原生 UI"'), false)
  assert.ok(source.includes('style: { ...NATIVE, padding: embedded ? "0" : "24px 26px 40px" }'))
  // 页面宽度跟随宿主容器，不再居中锁死在 980px。
  assert.ok(source.includes('.bbx-root{') && source.includes('width:100%;max-width:100%;min-width:0;height:100%;max-height:100%;margin:0;overflow-y:auto;overflow-x:hidden'))
  assert.ok(source.includes('.bbx-root,.bbx-root *{box-sizing:border-box}'))
  assert.equal(source.includes('max-width:980px'), false)
  // 看板根容器在宿主限高内自己滚动。
  assert.ok(source.includes('height:100%;max-height:100%;margin:0;overflow-y:auto;overflow-x:hidden'))
  assert.ok(source.includes('overscroll-behavior:contain'))
  // 对齐由自动同步负责，界面不再放一个多余的手动对齐按钮。
  assert.equal(source.includes('对齐一次'), false)
  assert.equal(source.includes('onClick: heal'), false)
  // 词库只按“这个词归养鱼还是大肥鱼”维护；不再有数字权重输入或阈值。
  assert.equal(source.includes('权重 0–1'), false)
  assert.equal(source.includes('两侧（不参与评分）'), false)
  assert.equal(source.includes('type: "number", min: 0.05, max: 1'), false)
  assert.ok(source.includes('词多的一侧胜'))
  assert.ok(source.includes('"词已改归属并自动保存"'))
  // 预存词和新加词走同一套可编辑行：都能改词、改归属、Enter/失焦保存、删除。
  assert.ok(source.includes('placeholder: "添加新词（至少 2 个字）"'))
  assert.ok(source.includes('value: e.word || ""'))
  assert.ok(source.includes('updateEntry(idx, { word: ev.target.value })'))
  assert.equal(source.includes('bbx-lexrow'), false)
  assert.equal(source.includes('bbx-lexword'), false)
  assert.equal(source.includes('已有词条只读'), false)
  assert.equal(source.includes('保存词库'), false)
  assert.equal(source.includes('改动只在点保存后落盘'), false)
  assert.ok(source.includes('新词和已有词都可以直接改词、改归属或删除'))
  assert.ok(source.includes('添加、修改、删除都会自动保存到同一份本地词库'))
  assert.ok(source.includes('const persist = async (next, done)'))
  assert.ok(source.includes('entries.concat([entry])'))
  assert.ok(source.includes('kind: "word", word: w, side'))
  assert.ok(source.includes('commitEntry(idx, { side: ev.target.value }'))
  assert.equal(source.includes('reroute('), false)
  assert.ok(source.includes('await persist({ ...lex, entries: entries.filter((_, j) => j !== i) }'))
  // 旧的「处理方式」选项整体移除：它只存在于旧桥自己的开关文案，宿主两插件没有对应选项。
  assert.equal(source.includes('const MODE'), false)
  assert.equal(source.includes('"行为处理"'), false)
  assert.equal(source.includes('"正常回复"'), false)
  assert.equal(source.includes('"两者都"'), false)
  assert.equal(source.includes('defaultMode'), false)
  assert.equal(source.includes('useLexicon'), false)
  assert.equal(source.includes('defaultMode:'), false)
  assert.equal(source.includes('value: e.mode'), false)
  assert.equal(source.includes('draft.mode'), false)
  // 规则和词库合并为同一个常驻的策略编辑区，共用底部的一次试判。
  assert.equal(source.includes('function RuleEditor'), false)
  assert.equal(source.includes('function LexiconEditor'), false)
  assert.equal(source.includes('probeLex'), false)
  assert.equal(source.includes('h("summary", null, "判定词库"'), false)
  assert.ok(source.includes('function SelectionEditor({ busy, lex, setLex, onSave, err })'))
  assert.ok(source.includes('h(Card, { title: "分选策略" }'))
  assert.ok(source.includes('h(SelectionEditor, { busy, lex, setLex, onSave: saveLex, err: lexErr })'))
  // 规则是词库里的 kind:"rule" 条目：添加规则只写 /lexicon，不再碰 selection.rules。
  assert.equal(source.includes('onRulesChange'), false)
  assert.equal(source.includes('onRulesCommit'), false)
  assert.equal(source.includes('commitRules'), false)
  assert.ok(source.includes('kind: "rule"'))
  assert.ok(source.includes('entries.concat([rule])'))
  assert.ok(source.includes('规则已添加并保存到词库'))
  assert.ok(source.includes('e.kind === "rule"'))
  assert.ok(source.includes('ruleEntries.length + " 条规则 / " + wordEntries.length + " 个词"'))
  assert.ok(source.includes('const saveLex = async (next = lex, done = "词库已自动保存")'))
  assert.equal((source.match(/placeholder: "试一句：/g) || []).length, 1)
  assert.equal((source.match(/"添加规则"/g) || []).length, 2)
  // 宿主启用状态与本地处理记录都要在界面里可见。
  assert.ok(source.includes('未列入当前 profile 的启用清单'))
  assert.ok(source.includes('hostStateText[hs]'))
  assert.ok(source.includes('本地处理记录（只存本机）'))
  assert.ok(source.includes('recentProcess.slice(0, 24)'))
  assert.ok(source.includes('每次分选、同步处理与人工接管都记一条，含当时的内容或结果；仅保存在本机文件，不上传。'))
})

test('default display: settings section + sidebar panel/icon mount without duplicate slots', async () => {
  const { exports, fetchCalls } = loadClient({ showInSettings: true, showInSidebar: true, showInPluginsTab: false })
  const { ctx, mounted, calls, cleanups } = createSlots()
  exports.apply(ctx)
  assert.ok(calls.includes('mount:settings.section:bili-bridge'))
  assert.ok(calls.includes('mount:sidebar.panellist:bili-bridge'))
  assert.ok(calls.includes('mount:main:bili-bridge'))
  assert.ok(!calls.some((x) => x.includes('plugins.tab')))
  assert.equal(mounted.get('settings.section:bili-bridge').Comp, exports.BridgePanel)
  assert.equal(mounted.get('sidebar.panellist:bili-bridge').Comp, exports.BridgeIcon)
  assert.equal(mounted.get('main:bili-bridge').spec.key, 'bili-bridge')
  assert.equal(mounted.get('settings.section:bili-bridge').spec.order, 7)
  await tick(); await tick()
  assert.equal(fetchCalls.length >= 1, true)
  assert.equal(fetchCalls[0], '/dsh-bili-bridge/api/config')
  // 相同配置再次拉取不应重复挂载。
  assert.equal(calls.filter((x) => x === 'mount:settings.section:bili-bridge').length, 1)
  for (const off of cleanups.reverse()) { try { off() } catch {} }
})

test('server config switches displayed slots: only plugins tab on turns off settings/sidebar', async () => {
  const { exports } = loadClient({ showInSettings: false, showInSidebar: false, showInPluginsTab: true })
  const { ctx, mounted, calls, cleanups } = createSlots()
  exports.apply(ctx)
  // 先按客户端默认挂上，再由服务端配置纠正放置位置。
  assert.equal(mounted.has('settings.section:bili-bridge'), true)
  assert.equal(mounted.has('sidebar.panellist:bili-bridge'), true)
  assert.equal(mounted.has('main:bili-bridge'), true)
  await tick(); await tick(); await tick()
  assert.equal(mounted.has('settings.section:bili-bridge'), false)
  assert.equal(mounted.has('sidebar.panellist:bili-bridge'), false)
  assert.equal(mounted.has('main:bili-bridge'), false)
  assert.equal(mounted.has('plugins.tab:bili-bridge'), true)
  assert.ok(calls.includes('unmount:settings.section:bili-bridge'))
  assert.ok(calls.includes('unmount:sidebar.panellist:bili-bridge'))
  assert.ok(calls.includes('unmount:main:bili-bridge'))
  assert.equal(mounted.get('plugins.tab:bili-bridge').spec.order, 1)
  for (const off of cleanups.reverse()) { try { off() } catch {} }
})

test('all display flags off falls back to keeping the sidebar entry', async () => {
  const { exports } = loadClient({ showInSettings: false, showInSidebar: false, showInPluginsTab: false })
  const { ctx, mounted, cleanups } = createSlots()
  exports.apply(ctx)
  await tick(); await tick(); await tick()
  assert.deepEqual([...mounted.keys()], ['sidebar.panellist:bili-bridge', 'main:bili-bridge'])
  for (const off of cleanups.reverse()) { try { off() } catch {} }
})

test('a transient config fetch failure is retried and still applies the placement', async () => {
  const { exports, fetchCalls, timers } = loadClient({ showInSettings: true, showInSidebar: false, showInPluginsTab: true }, { failFirst: true })
  const { ctx, mounted, cleanups } = createSlots()
  exports.apply(ctx)
  await tick(); await tick()
  assert.equal(fetchCalls.length, 1)
  assert.equal(timers.length, 1)
  timers.shift()()
  await tick(); await tick(); await tick()
  assert.equal(fetchCalls.length, 2)
  assert.equal(mounted.has('plugins.tab:bili-bridge'), true)
  assert.equal(mounted.has('sidebar.panellist:bili-bridge'), false)
  for (const off of cleanups.reverse()) { try { off() } catch {} }
})

test('client apply keeps working when ctx.effect is absent', async () => {
  const { exports, fetchCalls } = loadClient({ showInSettings: true, showInSidebar: true, showInPluginsTab: false })
  const { ctx, mounted } = createSlots()
  delete ctx.effect
  assert.doesNotThrow(() => exports.apply(ctx))
  assert.equal(mounted.has('settings.section:bili-bridge'), true)
  assert.equal(mounted.has('sidebar.panellist:bili-bridge'), true)
  await tick(); await tick()
  assert.equal(fetchCalls[0], '/dsh-bili-bridge/api/config')
})
