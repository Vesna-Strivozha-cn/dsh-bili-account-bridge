import fs from 'node:fs'
import path from 'node:path'
import { normalizeSelection, SELECTION_DEFAULTS } from './selection.mjs'

/** 0.2.0 配置：分选只保留开关、默认去向与大小写，不再保存规则或处理方式。 */
export const CONFIG_VERSION = 3

export const DEFAULT_CONFIG = Object.freeze({
  version: CONFIG_VERSION,
  selection: { ...SELECTION_DEFAULTS },
  storage: { dir: '', retentionDays: 7 },
  uiStyle: 'native',
  showInSettings: true,
  showInSidebar: true,
  showInPluginsTab: false,
})

function cleanStorage(src) {
  const s = src && typeof src === 'object' ? src : {}
  const dir = typeof s.dir === 'string' ? s.dir.trim().slice(0, 1000) : ''
  const days = Number(s.retentionDays)
  return { dir, retentionDays: Number.isFinite(days) ? Math.max(0, Math.min(3650, Math.round(days))) : 7 }
}
const styleOf = (v) => v === 'classic' ? 'classic' : 'native'
const placement = (raw, key, fallback) => typeof raw[key] === 'boolean' ? raw[key] : fallback

export function normalizeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const selection = normalizeSelection(r.selection && typeof r.selection === 'object' ? r.selection : SELECTION_DEFAULTS)
  const cfg = {
    version: CONFIG_VERSION,
    selection,
    storage: cleanStorage(r.storage),
    uiStyle: styleOf(r.uiStyle),
    showInSettings: placement(r, 'showInSettings', true),
    showInSidebar: placement(r, 'showInSidebar', true),
    showInPluginsTab: placement(r, 'showInPluginsTab', false),
  }
  // 全关就没有入口能再打开：至少保留设置页。
  if (!cfg.showInSettings && !cfg.showInSidebar && !cfg.showInPluginsTab) cfg.showInSidebar = true
  return cfg
}

export function loadConfig(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    const migrated = Number(raw?.version) !== CONFIG_VERSION
    return { config: normalizeConfig(raw), error: '', migrated }
  } catch (e) {
    return { config: normalizeConfig(DEFAULT_CONFIG), error: String((e && e.message) || e), migrated: false }
  }
}

export function saveConfig(file, cfg) {
  const clean = normalizeConfig(cfg)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp'
  const fd = fs.openSync(tmp, 'w')
  try { fs.writeFileSync(fd, JSON.stringify(clean, null, 2) + '\n'); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  try { fs.renameSync(tmp, file); try { fs.chmodSync(file, 0o600) } catch {} }
  catch (e) { try { fs.unlinkSync(tmp) } catch {}; throw e }
  return clean
}

/**
 * patchConfig(cfg, patch) —— 只接受有实际作用的字段。
 * 返回抛出 Error（由 HTTP 路由转 400），不会写入调用方传来的对象。
 */
export function patchConfig(cfg, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('patch 必须是对象')
  const next = JSON.parse(JSON.stringify(normalizeConfig(cfg)))
  if (patch.selection !== undefined) {
    if (!patch.selection || typeof patch.selection !== 'object') throw new Error('selection 必须是对象')
    const allowed = new Set(['enabled', 'defaultTarget', 'caseInsensitive'])
    for (const key of Object.keys(patch.selection)) {
      if (!allowed.has(key)) throw new Error('selection.' + key + ' 已移除：分选只按统一词库决定去向')
    }
    if (patch.selection.enabled !== undefined && typeof patch.selection.enabled !== 'boolean') throw new Error('selection.enabled 必须是布尔值')
    if (patch.selection.caseInsensitive !== undefined && typeof patch.selection.caseInsensitive !== 'boolean') throw new Error('selection.caseInsensitive 必须是布尔值')
    next.selection = normalizeSelection({ ...next.selection, ...patch.selection })
  }
  if (patch.storage !== undefined) {
    if (!patch.storage || typeof patch.storage !== 'object') throw new Error('storage 必须是对象')
    next.storage = cleanStorage({ ...next.storage, ...patch.storage })
  }
  if (patch.uiStyle !== undefined) {
    if (!['native', 'classic'].includes(patch.uiStyle)) throw new Error('uiStyle 只能是 native 或 classic')
    next.uiStyle = patch.uiStyle
  }
  for (const key of ['showInSettings', 'showInSidebar', 'showInPluginsTab']) {
    if (patch[key] !== undefined) {
      if (typeof patch[key] !== 'boolean') throw new Error(key + ' 必须是布尔值')
      next[key] = patch[key]
    }
  }
  if (!next.showInSettings && !next.showInSidebar && !next.showInPluginsTab) throw new Error('至少保留一个插件入口')
  return normalizeConfig(next)
}
