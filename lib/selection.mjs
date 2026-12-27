/**
 * B站桥 0.2.0 —— 唯一的分选模型。
 *
 * 规则和词都住在词库里：
 *   - kind: "rule" 按 priority 匹配，命中后交给 target；
 *   - kind: "word" 按两侧命中词数决定去向；
 *   - 都不命中时使用 defaultTarget。
 *
 * 分选只决定「交给哪一侧」，不设置处理方式。最新的大肥鱼和养鱼没有接收
 * action / reply / both 的接口，桥也不假装宿主已经放行。
 */

export const SIDES = ['whale', 'dafeiyu']
export const CHANNELS = ['dm', 'comment', 'dynamic', 'live', 'other']
export const SENDERS = ['owner', 'other', 'unknown']
export const TARGETS = [...SIDES, 'none']
export const LEXICON_VERSION = 4

export const SELECTION_DEFAULTS = Object.freeze({
  enabled: true,
  defaultTarget: 'dafeiyu',
  caseInsensitive: true,
})

const WORD = (id, word, side) => Object.freeze({ id, kind: 'word', word, side })

export const DEFAULT_LEXICON = Object.freeze({
  version: LEXICON_VERSION,
  entries: Object.freeze([
    WORD('seed-run-once', '跑一次', 'whale'),
    WORD('seed-run-next', '下一个', 'whale'),
    WORD('seed-install', '安装', 'whale'),
    WORD('seed-download', '下载', 'whale'),
    WORD('seed-close', '关闭', 'whale'),
    WORD('seed-install-soft', '装一下', 'whale'),
    WORD('seed-complete', '整一个', 'whale'),
    WORD('seed-run-now', '立刻进行', 'whale'),
  ]),
})

const clip = (s, n = 2000) => String(s == null ? '' : s).slice(0, n)
const str = (v) => typeof v === 'string' ? clip(v.trim(), 240) : ''
const lower = (s) => String(s).toLowerCase()

function idFor(seed) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) }
  return 'rule-' + (h >>> 0).toString(36)
}

/** 规范化一条规则。输出只含规则字段，不携带 mode 或未知旧字段。 */
export function normalizeRule(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null
  const when = raw.when && typeof raw.when === 'object' ? raw.when : {}
  const prefix = str(when.prefix)
  const list = (value) => (Array.isArray(value) ? value : []).map(str).filter(Boolean).slice(0, 40)
  const contains = list(when.contains)
  const excludes = list(when.excludes)
  const channels = [...new Set((Array.isArray(when.channels) ? when.channels : []).filter((c) => CHANNELS.includes(c)))]
  const sender = SENDERS.includes(when.sender) && when.sender !== 'unknown' ? when.sender : ''
  // excludes 只是收窄条件；只写排除词的规则会命中所有其它文本，不算有效规则。
  if (!prefix && !contains.length && !channels.length && !sender) return null
  const target = TARGETS.includes(raw.target) ? raw.target : ''
  if (!target) return null
  const priority = Number.isFinite(Number(raw.priority)) ? Math.max(-1000, Math.min(1000, Math.trunc(Number(raw.priority)))) : 0
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(raw.id)
    ? raw.id
    : idFor([prefix, contains.join('|'), excludes.join('|'), channels.join('|'), sender, target, index].join(';'))
  return {
    id,
    kind: 'rule',
    enabled: raw.enabled !== false,
    priority,
    when: { prefix, contains, excludes, channels, sender },
    target,
    note: str(raw.note),
  }
}

/** 规范化一个词。词只有归属，没有权重、阈值之分。 */
export function normalizeWord(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null
  const word = clip(String(raw.word ?? '').trim(), 64)
  if (word.length < 2 || !SIDES.includes(raw.side)) return null
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(raw.id) ? raw.id : 'lex-' + (index + 1)
  return { id, kind: 'word', word, side: raw.side }
}

/** 词库唯一规范形态：version 4，普通词与规则都带 kind 与唯一 id。 */
export function normalizeLexicon(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const seenIds = new Set()
  const seen = new Set()
  const entries = []
  const uniqueId = (base) => {
    let id = base
    let n = 2
    while (seenIds.has(lower(id))) id = base + '-' + n++
    seenIds.add(lower(id))
    return id
  }
  for (let i = 0; i < (Array.isArray(r.entries) ? r.entries.length : 0) && entries.length < 500; i++) {
    const x = r.entries[i]
    if (!x || typeof x !== 'object') continue
    if (x.kind === 'rule') {
      const rule = normalizeRule(x, i)
      if (!rule) continue
      const entry = { ...rule, id: uniqueId(rule.id) }
      // 同功能规则只留一条；备注不是匹配条件。
      const key = 'rule|' + JSON.stringify([entry.enabled, entry.priority, entry.when, entry.target])
      if (seen.has(key)) continue
      seen.add(key)
      entries.push(entry)
      continue
    }
    // v3 的普通词没有 kind；读入一次后立即写入规范 v4（显式 kind:"word"）。
    if (x.kind !== 'word' && typeof x.word !== 'string') continue
    const word = normalizeWord(x, i)
    if (!word) continue
    const key = 'word|' + word.side + '|' + lower(word.word)
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({ ...word, id: uniqueId(word.id) })
  }
  return { version: LEXICON_VERSION, entries }
}

/** 去除 @、零宽字符并折叠空白；只用于词库，不改变原文长度。 */
export function normalizeText(input) {
  return clip(input, 8000)
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/(^|\s)@[\w\u4e00-\u9fff-]+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 单侧命中词数：最长优先、互不重叠；每命中一次记 1。 */
export function scoreSide(input, side, lexicon = DEFAULT_LEXICON) {
  if (!SIDES.includes(side)) return { side, score: 0, count: 0, hits: [] }
  const lex = normalizeLexicon(lexicon)
  const hay = lower(normalizeText(input))
  const candidates = lex.entries
    .filter((e) => e.kind === 'word' && e.side === side)
    .map((e) => ({ ...e, needle: lower(e.word) }))
    .sort((a, b) => b.needle.length - a.needle.length)
  const taken = []
  const hits = []
  for (const e of candidates) {
    let at = 0
    while ((at = hay.indexOf(e.needle, at)) !== -1) {
      const end = at + e.needle.length
      if (!taken.some(([a, b]) => at < b && end > a)) {
        const ch = e.needle[e.needle.length - 1]
        const aspect = e.needle.length <= 2 && /[了着过]$/.test(ch)
        if (!aspect) {
          taken.push([at, end])
          hits.push({ word: e.word, at })
        }
      }
      at = end
    }
  }
  hits.sort((a, b) => a.at - b.at)
  return { side, score: hits.length, count: hits.length, hits }
}

/** 选择侧和本侧规则共用的开关；未知旧字段在这里被丢弃。 */
export function normalizeSelection(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  return {
    enabled: r.enabled !== false,
    defaultTarget: TARGETS.includes(r.defaultTarget) ? r.defaultTarget : SELECTION_DEFAULTS.defaultTarget,
    caseInsensitive: r.caseInsensitive !== false,
  }
}

function ruleMatches(rule, text, ctx, caseInsensitive) {
  const w = rule.when
  if (w.channels.length && !w.channels.includes(ctx.channel)) return false
  if (w.sender && w.sender !== ctx.sender) return false
  const norm = (s) => caseInsensitive ? lower(s) : s
  const hay = norm(text)
  if (w.prefix && !hay.startsWith(norm(w.prefix))) return false
  for (const c of w.contains) if (!hay.includes(norm(c))) return false
  for (const c of w.excludes) if (hay.includes(norm(c))) return false
  return true
}

function reason(code, message, extra = {}) { return { code, message, ...extra } }

/**
 * decide(input, config, {lexicon, channel, sender, now})
 * 规则（priority 降序，同分按原顺序）→ 词库按命中词数多者 → 默认目标。
 * decision: route / silent(defaultTarget=none) / disabled / blocked(空文本)。
 */
export function decide(input, config, opts = {}) {
  const text = clip(typeof input === 'string' ? input : input?.text, 8000)
  const channel = CHANNELS.includes(opts.channel) ? opts.channel : 'dm'
  const sender = SENDERS.includes(opts.sender) ? opts.sender : 'unknown'
  const now = opts.now ?? Date.now()
  const selection = normalizeSelection(config?.selection ?? config)
  const lex = normalizeLexicon(opts.lexicon ?? config?.lexicon ?? DEFAULT_LEXICON)
  const scores = {
    whale: scoreSide(text, 'whale', lex),
    dafeiyu: scoreSide(text, 'dafeiyu', lex),
  }
  const base = {
    ok: true,
    version: '0.2.0',
    at: now,
    decision: 'route',
    selected: null,
    target: null,
    rule: null,
    reason: null,
    input: { text, channel, sender, textLength: text.length },
    textLength: text.length,
    scores,
    hits: { whale: scores.whale.hits, dafeiyu: scores.dafeiyu.hits },
  }
  const finish = (decision, target, why, rule = null) => ({
    ...base,
    decision,
    selected: target === 'none' ? null : target,
    target,
    reason: why,
    rule,
  })

  if (!text.trim()) return finish('blocked', null, reason('empty-text', '没有可判断的文本'))
  if (!selection.enabled) return finish('disabled', null, reason('selection-disabled', '分选已关闭'))

  const ordered = lex.entries
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.kind === 'rule' && r.enabled)
    .sort((a, b) => b.r.priority - a.r.priority || a.i - b.i)
  for (const { r } of ordered) {
    if (!ruleMatches(r, text.trim(), { channel, sender }, selection.caseInsensitive)) continue
    return finish(r.target === 'none' ? 'silent' : 'route', r.target, reason('rule', `命中规则「${r.note || r.id}」`, { ruleId: r.id }), r)
  }

  const w = scores.whale.score
  const d = scores.dafeiyu.score
  if (w !== d) {
    const side = w > d ? 'whale' : 'dafeiyu'
    return finish('route', side, reason('lexicon', `词库命中词数：${side === 'whale' ? '养鱼' : '大肥鱼'} ${Math.max(w, d)} vs ${Math.min(w, d)}`))
  }
  if (w > 0) return defaultResult('lexicon-ambiguous', `两侧各命中 ${w} 个词，按默认目标`)
  return defaultResult('default', '没有规则或词库命中，按默认目标')

  function defaultResult(code, message) {
    if (selection.defaultTarget === 'none') return finish('silent', 'none', reason(code, message + '（无对象）'))
    const t = selection.defaultTarget
    return finish('route', t, reason(code, message + `：${t === 'whale' ? '养鱼' : '大肥鱼'}`))
  }
}
