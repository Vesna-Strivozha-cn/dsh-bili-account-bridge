/**
 * lib/perm.mjs —— 把"只有我能读"真正落到 Windows ACL 上。
 * ============================================================================
 * 0.1.6 修的：0.1.5 写完凭据只做 chmod(0o600)。在 Windows 上 Node 的 chmod
 * 只动"只读"位，NTFS ACL 一点没变 —— 覆盖写之后文件仍是继承权限，别的账户可读。
 * 两个宿主插件都是自己用 icacls 收权的（养鱼 lib/credentials.js 的 protectCredentials、
 * 大肥鱼 lib/login.mjs 的 hardenPerms），桥覆盖写时把它们的成果冲掉了。
 * 这里照抄同一套：whoami 拿 SID → icacls /inheritance:r /grant:r *SID:(F)。
 * 非 Windows 仍然 chmod 0600。任何失败都只记录、不抛（写文件本身已经成功了）。
 * ============================================================================
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

let cachedSid = null

export function currentUserSid({ timeout = 5000 } = {}) {
  if (process.platform !== 'win32') return ''
  if (cachedSid) return cachedSid
  try {
    const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
    const out = execFileSync(path.join(system, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], {
      encoding: 'utf8', windowsHide: true, timeout,
    })
    const m = out.match(/S-1-\d+(?:-\d+)+/)
    if (m) cachedSid = m[0]
  } catch { /* 拿不到 SID 就退到 chmod */ }
  return cachedSid || ''
}

/**
 * 给一个文件收权。返回 { ok, mode, error }，永不抛。
 * mode: 'acl'（Windows 真收到当前用户）| 'posix'（chmod 0600）| 'degraded'（都没成）
 */
export function hardenFile(file, { log = () => {} } = {}) {
  if (process.platform !== 'win32') {
    try { fs.chmodSync(file, 0o600); return { ok: true, mode: 'posix' } }
    catch (e) { return { ok: false, mode: 'posix', error: String(e?.message || e) } }
  }
  const sid = currentUserSid()
  if (!sid) {
    try { fs.chmodSync(file, 0o600) } catch {}
    return { ok: false, mode: 'degraded', error: 'no-sid' }
  }
  try {
    const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
    execFileSync(path.join(system, 'icacls.exe'), [file, '/inheritance:r', '/grant:r', '*' + sid + ':(F)', '/Q'], {
      encoding: 'utf8', windowsHide: true, timeout: 8000,
    })
    return { ok: true, mode: 'acl' }
  } catch (e) {
    log('ACL 收权失败（文件已写，权限仍是继承的）：' + String(e?.message || e))
    try { fs.chmodSync(file, 0o600) } catch {}
    return { ok: false, mode: 'degraded', error: String(e?.message || e) }
  }
}
