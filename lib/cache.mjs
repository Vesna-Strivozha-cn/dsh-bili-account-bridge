import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './store.mjs'

/**
 * 桥自己的本地缓存 / 日志目录。
 *   decisions-YYYY-MM-DD.jsonl —— 每次判定（分流、试句）留一行，方便回头查为什么这么分。
 *   claims.json               —— 桥内抢单（同一件事只让一边接手）。
 *   sweep.json                —— 最近一次清理的时间与结果。
 *
 * 目录与保留时长都可在设置页改；清理只在「插件启动」时自动跑一次（用户要求以启动时间为基准），
 * 另外留一个手动清理按钮。这里只删自己命名的 decisions-*.jsonl，不碰目录里别的东西。
 */
export const DEFAULT_RETENTION_DAYS = 7
export const MAX_RETENTION_DAYS = 3650
export const DAY_MS = 24 * 60 * 60 * 1000
const DECISION_RE = /^decisions-\d{4}-\d{2}-\d{2}\.jsonl$/
const MAX_FILE_BYTES = 2 * 1024 * 1024
const MAX_TOTAL_BYTES = 24 * 1024 * 1024

/** 目录：配置为空就用 <桥数据目录>/cache；相对路径按桥数据目录解析。 */
export function cacheDirOf(paths, cfg) {
  const raw = String((cfg && cfg.storage && cfg.storage.dir) || '').trim()
  if (!raw) return path.join(paths.dir, 'cache')
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(paths.dir, raw)
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function dayStamp(now = Date.now()) {
  const d = new Date(now)
  const p = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
}

export function decisionsFile(dir, now = Date.now()) {
  return path.join(dir, 'decisions-' + dayStamp(now) + '.jsonl')
}

/** 追加一行判定记录；单文件超 2MB 时只留最近 500 行，避免无限长。 */
export function appendDecision(dir, entry, { now = Date.now() } = {}) {
  try {
    ensureDir(dir)
    const file = decisionsFile(dir, now)
    try {
      const st = fs.statSync(file)
      if (st.size > MAX_FILE_BYTES) {
        const keep = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-500).join('\n')
        fs.writeFileSync(file, keep ? keep + '\n' : '')
      }
    } catch {}
    fs.appendFileSync(file, JSON.stringify({ at: now, ...entry }) + '\n')
    return true
  } catch { return false }
}

export function readDecisions(dir, limit = 50) {
  try {
    const files = fs.readdirSync(dir).filter((f) => DECISION_RE.test(f)).sort().reverse()
    const out = []
    for (const f of files) {
      const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean)
      for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
        try { out.push(JSON.parse(lines[i])) } catch {}
      }
      if (out.length >= limit) break
    }
    return out
  } catch { return [] }
}

/** 目录用量：只统计本插件会写的文件（decisions / claims / sweep），不递归乱翻。 */
export function usage(dir) {
  const out = { dir, files: 0, bytes: 0, decisions: 0, newestAt: 0 }
  try {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      let st
      try { st = fs.statSync(full) } catch { continue }
      if (!st.isFile()) continue
      if (!DECISION_RE.test(name) && name !== 'claims.json' && name !== 'sweep.json') continue
      out.files++
      out.bytes += st.size
      if (DECISION_RE.test(name)) out.decisions++
      if (st.mtimeMs > out.newestAt) out.newestAt = st.mtimeMs
    }
  } catch {}
  return out
}

export function readSweepState(dir) {
  return readJson(path.join(dir, 'sweep.json'))
}

/**
 * 清理：retentionDays <= 0 表示不自动删（只做体积兜底）。
 * 只删目录顶层的 decisions-*.jsonl，按文件修改时间与 now 比较。
 */
export function sweep(dir, { retentionDays = DEFAULT_RETENTION_DAYS, now = Date.now(), reason = 'startup' } = {}) {
  const removed = []
  let bytesBefore = 0
  try { ensureDir(dir) } catch {}
  try { bytesBefore = usage(dir).bytes } catch {}

  let names = []
  try { names = fs.readdirSync(dir).filter((n) => DECISION_RE.test(n)) } catch {}
  const cutoff = retentionDays > 0 ? now - retentionDays * DAY_MS : 0
  for (const name of names) {
    const full = path.join(dir, name)
    try {
      const st = fs.statSync(full)
      if (cutoff > 0 && st.mtimeMs < cutoff) { fs.unlinkSync(full); removed.push(name) }
    } catch {}
  }

  // 体积兜底：超过 24MB 时从最旧的判定文件开始删，保留时长设 0 也仍然生效。
  const cap = () => usage(dir).bytes
  if (cap() > MAX_TOTAL_BYTES) {
    const left = fs.readdirSync(dir).filter((n) => DECISION_RE.test(n)).sort()
    for (const name of left) {
      if (cap() <= MAX_TOTAL_BYTES) break
      try { fs.unlinkSync(path.join(dir, name)); removed.push(name) } catch {}
    }
  }

  const report = {
    at: now,
    reason,
    dir,
    retentionDays,
    cutoffAt: cutoff || 0,
    removed,
    removedCount: removed.length,
    bytesBefore,
    bytesAfter: usage(dir).bytes,
  }
  try { writeJsonAtomic(path.join(dir, 'sweep.json'), report) } catch {}
  return report
}
