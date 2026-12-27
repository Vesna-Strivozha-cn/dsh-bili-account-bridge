import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createReconciler } from '../lib/reconciler.mjs'
import { makeHome, writeWhale, writeFeiyu, testVerify } from './helpers.mjs'

const readJsonFile = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('养鱼 1.1.0 凭据没有 uid：用核验出的 uid 补齐后再镜像，落盘状态不含 cookie', async (t) => {
  const h = makeHome(); t.after(h.cleanup)
  writeWhale(h.paths, '10001', { variant: 'w', withUid: false })
  const rec = createReconciler({ paths: h.paths, verify: testVerify, guard: false })

  const s = await rec.tick({ force: true })
  assert.equal(s.status, 'adopted')
  assert.match(s.message, /已铺到大肥鱼/)
  assert.equal(s.canonical.uid, '10001')
  assert.equal(s.sides.whale.uid, '10001')
  assert.equal(s.sides.whale.verified, true)

  const feiyu = readJsonFile(h.paths.dafeiyu)
  assert.equal(feiyu.dedeuserid, '10001')
  assert.equal(feiyu.sessdata, 'sess-10001-w')
  const store = readJsonFile(h.paths.store)
  assert.equal(store.uid, '10001')
  assert.equal(store.generation, 1)
  assert.equal(store.cookie.dedeuserid, '10001')

  const stateText = fs.readFileSync(h.paths.state, 'utf8')
  assert.ok(!stateText.includes('sess-10001-w'))
  assert.ok(!stateText.includes('jct-10001-w'))
  assert.ok(!stateText.includes('sess-10001-f'))
  const s2 = await rec.tick({ force: true })
  assert.equal(s2.status, 'ok')
  assert.equal(readJsonFile(h.paths.store).generation, 1, '稳定状态不能每秒刷新 generation')
})

test('暂停：不写另一侧；重复暂停不增加 revision；恢复后自动补一轮', async (t) => {
  const h = makeHome(); t.after(h.cleanup)
  writeWhale(h.paths, '10001')
  const rec = createReconciler({ paths: h.paths, verify: testVerify, guard: false })

  const p0 = rec.setPaused(true)
  assert.equal(p0.status, 'paused')
  assert.equal(p0.paused, true)
  const p1 = await rec.tick({ force: true })
  assert.equal(p1.status, 'paused')
  assert.ok(!fs.existsSync(h.paths.dafeiyu))

  const revision = rec.shared.get().revision
  rec.setPaused(true)
  assert.equal(rec.shared.get().revision, revision)
  rec.setPaused(true)
  assert.equal(rec.shared.get().revision, revision)

  rec.setPaused(false)
  await wait(60)
  assert.ok(fs.existsSync(h.paths.dafeiyu), '恢复后自动 tick 应该完成首次同步')
  assert.equal(rec.status().paused, false)
  assert.equal(rec.status().status, 'adopted')
})

test('两边是不同账号：报告冲突但一个字节都不写', async (t) => {
  const h = makeHome(); t.after(h.cleanup)
  writeWhale(h.paths, '10001', { variant: 'w' })
  writeFeiyu(h.paths, '20002', { variant: 'f' })
  const whaleBefore = fs.readFileSync(h.paths.whale, 'utf8')
  const feiyuBefore = fs.readFileSync(h.paths.dafeiyu, 'utf8')
  const rec = createReconciler({ paths: h.paths, verify: testVerify, guard: false })
  const s = await rec.tick({ force: true })
  assert.equal(s.status, 'conflict')
  assert.equal(s.conflict.kind, 'two-accounts')
  assert.equal(s.conflict.accounts.length, 2)
  assert.equal(fs.readFileSync(h.paths.whale, 'utf8'), whaleBefore)
  assert.equal(fs.readFileSync(h.paths.dafeiyu, 'utf8'), feiyuBefore)
  assert.ok(!fs.existsSync(h.paths.store))
})

test('宿主安全闸先于 force：养鱼有阻塞时既不覆盖它，也能先把大肥鱼修好', async (t) => {
  const h = makeHome(); t.after(h.cleanup)
  writeFeiyu(h.paths, '10001', { variant: 'f' })
  const rec = createReconciler({
    paths: h.paths,
    verify: testVerify,
    guard: () => ({ blockers: [{ side: 'whale', kind: 'whale-pending-drafts', message: '有待审草稿' }], notes: [] }),
  })
  const s = await rec.tick({ force: true })
  assert.equal(s.status, 'adopted-partial')
  assert.match(s.message, /待审草稿/)
  assert.ok(!fs.existsSync(h.paths.whale))
  assert.equal(readJsonFile(h.paths.dafeiyu).sessdata, 'sess-10001-f')
})

test('安全闸读取抛错：不知道能不能写就两边都不动', async (t) => {
  const h = makeHome(); t.after(h.cleanup)
  writeWhale(h.paths, '10001')
  const rec = createReconciler({ paths: h.paths, verify: testVerify, guard: () => { throw new Error('boom') } })
  const s = await rec.tick({ force: true })
  assert.equal(s.status, 'adopted-partial')
  assert.match(s.message, /安全闸/)
  assert.ok(!fs.existsSync(h.paths.dafeiyu))
  assert.ok(fs.existsSync(h.paths.store), '有效源头仍可记录为账号账本')
})

test('adopt 需要 confirm；确认后使用有效侧并铺到另一侧', async (t) => {
  const h = makeHome(); t.after(h.cleanup)
  writeWhale(h.paths, '10001')
  const rec = createReconciler({ paths: h.paths, verify: testVerify, guard: false })
  const refused = await rec.adopt({ uid: '10001' })
  assert.equal(refused.ok, false)
  assert.equal(refused.needConfirm, true)
  assert.ok(!fs.existsSync(h.paths.dafeiyu))

  const done = await rec.adopt({ uid: '10001', confirm: true })
  assert.equal(done.ok, true)
  assert.equal(done.from, 'whale')
  assert.equal(done.to, 'dafeiyu')
  assert.equal(done.mirrored, true)
  assert.equal(readJsonFile(h.paths.dafeiyu).dedeuserid, '10001')
  assert.equal(done.store.uid, '10001')
})

test('verify 进行中按暂停：结果回来后也不能把旧 cookie 铺出去', async (t) => {
  const h = makeHome(); t.after(h.cleanup)
  writeWhale(h.paths, '10001')
  let release
  let verified = 0
  const gate = new Promise((resolve) => { release = resolve })
  const rec = createReconciler({
    paths: h.paths,
    verify: async (cookie) => { verified += 1; await gate; return testVerify(cookie) },
    guard: false,
  })
  const pending = rec.tick({ force: true })
  await wait(5)
  assert.equal(verified, 1)
  const paused = rec.setPaused(true)
  assert.equal(paused.status, 'paused')
  release()
  const s = await pending
  assert.equal(s.status, 'paused')
  assert.ok(!fs.existsSync(h.paths.dafeiyu))
})
