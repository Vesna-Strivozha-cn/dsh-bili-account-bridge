import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 家目录 / DSH 家目录：与两个插件读同一套环境变量，保证指向同一批文件。 */
export const HOME = process.env.USERPROFILE || process.env.HOME || os.homedir()
export const DSH_HOME = process.env.DSH_HOME || path.join(HOME, '.dsh')

const LOCATION_POINTER = '.bili-duty-location-v1.json'
const MIGRATION_MARKER = '.bili-duty-migration-v1.json'

function inside(parent, child) {
  const rel = path.relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))
}

/** 与 dafeiyu 2.8.x 的 validateLocalDataPath 同一边界：本机绝对目录，路径上不许链接。 */
function localDir(raw, { allowMissing = false } = {}) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 420 || /[\x00-\x1f\x7f]/.test(raw)) {
    throw new Error('大肥鱼存储路径无效')
  }
  const input = raw.trim()
  if (!path.isAbsolute(input) || (process.platform === 'win32' && /^(?:\\\\|\\\\\?|\\\\\.)/.test(input))) {
    throw new Error('大肥鱼存储路径不是本机绝对目录')
  }
  const dir = path.resolve(input)
  const root = path.parse(dir).root
  if (dir === root) throw new Error('大肥鱼存储路径不能是磁盘根目录')
  let cur = dir
  while (cur !== root) {
    let st = null
    try { st = fs.lstatSync(cur) } catch (e) { if (e?.code !== 'ENOENT') throw e }
    if (st) {
      if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('大肥鱼存储路径包含链接或非目录节点')
    } else if (!allowMissing) throw new Error('大肥鱼存储目录不存在')
    cur = path.dirname(cur)
  }
  return dir
}

/**
 * 大肥鱼 2.8.6 的离线迁移指针在 DSH_HOME 下，指向新的数据目录。
 * 指针存在但任何一项验不过都必须报错：不能让桥回退到旧目录，跟宿主各写各的。
 */
export function resolveDafeiyuLocation({ env = process.env } = {}) {
  const home = env.USERPROFILE || env.HOME || os.homedir()
  const dshHome = env.DSH_HOME || path.join(home, '.dsh')
  const base = path.join(dshHome, 'bili-duty')
  const pointerPath = path.join(path.dirname(base), LOCATION_POINTER)
  const ok = (currentDir) => ({
    ok: true, relocated: currentDir !== base, defaultDir: base, currentDir, pointerPath, error: '',
  })
  try {
    let st
    try { st = fs.lstatSync(pointerPath) } catch (e) { if (e?.code === 'ENOENT') return ok(base); throw e }
    if (!st.isFile() || st.isSymbolicLink() || st.size > 4096) throw new Error('存储引导配置不安全')
    let row
    try { row = JSON.parse(fs.readFileSync(pointerPath, 'utf8')) } catch { throw new Error('存储引导配置损坏') }
    if (row?.version !== 1 || row.source !== base || typeof row.target !== 'string') {
      throw new Error('存储引导配置与当前 DSH 家目录不匹配')
    }
    const target = localDir(row.target)
    if (target === base || inside(base, target) || inside(target, base)) throw new Error('非法存储迁移目标')
    const markerPath = path.join(target, MIGRATION_MARKER)
    let ms
    try { ms = fs.lstatSync(markerPath) } catch { throw new Error('新数据目录缺少迁移凭据') }
    if (!ms.isFile() || ms.isSymbolicLink()) throw new Error('新数据目录迁移凭据不安全')
    let marker
    try { marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')) } catch { throw new Error('新数据目录迁移凭据不可读') }
    if (marker?.version !== 1 || marker.ok !== true || marker.source !== base || marker.target !== target || marker.nonce !== row.nonce) {
      throw new Error('新旧目录身份校验失败')
    }
    return ok(target)
  } catch (e) {
    return {
      ok: false, relocated: false, defaultDir: base, currentDir: '', pointerPath,
      error: String(e?.message || e),
    }
  }
}

/**
 * 所有落点集中在这里。测试与自检可以用 env 覆盖，生产环境就是默认值。
 *   whale   : 养鱼读它自己的 ~/.bili-ai/credentials.json
 *   dafeiyu : 大肥鱼读当前数据目录（默认 $DSH_HOME/bili-duty，可被 2.8.6 的迁移指针改到别处）
 *   binding : 大肥鱼的账号账本（activeUid 是"这台机器绑的是谁"的权威记录）
 */
export function resolvePaths(env = process.env) {
  const home = env.USERPROFILE || env.HOME || os.homedir()
  const dshHome = env.DSH_HOME || path.join(home, '.dsh')
  const dir = env.BILI_BRIDGE_HOME || path.join(dshHome, 'bili-account-bridge')
  const relocation = env.BILI_DAFEIYU_CREDENTIALS
    ? { ok: true, relocated: false, defaultDir: path.join(dshHome, 'bili-duty'), currentDir: path.dirname(env.BILI_DAFEIYU_CREDENTIALS), pointerPath: '', error: '', overridden: true }
    : resolveDafeiyuLocation({ env })
  const dafeiyuDir = relocation.currentDir || relocation.defaultDir
  const dafeiyu = env.BILI_DAFEIYU_CREDENTIALS || path.join(dafeiyuDir, 'bili_credential.json')
  const binding = env.BILI_DAFEIYU_BINDING || (env.BILI_DAFEIYU_CREDENTIALS && relocation.overridden
    ? path.join(path.dirname(dafeiyu), 'account-binding.json')
    : path.join(dafeiyuDir, 'account-binding.json'))
  return {
    home,
    dshHome,
    dir,
    whale: env.BILI_WHALE_CREDENTIALS || path.join(home, '.bili-ai', 'credentials.json'),
    dafeiyu,
    dafeiyuDir,
    binding,
    relocation,
    store: path.join(dir, 'account.json'),
    config: path.join(dir, 'config.json'),
    state: path.join(dir, 'state.json'),
    events: path.join(dir, 'events.jsonl'),
    conflict: path.join(dir, 'conflict.json'),
    history: path.join(dir, 'history'),
  }
}
