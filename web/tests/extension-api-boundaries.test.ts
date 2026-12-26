import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'

import { getCliApps } from '../lib/cli-apps-api'
import { clearClientCache } from '../lib/client-cache'
import { createSkill, getSkill, listSkills } from '../lib/skills-api'
import {
  importVisualizer,
  installBundledVisualizer,
  listVisualizers,
  setVisualizerEnabled,
  uninstallVisualizer,
} from '../lib/visualizers-api'
import { setRuntimeAuthEnabled } from '../lib/api'
import { recoveryPrincipal, updateRecoveryPrincipal } from '../lib/recovery-principal'
import { rememberWorkspaceId } from '../lib/workspace-scope'

const migratedClients = ['lib/cli-apps-api.ts', 'lib/skills-api.ts', 'lib/visualizers-api.ts']

function localImportPath(file: string, specifier: string): string {
  const relative = specifier.startsWith('@/')
    ? specifier.slice(2)
    : specifier.startsWith('.')
      ? path.posix.join(path.posix.dirname(file), specifier)
      : specifier
  return path.posix.normalize(relative).replace(/\.(?:[cm]?[jt]s|[jt]sx)$/, '')
}

test('migrated extension clients use the canonical API client without the deprecated facade', () => {
  for (const file of migratedClients) {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
    const dependencies = ts
      .preProcessFile(source, true, true)
      .importedFiles.map(({ fileName }) => localImportPath(file, fileName))

    assert.ok(
      dependencies.includes('shared/api/client'),
      `${file} must import the canonical client`
    )
    assert.ok(
      !dependencies.includes('lib/api'),
      `${file} must not reintroduce the deprecated facade`
    )
  }
})

function withFetch(stub: typeof fetch): () => void {
  const original = globalThis.fetch
  globalThis.fetch = stub
  return () => {
    globalThis.fetch = original
  }
}

/** Real URL parsing; only browser navigation and fetch are replaced. */
function installWindow(initialPath: string): {
  navigateTo: (nextPath: string) => void
  redirectedTo: () => string | null
  restore: () => void
} {
  let url = new URL(initialPath, 'https://example.test')
  let redirect: string | null = null
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      location: {
        get origin() {
          return url.origin
        },
        get pathname() {
          return url.pathname
        },
        get search() {
          return url.search
        },
        get hash() {
          return url.hash
        },
        get href() {
          return redirect ?? url.href
        },
        set href(value: string) {
          redirect = value
        },
      },
    }),
  })
  return {
    navigateTo(nextPath) {
      url = new URL(nextPath, url.origin)
    },
    redirectedTo() {
      return redirect
    },
    restore() {
      rememberWorkspaceId('')
      if (descriptor) Object.defineProperty(globalThis, 'window', descriptor)
      else Reflect.deleteProperty(globalThis, 'window')
    },
  }
}

test('visualizer transport retains scoped requests, verbs, escaped ids and multipart uploads', async () => {
  const win = installWindow('/space/visualizers?dt_workspace=workspace-1')
  const calls: Array<{ url: URL; init?: RequestInit }> = []
  const visualizers = [
    {
      id: 'example',
      installed: true,
      enabled: false,
      render_target: 'native',
    },
  ]
  const restore = withFetch(async (input, init) => {
    const url = new URL(String(input), 'https://example.test')
    calls.push({ url, init })
    return Response.json(url.pathname.endsWith('/list') ? { visualizers } : {})
  })
  try {
    assert.deepEqual(await listVisualizers(), visualizers)
    await installBundledVisualizer('a/b &?')
    await setVisualizerEnabled('a/b &?', true)
    await setVisualizerEnabled('a/b &?', false)
    await uninstallVisualizer('a/b &?')
    const archive = new File(['fixture'], 'visualizer.zip', { type: 'application/zip' })
    await importVisualizer(archive)

    assert.deepEqual(
      calls.map(({ url, init }) => [init?.method ?? 'GET', url.pathname]),
      [
        ['GET', '/api/visualizers/list'],
        ['POST', '/api/visualizers/bundled/a%2Fb%20%26%3F/install'],
        ['POST', '/api/visualizers/a%2Fb%20%26%3F/enable'],
        ['POST', '/api/visualizers/a%2Fb%20%26%3F/disable'],
        ['DELETE', '/api/visualizers/a%2Fb%20%26%3F'],
        ['POST', '/api/visualizers/import'],
      ]
    )
    for (const { url, init } of calls) {
      assert.equal(url.searchParams.get('dt_workspace'), 'workspace-1')
      assert.equal(init?.credentials, 'include')
    }
    assert.equal(calls[0].init?.cache, 'no-store')
    const upload = calls[5].init
    assert.ok(upload?.body instanceof FormData)
    const file = upload.body.get('file')
    assert.ok(file instanceof File)
    assert.equal(file.name, archive.name)
    assert.equal(file.type, archive.type)
    assert.equal(await file.text(), 'fixture')
    assert.equal(new Headers(upload.headers).has('content-type'), false)
  } finally {
    restore()
    win.restore()
  }
})

test('visualizer errors retain server detail and status fallback', async () => {
  const responses = [
    Response.json({ detail: 'Visualizer access denied' }, { status: 403 }),
    new Response('not JSON', { status: 502 }),
  ]
  const restore = withFetch(async () => responses.shift()!)
  try {
    await assert.rejects(
      () => setVisualizerEnabled('example', true),
      /^Error: Visualizer access denied$/
    )
    await assert.rejects(() => listVisualizers(), /^Error: Request failed \(502\)$/)
  } finally {
    restore()
  }
})

test('skill lists remain scoped and cached, and only successful mutations invalidate them', async () => {
  const win = installWindow('/space/skills?dt_workspace=first&skill_workspace=team%20A%2Fnotes')
  clearClientCache()
  const calls: Array<{ url: URL; init?: RequestInit }> = []
  let denyNextCreate = true
  const restore = withFetch(async (input, init) => {
    const url = new URL(String(input), 'https://example.test')
    calls.push({ url, init })
    if (url.pathname.endsWith('/create')) {
      if (denyNextCreate) {
        denyNextCreate = false
        return Response.json({ detail: 'Skill is read-only' }, { status: 403 })
      }
      return Response.json({ name: 'new', tags: [' NEW ', 'new'] })
    }
    if (url.pathname.endsWith('/list')) {
      return Response.json({
        skills: [
          {
            name: url.searchParams.get('skill_workspace'),
            tags: [' Study ', 'study', ''],
            source: 'admin',
            read_only: true,
          },
        ],
      })
    }
    return Response.json({ detail: 'Skill not found' }, { status: 404 })
  })

  try {
    const initial = await listSkills()
    assert.deepEqual(initial, [
      {
        name: 'team A/notes',
        description: '',
        tags: ['study'],
        source: 'admin',
        read_only: true,
      },
    ])
    assert.deepEqual(await listSkills(), initial)
    assert.equal(calls.length, 1, 'same scope should use the cache')

    win.navigateTo('/space/skills?dt_workspace=first&skill_workspace=team%20B')
    assert.equal((await listSkills())[0].name, 'team B')
    assert.equal(calls.length, 2, 'skill workspace is a separate cache key')

    win.navigateTo('/space/skills?dt_workspace=second&skill_workspace=team%20B')
    await listSkills()
    assert.equal(calls.length, 3, 'content workspace is a separate cache key')

    const payload = { name: 'new', description: '', content: 'fixture' }
    await assert.rejects(() => createSkill(payload), /^Error: Skill is read-only$/)
    await listSkills()
    assert.equal(calls.length, 4, 'a refused mutation must not drop the list cache')

    const created = await createSkill(payload)
    assert.equal(created.name, 'new')
    assert.deepEqual(created.tags, ['new'])
    await listSkills()
    assert.equal(calls.length, 6, 'successful mutation must invalidate the list cache')

    await assert.rejects(() => getSkill('a/b?c'), /^Error: Skill not found$/)
    assert.equal(calls[6].url.pathname, '/api/skills/a%2Fb%3Fc')
    assert.equal(calls[0].url.searchParams.get('skill_workspace'), 'team A/notes')
    assert.equal(calls[0].url.searchParams.get('dt_workspace'), 'first')
    for (const { url, init } of calls.slice(2)) {
      assert.equal(url.searchParams.get('skill_workspace'), 'team B')
      assert.equal(url.searchParams.get('dt_workspace'), 'second')
      assert.equal(init?.credentials, 'include')
    }
    assert.deepEqual(JSON.parse(String(calls[4].init?.body)), { ...payload, tags: [] })
  } finally {
    clearClientCache()
    restore()
    win.restore()
  }
})

test('switching accounts on the same skill and content workspace never reuses another account’s list', async () => {
  const win = installWindow('/space/skills?dt_workspace=shared&skill_workspace=notes')
  const requests: Array<string | null> = []
  clearClientCache()
  const restore = withFetch(async () => {
    const owner = recoveryPrincipal()
    requests.push(owner)
    return Response.json({ skills: [{ name: owner }] })
  })
  try {
    for (const user of ['alice', 'bob', 'alice']) {
      updateRecoveryPrincipal({ enabled: true, authenticated: true, user_id: user })
      assert.equal((await listSkills())[0].name, `user:${user}`)
    }
    assert.deepEqual(requests, ['user:alice', 'user:bob'])
  } finally {
    updateRecoveryPrincipal(null)
    clearClientCache()
    restore()
    win.restore()
  }
})

test("the legacy auth setter still controls the migrated clients' shared redirect gate", async () => {
  // Existing consumers can still set auth via the shim. Direct imports must
  // observe the same runtime flag and never create a second client instance.
  const win = installWindow('/space/cli-apps?dt_workspace=workspace-1#store')
  const calls: URL[] = []
  const restore = withFetch(async input => {
    calls.push(new URL(String(input), 'https://example.test'))
    return Response.json({ detail: 'unauthorized' }, { status: 401 })
  })
  setRuntimeAuthEnabled(true)
  try {
    // A real redirect deliberately leaves the request promise pending.
    void getCliApps()
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    assert.equal(calls.length, 1)
    assert.equal(calls[0].pathname, '/api/space/cli-apps/apps')
    assert.equal(
      win.redirectedTo(),
      '/login?next=%2Fspace%2Fcli-apps%3Fdt_workspace%3Dworkspace-1%23store'
    )
  } finally {
    setRuntimeAuthEnabled(false)
    restore()
    win.restore()
  }
})
