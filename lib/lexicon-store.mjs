import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { normalizeLexicon, scoreSide, DEFAULT_LEXICON, decide, LEXICON_VERSION } from './selection.mjs'

// 词库唯一读写入口。文件名沿用 gate-lexicon.json，避免丢掉现有数据。
export const LEXICON_NAME = 'gate-lexicon.json'
export { LEXICON_VERSION }
export const DEFAULT_ENTRIES = DEFAULT_LEXICON.entries

export function lexiconPath() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, LEXICON_NAME)
}

export function defaultLexicon() { return normalizeLexicon(DEFAULT_LEXICON) }

/** migrated=true 表示磁盘内容还是旧形态，调用方应立即 saveLexicon 写成 v4。 */
export function readLexicon(file = lexiconPath()) {
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    if (e?.code === 'ENOENT') return { file, lexicon: defaultLexicon(), error: '', migrated: false }
    return { file, lexicon: defaultLexicon(), error: String((e && e.message) || e), migrated: false }
  }
  const lexicon = normalizeLexicon(parsed)
  return { file, lexicon, error: '', migrated: parsed?.version !== LEXICON_VERSION }
}

export function saveLexicon(payload, file = lexiconPath()) {
  const lexicon = normalizeLexicon(payload)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now()
  const fd = fs.openSync(tmp, 'w')
  try { fs.writeFileSync(fd, JSON.stringify(lexicon, null, 2) + '\n'); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  try { fs.renameSync(tmp, file); try { fs.chmodSync(file, 0o600) } catch {} }
  catch (e) { try { fs.unlinkSync(tmp) } catch {}; throw e }
  return { file, lexicon }
}

/** 只算一侧的命中数（试句展示命中依据）。 */
export function scoreText(raw, side, lexicon) {
  const lex = lexicon ? normalizeLexicon(lexicon) : readLexicon().lexicon
  return scoreSide(raw, side, lex)
}

export function decideText(raw, config, opts = {}) {
  const lex = opts.lexicon ? normalizeLexicon(opts.lexicon) : readLexicon().lexicon
  return decide(typeof raw === 'string' ? { text: raw, channel: opts.channel, sender: opts.sender } : raw, config, { ...opts, lexicon: lex })
}
