// DSH 0.4 兼容守卫：服务从 ctx.get 取、缺 webServer/tools/effect 时不拖垮 apply。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome } from './helpers.mjs'

const home = makeHome()
const savedEnv = { ...process.env }
Object.assign(process.env, home.env)
const { default: plugin, effectRunner } = await import('../index.js')
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function services() {
  const routes = new Map()
  const tools = new Map()
  return {
    routes,
    tools,
    webServer: {
      register(spec) {
        routes.set(spec.path, spec)
        return () => routes.delete(spec.path)
      },
    },
    toolsService: {
      register(def) {
        tools.set(def.name, def)
        return () => tools.delete(def.name)
      },
    },
  }
}

test.after(async () => {
  await delay(30)
  for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key]
  Object.assign(process.env, savedEnv)
  home.cleanup()
})

test('DSH 0.4 compatibility: reads webServer and tools through ctx.get when direct fields are absent', async () => {
  const svc = services()
  const effects = []
  const ctx = {
    get(name) {
      if (name === 'webServer') return svc.webServer
      if (name === 'tools') return svc.toolsService
      return undefined
    },
    effect(fn) {
      const off = fn()
      if (typeof off === 'function') effects.push(off)
      return off
    },
  }
  assert.equal('webServer' in ctx, false)
  assert.equal('tools' in ctx, false)
  plugin.apply(ctx)
  assert.equal(svc.routes.size, 12)
  assert.equal(svc.tools.size, 9)
  await delay(50)
  for (const off of effects.reverse()) { try { off() } catch {} }
})

test('missing webServer degrades routes without disabling registered tools', async () => {
  const svc = services()
  const effects = []
  const ctx = {
    tools: svc.toolsService,
    effect(fn) {
      const off = fn()
      if (typeof off === 'function') effects.push(off)
      return off
    },
  }
  assert.doesNotThrow(() => plugin.apply(ctx))
  assert.equal(svc.tools.size, 9)
  const boot = fs.readFileSync(path.join(home.env.DSH_HOME, 'bili-account-bridge', 'boot.log'), 'utf8')
  assert.match(boot, /apply:routes-disabled/)
  await delay(50)
  for (const off of effects.reverse()) { try { off() } catch {} }
})

test('missing tools degrades tools while routes remain available', async () => {
  const svc = services()
  const effects = []
  const ctx = {
    webServer: svc.webServer,
    effect(fn) {
      const off = fn()
      if (typeof off === 'function') effects.push(off)
      return off
    },
  }
  assert.doesNotThrow(() => plugin.apply(ctx))
  assert.equal(svc.routes.size, 12)
  assert.equal(svc.tools.size, 0)
  await delay(50)
  const boot = fs.readFileSync(path.join(home.env.DSH_HOME, 'bili-account-bridge', 'boot.log'), 'utf8')
  assert.match(boot, /apply:tools-disabled/)
  for (const off of effects.reverse()) { try { off() } catch {} }
})

test('effectRunner executes directly when ctx.effect is missing and returns cleanup', () => {
  let cleaned = 0
  const off = effectRunner({})(() => () => { cleaned++ })
  assert.equal(typeof off, 'function')
  off()
  assert.equal(cleaned, 1)
  const noop = effectRunner({})(() => {})
  assert.equal(typeof noop, 'function')
})
