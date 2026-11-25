#!/usr/bin/env node
/**
 * 复合沙箱：把桥 + 养鱼/大肥鱼两个宿主占位包 + 假 ctx 拼在一个临时 DSH_HOME 里，
 * 真的走 apply() 注册的路由，把「分拣逻辑」（decideText）按现在这份代码跑一遍。
 * 不读也不写真实凭据：词库从真实文件只读借用（可选），其余全在临时目录。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-triage-'))
const dshHome = path.join(root, '.dsh')
process.env.USERPROFILE = root
process.env.DSH_HOME = dshHome
process.env.BILI_BRIDGE_HOME = path.join(dshHome, 'bili-account-bridge')

const put = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 2)) }
const uid = '3747582325034677'
const cookie = { sessdata: 'S'.repeat(40), bili_jct: 'J'.repeat(32), buvid3: 'BUV', dedeuserid: uid }
put(path.join(root, '.bili-ai', 'credentials.json'), cookie)
put(path.join(dshHome, 'bili-duty', 'bili_credential.json'), cookie)
put(path.join(dshHome, 'bili-duty', 'account-binding.json'), { activeUid: uid, generation: 1 })
put(path.join(dshHome, 'bili-account-bridge', 'account.json'), { uid, generation: 1 })
// 两个宿主占位包（复合沙箱里的"邻居"），只为让 /api/hosts 有东西可探
put(path.join(dshHome, 'profiles', 'desktop', 'node_modules', 'dsh-bili-whale', 'package.json'), { name: 'dsh-bili-whale', version: '0.4.6' })
put(path.join(dshHome, 'profiles', 'desktop', 'node_modules', 'dsh-dafeiyu-life', 'package.json'), { name: 'dsh-dafeiyu-life', version: '2.8.0' })
put(path.join(dshHome, 'bili-account-bridge', 'config.json'), {
  version: 1,
  gates: { enabled: true, whale: { action: true, reply: true }, dafeiyu: { action: true, reply: true } },
  routing: { enabled: false, defaultMode: 'reply', caseInsensitive: true, rules: [] },
})

// 真实词库（只读）：分拣到底按哪些词算，得用线上那份
let liveLexicon = null
try {
  const real = 'C:/Users/ADMIN/.dsh/gate-lexicon.json'
  if (fs.existsSync(real)) liveLexicon = JSON.parse(fs.readFileSync(real, 'utf8'))
} catch {}

const routes = new Map()
const registry = {}
const ctx = {
  webServer: { register(spec) { routes.set(spec.path, spec.handler); return () => routes.delete(spec.path); } },
  tools: { register(def) { const n = def?.name ?? def?.spec?.name; if (n) registry[n] = def; return { dispose() {} } } },
  effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
  get() { return undefined },
}

const { default: plugin } = await import('../index.js')
plugin.apply(ctx)
const need = ['/dsh-bili-bridge/api/route', '/dsh-bili-bridge/api/lexicon/test', '/dsh-bili-bridge/api/status', '/dsh-bili-bridge/api/hosts', '/dsh-bili-bridge/api/storage', '/dsh-bili-bridge/api/storage/sweep', '/dsh-bili-bridge/api/claims']
const missing = need.filter((p) => !routes.has(p))
if (missing.length) { console.log('缺路由：', missing); process.exit(1) }

async function call(pathname, method, body) {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), {
    method, url: pathname, headers: { host: '127.0.0.1' }, destroy() {},
  })
  const res = { code: 0, body: '', writeHead(c) { this.code = c }, end(b) { this.body = String(b ?? '') } }
  await routes.get(pathname)(req, res)
  return { code: res.code, json: JSON.parse(res.body || '{}') }
}

const verdict = (d) => (d.allow ? (d.side === 'whale' ? '走养鱼' : d.side === 'dafeiyu' ? '走大肥鱼' : '放行') : '拦下')

const phrases = [
  '安装这个插件', '帮我装一下', '在吗', '今天天气不错', '😂😂😂', '看看这个视频', '下一个视频',
  '关闭窗口', '整一个', '立刻进行同步', '跑一次大肥鱼插件', '下载好了吗', '我安装了这个插件',
  '安装了新版本', '今天看了个视频', '安装', '帮我下载那个文件', '在干嘛呢',
]

console.log('== 默认闸门（总开，两侧全开，分流关）==')
const base = []
for (const text of phrases) {
  const r = await call('/dsh-bili-bridge/api/route', 'POST', { text })
  const d = r.json
  base.push({ text, side: d.side, mode: d.mode, allow: d.allow, reason: d.reason, score: d.scores && d.scores.whale })
  console.log([text.padEnd(12), (d.side || '-').padEnd(8), String(d.allow).padEnd(5), verdict(d), d.reason].join(' | '))
}

console.log('\n== 关掉养鱼行为处理 ==')
await call('/dsh-bili-bridge/api/config', 'POST', { patch: { gates: { whale: { action: false } } } })
for (const text of ['安装这个插件', '在吗']) {
  const d = (await call('/dsh-bili-bridge/api/route', 'POST', { text })).json
  console.log([text.padEnd(12), verdict(d), d.reason].join(' | '))
}

console.log('\n== 关掉大肥鱼正常回复 ==')
await call('/dsh-bili-bridge/api/config', 'POST', { patch: { gates: { whale: { action: true }, dafeiyu: { reply: false } } } })
for (const text of ['在吗', '安装这个插件']) {
  const d = (await call('/dsh-bili-bridge/api/route', 'POST', { text })).json
  console.log([text.padEnd(12), verdict(d), d.reason].join(' | '))
}

console.log('\n== 总闸关掉 ==')
await call('/dsh-bili-bridge/api/config', 'POST', { patch: { gates: { enabled: false } } })
for (const text of ['在吗', '安装这个插件']) {
  const d = (await call('/dsh-bili-bridge/api/route', 'POST', { text })).json
  console.log([text.padEnd(12), verdict(d), d.reason].join(' | '))
}

console.log('\n== 分流规则优先 ==')
await call('/dsh-bili-bridge/api/config', 'POST', { patch: { gates: { enabled: true, dafeiyu: { reply: true } }, routing: { enabled: true, rules: [{ id: 'r1', target: 'whale', mode: 'action', when: { prefix: '帮我' } }] } } })
for (const text of ['帮我装一下', '帮我看看这个视频', '安装这个插件', '在吗']) {
  const d = (await call('/dsh-bili-bridge/api/route', 'POST', { text })).json
  console.log([text.padEnd(12), verdict(d), d.reason, d.rule ? 'rule=' + d.rule.id : ''].join(' | '))
}

console.log('\n== 线上词库逐词试判（只读借用）==')
if (liveLexicon) {
  console.log('线上词库：' + liveLexicon.entries.length + ' 词，阈值 ' + liveLexicon.threshold + '；种子 ' + (liveLexicon.entries.map((e) => e.word).join('、')))
  for (const e of liveLexicon.entries) {
    const r = await call('/dsh-bili-bridge/api/lexicon/test', 'POST', { text: e.word, lexicon: liveLexicon })
    const d = r.json.decision
    console.log([e.word.padEnd(8), 'score=' + r.json.score, (e.side || 'both').padEnd(8), verdict(d), d.reason].join(' | '))
  }
} else {
  console.log('（没找到线上词库，跳过）')
}

const st = await call('/dsh-bili-bridge/api/status', 'GET')
const hosts = await call('/dsh-bili-bridge/api/hosts', 'GET')
console.log('\n== 沙箱内插件状态 ==')
console.log('version=' + st.json.version, '| status=' + st.json.status, '| guards.blockers=' + ((st.json.guards && st.json.guards.blockers) || []).length)
console.log('hosts: whale ' + hosts.json.hosts.whale.version + ' aware=' + hosts.json.hosts.whale.bridgeAware + ' / dafeiyu ' + hosts.json.hosts.dafeiyu.version + ' aware=' + hosts.json.hosts.dafeiyu.bridgeAware)
console.log('tools: ' + Object.keys(registry).join(', '))

console.log('\n== 本地缓存 / 判定日志 ==')
const storage = await call('/dsh-bili-bridge/api/storage', 'GET')
console.log('dir=' + storage.json.dir + ' | retention=' + storage.json.retentionDays + '天 | files=' + storage.json.usage.files + ' | decisions=' + storage.json.usage.decisions)
console.log('recent decisions=' + ((storage.json.recent || []).length) + ' 行，样例：' + ((storage.json.recent || [])[0] ? JSON.stringify(storage.json.recent[0]) : '无'))
const swept = await call('/dsh-bili-bridge/api/storage/sweep', 'POST', {})
console.log('手动清理：reason=' + swept.json.swept.reason + '，删了 ' + swept.json.swept.removedCount + ' 个')
const c1 = await call('/dsh-bili-bridge/api/claims', 'POST', { key: 'rpid-9', side: 'whale', ttlMs: 60000 })
const c2 = await call('/dsh-bili-bridge/api/claims', 'POST', { key: 'rpid-9', side: 'dafeiyu', ttlMs: 60000 })
console.log('抢单：养鱼=' + c1.json.claimed + ' / 大肥鱼=' + c2.json.claimed + ' / 持有人=' + (c2.json.holder && c2.json.holder.side))
const list = await call('/dsh-bili-bridge/api/claims', 'GET')
console.log('当前抢单数=' + list.json.claims.length)
console.log('\n沙箱目录：' + root)
process.exit(0)
