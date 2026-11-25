#!/usr/bin/env node
/**
 * 0.1.6 自检：宿主探测 + 宿主安全闸 + "闸门优先于 force"的语义。
 * 全程临时目录，不碰真实凭据，也不真的跑 icacls（paths 都在 tmp 下）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolvePaths } from '../lib/paths.mjs'
import { detectHosts, readGuards, describeGuards } from '../lib/hosts.mjs'
import { createReconciler } from '../lib/reconciler.mjs'

let failed = 0
const ok = (cond, name, extra) => {
  if (cond) console.log('  ✓ ' + name)
  else { failed++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')) }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-bridge-compat-'))
const dshHome = path.join(root, '.dsh')
const paths = resolvePaths({ USERPROFILE: root, DSH_HOME: dshHome, BILI_BRIDGE_HOME: path.join(dshHome, 'bili-account-bridge') })
const put = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 2)) }

console.log('\n[宿主探测]')
{
  const whaleDir = path.join(dshHome, 'profiles', 'desktop', 'node_modules', 'dsh-bili-whale')
  const feiyuDir = path.join(dshHome, 'profiles', 'desktop', 'node_modules', 'dsh-dafeiyu-life')
  put(path.join(whaleDir, 'package.json'), { name: 'dsh-bili-whale', version: '0.4.6' })
  fs.mkdirSync(path.join(whaleDir, 'lib'), { recursive: true })
  fs.writeFileSync(path.join(whaleDir, 'lib', 'gate.mjs'), "export const f = 'gate-lexicon'\n")
  put(path.join(feiyuDir, 'package.json'), { name: 'dsh-dafeiyu-life', version: '2.8.0' })
  fs.mkdirSync(path.join(feiyuDir, 'lib'), { recursive: true })
  fs.writeFileSync(path.join(feiyuDir, 'lib', 'x.mjs'), 'export const y = 1\n')

  const hosts = detectHosts(dshHome, { force: true })
  ok(hosts.hosts.whale.present && hosts.hosts.whale.version === '0.4.6', '读到养鱼版本 0.4.6', hosts.hosts.whale.version)
  ok(hosts.hosts.whale.bridgeAware === true, '养鱼源码里有桥的契约 → 标记已接入')
  ok(hosts.hosts.dafeiyu.present && hosts.hosts.dafeiyu.version === '2.8.0', '读到大肥鱼版本 2.8.0')
  ok(hosts.hosts.dafeiyu.bridgeAware === false, '大肥鱼源码里没有契约 → 标记未接入')
  ok(hosts.anyAware === true, 'anyAware = true')
  const cached = detectHosts(dshHome)
  ok(cached.at === hosts.at, '第二次读走 60 秒缓存')
}

console.log('\n[宿主安全闸]')
{
  put(path.join(root, '.bili-ai', 'pending-replies.json'), { items: [{ id: 'd1' }, { id: 'd2' }] })
  put(path.join(dshHome, 'bili-duty', 'restore-freeze.json'), { reviewRequired: true })
  put(path.join(dshHome, 'bili-duty', 'account-login-pending.json'), { uid: '1' })
  const g = readGuards(paths)
  ok(g.whalePending === 2, '数到 2 条待审草稿', g.whalePending)
  ok(g.blockers.some((b) => b.kind === 'whale-pending-drafts'), '待审草稿 → blocker')
  ok(g.dafeiyuFrozen === true && g.blockers.some((b) => b.kind === 'dafeiyu-frozen'), '冷恢复冻结 → blocker')
  ok(g.blockers.some((b) => b.kind === 'dafeiyu-login-pending'), '待确认换号 → blocker')
  put(paths.dafeiyu, { sessdata: 's', bili_jct: 'j', buvid3: 'b', dedeuserid: '3747582325034677' })
  put(paths.binding, { activeUid: '514624883', generation: 1 })
  const g2 = readGuards(paths)
  ok(g2.notes.some((n) => n.kind === 'ledger-uid-mismatch'), '账本 uid 与凭据不一致 → note')
  ok(/待审草稿/.test(describeGuards(g)), '摘要里有人话')
}

console.log('\n[闸门优先于 force]')
{
  // 干净的临时世界：清掉 pending/freeze/login-pending，只留"大肥鱼账本 uid 不一致"的提示。
  for (const f of ['pending-replies.json']) fs.rmSync(path.join(root, '.bili-ai', f), { force: true })
  fs.rmSync(path.join(dshHome, 'bili-duty', 'restore-freeze.json'), { force: true })
  fs.rmSync(path.join(dshHome, 'bili-duty', 'account-login-pending.json'), { force: true })
  const uid = '3747582325034677'
  const cookie = { sessdata: 'S'.repeat(40), bili_jct: 'J'.repeat(32), buvid3: 'BUV', dedeuserid: uid }
  put(paths.whale, cookie)
  put(paths.binding, { activeUid: uid, generation: 2 })
  const verify = async () => ({ ok: true, uid, uname: '达妮卡', at: Date.now() })
  const rec = createReconciler({ paths, verify, log: () => {} })

  // 1) 大肥鱼被冻结时，即便 force 也不能写它。
  put(path.join(dshHome, 'bili-duty', 'restore-freeze.json'), { reviewRequired: true })
  const s1 = await rec.tick({ force: true })
  ok(JSON.parse(fs.readFileSync(paths.dafeiyu, 'utf8')).sessdata === 's', '冻结期间大肥鱼的凭据一个字节都没动')
  ok(s1.guards && s1.guards.blockers.some((b) => b.kind === 'dafeiyu-frozen'), '状态里带着 blocker')

  // 2) 解冻后能正常铺开。
  fs.rmSync(path.join(dshHome, 'bili-duty', 'restore-freeze.json'), { force: true })
  const s2 = await rec.tick({ force: true })
  ok(fs.existsSync(paths.dafeiyu), '解冻后写进去了')
  ok(s2.status === 'adopted' || s2.status === 'ok' || s2.status === 'healed', '状态正常推进：' + s2.status, s2.status)
  const written = JSON.parse(fs.readFileSync(paths.dafeiyu, 'utf8'))
  ok(written.dedeuserid === uid && written.sessdata === cookie.sessdata, '写进去的是同一份登录态')

  // 3) 养鱼有待审草稿时，反方向也不写。
  put(path.join(root, '.bili-ai', 'pending-replies.json'), { items: [{ id: 'x' }] })
  fs.rmSync(paths.whale, { force: true })
  const s3 = await rec.tick({ force: true })
  ok(!fs.existsSync(paths.whale), '养鱼有待审草稿时没被覆盖')
  ok(s3.guards.blockers.some((b) => b.kind === 'whale-pending-drafts'), '状态里带着养鱼 blocker')
  ok(!/whale-pending-drafts/.test(s3.message), '提示语用中文而不是内部 reason', s3.message)
}

console.log(failed ? '\n✗ ' + failed + ' 个断言失败' : '\n✓ 全部通过')
process.exit(failed ? 1 : 0)
