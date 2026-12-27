import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decide, normalizeLexicon, normalizeRule, normalizeSelection, normalizeText, scoreSide,
  SELECTION_DEFAULTS, LEXICON_VERSION,
} from '../lib/selection.mjs'

const cfgFor = (selection, lexicon) => ({ selection: normalizeSelection(selection), lexicon: normalizeLexicon(lexicon) })
const tinyLex = (whale = [], dafeiyu = []) => ({
  version: 3,
  entries: [
    ...whale.map((word, i) => ({ id: 'w' + i, word, side: 'whale' })),
    ...dafeiyu.map((word, i) => ({ id: 'd' + i, word, side: 'dafeiyu' })),
  ],
})
const rules = (...entries) => ({ entries })

test('默认分选：空文本 blocked，关闭 disabled，默认目标生效，none 保持安静，只输出去向', () => {
  const cfg = cfgFor(SELECTION_DEFAULTS, tinyLex())
  const empty = decide('  ', cfg, { now: 123 })
  assert.equal(empty.decision, 'blocked')
  assert.equal(empty.target, null)
  assert.equal(empty.reason.code, 'empty-text')
  assert.equal(empty.at, 123)

  const off = decide('你好', { selection: { enabled: false } }, {})
  assert.equal(off.decision, 'disabled')
  assert.equal(off.target, null)

  const hello = decide('你好', cfg, {})
  assert.equal(hello.decision, 'route')
  assert.equal(hello.target, 'dafeiyu')
  assert.equal(hello.selected, 'dafeiyu')
  assert.equal(hello.reason.code, 'default')
  assert.equal('mode' in hello, false)

  const silent = decide('你好', { selection: { defaultTarget: 'none' } }, {})
  assert.equal(silent.decision, 'silent')
  assert.equal(silent.selected, null)
  assert.equal(silent.target, 'none')
})

test('规则在统一词库里按优先级降序；同分保持原顺序；禁用规则不参与', () => {
  const lex = normalizeLexicon(rules(
    { id: 'low', kind: 'rule', priority: 1, when: { contains: ['请'] }, target: 'dafeiyu', mode: 'reply' },
    { id: 'high', kind: 'rule', priority: 9, when: { contains: ['别'] }, target: 'none', mode: 'reply' },
    { id: 'off', kind: 'rule', enabled: false, priority: 99, when: { contains: ['请'] }, target: 'whale' },
  ))
  const cfg = cfgFor({ defaultTarget: 'none' }, lex)
  const hit = decide('请安装，别动', cfg, {})
  assert.equal(hit.decision, 'silent')
  assert.equal(hit.rule.id, 'high')
  assert.equal(hit.reason.code, 'rule')
  assert.equal(hit.selected, null)
  assert.equal('mode' in hit, false)
  assert.equal('mode' in hit.rule, false)

  const low = decide('请安装', cfg, {})
  assert.equal(low.decision, 'route')
  assert.equal(low.target, 'dafeiyu')
  assert.equal(low.rule.id, 'low')

  const ordered = decide('请 A 别 B', cfgFor({ defaultTarget: 'whale' }, normalizeLexicon(rules(
    { id: 'first', kind: 'rule', priority: 2, when: { contains: ['请'] }, target: 'dafeiyu' },
    { id: 'second', kind: 'rule', priority: 2, when: { contains: ['请'] }, target: 'whale' },
  ))), {})
  assert.equal(ordered.rule.id, 'first')
})

test('规则条件：渠道、发送者、排除词、英文大小写；excludes 只是收窄不是独立条件', () => {
  const rule = { id: 'owner-comment', kind: 'rule', priority: 5, when: { prefix: 'Hey', contains: ['Install'], excludes: ['skip'], channels: ['comment'], sender: 'owner' }, target: 'whale', mode: 'action' }
  const cfg = cfgFor({}, tinyLex())
  cfg.lexicon = normalizeLexicon(rules(rule))
  const ok = decide('hey please INSTALL now', cfg, { channel: 'comment', sender: 'owner' })
  assert.equal(ok.target, 'whale')
  assert.equal(ok.rule.id, 'owner-comment')
  assert.equal('mode' in ok.rule, false)
  assert.equal(decide('hey install now', cfg, { channel: 'dm', sender: 'owner' }).reason.code, 'default')
  assert.equal(decide('hey install now', cfg, { channel: 'comment', sender: 'other' }).reason.code, 'default')
  assert.equal(decide('hey install now skip', cfg, { channel: 'comment', sender: 'owner' }).reason.code, 'default')
  const exact = cfgFor({ caseInsensitive: false }, tinyLex())
  exact.lexicon = normalizeLexicon(rules(rule))
  assert.equal(decide('hey install now', exact, { channel: 'comment', sender: 'owner' }).reason.code, 'default')
  assert.equal(normalizeRule({ target: 'whale', when: { excludes: ['x'] } }), null)
  const normalized = normalizeRule({ id: 'n1', target: 'whale', when: { contains: 'x' }, mode: 'action' })
  assert.equal(normalized, null)
  const withContains = normalizeRule({ target: 'whale', when: { contains: ['x'], mode: 'action' }, mode: 'reply' })
  assert.equal(withContains.when.mode, undefined)
  assert.equal('mode' in withContains, false)
})

test('词库：多词命中按词数多的一侧，同数走默认；内置词也按同一规则计票', () => {
  const cfg = cfgFor({ defaultTarget: 'none' }, tinyLex(['安装', '下载', '关闭'], ['看看', '关注']))
  const whale = decide('帮我安装一下', cfg, {})
  assert.equal(whale.target, 'whale')
  assert.equal(whale.reason.code, 'lexicon')
  assert.equal(whale.hits.whale.length, 1)
  assert.equal(whale.scores.whale.score, 1)
  assert.equal(whale.scores.dafeiyu.score, 0)

  const feiyu = decide('帮我看看', cfg, {})
  assert.equal(feiyu.target, 'dafeiyu')

  const moreForFeiyu = decide('看看 关注 安装', cfgFor({ defaultTarget: 'whale' }, tinyLex(['安装', '下载', '关闭'], ['看看', '关注'])), {})
  assert.equal(moreForFeiyu.target, 'dafeiyu')
  assert.equal(moreForFeiyu.reason.code, 'lexicon')
  assert.equal(moreForFeiyu.scores.whale.score, 1)
  assert.equal(moreForFeiyu.scores.dafeiyu.score, 2)

  const moreForWhale = decide('看看 安装 下载 关闭', cfgFor({ defaultTarget: 'dafeiyu' }, tinyLex(['安装', '下载', '关闭'], ['看看', '关注'])), {})
  assert.equal(moreForWhale.target, 'whale')
  assert.equal(moreForWhale.scores.whale.score, 3)
  assert.equal(moreForWhale.scores.dafeiyu.score, 1)

  const tie = decide('安装 看看', cfgFor({ defaultTarget: 'whale' }, tinyLex(['安装', '下载'], ['看看', '关注'])), {})
  assert.equal(tie.target, 'whale')
  assert.equal(tie.reason.code, 'lexicon-ambiguous')
  const tieNone = decide('安装 看看', cfgFor({ defaultTarget: 'none' }, tinyLex(['安装', '下载'], ['看看', '关注'])), {})
  assert.equal(tieNone.decision, 'silent')
  assert.equal(tieNone.reason.code, 'lexicon-ambiguous')

  const noneHit = decide('没有提示词', cfgFor({ defaultTarget: 'none' }, tinyLex(['安装'], ['看看'])), {})
  assert.equal(noneHit.decision, 'silent')
  assert.equal(noneHit.reason.code, 'default')
})

test('v4 词库：普通词统一 kind/id；不接收旧权重、阈值、mode 或无效归属', () => {
  const lex = normalizeLexicon({
    version: 3,
    threshold: 0.5,
    entries: [
      { word: '下一个', side: 'whale', weight: 0.2 },
      { word: '一个', side: 'whale', weight: 0.4 },
      { word: '下一个', side: 'whale', weight: 1 },
      { word: '两', side: 'whale', weight: 1 },
      { word: '安装', side: 'both', weight: 1 },
      { word: '看看', side: 'dafeiyu', weight: 1 },
      { id: 'r1', kind: 'rule', priority: 3, when: { contains: ['请'] }, target: 'whale', mode: 'reply', weight: 99 },
    ],
  })
  assert.equal(lex.version, LEXICON_VERSION)
  assert.equal(LEXICON_VERSION, 4)
  assert.equal('threshold' in lex, false)
  assert.equal(lex.entries.length, 4)
  assert.ok(lex.entries.every((e) => e.kind === 'word' || e.kind === 'rule'))
  assert.ok(lex.entries.every((e) => typeof e.id === 'string' && e.id.length > 0))
  assert.ok(lex.entries.filter((e) => e.kind === 'word').every((e) => !('weight' in e) && (e.side === 'whale' || e.side === 'dafeiyu')))
  assert.ok(!lex.entries.some((e) => e.word === '两' || e.side === 'both'))
  const rule = lex.entries.find((e) => e.kind === 'rule')
  assert.equal('mode' in rule, false)
  assert.equal('weight' in rule, false)
  assert.equal(rule.priority, 3)

  const s = scoreSide('下一个', 'whale', lex)
  assert.deepEqual(s.hits.map((h) => h.word), ['下一个'])
  assert.equal(s.score, 1)
  assert.equal(s.count, 1)
  assert.equal('weight' in s.hits[0], false)
  assert.equal(scoreSide('安装', 'whale', lex).score, 0)
  assert.equal(scoreSide('看看', 'dafeiyu', lex).score, 1)
  assert.equal(scoreSide('看看，再看看', 'dafeiyu', lex).score, 2)

  const numeric = normalizeLexicon({ entries: [
    { word: '安装', side: 'whale', weight: 0.01 },
    { word: '下载', side: 'whale', weight: 1 },
    { word: '看看', side: 'dafeiyu', weight: 1 },
  ] })
  assert.equal(decide('安装 下载 看看', { selection: { defaultTarget: 'none' } }, { lexicon: numeric }).target, 'whale')

  const ids = normalizeLexicon(rules(
    { id: 'SAME', kind: 'rule', priority: 1, when: { contains: ['a'] }, target: 'whale' },
    { id: 'same', kind: 'rule', priority: 2, when: { contains: ['b'] }, target: 'whale' },
  ))
  assert.equal(ids.entries.length, 2)
  assert.notEqual(ids.entries[0].id.toLowerCase(), ids.entries[1].id.toLowerCase())

  const deduped = normalizeLexicon(rules(
    { kind: 'rule', priority: 1, when: { contains: ['a'] }, target: 'whale', note: '一' },
    { kind: 'rule', priority: 1, when: { contains: ['a'] }, target: 'whale', note: '二' },
  ))
  assert.equal(deduped.entries.length, 1)
})

test('v4：处理方式与旧 rules 字段全部退出选择配置，只由词库决定', () => {
  const normalized = normalizeSelection({
    enabled: true, defaultTarget: 'none', caseInsensitive: true, defaultMode: 'action', useLexicon: false,
    rules: [{ when: { contains: ['安装'] }, target: 'whale', priority: 99 }],
  })
  assert.deepEqual(Object.keys(normalized).sort(), ['caseInsensitive', 'defaultTarget', 'enabled'])
  assert.deepEqual(normalized, { enabled: true, defaultTarget: 'none', caseInsensitive: true })
  const out = decide('安装', { selection: normalized, rules: [{ when: { contains: ['安装'] }, target: 'whale' }] }, { lexicon: tinyLex(['安装'], []) })
  assert.equal(out.target, 'whale')
  assert.equal(out.reason.code, 'lexicon')
  assert.equal(out.rule, null)
  assert.equal(normalizeSelection({ defaultTarget: 'bogus', defaultMode: 'bogus', useLexicon: false }).defaultTarget, 'dafeiyu')
})

test('文本规范化与确定性时间', () => {
  assert.equal(normalizeText('  @someone\u200b 请  安装 '), '请 安装')
  assert.equal(normalizeText(null), '')
  assert.equal(decide('x', {}, { now: 42 }).at, 42)
  assert.equal(decide('x', {}).version, '0.2.0')
})

test('统一词库：规则与普通词同存，规则优先且不参与命中词数统计', () => {
  const lex = normalizeLexicon(rules(
    { id: 'r-install', kind: 'rule', priority: 5, when: { prefix: '请', contains: ['安装'] }, target: 'whale', mode: 'action', note: '安装请求' },
    { word: '安装', side: 'dafeiyu' },
    { word: '看看', side: 'whale' },
  ))
  assert.equal(lex.version, 4)
  assert.equal(lex.entries.length, 3)
  assert.equal(lex.entries[0].kind, 'rule')
  assert.equal(lex.entries[0].id, 'r-install')
  assert.ok(lex.entries.slice(1).every((e) => e.kind === 'word' && typeof e.id === 'string'))

  const cfg = { selection: normalizeSelection({ defaultTarget: 'none' }) }
  const ruleHit = decide('请安装', cfg, { lexicon: lex })
  assert.equal(ruleHit.decision, 'route')
  assert.equal(ruleHit.target, 'whale')
  assert.equal(ruleHit.rule.id, 'r-install')
  assert.equal(ruleHit.reason.code, 'rule')
  assert.equal('mode' in ruleHit, false)

  assert.deepEqual(scoreSide('安装 看看', 'whale', lex).hits.map((h) => h.word), ['看看'])
  assert.equal(scoreSide('安装 看看', 'dafeiyu', lex).score, 1)
  const lexical = decide('请看看', cfg, { lexicon: lex })
  assert.equal(lexical.target, 'whale')
  assert.equal(lexical.reason.code, 'lexicon')

  const off = normalizeLexicon(rules({ id: 'r-off', kind: 'rule', enabled: false, when: { contains: ['安装'] }, target: 'whale' }))
  assert.equal(decide('安装', cfg, { lexicon: off }).reason.code, 'default')
})
