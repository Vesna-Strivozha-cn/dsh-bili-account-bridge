import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic, acquireLock } from './store.mjs'

/**
 * 桥内抢单：同一件事（一条评论 / 一条私信 / 一段文本的键）只让一边接手。
 * 宿主插件目前不调桥，所以这是"桥自己能提供"的互斥能力：谁先 claim 成功谁做，
 * 另一边拿到 claimed:false + 持有人，可据此放弃，省一次重复回复。
 * 记录落 <缓存目录>/claims.json，带 TTL（默认 10 分钟），过期自动可再抢。
 */
export const DEFAULT_TTL_MS = 10 * 60 * 1000
const MAX_CLAIMS = 500

export function claimsFile(dir) {
  return path.join(dir, 'claims.json')
}

/** 键可能是评论 rpid、私信 id，也可能是整段文本；超长或含特殊字符就取哈希。 */
export function claimKey(key) {
  const raw = String(key == null ? '' : key).trim()
  if (!raw) return ''
  if (raw.length <= 64 && /^[\w:.\-]+$/.test(raw)) return raw
  return 'h:' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32)
}

function prune(map, now) {
  for (const k of Object.keys(map)) {
    const v = map[k]
    if (!v || typeof v !== 'object' || !(Number(v.expiresAt) > now)) delete map[k]
  }
  return map
}

export function listClaims(dir, { now = Date.now() } = {}) {
  const db = readJson(claimsFile(dir)) || {}
  const map = db.claims && typeof db.claims === 'object' ? db.claims : {}
  prune(map, now)
  return Object.entries(map).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.at - a.at)
}

export function claim(dir, { key, side, ttlMs = DEFAULT_TTL_MS, now = Date.now() } = {}) {
  const id = claimKey(key)
  if (!id) return { ok: false, error: 'key 不能为空' }
  if (side !== 'whale' && side !== 'dafeiyu') return { ok: false, error: 'side 只能是 whale 或 dafeiyu' }
  const ttl = Math.min(Math.max(Number(ttlMs) || DEFAULT_TTL_MS, 5000), 24 * 60 * 60 * 1000)
  const file = claimsFile(dir)
  fs.mkdirSync(dir, { recursive: true })
  const lock = acquireLock(file + '.lock', { staleMs: 5000 })
  if (!lock) return { ok: false, error: '抢单记录正被另一个进程写入，稍后再试' }
  try {
    const db = readJson(file) || {}
    const map = db.claims && typeof db.claims === 'object' ? db.claims : {}
    prune(map, now)
    const cur = map[id]
    if (cur) {
      if (cur.side === side) {
        cur.at = now
        cur.expiresAt = now + ttl
        writeJsonAtomic(file, { version: 1, claims: map })
        return { ok: true, claimed: true, renewed: true, key: id, holder: { ...cur } }
      }
      return { ok: true, claimed: false, key: id, holder: { ...cur } }
    }
    const holder = { side, at: now, expiresAt: now + ttl }
    map[id] = holder
    const keys = Object.keys(map)
    if (keys.length > MAX_CLAIMS) {
      keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0))
      for (const k of keys.slice(0, keys.length - MAX_CLAIMS)) delete map[k]
    }
    writeJsonAtomic(file, { version: 1, claims: map })
    return { ok: true, claimed: true, key: id, holder: { ...holder } }
  } finally {
    lock()
  }
}

export function releaseClaim(dir, { key, side } = {}) {
  const id = claimKey(key)
  if (!id) return { ok: false, error: 'key 不能为空' }
  const file = claimsFile(dir)
  const db = readJson(file) || {}
  const map = db.claims && typeof db.claims === 'object' ? db.claims : {}
  const cur = map[id]
  if (!cur) return { ok: true, released: false }
  if (side && cur.side !== side) return { ok: false, error: '抢单人不是这一侧，不能释放' }
  delete map[id]
  writeJsonAtomic(file, { version: 1, claims: map })
  return { ok: true, released: true }
}
