import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { normalizeConfig, patchConfig } from '../lib/config.mjs'
import { cacheDirOf, appendDecision, usage, sweep, readDecisions, dayStamp } from '../lib/cache.mjs'
import { claim, listClaims, releaseClaim } from '../lib/claims.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-cache-'))
const paths = { dir: tmp }
let pass = 0
const ok = (name, fn) => {
  try { const r = fn(); if (r && typeof r.then === 'function') throw new Error('async'); pass++; console.log('  ✓ ' + name) }
  catch (e) { console.error('  ✗ ' + name + ' — ' + ((e && e.message) || e)); process.exitCode = 1 }
}

console.log('config.storage')
ok('默认 7 天、空目录', () => {
  const c = normalizeConfig({})
  assert.equal(c.storage.dir, '')
  assert.equal(c.storage.retentionDays, 7)
})
ok('保留天数夹到 0–3650', () => {
  assert.equal(patchConfig({}, { storage: { retentionDays: -5 } }).storage.retentionDays, 0)
  assert.equal(patchConfig({}, { storage: { retentionDays: 99999 } }).storage.retentionDays, 3650)
  assert.equal(patchConfig({}, { storage: { retentionDays: 1.6 } }).storage.retentionDays, 2)
})
ok('目录去空白', () => {
  assert.equal(patchConfig({}, { storage: { dir: '  logs/bridge  ' } }).storage.dir, 'logs/bridge')
})

console.log('cacheDirOf')
ok('默认落在桥数据目录/cache', () => assert.equal(cacheDirOf(paths, normalizeConfig({})), path.join(tmp, 'cache')))
ok('相对路径按数据目录解析', () => assert.equal(cacheDirOf(paths, normalizeConfig({ storage: { dir: 'logs/bridge' } })), path.join(tmp, 'logs', 'bridge')))
ok('绝对路径原样保留', () => {
  const abs = path.join(tmp, 'abs', 'cache')
  assert.equal(cacheDirOf(paths, normalizeConfig({ storage: { dir: abs } })), abs)
})

console.log('判定日志')
const dir = path.join(tmp, 'cache')
ok('写一行、按天分文件', () => {
  appendDecision(dir, { kind: 'route', text: '装一下', side: 'whale', reason: 'score:1' })
  const file = path.join(dir, 'decisions-' + dayStamp() + '.jsonl')
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
  assert.equal(lines.length, 1)
  assert.equal(JSON.parse(lines[0]).side, 'whale')
})
ok('读回最近判定', () => {
  const rows = readDecisions(dir, 5)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].text, '装一下')
})
ok('用量只算本插件的文件', () => {
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x'.repeat(100))
  const u = usage(dir)
  assert.equal(u.files, 1)
  assert.equal(u.decisions, 1)
})

console.log('保留与清理')
ok('超过保留天数的判定文件被删', () => {
  const old = path.join(dir, 'decisions-2020-01-01.jsonl')
  fs.writeFileSync(old, '{}\n')
  const past = new Date('2020-01-02T00:00:00Z')
  fs.utimesSync(old, past, past)
  const rep = sweep(dir, { retentionDays: 7, now: Date.now(), reason: 'startup' })
  assert.equal(rep.removed.includes('decisions-2020-01-01.jsonl'), true)
  assert.equal(fs.existsSync(old), false)
})
ok('保留期内不删、别人文件不碰', () => {
  const keep = path.join(dir, 'decisions-' + dayStamp() + '.jsonl')
  const stray = path.join(dir, 'notes.txt')
  fs.utimesSync(stray, new Date('2020-01-02T00:00:00Z'), new Date('2020-01-02T00:00:00Z'))
  sweep(dir, { retentionDays: 7, now: Date.now() })
  assert.equal(fs.existsSync(keep), true)
  assert.equal(fs.existsSync(stray), true)
})
ok('保留 0 天 = 不按时长删', () => {
  const old = path.join(dir, 'decisions-2019-01-01.jsonl')
  fs.writeFileSync(old, '{}\n')
  fs.utimesSync(old, new Date('2019-01-02T00:00:00Z'), new Date('2019-01-02T00:00:00Z'))
  sweep(dir, { retentionDays: 0, now: Date.now() })
  assert.equal(fs.existsSync(old), true)
})
ok('清理结果写进 sweep.json', () => {
  const st = JSON.parse(fs.readFileSync(path.join(dir, 'sweep.json'), 'utf8'))
  assert.equal(st.reason, 'startup')
  assert.ok(typeof st.at === 'number')
})

console.log('抢单')
const cdir = path.join(tmp, 'claims')
ok('先抢到的拿到位', () => {
  const a = claim(cdir, { key: 'rpid-1', side: 'whale', now: 1000, ttlMs: 60000 })
  assert.equal(a.claimed, true)
  assert.equal(a.holder.side, 'whale')
})
ok('另一侧抢不到，拿到持有人', () => {
  const b = claim(cdir, { key: 'rpid-1', side: 'dafeiyu', now: 2000, ttlMs: 60000 })
  assert.equal(b.claimed, false)
  assert.equal(b.holder.side, 'whale')
})
ok('同一侧可续期', () => {
  const a = claim(cdir, { key: 'rpid-1', side: 'whale', now: 3000, ttlMs: 60000 })
  assert.equal(a.claimed, true)
  assert.equal(a.renewed, true)
  assert.equal(a.holder.expiresAt, 63000)
})
ok('过期后可再抢', () => {
  const b = claim(cdir, { key: 'rpid-1', side: 'dafeiyu', now: 70000, ttlMs: 60000 })
  assert.equal(b.claimed, true)
})
ok('长文本键自动哈希、列表只有一条', () => {
  const long = '帮我装一下这个插件，然后告诉我结果 '.repeat(10)
  const a = claim(cdir, { key: long, side: 'whale', now: 80000 })
  assert.equal(a.claimed, true)
  assert.ok(a.key.startsWith('h:'))
  const list = listClaims(cdir, { now: 80000 })
  assert.equal(list.length, 2)
})
ok('释放：错的一侧不行，对的一侧可以', () => {
  assert.equal(releaseClaim(cdir, { key: 'rpid-1', side: 'whale' }).ok, false)
  assert.equal(releaseClaim(cdir, { key: 'rpid-1', side: 'dafeiyu' }).released, true)
  assert.equal(listClaims(cdir, { now: 90000 }).length, 1)
})
ok('空键与非法 side 被拒', () => {
  assert.equal(claim(cdir, { key: '', side: 'whale' }).ok, false)
  assert.equal(claim(cdir, { key: 'x', side: 'other' }).ok, false)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log('\n通过 ' + pass + ' 项')
