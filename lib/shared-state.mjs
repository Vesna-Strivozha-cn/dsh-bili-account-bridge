import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic, acquireLock } from './store.mjs'

/**
 * 桥自己的共用运行时状态（不是宿主的私密账本）。
 *
 * 单一文件 state.json：暂停开关、最近一次对齐结果、最近一次分选都从这读/写。
 * - 每次写递增 revision，方便 UI 判断是否过期；
 * - 文件锁内重读再改，避免 HTTP 与定时 tick 互相覆盖；
 * - 只含桥自己的元数据，不含 cookie，所以可以安全显示给设置页。
 */
export const STATE_SCHEMA = 'bili-bridge-state/2'

/** 最近一次分选只记录去向与依据；旧 state 里的 mode 等字段在读入时丢弃。 */
function publicSelection(raw) {
  if (!raw || typeof raw !== 'object') return null
  const out = {}
  for (const key of ['at', 'selected', 'decision', 'reason', 'ruleId', 'textLength']) {
    if (raw[key] !== undefined) out[key] = raw[key]
  }
  return out
}

/** 对外和落盘只保留账号元数据；cookie 永远只留在宿主自己的凭据文件中。 */
export function publicCanonical(raw) {
  if (!raw || typeof raw !== 'object') return null
  const out = {}
  for (const key of ['version', 'uid', 'uname', 'fingerprint', 'generation', 'updatedAt', 'verifiedAt', 'source']) {
    if (raw[key] !== undefined) out[key] = raw[key]
  }
  return out
}

export function defaultState() {
  return {
    schema: STATE_SCHEMA,
    revision: 0,
    updatedAt: 0,
    sync: { paused: false, pausedAt: 0 },
    tick: null,
    lastSelection: null,
  }
}

function normalizeState(raw) {
  const d = defaultState()
  if (!raw || typeof raw !== 'object' || raw.schema !== STATE_SCHEMA) return d
  const r = Number(raw.revision)
  let tick = raw.tick && typeof raw.tick === 'object' ? { ...raw.tick } : null
  if (tick && tick.canonical) tick.canonical = publicCanonical(tick.canonical)
  return {
    schema: STATE_SCHEMA,
    revision: Number.isFinite(r) && r >= 0 ? Math.trunc(r) : 0,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
    sync: raw.sync && typeof raw.sync === 'object'
      ? { paused: raw.sync.paused === true, pausedAt: Number(raw.sync.pausedAt) || 0 }
      : { paused: false, pausedAt: 0 },
    tick,
    lastSelection: publicSelection(raw.lastSelection),
  }
}

function readState(file) {
  return normalizeState(readJson(file))
}

function mutate(file, fn) {
  const release = acquireLock(file + '.lock', { staleMs: 15000 })
  if (!release) throw new Error('state.json 正被其他写入占用')
  try {
    const cur = readState(file)
    const before = JSON.stringify(cur)
    const changed = fn(cur)
    // 锁内重读后内容没变（例如并发重复暂停）= 不递增 revision、不落盘。
    if (JSON.stringify(changed === undefined ? cur : changed) === before) return cur
    const next = normalizeState(changed)
    next.revision = cur.revision + 1
    next.updatedAt = Date.now()
    writeJsonAtomic(file, next)
    return next
  } finally {
    release()
  }
}

export function createSharedState(paths, { now = Date.now } = {}) {
  const file = paths.state || path.join(paths.dir, 'state.json')
  try {
    const raw = readJson(file)
    if (raw?.tick?.canonical?.cookie || raw?.lastSelection?.mode !== undefined) writeJsonAtomic(file, normalizeState(raw))
  } catch {}
  const read = () => readState(file)
  return {
    file,
    get: read,
    getPaused() { return read().sync.paused === true },
    setPaused(paused, reason = 'manual') {
      const want = paused === true
      const current = read()
      if (current.sync.paused === want) return current
      return mutate(file, (s) => {
        if (s.sync.paused === want) return s
        s.sync = { paused: want, pausedAt: want ? now() : 0 }
        if (s.tick) s.tick = { ...s.tick, paused: want, status: want ? 'paused' : 'pending', message: want ? '桥已暂停：不自动写登录态' : '桥已恢复：等待下一次检查' }
        return s
      })
    },
    saveTick(snapshot, reason = 'tick') {
      return mutate(file, (s) => {
        const tick = s.sync.paused === true
          ? { ...snapshot, paused: true, status: 'paused', message: '桥已暂停：不自动写登录态', recordedAt: now(), reason }
          : { ...snapshot, paused: false, recordedAt: now(), reason }
        s.tick = { ...tick, stateRevision: s.revision + 1 }
        return s
      })
    },
    saveSelection(decision) {
      const slim = {
        at: decision?.at || now(),
        selected: decision?.selected || null,
        decision: decision?.decision || '',
        reason: decision?.reason?.code || '',
        ruleId: decision?.reason?.ruleId || '',
        textLength: decision?.textLength || 0,
      }
      return mutate(file, (s) => { s.lastSelection = slim; return s })
    },
    /** 只更新内存能拿到的最新心跳；不改变暂停状态。 */
    touch() {
      try {
        if (!fs.existsSync(file)) { writeJsonAtomic(file, defaultState()); return true }
      } catch {}
      return false
    },
  }
}
