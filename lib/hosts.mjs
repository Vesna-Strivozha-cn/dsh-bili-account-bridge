/**
 * lib/hosts.mjs —— 认清"现在装的宿主插件是哪一版、它认不认桥的契约"。
 * ============================================================================
 * 0.1.6 的背景（实测，不是猜）：养鱼 0.4.6 与 大肥鱼 2.8.0 的源码里已经搜不到
 * gate-lexicon / bili-account-bridge / dsh-bili-bridge 任何字符串 —— 桥的词库与闸门
 * 只在自己的页面与工具里生效，宿主插件并不会来读。0.1.5 的 README 与页面写
 * "两侧插件共用同一份词库"，在最新版上是不成立的，这一版改成如实探测。
 *
 * 这里不猜版本号：直接扫安装目录里的契约字符串，扫到才说"接入了"。
 * 同时把两侧新加的安全闸读出来（只读，绝不改）：
 *   · 养鱼 0.4.6：~/.bili-ai/pending-replies.json 里还有待审草稿时，它自己换登录态会拒绝写；
 *   · 大肥鱼 2.8.0：restore-freeze.json（冷恢复冻结）、account-login-pending.json（待确认换号）；
 *   · 大肥鱼账本 activeUid 与 bili_credential.json 的 dedeuserid 不一致 → 它下次启动要确认换号。
 *   桥在覆盖写之前先看这些：命中就不写，把原因交给主人，而不是绕过去。
 * ============================================================================
 */
import fs from 'node:fs'
import path from 'node:path'

export const HOST_PACKAGES = { whale: 'dsh-bili-whale', dafeiyu: 'dsh-dafeiyu-life' }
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

function profileNodeModules(dshHome) {
  const out = []
  const root = path.join(dshHome, 'profiles')
  try {
    for (const name of fs.readdirSync(root)) out.push(path.join(root, name, 'node_modules'))
  } catch { /* 没有 profiles 就只认显式目录 */ }
  if (process.env.DSH_PROFILE_NODE_MODULES) out.unshift(String(process.env.DSH_PROFILE_NODE_MODULES))
  return out
}

function findPackageDir(dshHome, pkg) {
  for (const nm of profileNodeModules(dshHome)) {
    const dir = path.join(nm, pkg)
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir
  }
  return ''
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
  const key = String(dshHome || '')
  if (!force && cache.value && cache.key === key && Date.now() - cache.at < TTL_MS) return cache.value
  const out = { at: Date.now(), packages: { ...HOST_PACKAGES }, hosts: {} }
  for (const [side, pkg] of Object.entries(HOST_PACKAGES)) {
    const dir = findPackageDir(key, pkg)
    if (!dir) { out.hosts[side] = { side, pkg, present: false, dir: '', version: '', bridgeAware: false, markers: [] }; continue }
    const meta = safeJson(path.join(dir, 'package.json')) || {}
    const scan = scanContract(dir)
    out.hosts[side] = {
      side, pkg, present: true, dir,
      version: String(meta.version || ''),
      bridgeAware: scan.hits.length > 0,
      markers: [...new Set(scan.hits.flatMap((h) => h.markers))],
      files: scan.complete ? scan.files : scan.files + '+',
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
  const out = { at: Date.now(), blockers: [], notes: [], whalePending: 0, dafeiyuFrozen: false }
  const whaleDir = path.dirname(paths.whale)
  const feiyuDir = path.dirname(paths.dafeiyu)

  const pending = safeJson(path.join(whaleDir, 'pending-replies.json'))
  const items = Array.isArray(pending?.items) ? pending.items : []
  out.whalePending = items.length
  if (items.length) {
    out.blockers.push({
      side: 'whale', kind: 'whale-pending-drafts', count: items.length,
      message: '养鱼还有 ' + items.length + ' 条待审草稿：它自己的登录流程在这种时候会拒绝换登录态（0.4.6 起），桥也不覆盖它。',
    })
  }

  const freeze = safeJson(path.join(feiyuDir, 'restore-freeze.json'))
  if (freeze && freeze.reviewRequired === true) {
    out.dafeiyuFrozen = true
    out.blockers.push({
      side: 'dafeiyu', kind: 'dafeiyu-frozen',
      message: '大肥鱼处于冷恢复冻结（restore-freeze.json）：要先去它那边核验，桥不替它解冻。',
    })
  }

  const loginPending = safeJson(path.join(feiyuDir, 'account-login-pending.json'))
  if (loginPending) {
    out.blockers.push({
      side: 'dafeiyu', kind: 'dafeiyu-login-pending',
      message: '大肥鱼有一次待确认的换号（account-login-pending.json）：先让它那边收尾，桥这轮不写。',
    })
  }

  const ledger = safeJson(paths.binding)
  const cred = safeJson(paths.dafeiyu)
  const activeUid = String(ledger?.activeUid || '')
  const credUid = String(cred?.dedeuserid || '')
  if (activeUid && credUid && activeUid !== credUid) {
    out.notes.push({
      side: 'dafeiyu', kind: 'ledger-uid-mismatch', activeUid, credUid,
      message: '大肥鱼账本绑的是 ' + activeUid + '，文件里是 ' + credUid + '：它下次启动会要求确认换号（这是它的安全闸，不是桥失败）。',
    })
  }
  if (ledger && ledger.reviewRequired === true) {
    out.notes.push({ side: 'dafeiyu', kind: 'ledger-review-required', message: '大肥鱼账本处于 reviewRequired：它自己会拦动作，等你在它那边核验。' })
  }
  return out
}

/** 给状态页/测试用的一句话摘要。 */
export function describeGuards(g) {
  const list = [...(g?.blockers || []), ...(g?.notes || [])]
  if (!list.length) return '两侧宿主的安全闸都没拦着。'
  return list.map((x) => (g.blockers.includes(x) ? '⛔ ' : '· ') + x.message).join(' ')
}
