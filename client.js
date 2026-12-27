/**
 * dsh-bili-account-bridge 0.2.0 —— 客户端：一页式 B站桥。
 * 只保留三件事：看状态、改分选、维护桥内词库。高级项折叠进「更多」。
 * 配色参考整合包工坊：固定原生（全部读 DSH --dsw-alias-* 变量）。
 */
window.__ModuleLoader__.load({
  id: "dsh-bili-account-bridge",
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" })
    const React = require("react")
    const { createElement: h, useCallback, useEffect, useMemo, useState } = React

    const API = "/dsh-bili-bridge/api"
    const STATUS = {
      ok: ["已对齐", "ok"], healed: ["已对齐", "ok"], adopted: ["已接管", "ok"], "adopted-partial": ["已接管一侧", "warn"],
      "heal-pending": ["待对齐", "warn"], settling: ["等宿主落定", "warn"], conflict: ["账号冲突", "danger"],
      expired: ["登录态失效", "danger"], empty: ["两侧均未登录", "warn"], paused: ["同步已暂停", "warn"],
      error: ["出错", "danger"], init: ["启动中", "muted"],
    }
    const SIDE = { whale: "养鱼", dafeiyu: "大肥鱼", none: "都不交" }
    const CHANNEL = { dm: "私信", comment: "评论", dynamic: "动态", live: "直播", other: "其他" }
    const DECISION = { route: "有归属", silent: "保持安静", disabled: "分选已关", blocked: "无法判定" }
    const PROCESS = { route: "分选", "tool-route": "工具分选", "lexicon-test": "试句", sync: "同步处理", adopt: "人工接管" }
    const TERRITORY = ["whale", "dafeiyu", "both", "none"]

    // NATIVE 对齐整合包工坊 0.4.0 的 HOST_VARS：同一组 DSH 原生变量、8px 圆角、无阴影。
    const NATIVE = {
      "--bb-page": "var(--dsw-alias-bg-base)", "--bb-surface": "var(--dsw-alias-card-fill)",
      "--bb-soft": "var(--dsw-alias-bg-layer-2)", "--bb-line": "var(--dsw-alias-border-l2)",
      "--bb-line-strong": "var(--dsw-alias-border-l3)", "--bb-hover": "var(--dsw-alias-interactive-bg-hover)",
      "--bb-text": "var(--dsw-alias-label-primary)", "--bb-muted": "var(--dsw-alias-label-tertiary)",
      "--bb-accent": "var(--dsw-alias-brand-primary)", "--bb-on-accent": "var(--dsw-alias-label-primary-inverted, #fff)",
      "--bb-ok": "var(--dsw-alias-state-success-primary, #2bb673)", "--bb-danger": "var(--dsw-alias-state-danger-primary, #ff6b6b)",
      "--bb-warn": "var(--dsw-alias-state-warn-primary, #E0A33E)", "--bb-radius": "8px", "--bb-shadow": "none",
      "--bb-hero": "var(--dsw-alias-bg-layer-1)", "--bb-accent-ink": "var(--dsw-alias-brand-primary)",
      "--bb-focus": "0 0 0 2px var(--dsw-alias-brand-primary)",
    }
    const CSS = [
      ".bbx-root{color:var(--bb-text);font-size:13px;line-height:1.55;background:var(--bb-page);width:100%;max-width:100%;min-width:0;height:100%;max-height:100%;margin:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}",
      ".bbx-root,.bbx-root *{box-sizing:border-box}",
      ".bbx-hero{border:1px solid var(--bb-line);border-radius:var(--bb-radius);padding:20px 22px;background:var(--bb-hero);box-shadow:var(--bb-shadow)}",
      ".bbx-title{margin:0;font-size:22px;font-weight:650;letter-spacing:-.01em}",
      ".bbx-sub{color:var(--bb-muted);font-size:12px;margin-top:3px}",
      ".bbx-card{border:1px solid var(--bb-line);border-radius:var(--bb-radius);padding:16px 18px;background:var(--bb-surface);box-shadow:var(--bb-shadow);margin-top:12px}",
      ".bbx-cardTitle{font-weight:600;font-size:14px;margin:0}",
      ".bbx-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}",
      ".bbx-grow{flex:1 1 220px;min-width:0}",
      ".bbx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:10px;margin-top:12px}",
      ".bbx-soft{border:1px solid var(--bb-line);border-radius:calc(var(--bb-radius) - 3px);padding:12px 13px;background:var(--bb-soft)}",
      ".bbx-pill{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 9px;background:var(--bb-soft);color:var(--bb-accent-ink);border:1px solid var(--bb-line)}",
      ".bbx-pill.ok{color:var(--bb-ok)}.bbx-pill.danger{color:var(--bb-danger)}.bbx-pill.warn{color:var(--bb-warn)}.bbx-pill.muted{color:var(--bb-muted)}",
      ".bbx-muted{color:var(--bb-muted)}.bbx-small{font-size:11.5px;line-height:1.5}.bbx-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;word-break:break-all}",
      ".bbx-btn{height:30px;padding:0 13px;border-radius:9px;border:1px solid var(--bb-line);background:transparent;color:var(--bb-text);font:inherit;font-size:12px;font-weight:550;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s}",
      ".bbx-btn:hover:not(:disabled){background:var(--bb-hover, var(--bb-soft))}.bbx-btn:disabled{opacity:.45;cursor:not-allowed}",
      ".bbx-btn.primary{background:var(--bb-accent);border-color:var(--bb-accent);color:var(--bb-on-accent)}.bbx-btn.primary:hover:not(:disabled){filter:brightness(1.06);background:var(--bb-accent)}",
      ".bbx-btn.danger{color:var(--bb-danger)}.bbx-btn.text{border-color:transparent;padding:0 6px;height:24px;color:var(--bb-muted)}.bbx-btn.text:hover{color:var(--bb-danger);background:transparent}",
      ".bbx-input,.bbx-select,select.bbx-select,textarea.bbx-input{height:30px;padding:0 9px;border-radius:8px;border:1px solid var(--bb-line);background:var(--bb-surface);color:var(--bb-text);font:inherit;font-size:12px;outline:none;min-width:0}",
      "select.bbx-select{cursor:pointer}.bbx-input:focus,.bbx-select:focus{box-shadow:var(--bb-focus, 0 0 0 2px color-mix(in srgb,var(--bb-accent) 28%, transparent));border-color:var(--bb-accent)}",
      ".bbx-rulecheck{width:auto;height:auto;margin:0;cursor:pointer}",
      ".bbx-rule{display:grid;grid-template-columns:auto 46px minmax(82px,1fr) minmax(95px,1.1fr) minmax(95px,1.1fr) 92px minmax(80px,.9fr) auto;gap:6px;align-items:center;padding:8px 0;border-top:1px solid var(--bb-line)}",
      ".bbx-rule.bbx-ruleAdd{grid-template-columns:46px minmax(82px,1fr) minmax(95px,1.1fr) minmax(95px,1.1fr) 92px minmax(80px,.9fr) auto;padding-top:0;border-top:0}",
      ".bbx-rule input[type=text],.bbx-rule input[type=number]{width:100%}",
      ".bbx-wordrow{display:grid;grid-template-columns:minmax(120px,1fr) 112px auto;gap:6px;align-items:center;padding:5px 0}.bbx-wordrow input{width:100%}",
      ".bbx-policy{margin-top:10px;padding:12px 13px;border:1px solid var(--bb-line);border-radius:calc(var(--bb-radius) - 2px);background:var(--bb-soft)}",
      ".bbx-partHead{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;margin-bottom:6px}",
      ".bbx-partTitle{font-size:13px;font-weight:650}",
      ".bbx-policy .bbx-scroll{max-height:240px;background:var(--bb-surface);border:1px solid var(--bb-line);border-radius:8px;padding:0 10px}",
      ".bbx-details{border:1px solid var(--bb-line);border-radius:var(--bb-radius);padding:0 16px;margin-top:12px;background:var(--bb-surface)}.bbx-details>summary{cursor:pointer;padding:13px 0;font-weight:600;font-size:13px;list-style:none;display:flex;align-items:center;flex-wrap:wrap;gap:8px}",
      ".bbx-details>summary::-webkit-details-marker{display:none}.bbx-details>summary::before{content:'›';display:inline-block;transition:transform .15s;color:var(--bb-muted)}.bbx-details[open]>summary::before{transform:rotate(90deg)}.bbx-detailsBody{padding:0 0 14px;border-top:1px solid var(--bb-line)}",
      ".bbx-note{border-radius:9px;padding:8px 11px;font-size:12px;background:var(--bb-soft);color:var(--bb-text);margin-top:8px}.bbx-note.bad{color:var(--bb-danger)}.bbx-note.warn{color:var(--bb-warn)}.bbx-note.ok{color:var(--bb-ok)}",
      ".bbx-scroll{max-height:320px;overflow:auto;padding-right:4px;margin-top:8px}.bbx-sep{height:1px;background:var(--bb-line);margin:12px 0;border:0}",
      ".bbx-record{padding:5px 0;border-top:1px solid var(--bb-line);overflow-wrap:anywhere}.bbx-record:first-child{border-top:0}",
      "@media(max-width:720px){.bbx-rule{grid-template-columns:auto 44px 1fr 1fr;gap:8px}.bbx-rule>*:nth-child(n+5){grid-column:span 2}.bbx-hero{padding:16px}.bbx-card{padding:14px}}",
      "@media(max-width:720px){.bbx-rule.bbx-ruleAdd{grid-template-columns:46px minmax(80px,1fr) 1fr 1fr}.bbx-rule.bbx-ruleAdd>*{grid-column:auto}.bbx-rule.bbx-ruleAdd>*:last-child{grid-column:span 2}}",
    ].join("\n")

    const SEC = (x) => (x && typeof x === "object" && typeof x.seconds === "number") ? (x.seconds >= 3600 ? (x.seconds / 3600).toFixed(1) + " 小时" : x.seconds >= 60 ? (x.seconds / 60).toFixed(1) + " 分钟" : x.seconds + " 秒") : String(x ?? "—")
    const when = (v) => { if (!v) return "—"; try { return new Date(v).toLocaleString() } catch { return String(v) } }
    const fmtBytes = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? (n / 1024).toFixed(1) + " KB" : (n || 0) + " B"
    const listText = (v) => Array.isArray(v) ? v.join(", ") : (v || "")
    const parseList = (v) => String(v || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean)

    function Pill({ children, tone }) { return h("span", { className: "bbx-pill " + (tone || "") }, children) }
    function Card({ title, aside, children, style }) {
      return h("section", { className: "bbx-card", style }, h("div", { className: "bbx-row", style: { justifyContent: "space-between", marginBottom: children ? 8 : 0 } },
        h("h4", { className: "bbx-cardTitle" }, title), aside || null), children)
    }
    function Empty({ children }) { return h("div", { className: "bbx-muted bbx-small", style: { padding: "8px 0" } }, children) }

    function SideCard({ s }) {
      if (!s) return null
      const tone = s.verified ? "ok" : s.exists ? "danger" : "muted"
      return h("div", { className: "bbx-soft" },
        h("div", { className: "bbx-row", style: { justifyContent: "space-between" } },
          h("strong", null, s.label || SIDE[s.side] || s.side), h(Pill, { tone }, s.verified ? "有效" : s.exists ? "无效" : "未登录")),
        h("div", { style: { marginTop: 5, fontWeight: 550 } }, s.uid ? (s.uname || "—") + " · " + s.uid : "未识别账号"),
        s.verifyError ? h("div", { className: "bbx-small", style: { color: "var(--bb-danger)" } }, "校验：" + s.verifyError) : null,
        s.error ? h("div", { className: "bbx-small", style: { color: "var(--bb-warn)" } }, "读取：" + s.error) : null,
        h("div", { className: "bbx-muted bbx-small", style: { marginTop: 4 } }, "指纹 " + (s.fingerprint || "—") + " · " + (s.mtime ? when(s.mtime) : "无 mtime")),
        h("div", { className: "bbx-mono bbx-muted", style: { marginTop: 2 } }, s.path || ""))
    }

    // 规则和普通词都在这张编辑器里：同一份 gate-lexicon.json、同一套编辑/自动保存行为。
    function SelectionEditor({ busy, lex, setLex, onSave, err }) {
      const [word, setWord] = useState("")
      const [side, setSide] = useState("whale")
      const [q, setQ] = useState("")
      const [hint, setHint] = useState("")
      const blankDraft = () => ({ priority: "0", prefix: "", contains: "", excludes: "", target: "whale", note: "" })
      const [draft, setDraft] = useState(blankDraft)
      const entries = lex ? (lex.entries || []) : []
      const ruleEntries = entries.filter((e) => e.kind === "rule")
      const wordEntries = entries.filter((e) => e.kind === "word")
      const kw = q.trim().toLowerCase()
      const searchText = (e) => e.kind === "rule"
        ? [e.note, e.when?.prefix, ...(e.when?.contains || []), ...(e.when?.excludes || []), e.target, SIDE[e.target]].join(" ").toLowerCase()
        : String(e.word || "").toLowerCase()
      const shown = kw ? entries.filter((e) => searchText(e).includes(kw)) : entries
      const persist = async (next, done) => {
        setLex(next)
        return onSave(next, done)
      }
      const wordIssue = (list) => {
        const seen = new Set()
        for (const e of list) {
          if (e.kind !== "word") continue
          const w = String(e.word || "").trim()
          if (w.length < 2) return "词至少 2 个字。"
          const key = e.side + "|" + w.toLowerCase()
          if (seen.has(key)) return "「" + w + "」已经在" + SIDE[e.side] + "里了，换个词或改一下归属。"
          seen.add(key)
        }
        return ""
      }
      const updateEntry = (i, patch) => setLex({ ...lex, entries: entries.map((e, j) => j === i ? { ...e, ...patch } : e) })
      const updateWhen = (i, patch) => updateEntry(i, { when: { ...entries[i].when, ...patch } })
      const saveEntries = async (nextEntries, done) => {
        if (busy) return false
        setHint("")
        const issue = wordIssue(nextEntries)
        if (issue) { setHint(issue); return false }
        return persist({ ...lex, entries: nextEntries }, done)
      }
      const commitEntry = (i, patch, done = "词库已自动保存") => saveEntries(entries.map((e, j) => j === i ? { ...e, ...patch } : e), done)
      const commitEdited = async () => {
        if (busy) return
        return saveEntries(entries, "词库已自动保存")
      }
      // 从词库表格里一个输入框 Tab 到同区下一个控件时，先不启动保存锁；下一次改动会一起落盘。
      const blurSave = (ev) => {
        if (ev.relatedTarget && typeof ev.relatedTarget.closest === "function" && ev.relatedTarget.closest(".bbx-policy")) return
        return commitEdited()
      }
      const keySave = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.currentTarget.blur() } }
      const addRule = async () => {
        if (busy || !lex) return
        const prefix = draft.prefix.trim()
        const contains = parseList(draft.contains)
        if (!prefix && !contains.length) { setHint("规则至少要填前缀或包含词之一。"); return }
        const rule = {
          id: "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: "rule", enabled: true,
          priority: Number(draft.priority) || 0,
          when: { prefix, contains, excludes: parseList(draft.excludes), channels: [], sender: "" },
          target: draft.target, note: draft.note.trim(),
        }
        const ok = await saveEntries(entries.concat([rule]), "规则已添加并保存到词库")
        if (ok) setDraft(blankDraft())
      }
      const remove = async (i) => {
        if (busy) return
        setHint("")
        await persist({ ...lex, entries: entries.filter((_, j) => j !== i) }, "词条已删除并自动保存")
      }
      const addWord = async () => {
        if (busy || !lex) return
        const w = word.trim()
        if (w.length < 2) { setHint("词至少 2 个字。"); return }
        const entry = { id: "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: "word", word: w, side }
        const ok = await saveEntries(entries.concat([entry]), "词已添加并自动保存")
        if (ok) setWord("")
      }

      return h("div", { className: "bbx-policy" },
        h("div", { className: "bbx-partHead" },
          h("div", { className: "bbx-row", style: { gap: 8 } },
            h("strong", { className: "bbx-partTitle" }, "添加规则"),
            h("span", { className: "bbx-small bbx-muted" }, "提交后存入同一词库，之后可在下方修改。")),
          h("button", { className: "bbx-btn", disabled: !!busy || !lex || (!draft.prefix.trim() && !draft.contains.trim()), onClick: addRule }, busy === "lex" ? "保存中…" : "添加规则")),
        h("div", { className: "bbx-rule bbx-ruleAdd" },
          h("input", { className: "bbx-input", type: "number", title: "优先级", "aria-label": "优先级", placeholder: "优先级", value: draft.priority, onChange: (e) => setDraft((d) => ({ ...d, priority: e.target.value })) }),
          h("input", { className: "bbx-input", type: "text", placeholder: "前缀（如 养鱼:）", "aria-label": "前缀", value: draft.prefix, onChange: (e) => setDraft((d) => ({ ...d, prefix: e.target.value })) }),
          h("input", { className: "bbx-input", type: "text", placeholder: "包含（逗号分隔）", "aria-label": "包含词", value: draft.contains, onChange: (e) => setDraft((d) => ({ ...d, contains: e.target.value })) }),
          h("input", { className: "bbx-input", type: "text", placeholder: "排除词", "aria-label": "排除词", value: draft.excludes, onChange: (e) => setDraft((d) => ({ ...d, excludes: e.target.value })) }),
          h("select", { className: "bbx-select", title: "交给谁", "aria-label": "交给谁", value: draft.target, onChange: (e) => setDraft((d) => ({ ...d, target: e.target.value })) }, ["whale", "dafeiyu", "none"].map((x) => h("option", { key: x, value: x }, SIDE[x]))),
          h("input", { className: "bbx-input", type: "text", placeholder: "备注", title: "备注", "aria-label": "备注", value: draft.note, onChange: (e) => setDraft((d) => ({ ...d, note: e.target.value })) })),
        h("div", { className: "bbx-small bbx-muted" }, "同一个词库里，规则先按优先级从高到低匹配；同优先级保持列表顺序。规则只决定交给谁。"),

        h("hr", { className: "bbx-sep" }),
        h("div", { className: "bbx-partHead" },
          h("div", { className: "bbx-row", style: { gap: 8 } },
            h("strong", { className: "bbx-partTitle" }, "词库"),
            h("span", { className: "bbx-small bbx-muted" }, lex ? entries.length + " 条 · " + ruleEntries.length + " 条规则 / " + wordEntries.length + " 个词" : "读取中…")),
          h("input", { className: "bbx-input", placeholder: "搜词库…", style: { width: 132 }, value: q, onChange: (e) => setQ(e.target.value) })),
        h("div", { className: "bbx-small bbx-muted" }, "规则命不中时，分别数两侧命中的词：词多的一侧胜；同数或都没命中，走默认目标。桥只决定交给谁，不设置处理选项。"),
        !lex
          ? h("div", { className: "bbx-muted bbx-small", style: { padding: "10px 0" } }, "读取词库中…")
          : h("div", { className: "bbx-scroll" }, shown.length
            ? shown.map((e) => {
                const idx = entries.indexOf(e)
                if (e.kind === "rule") return h("div", { className: "bbx-rule", key: idx + ":" + e.id },
                  h("input", { type: "checkbox", className: "bbx-rulecheck", title: "启用规则", checked: e.enabled !== false, onChange: (ev) => commitEntry(idx, { enabled: ev.target.checked }) }),
                  h("input", { className: "bbx-input", type: "number", title: "优先级", "aria-label": "优先级", value: String(e.priority ?? 0), onChange: (ev) => updateEntry(idx, { priority: Number(ev.target.value) || 0 }), onBlur: blurSave, onKeyDown: keySave }),
                  h("input", { className: "bbx-input", type: "text", placeholder: "前缀（如 养鱼:）", "aria-label": "前缀", value: e.when?.prefix || "", onChange: (ev) => updateWhen(idx, { prefix: ev.target.value }), onBlur: blurSave, onKeyDown: keySave }),
                  h("input", { className: "bbx-input", type: "text", placeholder: "包含（逗号分隔）", "aria-label": "包含词", value: listText(e.when?.contains), onChange: (ev) => updateWhen(idx, { contains: parseList(ev.target.value) }), onBlur: blurSave, onKeyDown: keySave }),
                  h("input", { className: "bbx-input", type: "text", placeholder: "排除词", "aria-label": "排除词", value: listText(e.when?.excludes), onChange: (ev) => updateWhen(idx, { excludes: parseList(ev.target.value) }), onBlur: blurSave, onKeyDown: keySave }),
                  h("select", { className: "bbx-select", title: "交给谁", "aria-label": "交给谁", value: e.target, onChange: (ev) => commitEntry(idx, { target: ev.target.value }) }, ["whale", "dafeiyu", "none"].map((x) => h("option", { key: x, value: x }, SIDE[x]))),
                  h("input", { className: "bbx-input", type: "text", placeholder: "备注", title: "备注", "aria-label": "备注", value: e.note || "", onChange: (ev) => updateEntry(idx, { note: ev.target.value }), onBlur: blurSave, onKeyDown: keySave }),
                  h("button", { className: "bbx-btn text", title: "删除这条规则", disabled: !!busy, onClick: () => remove(idx) }, "删除"))
                return h("div", { className: "bbx-wordrow", key: idx + ":" + e.id },
                  h("input", { className: "bbx-input", type: "text", placeholder: "词（至少 2 个字）", "aria-label": "关键词文字", title: "直接改词，按 Enter 或离开输入框自动保存", value: e.word || "", disabled: !!busy, onChange: (ev) => updateEntry(idx, { word: ev.target.value }), onBlur: blurSave, onKeyDown: keySave }),
                  h("select", { className: "bbx-select", title: "归属", "aria-label": "归属", value: e.side, disabled: !!busy, onChange: (ev) => commitEntry(idx, { side: ev.target.value }, "词已改归属并自动保存") }, ["whale", "dafeiyu"].map((x) => h("option", { key: x, value: x }, SIDE[x]))),
                  h("button", { className: "bbx-btn text", title: "删除这个词", disabled: !!busy, onClick: () => remove(idx) }, "删除"))
              })
            : h(Empty, null, kw ? "没有匹配的词条。" : "词库为空。")),
        lex ? h("div", { className: "bbx-wordrow", style: { marginTop: 8 } },
          h("input", { className: "bbx-input", placeholder: "添加新词（至少 2 个字）", "aria-label": "新词", value: word, disabled: !!busy, onChange: (e) => { setWord(e.target.value); if (hint) setHint("") }, onKeyDown: (e) => { if (e.key === "Enter") addWord() } }),
          h("select", { className: "bbx-select", "aria-label": "新词归属", value: side, disabled: !!busy, onChange: (e) => setSide(e.target.value) }, ["whale", "dafeiyu"].map((x) => h("option", { key: x, value: x }, SIDE[x]))),
          h("button", { className: "bbx-btn", onClick: addWord, disabled: !!busy || word.trim().length < 2 }, busy === "lex" ? "保存中…" : "添加词"))
          : null,
        hint ? h("div", { className: "bbx-small", style: { marginTop: 5, color: "var(--bb-warn)" } }, hint) : null,
        h("div", { className: "bbx-small bbx-muted", style: { marginTop: 6 } }, "新词和已有词都可以直接改词、改归属或删除；添加、修改、删除都会自动保存到同一份本地词库。"),
        err ? h("div", { className: "bbx-note bad" }, err) : null)
    }

    function resultLine(r) {
      if (!r) return "—"
      const rule = r.rule ? "规则 " + r.rule.id : "未命中规则"
      const score = r.scores ? "养鱼 " + r.scores.whale.score + " 词 / 大肥鱼 " + r.scores.dafeiyu.score + " 词" : ""
      return "→ " + (SIDE[r.selected] || r.selected || DECISION[r.decision] || "—") + " · " + (DECISION[r.decision] || r.decision) + " · " + rule + (r.reason?.message ? " · " + r.reason.message : "") + (score ? " · " + score : "")
    }

    function BridgePanel(props) {
      const embedded = !!(props && props.embedded)
      const [data, setData] = useState(null)
      const [lex, setLex] = useState(null)
      const [lexErr, setLexErr] = useState("")
      const [err, setErr] = useState("")
      const [notice, setNotice] = useState("")
      const [busy, setBusy] = useState("")
      const [test, setTest] = useState("")
      const [testResult, setTestResult] = useState(null)
      const [uid, setUid] = useState("")

      const req = useCallback(async (p, init) => {
        const res = await fetch(API + p, init)
        let body = null
        try { body = await res.json() } catch {}
        if (!res.ok || !body || body.ok === false) throw new Error((body && body.error) || ("HTTP " + res.status))
        return body
      }, [])
      const loadStatus = useCallback(async (quiet = false) => {
        try {
          const out = await req("/status")
          setData(out)
          if (!quiet) setErr("")
          const accounts = out.conflict && out.conflict.accounts
          if (accounts && accounts.length) setUid((prev) => prev || String(accounts[0].uid || ""))
        } catch (e) { if (!quiet) setErr(String(e?.message || e)) }
      }, [req])
      const loadLexicon = useCallback(async () => {
        try { const out = await req("/lexicon"); setLex(out.lexicon); setLexErr(out.error || "") } catch (e) { setLexErr(String(e?.message || e)) }
      }, [req])
      useEffect(() => {
        loadStatus(); loadLexicon()
        const t = setInterval(() => { if (document.visibilityState !== "hidden") loadStatus(true) }, 5000)
        return () => clearInterval(t)
      }, [loadStatus, loadLexicon])

      const post = useCallback(async (path, body) => req(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }), [req])
      const patch = useCallback(async (p, okText) => {
        setBusy("patch"); setErr("")
        try {
          const out = await post("/config", { patch: p })
          const cfg = out.config
          setData((d) => d ? { ...d, config: cfg, paused: out.paused === undefined ? d.paused : out.paused,
            display: { settings: cfg.showInSettings !== false, sidebar: cfg.showInSidebar !== false, pluginsTab: cfg.showInPluginsTab === true } } : d)
          if (okText) setNotice(okText)
          return cfg
        } catch (e) { setErr(String(e?.message || e)); return null } finally { setBusy("") }
      }, [post])
      const run = async (tag, fn, done) => {
        setBusy(tag); setErr(""); setNotice("")
        try { await fn(); if (done) setNotice(done) } catch (e) { setErr(String(e?.message || e)) } finally { setBusy("") }
      }
      const adopt = () => {
        if (!uid.trim()) { setErr("先填要绑定的 B站 mid"); return }
        run("adopt", async () => { await post("/adopt", { uid: uid.trim(), confirm: true }); await loadStatus(true) }, "已按选定账号写入；是否生效以宿主校验为准")
      }
      const runTest = () => {
        if (!test.trim()) return
        run("test", async () => { setTestResult(await post("/route", { text: test })); await loadStatus(true) })
      }
      const saveLex = async (next = lex, done = "词库已自动保存") => {
        let ok = false
        await run("lex", async () => {
          try {
            const out = await post("/lexicon", { lexicon: next })
            setLex(out.lexicon)
            setLexErr("")
            ok = true
          } catch (e) {
            await loadLexicon()
            setLexErr(String((e && e.message) || e))
            throw e
          }
        }, done)
        return ok
      }

      const cfg = data && data.config
      const selection = cfg && cfg.selection
      const events = (data && data.events) || []
      const guards = (data && data.guards) || {}
      const hosts = data && data.hosts && data.hosts.hosts
      const storage = data && data.storage
      const tone = STATUS[data && data.status] || ["状态未知", "muted"]
      if (!data) return h("div", { className: "bbx-root", style: { padding: embedded ? "0" : "24px" } },
        h("style", null, CSS), h(Card, { title: "B站桥" }, err ? h("div", { className: "bbx-note bad" }, err) : h("div", { className: "bbx-muted bbx-small" }, "读取中…")),
        err ? h("button", { className: "bbx-btn", onClick: () => loadStatus() }, "重试") : null)

      const pill = (name, tone2) => h(Pill, { tone: tone2 || "" }, name)
      const hostState = (x) => x.enabled === true ? "enabled" : x.present ? "disabled" : "missing"
      const hostStateText = { enabled: "已启用", disabled: "未启用", missing: "未安装" }
      const hostStateTone = { enabled: "ok", disabled: "warn", missing: "muted" }
      const hostRows = hosts ? ["whale", "dafeiyu"].map((k) => hosts[k]).filter(Boolean).map((x) => {
        const hs = hostState(x)
        return h("div", { key: x.side, className: "bbx-soft", style: { marginTop: 6, padding: "8px 10px" } },
          h("div", { className: "bbx-row", style: { justifyContent: "space-between" } },
            h("strong", null, SIDE[x.side]),
            h("span", { className: "bbx-row", style: { gap: 6, flexWrap: "wrap", justifyContent: "flex-end" } },
              pill(hostStateText[hs], hostStateTone[hs]),
              x.present ? pill(x.bridgeAware ? "认桥契约" : "未认桥契约", x.bridgeAware ? "ok" : "warn") : null)),
          h("div", { className: "bbx-small bbx-muted", style: { marginTop: 4 } },
            x.present ? ((x.pkg || "") + " " + (x.version || "?") + (x.profile ? " · profile " + x.profile : "")) : "没有找到已安装的插件包"),
          x.present ? h("div", { className: "bbx-small bbx-muted", style: { marginTop: 2 } },
            (x.listed ? "已在当前 profile 的启用清单" : "未列入当前 profile 的启用清单") + (x.disabledByPatch ? " · patch 标记 disabled: true" : "")) : null)
      }) : []
      const hostPills = hosts ? ["whale", "dafeiyu"].map((k) => {
        const x = hosts[k]
        if (!x) return null
        const hs = hostState(x)
        return h(Pill, { key: k, tone: hostStateTone[hs] }, SIDE[k] + "·" + hostStateText[hs])
      }) : []
      const blockers = guards.blockers || []
      const notes = guards.notes || []
      const recentProcess = (storage && (storage.recentProcess || storage.recent)) || []
      const usage = (storage && storage.usage) || { files: 0, bytes: 0 }
      const lastSweep = storage && storage.lastSweep
      const selTone = data.lastSelection ? "" : "muted"

      return h("div", { className: "bbx-root", style: { ...NATIVE, padding: embedded ? "0" : "24px 26px 40px" } },
        h("style", null, CSS),
        h("div", { className: "bbx-hero" },
          h("div", { className: "bbx-row", style: { justifyContent: "space-between", alignItems: "flex-start" } },
            h("div", null,
              h("div", { className: "bbx-row", style: { gap: 8 } }, h("h2", { className: "bbx-title" }, "B站桥"), pill("v" + (data.version || "0.2.0"), "muted")),
              h("div", { className: "bbx-sub" }, "养鱼 · 大肥鱼：一份登录态，各守各的边界")),
            h("div", { className: "bbx-row" }, data.paused ? pill("同步已暂停", "warn") : null))),
        h("div", { className: "bbx-row", style: { marginTop: 10 } },
          pill(tone[0], tone[1]), data.message ? h("span", { className: "bbx-small bbx-muted bbx-grow" }, data.message) : null,
          h("span", { className: "bbx-small bbx-muted" }, "状态更新 " + when(data.updatedAt || data.at))),
        err ? h("div", { className: "bbx-note bad" }, err) : null,
        notice ? h("div", { className: "bbx-note ok" }, notice) : null,

        h("div", { className: "bbx-grid" }, h(SideCard, { s: data.sides && data.sides.whale }), h(SideCard, { s: data.sides && data.sides.dafeiyu })),
        data.conflict ? h(Card, { title: "需要你定夺账号", aside: pill("冲突", "danger") },
          h("div", { className: "bbx-row" }, data.conflict.message || ""),
          (data.conflict.accounts || []).map((a) => h("div", { key: a.side, className: "bbx-small bbx-muted" }, "· " + (SIDE[a.side] || a.side) + " → " + a.uid + (a.uname ? "（" + a.uname + "）" : ""))),
          h("div", { className: "bbx-row", style: { marginTop: 8 } },
            h("input", { className: "bbx-input", placeholder: "要绑定的 mid", value: uid, onChange: (e) => setUid(e.target.value), style: { width: 160 } }),
            h("button", { className: "bbx-btn primary", disabled: !!busy || !uid.trim(), onClick: adopt }, busy === "adopt" ? "写入中…" : "采用这个账号"),
            h("span", { className: "bbx-small bbx-muted" }, "会覆盖另一侧，覆盖前自动备份"))) : null,

        h(Card, { title: "分选策略" },
          selection ? h("div", null,
            h("div", { className: "bbx-row" },
              h("span", null, "默认交给"), h("select", { className: "bbx-select", value: selection.defaultTarget, onChange: (e) => patch({ selection: { defaultTarget: e.target.value } }, "默认目标已保存") },
                ["whale", "dafeiyu", "none"].map((x) => h("option", { key: x, value: x }, SIDE[x]))),
              h("span", { className: "bbx-grow" })),
            h("div", { className: "bbx-small bbx-muted", style: { marginTop: 4 } }, "顺序：规则（按优先级降序）→ 词库（命中词多者胜，同数走默认目标）→ 默认目标。桥只决定交给谁，不设置处理选项。"),
            h(SelectionEditor, { busy, lex, setLex, onSave: saveLex, err: lexErr })) : null,
          h("hr", { className: "bbx-sep" }),
          h("div", { className: "bbx-row" },
            h("input", { className: "bbx-input bbx-grow", placeholder: "试一句：按当前规则和词库分到哪边？", value: test, onChange: (e) => setTest(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") runTest() } }),
            h("button", { className: "bbx-btn primary", disabled: !!busy || !test.trim(), onClick: runTest }, busy === "test" ? "判中…" : "试判")),
          testResult ? h("div", { className: "bbx-note" }, resultLine(testResult)) : null,
          data.lastSelection ? h("div", { className: "bbx-small bbx-muted", style: { marginTop: 6 } }, "最近一次：" + when(data.lastSelection.at) + " → " + (SIDE[data.lastSelection.selected] || data.lastSelection.selected || "—") + (data.lastSelection.reasonCode ? " · " + data.lastSelection.reasonCode : "")) : null),

        h("details", { className: "bbx-details" },
          h("summary", null, "宿主联动",
            hostPills,
            blockers.some((b) => b.side === "dafeiyu") ? pill("大肥鱼未就绪", "warn")
              : guards.dafeiyuPristine ? pill("大肥鱼全新，可初始化", "ok")
                : guards.dafeiyuReady === true ? pill("大肥鱼已就绪", "ok") : null),
          h("div", { className: "bbx-detailsBody" },
            h("div", { className: "bbx-small bbx-muted", style: { marginBottom: 6 } }, "只读探测已装版本、当前 DSH profile 的启用状态（bundles 与 cordis.patch 的 disabled 标记）与安全闸；桥不会替宿主登录，也不会越过宿主的绑定、复核或待重启保护。"),
            hostRows.length ? hostRows : h(Empty, null, "没找到已安装的养鱼 / 大肥鱼。"),
            blockers.map((b, i) => h("div", { key: "b" + i, className: "bbx-note bad" }, "⛔ " + b.message)),
            notes.map((n, i) => h("div", { key: "n" + i, className: "bbx-note warn" }, "· " + n.message)),
            guards.relocation && guards.relocation.relocated ? h("div", { className: "bbx-small bbx-muted" }, "大肥鱼的数据目录已迁移到 " + guards.relocation.currentDir) : null,
            guards.dafeiyuPristine ? h("div", { className: "bbx-note ok" }, "大肥鱼还没有账号账本：首次对齐会由桥写入初始登录态，之后由它自己的界面管理。") : null,
            guards.dafeiyuReady === true && !guards.dafeiyuPristine ? h("div", { className: "bbx-note ok" }, "大肥鱼凭据与账号记录一致，可以对齐。") : null)),

        h("details", { className: "bbx-details" },
          h("summary", null, "更多设置", h("span", { className: "bbx-small bbx-muted" }, "本地处理记录 · 事件")),
          h("div", { className: "bbx-detailsBody" },
            h("div", { style: { fontWeight: 600, marginTop: 10 } }, "本地处理记录（只存本机）"),
            h("div", { className: "bbx-small bbx-muted" }, fmtBytes(usage.bytes) + " · " + (usage.files || 0) + " 个文件 · 保留 " + ((storage && storage.retentionDays) || 0) + " 天" + (lastSweep ? " · 上次清理 " + when(lastSweep.at) : "")),
            h("div", { className: "bbx-row", style: { marginTop: 6 } },
              h("input", { className: "bbx-input bbx-grow", key: (storage && storage.dir) || "dir", defaultValue: (storage && storage.dir) || "", placeholder: "默认 <数据目录>/cache", onBlur: (e) => { const v = e.target.value.trim(); if (v !== ((storage && storage.dir) || "")) { patch({ storage: { dir: v } }, "日志目录已保存").then(() => loadStatus(true)) } } }),
              h("select", { className: "bbx-select", value: String((storage && storage.retentionDays) ?? 7), onChange: (e) => patch({ storage: { retentionDays: Number(e.target.value) } }, "保留天数已保存").then(() => loadStatus(true)) },
                [[0, "不按时长删"], [1, "保留 1 天"], [7, "保留 7 天"], [30, "保留 30 天"]].map(([v, k]) => h("option", { key: v, value: String(v) }, k)))),
            h("div", { className: "bbx-small bbx-muted", style: { marginTop: 3 } }, "只删桥自己的处理记录文件（decisions-日期.jsonl）；改目录或保留天数后立即清理。"),
            h("div", { className: "bbx-small bbx-muted", style: { marginTop: 6 } }, "每次分选、同步处理与人工接管都记一条，含当时的内容或结果；仅保存在本机文件，不上传。"),
            recentProcess.length ? h("div", { className: "bbx-scroll", style: { maxHeight: 240, marginTop: 6 } },
              recentProcess.slice(0, 24).map((x, i) => {
                const kind = PROCESS[x.kind] || x.kind || "记录"
                const bodyText = typeof x.content === "string"
                  ? x.content
                  : ((x.content && typeof x.content === "object") ? (x.content.message || x.content.note || x.text || "") : (x.text || ""))
                return h("div", { key: i, className: "bbx-record bbx-small", title: bodyText, style: { whiteSpace: "pre-wrap" } },
                  h("span", { className: "bbx-muted" }, when(x.at) + " · " + kind + (x.trigger && x.trigger !== "auto" ? " · " + x.trigger : "") + " · "),
                  h("span", null, bodyText || "（无文本）"))
              })) : h(Empty, null, "还没有处理记录。"),
            h("hr", { className: "bbx-sep" }),
            h("div", { style: { fontWeight: 600 } }, "最近动作"),
            events.length ? events.slice(0, 8).map((e, i) => h("div", { key: i, className: "bbx-small bbx-muted" }, when(e.at) + " · " + e.kind + (e.from ? " " + e.from + "→" + e.to : "") + (e.uid ? " · " + e.uid : ""))) : h(Empty, null, "暂无事件"),
            h("div", { className: "bbx-small bbx-muted bbx-mono", style: { marginTop: 10 } }, "数据目录 " + ((data.paths && data.paths.dir) || "") + " · 配置 config.json · 共用状态 state.json"))),

        h("div", { className: "bbx-small bbx-muted", style: { marginTop: 12, textAlign: "center" } }, "0.2.0 · 桥只做绑定态对齐与桥内分选；词库与规则不会写进宿主"))
    }

    function BridgeIcon(props) {
      const size = (props && props.size) || 16
      return h("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.35, strokeLinecap: "round", "aria-hidden": "true" },
        h("circle", { cx: 3.8, cy: 8, r: 2.1 }), h("circle", { cx: 12.2, cy: 8, r: 2.1 }), h("path", { d: "M5.9 8h4.2" }))
    }

    const inject = ["slots"]
    const KEYS = ["settings", "sidebar", "pluginsTab"]
    const placement = { value: { settings: true, sidebar: true, pluginsTab: false }, subs: new Set() }
    function normPlacement(raw) {
      const n = { settings: true, sidebar: true, pluginsTab: false }
      if (raw && typeof raw === "object") for (const k of KEYS) if (typeof raw[k] === "boolean") n[k] = raw[k]
      if (!n.settings && !n.sidebar && !n.pluginsTab) n.sidebar = true
      return n
    }
    function setPlacement(raw) {
      const next = normPlacement(raw)
      if (KEYS.every((k) => placement.value[k] === next[k])) return
      placement.value = next
      for (const fn of [...placement.subs]) { try { fn(next) } catch {} }
    }
    const MOUNTS = {
      settings: () => [{ slot: "settings.section", spec: { name: "settings.section", id: "bili-bridge", order: 7, label: () => "B站桥" }, Comp: BridgePanel }],
      sidebar: () => [{ slot: "sidebar.panellist", spec: { name: "sidebar.panellist", id: "bili-bridge", order: 50, label: () => "B站桥" }, Comp: BridgeIcon }, { slot: "main", spec: { name: "main", key: "bili-bridge" }, Comp: BridgePanel }],
      pluginsTab: () => [{ slot: "plugins.tab", spec: { name: "plugins.tab", id: "bili-bridge", order: 1, label: () => "B站桥" }, Comp: BridgePanel }],
    }

    function apply(ctx) {
      // DSH 0.4 兼容：effect 缺失时直接执行，并保留清理函数；不能让界面挂载把宿主拖崩。
      const runEffect = typeof ctx.effect === "function" ? ctx.effect.bind(ctx) : (fn) => {
        const dispose = fn()
        return typeof dispose === "function" ? dispose : () => {}
      }
      const mounted = new Map()
      const mount = (group, item) => {
        const key = group + ":" + item.slot
        if (mounted.has(key)) return
        try { const off = ctx.slots.inject(item.slot, () => ctx.slots.register(item.spec, item.Comp)); mounted.set(key, typeof off === "function" ? off : () => {}) } catch {}
      }
      const unmount = (key) => { const off = mounted.get(key); if (!off) return; mounted.delete(key); try { off() } catch {} }
      const sync = (value) => {
        const want = normPlacement(value)
        for (const group of KEYS) {
          const items = MOUNTS[group]()
          if (want[group]) for (const item of items) mount(group, item)
          else for (const item of items) unmount(group + ":" + item.slot)
        }
      }
      runEffect(() => { placement.subs.add(sync); return () => placement.subs.delete(sync) }, "bili-bridge: display placement")
      sync(placement.value)
      let alive = true
      const pull = async (left) => {
        if (!alive) return
        try {
          const r = await fetch(API + "/config", { cache: "no-store" })
          if (r.ok) {
            const j = await r.json()
            const c = j && j.config
            if (alive && c) setPlacement({ settings: c.showInSettings !== false, sidebar: c.showInSidebar !== false, pluginsTab: c.showInPluginsTab === true })
          }
        } catch {}
        if (alive && left > 1) setTimeout(() => pull(left - 1), 2500)
      }
      pull(3)
      runEffect(() => () => { alive = false }, "bili-bridge: display timer")
    }

    exports.apply = apply
    exports.inject = inject
    exports.BridgePanel = BridgePanel
    exports.SettingsPage = BridgePanel
    exports.BridgeHome = BridgePanel
    exports.BridgeSection = BridgePanel
    exports.BridgeIcon = BridgeIcon
    return module.exports
  },
})
