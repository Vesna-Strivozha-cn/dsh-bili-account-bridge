/**
 * lib/hosts.mjs —— 认清"现在装的宿主插件是哪一版、它认不认桥的契约"。
 * ============================================================================
 * 0.1.6 的背景（实测，不是猜）：养鱼 0.4.6 与 大肥鱼 2.8.0 的源码里已经搜不到
 * gate-lexicon / bili-account-bridge / dsh-bili-bridge 任何字符串 —— 桥的词库与闸门
 * 只在自己的页面与工具里生效，宿主插件并不会来读。0.1.5 的 README 与页面写
 * "两侧插件共用同一份词库"，在最新版上是不成立的，这一版改成如实探测。
 *
 * 这里不猜版本号：直接扫安装目录里的契约字符串，扫到才说"接入了"。
 * 同时把两侧当前版本自己的安全闸读出来（只读，绝不改）：
 *   · 养鱼 1.1.0：pending-replies.json 存在但损坏/待审草稿时都先不覆盖（保守闸，不是宿主硬拒）；
 *   · 大肥鱼 2.8.6：restore-freeze.json、account-login-pending.json、账号账本 / 角色身份 /
 *     凭据的结构与绑定一致性，以及 storage-location 迁移指针和冷恢复的 sibling 闸文件；
 *   · 文件"存在但读不出来"永远按危险处理，不退回旧版"解析失败就是没有"。
 *   桥在覆盖写之前先看这些：命中就不写，把原因交给主人，而不是绕过去。
 * ============================================================================
 */
import fs from 'node:fs'
import path from 'node:path'

export const HOST_PACKAGES = { whale: 'dsh-bili-whale', dafeiyu: 'dsh-dafeiyu-life' }
export const HOST_ROW_IDS = { whale: ['dsh-bili-whale', 'bili-whale'], dafeiyu: ['dafeiyu-life', 'dsh-dafeiyu-life'] }
/** 宿主插件只要引用其中任意一个字符串，就算"接入了桥的契约"。 */
export const CONTRACT_MARKERS = ['gate-lexicon', 'bili-account-bridge', 'dsh-bili-bridge']

const TTL_MS = 60 * 1000
const MAX_FILES = 600
const MAX_BYTES = 6 * 1024 * 1024
const SKIP_DIRS = new Set(['node_modules', '.git', 'assets', 'dist', 'coverage', '.venv', '__pycache__', 'test', 'tests'])
const SCANNED_EXT = /\.(m?js|cjs|py|json|html)$/

function safeJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

/**
 * 与 safeJson 不同：区分"没有"和"有但坏了"。后者不能被当成 fresh。
 * 只接受普通文件、非链接、有限大小、顶层是对象。
 */
function probeJson(file, { maxBytes = 1024 * 1024 } = {}) {
  let st
  try { st = fs.lstatSync(file) } catch (e) {
    if (e?.code === 'ENOENT') return { exists: false, ok: true, data: null, code: '' }
    return { exists: true, ok: false, data: null, code: 'stat-failed' }
  }
  if (st.isSymbolicLink() || !st.isFile()) return { exists: true, ok: false, data: null, code: 'unsafe-file' }
  if (st.size > maxBytes) return { exists: true, ok: false, data: null, code: 'too-large' }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { exists: true, ok: false, data: null, code: 'not-object' }
    return { exists: true, ok: true, data, code: '' }
  } catch {
    return { exists: true, ok: false, data: null, code: 'invalid-json' }
  }
}

function probeText(file) {
  try {
    const st = fs.lstatSync(file)
    if (!st.isFile() || st.isSymbolicLink()) return { exists: true, ok: false }
    return { exists: true, ok: true }
  } catch (e) {
    return e?.code === 'ENOENT' ? { exists: false, ok: true } : { exists: true, ok: false }
  }
}

/**
 * 当前 DSH 的 profile 根目录。安装目录与“是否在启用清单里”必须成对读取，
 * 只找到 node_modules 里的包不代表它被启用。
 */
export function profileRoots(dshHome) {
  const out = []
  const seen = new Set()
  const add = (root) => {
    const key = path.resolve(root).toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(path.resolve(root))
  }
  if (process.env.DSH_PROFILE_NODE_MODULES) {
    const nm = path.resolve(String(process.env.DSH_PROFILE_NODE_MODULES))
    add(path.dirname(nm))
  }
  const root = path.join(dshHome, 'profiles')
  try {
    for (const name of fs.readdirSync(root).sort()) add(path.join(root, name))
  } catch { /* 没有 profiles 就只认显式目录 */ }
  return out
}

export function readProfileBundles(root) {
  const pkg = safeJson(path.join(root, 'package.json'))
  const raw = pkg && pkg.dsh && pkg.dsh.profile && pkg.dsh.profile.bundles
  return Array.isArray(raw) ? new Set(raw.filter((x) => typeof x === 'string')) : null
}

/** DSH 的 cordis.patch.yml 顶层条目；按最后的 `disabled` 值生效。 */
export function readDisabledRows(root) {
  const byId = new Map()
  const byName = new Map()
  let text = ''
  try { text = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8') } catch { return { byId, byName } }
  let cur = null
  const unquote = (s) => String(s || '').trim().replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '')
  const put = (key, raw) => {
    if (!cur) return
    if (key !== 'id' && key !== 'name' && key !== 'disabled') return
    const v = unquote(raw)
    if (key === 'disabled') cur.disabled = v === 'true' ? true : v === 'false' ? false : undefined
    else cur[key] = v
  }
  const flush = () => {
    if (!cur || typeof cur.disabled !== 'boolean') return
    if (cur.id) byId.set(cur.id, cur.disabled)
    if (cur.name) byName.set(cur.name, cur.disabled)
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue
    if (/^-\s/.test(line)) {
      flush()
      cur = {}
      const rest = line.replace(/^-\s+/, '')
      const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(rest)
      if (m) put(m[1], m[2])
    } else if (/^\s/.test(line) && cur) {
      const m = /^\s+([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
      if (m) put(m[1], m[2])
    }
  }
  flush()
  return { byId, byName }
}

function hostState(root, pkg, side) {
  const bundles = readProfileBundles(root)
  const rows = readDisabledRows(root)
  const listed = Boolean(bundles && bundles.has(pkg))
  const disabledByPatch = rows.byName.get(pkg) === true || rows.byId.get(pkg) === true
    || (HOST_ROW_IDS[side] || []).some((id) => rows.byId.get(id) === true)
  return { listed, disabledByPatch, enabled: listed && !disabledByPatch }
}

function scanContract(dir) {
  const hits = []
  let files = 0
  let bytes = 0
  const walk = (d) => {
    if (files >= MAX_FILES || bytes >= MAX_BYTES || hits.length) return
    let items = []
    try { items = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const it of items) {
      if (files >= MAX_FILES || bytes >= MAX_BYTES || hits.length) return
      if (it.isSymbolicLink()) continue
      const p = path.join(d, it.name)
      if (it.isDirectory()) { if (!SKIP_DIRS.has(it.name)) walk(p); continue }
      if (!it.isFile() || !SCANNED_EXT.test(it.name)) continue
      let text = ''
      try {
        const st = fs.statSync(p)
        if (st.size > 512 * 1024) continue
        text = fs.readFileSync(p, 'utf8')
        files += 1
        bytes += st.size
      } catch { continue }
      const found = CONTRACT_MARKERS.filter((m) => text.includes(m))
      if (found.length) hits.push({ file: p, markers: found })
    }
  }
  walk(dir)
  return { hits, files, bytes, complete: files < MAX_FILES && bytes < MAX_BYTES }
}

let cache = { key: '', at: 0, value: null }

export function detectHosts(dshHome, { force = false } = {}) {
  const key = String(dshHome || '') + '|' + String(process.env.DSH_PROFILE_NODE_MODULES || '')
  if (!force && cache.value && cache.key === key && Date.now() - cache.at < TTL_MS) return cache.value
  const out = { at: Date.now(), packages: { ...HOST_PACKAGES }, hosts: {} }
  for (const [side, pkg] of Object.entries(HOST_PACKAGES)) {
    const roots = profileRoots(String(dshHome || ''))
    const found = []
    for (const root of roots) {
      const dir = path.join(root, 'node_modules', pkg)
      if (!fs.existsSync(path.join(dir, 'package.json'))) continue
      found.push({ root, dir, ...hostState(root, pkg, side) })
    }
    const chosen = found.find((x) => x.enabled) || found[0] || null
    if (!chosen) {
      out.hosts[side] = {
        side, pkg, present: false, dir: '', version: '', bridgeAware: false, markers: [],
        installed: false, listed: false, disabledByPatch: false, enabled: false,
        status: 'missing', profile: '',
      }
      continue
    }
    const dir = chosen.dir
    const meta = safeJson(path.join(dir, 'package.json')) || {}
    const scan = scanContract(dir)
    out.hosts[side] = {
      side, pkg, present: true, dir,
      version: String(meta.version || ''),
      bridgeAware: scan.hits.length > 0,
      markers: [...new Set(scan.hits.flatMap((h) => h.markers))],
      files: scan.complete ? scan.files : scan.files + '+',
      installed: true, listed: chosen.listed, disabledByPatch: chosen.disabledByPatch,
      enabled: chosen.enabled, status: chosen.enabled ? 'enabled' : 'disabled',
      profile: path.basename(chosen.root),
    }
  }
  out.anyAware = Object.values(out.hosts).some((h) => h.bridgeAware)
  cache = { key, at: out.at, value: out }
  return out
}

/**
 * 宿主插件自己的安全闸 + 账本一致性。只读。
 * blockers：命中就别写那一侧（写了等于绕过插件自己的闸）。
 * notes：只提示，不拦。
 */
export function readGuards(paths) {
  const out = {
    at: Date.now(), blockers: [], notes: [], whalePending: 0,
    dafeiyuFrozen: false, dafeiyuUnbound: false, dafeiyuReady: false, dafeiyuPristine: false,
    relocation: paths.relocation ? {
      ok: paths.relocation.ok !== false, relocated: Boolean(paths.relocation.relocated),
      defaultDir: paths.relocation.defaultDir || '', currentDir: paths.relocation.currentDir || '',
      error: paths.relocation.error || '',
    } : null,
  }
  const whaleDir = path.dirname(paths.whale)
  const feiyuDir = paths.dafeiyuDir || path.dirname(paths.dafeiyu)
  const block = (side, kind, message) => out.blockers.push({ side, kind, message })
  const blockFeiyu = (kind, message) => block('dafeiyu', kind, message)

  // 养鱼 1.1.0：待审草稿的每条只有 id/text/time，没有账号可核对。
  // 1.1.0 只在“旧账号仍是同一 mid”时允许带草稿保存，但桥不据此猜测，留给主人处理。
  const whalePending = probeJson(path.join(whaleDir, 'pending-replies.json'))
  if (whalePending.exists) {
    if (!whalePending.ok || !Array.isArray(whalePending.data.items)) {
      block('whale', 'whale-pending-unreadable', '养鱼的待审草稿文件存在但读不出来：它自己保存时也会报错，桥先不沿这条链路继续。')
    } else {
      out.whalePending = whalePending.data.items.length
      if (out.whalePending > 0) {
        block('whale', 'whale-pending-drafts', '养鱼还有 ' + out.whalePending + ' 条待审草稿：桥先不自动覆盖登录态，避免换号时带走草稿；可先到养鱼的待审核里处理。')
      }
    }
  }

  // 大肥鱼 2.8.6 的 storage-location 指针无效时，宿主不会启动；绝不回退旧目录。
  if (paths.relocation && paths.relocation.ok === false) {
    blockFeiyu('dafeiyu-relocation-invalid', '大肥鱼的数据目录迁移引导无效（' + paths.relocation.error + '）：它不会从旧目录启动，桥也不往旧目录写。请先在它那边修复迁移。')
    return out
  }

  // 冷恢复 / 冷封存闸是数据目录旁的独立文件，任一存在就拦。
  const fenceDirs = [...new Set([feiyuDir, paths.relocation?.defaultDir].filter(Boolean))]
  for (const dir of fenceDirs) {
    for (const suffix of ['.cold-restore-pending-v1.json', '.cold-checkpoint-v1.json']) {
      const present = probeText(dir + suffix)
      if (present.exists) {
        blockFeiyu('dafeiyu-cold-fence', '大肥鱼的冷恢复闸还在（' + path.basename(dir + suffix) + '）：要先在它那边完成恢复结算，桥这轮不写。')
      } else if (!present.ok) {
        blockFeiyu('dafeiyu-cold-fence', '大肥鱼的冷恢复闸文件无法安全检查（' + path.basename(dir + suffix) + '）：桥这轮不写。')
      }
    }
  }

  // 大肥鱼 2.8.6 的冻结标记：文件存在就是冻结；形状不对说明文件坏了，更不能放行。
  const freeze = probeJson(path.join(feiyuDir, 'restore-freeze.json'))
  if (freeze.exists) {
    out.dafeiyuFrozen = true
    if (freeze.ok && freeze.data.version === 1 && freeze.data.reviewRequired === true) {
      blockFeiyu('dafeiyu-frozen', '大肥鱼处于冷恢复冻结（restore-freeze.json）：要先去它那边核验，桥不替它解冻。')
    } else {
      blockFeiyu('dafeiyu-frozen-damaged', '大肥鱼的恢复保护标记损坏（restore-freeze.json）：它自己也会拒绝启动，桥这轮不写。')
    }
  }

  const loginPending = probeJson(path.join(feiyuDir, 'account-login-pending.json'))
  if (loginPending.exists) {
    blockFeiyu('dafeiyu-login-pending', loginPending.ok
      ? '大肥鱼有一次待确认的换号（account-login-pending.json）：先让它那边收尾，桥这轮不写。'
      : '大肥鱼的待确认换号文件存在但损坏：它下次读取会失败，桥这轮不写。')
  }

  // 大肥鱼 2.8.x 的绑定形状：账号必须先在它自己的流程里确认；
  // 桥不能写它的 ledger，也不能把凭据往 unbound / 待确认 / 待重启的状态上硬灌。
  const ledgerProbe = probeJson(paths.binding)
  const credProbe = probeJson(paths.dafeiyu, { maxBytes: 64 * 1024 })
  const characterProbe = probeJson(path.join(feiyuDir, 'character-identity.json'))
  const accountsDir = path.join(feiyuDir, 'accounts')
  // 宿主只问“这个入口在不在”，链接、普通文件也算历史；不能只看是否目录。
  const accountDirExists = (() => { try { fs.lstatSync(accountsDir); return true } catch { return false } })()
  const ledger = ledgerProbe.data
  const cred = credProbe.data
  const activeUid = typeof ledger?.activeUid === 'string' ? ledger.activeUid : ''
  const credUid = typeof cred?.dedeuserid === 'string' ? cred.dedeuserid : (typeof cred?.dedeuserid === 'number' ? String(cred.dedeuserid) : '')
  const uidOk = (v) => /^[1-9]\d{0,18}$/.test(v)
  const credShapeOk = Boolean(cred && typeof cred.sessdata === 'string' && cred.sessdata.trim()
    && typeof cred.bili_jct === 'string' && cred.bili_jct.trim() && uidOk(credUid))
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const ledgerShapeOk = Boolean(ledger && ledger.version === 1 && typeof ledger.characterId === 'string' && uuid.test(ledger.characterId)
    && Number.isSafeInteger(ledger.generation) && ledger.generation >= 0
    && (uidOk(activeUid) || (!activeUid && ledger.generation === 0))
    && Array.isArray(ledger.accounts) && ledger.accounts.length <= 100
    && ledger.accounts.every((a) => uidOk(String(a?.uid ?? '')))
    && (!ledger.legacyUid || uidOk(String(ledger.legacyUid)))
    && typeof ledger.reviewRequired === 'boolean' && typeof ledger.restartRequired === 'boolean')
  // 2.8.6 的角色身份字段是 version + id，不是 characterId。
  const characterOk = characterProbe.exists && characterProbe.ok && characterProbe.data?.version === 1
    && typeof characterProbe.data.id === 'string' && uuid.test(characterProbe.data.id)

  if (ledgerProbe.exists && (!ledgerProbe.ok || !ledgerShapeOk)) {
    blockFeiyu('dafeiyu-ledger-unreadable', '大肥鱼的账号账本存在但读不出来或格式不对：它自己会拒绝启动，桥这轮不写。')
  } else if (ledgerProbe.exists) {
    if (characterProbe.exists && (!characterOk || characterProbe.data.id !== ledger.characterId)) {
      blockFeiyu('dafeiyu-ledger-unreadable', '大肥鱼的账号账本与角色身份对不上或身份文件损坏：它自己会拒绝启动，桥这轮不写。')
    }
    if (!activeUid) {
      out.dafeiyuUnbound = true
      blockFeiyu('dafeiyu-unbound', '大肥鱼还没有完成账号绑定：先在它自己的界面里扫码/确认账号，桥这轮不写。')
    } else if (credProbe.exists && !credProbe.ok) {
      blockFeiyu('dafeiyu-credential-missing', '大肥鱼账本已绑定，但它的登录凭据文件损坏：先在它那边重新登录，桥这轮不写。')
    } else if (!credProbe.exists || !credShapeOk) {
      blockFeiyu('dafeiyu-credential-missing', '大肥鱼账本已绑定，但它的登录凭据缺失或字段不完整：先在它那边重新登录，桥这轮不写。')
    } else if (activeUid !== credUid) {
      blockFeiyu('dafeiyu-uid-mismatch', '大肥鱼账本绑的是 ' + activeUid + '，文件里是 ' + credUid + '：先去它那边确认换号，桥这轮不写。')
    }
    if (ledger.reviewRequired === true) blockFeiyu('dafeiyu-review-required', '大肥鱼账本要求复核：先到它那边核验，桥不代你确认。')
    if (ledger.restartRequired === true) blockFeiyu('dafeiyu-restart-required', '大肥鱼账本要求重启后才能换登录态：先重启它，桥这轮不写。')
    if (ledger.pending || ledger.pendingUid) blockFeiyu('dafeiyu-login-staged', '大肥鱼有一次待确认的登录：先在它那边收尾，桥这轮不写。')
    if (ledger.restored === true) blockFeiyu('dafeiyu-restore-review', '大肥鱼刚从备份恢复，需要复核：先在它那边确认，桥这轮不写。')
    out.dafeiyuReady = Boolean(activeUid && credShapeOk && activeUid === credUid) && !out.blockers.some((b) => b.side === 'dafeiyu')
  } else {
    // 没有 ledger 时，只有“全新目录、没有历史账号/待确认/坏掉的凭据或身份”才可以当作 pristine。
    const credUsable = !credProbe.exists || (credProbe.ok && credShapeOk)
    const characterUsable = !characterProbe.exists || characterOk
    if (!accountDirExists && !loginPending.exists && credUsable && characterUsable && ledgerProbe.ok) {
      out.dafeiyuPristine = true
      out.dafeiyuReady = !out.blockers.some((b) => b.side === 'dafeiyu')
    } else if (accountDirExists || loginPending.exists) {
      blockFeiyu('dafeiyu-ledger-missing', '大肥鱼的账号账本缺失，但目录里已有账号历史：它自己会拒绝启动，桥不去猜它绑的是谁。')
    } else if (characterProbe.exists && !characterUsable) {
      blockFeiyu('dafeiyu-ledger-unreadable', '大肥鱼的身份文件存在但损坏：它自己会拒绝启动，桥这轮不写。')
    } else if (credProbe.exists && !credUsable) {
      blockFeiyu('dafeiyu-credential-missing', '大肥鱼的旧登录凭据无法完整读取：先在它那边重新登录或处理，桥这轮不写。')
    }
  }

  // 大肥鱼自己的暂停文件只读来提示，不替它改。
  if (fs.existsSync(path.join(feiyuDir, '.bili-duty-paused'))) {
    out.notes.push({ side: 'dafeiyu', kind: 'host-paused', message: '大肥鱼的总开关处于暂停（.bili-duty-paused）；桥仍可对齐登录态，但不会替它恢复自动动作。' })
  }
  if (fs.existsSync(path.join(feiyuDir, '.bili-duty-replies-paused'))) {
    out.notes.push({ side: 'dafeiyu', kind: 'host-replies-paused', message: '大肥鱼暂停了回复（.bili-duty-replies-paused），桥只读展示。' })
  }
  return out
}

/** 给状态页/测试用的一句话摘要。 */
export function describeGuards(g) {
  const list = [...(g?.blockers || []), ...(g?.notes || [])]
  if (!list.length) return g?.dafeiyuPristine ? '两侧宿主的安全闸都没拦着；大肥鱼还没有账号账本，可以由桥初始化。' : '两侧宿主的安全闸都没拦着。'
  return list.map((x) => (g.blockers.includes(x) ? '⛔ ' : '· ') + x.message).join(' ')
}
