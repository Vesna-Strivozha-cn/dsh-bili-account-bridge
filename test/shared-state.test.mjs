import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createSharedState, STATE_SCHEMA, publicCanonical } from '../lib/shared-state.mjs'
import { makeHome } from './helpers.mjs'

test('共用状态：revision 递增、暂停幂等、恢复，状态落在 state.json', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  const shared = createSharedState(h.paths, { now: () => 111 })
  assert.equal(shared.get().schema, STATE_SCHEMA)
  assert.equal(shared.get().revision, 0)
  assert.equal(shared.getPaused(), false)

  shared.saveSelection({ selected: 'whale', decision: 'route', mode: 'action', reason: { code: 'rule', ruleId: 'r1' }, textLength: 4, at: 10, text: '不应写入全文' })
  let s = shared.get()
  assert.equal(s.revision, 1)
  assert.equal(s.lastSelection.selected, 'whale')
  assert.equal(s.lastSelection.textLength, 4)
  assert.equal('mode' in s.lastSelection, false, 'v4：处理方式从共用状态中清除')
  assert.ok(!JSON.stringify(s).includes('不应写入全文'))

  const snap = {
    status: 'ok', canonical: { uid: '10001', uname: 'A', cookie: { sessdata: 'SECRET-COOKIE', bili_jct: 'SECRET-JCT' } },
    sides: { whale: { uid: '10001', verified: true }, dafeiyu: { uid: '10001', verified: true } },
  }
  shared.saveTick(snap, 'unit')
  s = shared.get()
  assert.equal(s.revision, 2)
  assert.equal(s.tick.stateRevision, 2)
  assert.equal(s.tick.canonical.uid, '10001')
  assert.equal('cookie' in s.tick.canonical, false)
  const raw = fs.readFileSync(shared.file, 'utf8')
  assert.ok(!raw.includes('SECRET-COOKIE') && !raw.includes('SECRET-JCT'))

  shared.saveTick(snap, 'again')
  assert.equal(shared.get().revision, 3)

  shared.setPaused(true)
  s = shared.get()
  assert.equal(s.revision, 4)
  assert.equal(s.sync.paused, true)
  assert.equal(s.sync.pausedAt, 111)
  assert.equal(s.tick.status, 'paused')
  const atPause = s.revision
  shared.setPaused(true)
  assert.equal(shared.get().revision, atPause, '重复暂停不得递增 revision')

  shared.setPaused(false)
  s = shared.get()
  assert.equal(s.revision, atPause + 1)
  assert.equal(s.sync.paused, false)
  assert.equal(s.sync.pausedAt, 0)
  assert.equal(s.tick.status, 'pending')
})

test('共用状态：多个实例依次写入不会互相覆盖，值总是最新', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  const a = createSharedState(h.paths)
  const b = createSharedState(h.paths)
  a.saveSelection({ selected: 'whale', decision: 'route', reason: { code: 'lexicon' }, textLength: 2, at: 20 })
  b.saveTick({ status: 'healed', canonical: { uid: '2' } }, 'from-b')
  a.setPaused(true)
  const s = b.get()
  assert.equal(s.revision, 3)
  assert.equal(s.lastSelection.selected, 'whale')
  assert.equal(s.tick.status, 'paused')
  assert.equal(s.tick.reason, 'from-b')
  assert.equal(s.sync.paused, true)
})

test('共用状态：旧 state 里的 cookie 与处理方式被清理；损坏文件按默认状态处理', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  fs.writeFileSync(h.paths.state, JSON.stringify({
    schema: STATE_SCHEMA, revision: 7, updatedAt: 1, sync: { paused: false, pausedAt: 0 },
    lastSelection: { selected: 'whale', decision: 'route', mode: 'reply', reason: { code: 'lexicon' }, textLength: 2, at: 1 },
    tick: { status: 'ok', canonical: { uid: '9', cookie: { sessdata: 'OLD-SECRET' } }, stateRevision: 7 },
  }))
  const shared = createSharedState(h.paths)
  assert.equal(shared.get().revision, 7)
  assert.equal('cookie' in shared.get().tick.canonical, false)
  assert.equal('mode' in shared.get().lastSelection, false)
  assert.equal(shared.get().lastSelection.selected, 'whale')
  assert.ok(!fs.readFileSync(h.paths.state, 'utf8').includes('OLD-SECRET'))
  assert.ok(!fs.readFileSync(h.paths.state, 'utf8').includes('"mode"'))

  fs.writeFileSync(h.paths.state, '{not json')
  const broken = createSharedState(h.paths)
  assert.equal(broken.get().revision, 0)
  assert.equal(broken.getPaused(), false)
})

test('publicCanonical 只保留账号元数据白名单', () => {
  const c = publicCanonical({ uid: '1', uname: 'N', cookie: { sessdata: 'x' }, fingerprint: 'fp', other: 'drop' })
  assert.deepEqual(c, { uid: '1', uname: 'N', fingerprint: 'fp' })
  assert.equal(publicCanonical(null), null)
})
