import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { readGuards, describeGuards, detectHosts, profileRoots, readProfileBundles } from '../lib/hosts.mjs'
import { makeHome, putJson, seedReadyFeiyu, seedFeiyuLedger, CHARACTER_ID } from './helpers.mjs'

const kinds = (g) => g.blockers.map((b) => b.kind)
const has = (g, kind) => g.blockers.some((b) => b.kind === kind)

test('空家目录：没有安全闸拦截，不误判全新或就绪', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  const g = readGuards(h.paths)
  assert.equal(g.blockers.length, 0)
  assert.equal(g.whalePending, 0)
  // 全新空目录等于“可由大肥鱼自己导入已写入的凭据”：不是故障，也不是已有账本。
  assert.equal(g.dafeiyuPristine, true)
  assert.equal(g.dafeiyuReady, true)
  assert.match(describeGuards(g), /没拦着/)
})

test('养鱼 1.1.0：待审草稿是保守 blocker；损坏文件 blocker；空清单不拦', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  const file = path.join(path.dirname(h.paths.whale), 'pending-replies.json')
  putJson(file, { items: [{ id: 'd1' }, { id: 'd2' }] })
  let g = readGuards(h.paths)
  assert.equal(g.whalePending, 2)
  assert.ok(has(g, 'whale-pending-drafts'))
  assert.equal(g.blockers.find((b) => b.kind === 'whale-pending-drafts').side, 'whale')
  assert.match(describeGuards(g), /待审草稿/)
  assert.match(describeGuards(g), /不自动覆盖/)

  putJson(file, { items: [] })
  g = readGuards(h.paths)
  assert.equal(g.whalePending, 0)
  assert.ok(!has(g, 'whale-pending-drafts'))

  fs.writeFileSync(file, '{broken')
  g = readGuards(h.paths)
  assert.ok(has(g, 'whale-pending-unreadable'))
})

test('大肥鱼 2.8.6：完整账本 + 角色身份 + 凭据就绪；复核/重启要求会拦', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  seedReadyFeiyu(h.paths)
  let g = readGuards(h.paths)
  assert.deepEqual(g.blockers, [])
  assert.equal(g.dafeiyuReady, true)
  assert.equal(g.dafeiyuPristine, false)

  const ledgerFile = h.paths.binding
  const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  putJson(ledgerFile, { ...ledger, reviewRequired: true })
  g = readGuards(h.paths)
  assert.ok(has(g, 'dafeiyu-review-required'))
  assert.equal(g.dafeiyuReady, false)

  putJson(ledgerFile, { ...ledger, restartRequired: true })
  g = readGuards(h.paths)
  assert.ok(has(g, 'dafeiyu-restart-required'))
  assert.equal(g.dafeiyuReady, false)
})

test('大肥鱼 2.8.6：角色身份字段必须是 version:1 + id；旧 characterId 形状判损坏', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  seedReadyFeiyu(h.paths)
  const identity = path.join(h.paths.dafeiyuDir, 'character-identity.json')
  putJson(identity, { version: 1, characterId: CHARACTER_ID, createdAt: 1 })
  let g = readGuards(h.paths)
  assert.ok(has(g, 'dafeiyu-ledger-unreadable'))
  assert.equal(g.dafeiyuReady, false)

  putJson(identity, { version: 1, id: CHARACTER_ID })
  g = readGuards(h.paths)
  assert.equal(g.blockers.length, 0)
  assert.equal(g.dafeiyuReady, true)
})

test('大肥鱼 2.8.6：账本必须带布尔复核/重启位、合法 accounts 与 legacyUid', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  const ledgerFile = h.paths.binding
  const base = seedFeiyuLedger(h.paths)
  putJson(ledgerFile, base)
  seedReadyFeiyu(h.paths) // 重写 ledger + 凭据
  let ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))

  const variants = [
    [{ ...ledger, reviewRequired: undefined }],
    [{ ...ledger, restartRequired: 'no' }],
    [{ ...ledger, accounts: [{ uid: 'not-a-uid' }] }],
    [{ ...ledger, accounts: new Array(101).fill(0).map((_, i) => ({ uid: String(10000 + i) })) }],
    [{ ...ledger, legacyUid: 'abc' }],
  ]
  for (const [bad] of variants) {
    putJson(ledgerFile, bad)
    const g = readGuards(h.paths)
    assert.ok(has(g, 'dafeiyu-ledger-unreadable'), JSON.stringify(variants.findIndex(([x]) => x === bad)))
    assert.equal(g.dafeiyuReady, false)
  }
  putJson(ledgerFile, { ...ledger, accounts: [{ uid: '10001', boundAt: 1 }] })
  assert.equal(readGuards(h.paths).dafeiyuReady, true)
})

test('大肥鱼全新安装：没有账本/凭据/身份/历史时可初始化；有 accounts 目录或普通文件都不算全新', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  let g = readGuards(h.paths)
  assert.equal(g.dafeiyuPristine, true)
  assert.equal(g.dafeiyuReady, true)

  const accounts = path.join(h.paths.dafeiyuDir, 'accounts')
  fs.mkdirSync(accounts)
  g = readGuards(h.paths)
  assert.equal(g.dafeiyuPristine, false)
  assert.ok(has(g, 'dafeiyu-ledger-missing'))
  fs.rmdirSync(accounts)

  fs.writeFileSync(accounts, 'not a directory')
  g = readGuards(h.paths)
  assert.ok(has(g, 'dafeiyu-ledger-missing'))
  assert.equal(g.dafeiyuPristine, false)
})

test('大肥鱼 2.8.6：未绑定、待确认换号、冻结、损坏账本、同目录历史都能拦截', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  seedFeiyuLedger(h.paths, { uid: '' })
  putJson(h.paths.binding, seedFeiyuLedger(h.paths, { uid: '' }))
  let g = readGuards(h.paths)
  assert.ok(has(g, 'dafeiyu-unbound'))
  assert.equal(g.dafeiyuReady, false)

  // 全新目录 + 待确认登录文件
  const h2 = makeHome(); t.after(h2.cleanup)
  putJson(path.join(h2.paths.dafeiyuDir, 'account-login-pending.json'), { dedeuserid: '10001', sessdata: 'x', bili_jct: 'y' })
  g = readGuards(h2.paths)
  assert.ok(has(g, 'dafeiyu-login-pending'))
  assert.ok(has(g, 'dafeiyu-ledger-missing'))

  // 完整安装 + 冻结
  const h3 = makeHome(); t.after(h3.cleanup)
  seedReadyFeiyu(h3.paths)
  putJson(path.join(h3.paths.dafeiyuDir, 'restore-freeze.json'), { version: 1, reviewRequired: true })
  g = readGuards(h3.paths)
  assert.equal(g.dafeiyuFrozen, true)
  assert.ok(has(g, 'dafeiyu-frozen'))
  assert.equal(g.dafeiyuReady, false)

  // 冷恢复 sibling 闸
  const h4 = makeHome(); t.after(h4.cleanup)
  seedReadyFeiyu(h4.paths)
  fs.writeFileSync(h4.paths.dafeiyuDir + '.cold-restore-pending-v1.json', '{}')
  g = readGuards(h4.paths)
  assert.ok(has(g, 'dafeiyu-cold-fence'))

  // 账本存在但损坏
  const h5 = makeHome(); t.after(h5.cleanup)
  fs.writeFileSync(h5.paths.binding, '{broken')
  g = readGuards(h5.paths)
  assert.ok(has(g, 'dafeiyu-ledger-unreadable'))
})

test('大肥鱼凭据不一致、凭据缺字段、迁移指针无效都会拦；暂停只提示不拦', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  seedReadyFeiyu(h.paths)
  putJson(h.paths.dafeiyu, { sessdata: 's', bili_jct: 'j', dedeuserid: '20002' })
  let g = readGuards(h.paths)
  assert.ok(has(g, 'dafeiyu-uid-mismatch'))

  putJson(h.paths.dafeiyu, { sessdata: '', bili_jct: 'j', dedeuserid: '10001' })
  g = readGuards(h.paths)
  assert.ok(has(g, 'dafeiyu-credential-missing'))

  seedReadyFeiyu(h.paths)
  fs.writeFileSync(path.join(h.paths.dafeiyuDir, '.bili-duty-paused'), '')
  g = readGuards(h.paths)
  assert.ok(g.notes.some((n) => n.kind === 'host-paused'))
  assert.equal(g.dafeiyuReady, true)
  assert.equal(g.blockers.length, 0)

  const invalid = readGuards({ ...h.paths, relocation: { ok: false, error: '坏指针', defaultDir: h.paths.dafeiyuDir, currentDir: '' } })
  assert.ok(has(invalid, 'dafeiyu-relocation-invalid'))
  assert.equal(invalid.dafeiyuReady, false)
  assert.equal(kinds(invalid).length, 1)
})

test('宿主启用状态：从 profile 的 bundles 与 cordis.patch disabled 最后值判断，并保留安装/契约信息', (t) => {
  const h = makeHome(); t.after(h.cleanup)
  const prior = process.env.DSH_PROFILE_NODE_MODULES
  delete process.env.DSH_PROFILE_NODE_MODULES
  t.after(() => { if (prior === undefined) delete process.env.DSH_PROFILE_NODE_MODULES; else process.env.DSH_PROFILE_NODE_MODULES = prior })

  const root = path.join(h.paths.dshHome, 'profiles', 'desktop')
  const nm = path.join(root, 'node_modules')
  const whale = path.join(nm, 'dsh-bili-whale')
  const feiyu = path.join(nm, 'dsh-dafeiyu-life')
  fs.mkdirSync(whale, { recursive: true }); fs.mkdirSync(feiyu, { recursive: true })
  putJson(path.join(whale, 'package.json'), { name: 'dsh-bili-whale', version: '1.1.0' })
  putJson(path.join(feiyu, 'package.json'), { name: 'dsh-dafeiyu-life', version: '2.8.6' })
  fs.writeFileSync(path.join(whale, 'index.js'), "const bridge = 'bili-account-bridge'\n")
  fs.writeFileSync(path.join(feiyu, 'index.js'), "export const x = 1\n")
  putJson(path.join(root, 'package.json'), { dsh: { profile: { bundles: ['dsh-bili-whale', 'dsh-dafeiyu-life'] } } })
  fs.writeFileSync(path.join(root, 'cordis.patch.yml'), [
    '- id: dsh-bili-whale',
    '  disabled: true',
    '- name: dsh-dafeiyu-life',
    '  disabled: false',
    '- id: dafeiyu-life',
    '  disabled: true',
    '',
  ].join('\n'))

  // 显式环境变量优先且与 profiles 扫描去重。
  assert.deepEqual(profileRoots(h.paths.dshHome).map((x) => path.basename(x)), ['desktop'])
  process.env.DSH_PROFILE_NODE_MODULES = nm
  assert.equal(profileRoots(h.paths.dshHome)[0], path.resolve(root))
  assert.equal(profileRoots(h.paths.dshHome).length, 1)
  delete process.env.DSH_PROFILE_NODE_MODULES
  assert.equal(readProfileBundles(root).has('dsh-bili-whale'), true)
  assert.equal(readProfileBundles(path.join(h.paths.dshHome, 'profiles', 'none')), null)

  let d = detectHosts(h.paths.dshHome, { force: true })
  assert.equal(d.hosts.whale.present, true)
  assert.equal(d.hosts.whale.installed, true)
  assert.equal(d.hosts.whale.version, '1.1.0')
  assert.equal(d.hosts.whale.bridgeAware, true)
  assert.equal(d.hosts.whale.profile, 'desktop')
  assert.equal(d.hosts.whale.listed, true)
  assert.equal(d.hosts.whale.disabledByPatch, true)
  assert.equal(d.hosts.whale.enabled, false)
  assert.equal(d.hosts.whale.status, 'disabled')
  assert.equal(d.hosts.dafeiyu.version, '2.8.6')
  assert.equal(d.hosts.dafeiyu.bridgeAware, false)
  assert.equal(d.hosts.dafeiyu.listed, true)
  // 同一插件的多个 id/name 行按最后一条 disabled 生效。
  assert.equal(d.hosts.dafeiyu.disabledByPatch, true)
  assert.equal(d.hosts.dafeiyu.enabled, false)

  fs.appendFileSync(path.join(root, 'cordis.patch.yml'), [
    '- id: dsh-bili-whale',
    '  disabled: false',
    '- name: dsh-dafeiyu-life',
    '  disabled: false',
    '- id: dafeiyu-life',
    '  disabled: false',
    '',
  ].join('\n'))
  d = detectHosts(h.paths.dshHome, { force: true })
  assert.equal(d.hosts.whale.enabled, true)
  assert.equal(d.hosts.whale.status, 'enabled')
  assert.equal(d.hosts.dafeiyu.enabled, true)
  assert.equal(d.hosts.dafeiyu.status, 'enabled')

  // 包在 node_modules 里但不在 bundles 清单，仍是未启用。
  putJson(path.join(root, 'package.json'), { dsh: { profile: { bundles: ['dsh-bili-whale'] } } })
  d = detectHosts(h.paths.dshHome, { force: true })
  assert.equal(d.hosts.dafeiyu.present, true)
  assert.equal(d.hosts.dafeiyu.listed, false)
  assert.equal(d.hosts.dafeiyu.enabled, false)
  assert.equal(d.hosts.dafeiyu.status, 'disabled')

  fs.rmSync(whale, { recursive: true, force: true })
  d = detectHosts(h.paths.dshHome, { force: true })
  assert.equal(d.hosts.whale.present, false)
  assert.equal(d.hosts.whale.installed, false)
  assert.equal(d.hosts.whale.enabled, false)
  assert.equal(d.hosts.whale.status, 'missing')
})
