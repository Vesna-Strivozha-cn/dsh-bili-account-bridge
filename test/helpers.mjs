import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolvePaths } from '../lib/paths.mjs'

/** 每个用例独立的家目录，不碰真实账号文件。 */
export function makeHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-bridge-test-'))
  const env = { ...process.env, USERPROFILE: root, HOME: root, DSH_HOME: path.join(root, '.dsh'), BILI_BRIDGE_HOME: path.join(root, '.dsh', 'bili-account-bridge') }
  delete env.BILI_DAFEIYU_CREDENTIALS
  delete env.BILI_DAFEIYU_BINDING
  delete env.BILI_WHALE_CREDENTIALS
  delete env.BILI_WHALE_HOME
  const paths = resolvePaths(env)
  for (const dir of [paths.dir, path.dirname(paths.whale), paths.dafeiyuDir]) fs.mkdirSync(dir, { recursive: true })
  return { root, env, paths, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }
}

export function putJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

/** sessdata 编码核验结果：sess-<uid>-<variant>。bad 开头代表失效。 */
export const testVerify = async (cookie) => {
  const parts = String(cookie?.sessdata || '').split('-')
  if (parts[0] !== 'sess' || !/^[1-9]\d{0,18}$/.test(parts[1] || '')) {
    return { ok: false, code: 'expired', message: '登录态已失效' }
  }
  const uid = parts[1]
  return { ok: true, uid, uname: '测试用户' + uid }
}

export function cookieFor(uid, variant = 'a') {
  return { sessdata: `sess-${uid}-${variant}`, bili_jct: `jct-${uid}-${variant}`, buvid3: `buv-${uid}` }
}

export function writeWhale(paths, uid, { variant = 'w', withUid = true } = {}) {
  putJson(paths.whale, { ...cookieFor(uid, variant), ...(withUid ? { dedeuserid: String(uid) } : {}) })
}

export function writeFeiyu(paths, uid, { variant = 'f', withUid = true } = {}) {
  putJson(paths.dafeiyu, { ...cookieFor(uid, variant), ...(withUid ? { dedeuserid: String(uid) } : {}) })
}

export const CHARACTER_ID = '123e4567-e89b-42d3-a456-426614174000'

/** 大肥鱼 2.8.6 形状的完整账本 + 角色身份。 */
export function seedFeiyuLedger(paths, { uid = '10001', reviewRequired = false, restartRequired = false, character = null } = {}) {
  const identity = character || { version: 1, id: CHARACTER_ID, createdAt: 1 }
  putJson(path.join(paths.dafeiyuDir, 'character-identity.json'), identity)
  const activeUid = uid ? String(uid) : ''
  return {
    version: 1,
    characterId: identity.id,
    createdAt: 1,
    activeUid,
    generation: activeUid ? 1 : 0,
    cutoverAt: 0,
    accounts: activeUid ? [{ uid: activeUid, boundAt: 1, kind: 'legacy-import' }] : [],
    reviewRequired,
    restartRequired,
    lastSwitchAt: 0,
    legacyUid: activeUid,
  }
}

export function seedReadyFeiyu(paths, opts = {}) {
  const { uid = '10001', variant = 'f' } = opts
  writeFeiyu(paths, uid, { variant })
  putJson(paths.binding, seedFeiyuLedger(paths, opts))
}
