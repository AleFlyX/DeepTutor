import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'

import { fetchCapabilityCatalog } from '../features/capabilities/api'
import { saveBookPermission } from '../features/multi-user/api'
import { clearClientCache } from '../lib/client-cache'
import { getGuardianReport } from '../lib/guardian-api'
import { importChatHistory, listImportedSessions } from '../lib/imports-api'
import { listLearningRecords } from '../lib/learning-records-api'
import { fetchMemorySnapshot, L3_SLOTS, SURFACES } from '../lib/memory-graph'
import { uploadAvatarImage, avatarImageUrl } from '../lib/profile-api'
import { fetchSettingsReadiness } from '../lib/settings-readiness'
import { rememberWorkspaceId } from '../lib/workspace-scope'

const migrated = [
  'features/capabilities/api.ts',
  'features/multi-user/api.ts',
  'lib/guardian-api.ts',
  'lib/imports-api.ts',
  'lib/learning-records-api.ts',
  'lib/memory-graph.ts',
  'lib/profile-api.ts',
  'lib/settings-readiness.ts',
]

test('migrated data clients depend directly on the shared API client', () => {
  for (const file of migrated) {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
    const imports = ts.preProcessFile(source, true, true).importedFiles.map(({ fileName }) => {
      const resolved = fileName.startsWith('@/')
        ? fileName.slice(2)
        : fileName.startsWith('.')
          ? path.posix.join(path.posix.dirname(file), fileName)
          : fileName
      return path.posix.normalize(resolved).replace(/\.(?:[cm]?[jt]s|[jt]sx)$/, '')
    })
    assert.ok(imports.includes('shared/api/client'), file)
    assert.ok(!imports.includes('lib/api'), file)
  }
})

function fixture(stub: typeof fetch) {
  const fetch = globalThis.fetch
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let url = new URL('/space?dt_workspace=alpha', 'https://example.test')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      get location() {
        return url
      },
    },
  })
  clearClientCache()
  globalThis.fetch = stub
  return {
    navigate(workspace: string) {
      url = new URL(`/space?dt_workspace=${workspace}`, url.origin)
    },
    restore() {
      clearClientCache()
      rememberWorkspaceId('')
      globalThis.fetch = fetch
      if (descriptor) Object.defineProperty(globalThis, 'window', descriptor)
      else Reflect.deleteProperty(globalThis, 'window')
    },
  }
}

const scoped = (input: RequestInfo | URL) => new URL(String(input), 'https://example.test')

test('capability catalog and readiness retain their request, cache, force, and failure contracts', async () => {
  let catalogCalls = 0
  const env = fixture(async (input, init) => {
    const url = scoped(input)
    assert.equal(init?.credentials, 'include')
    assert.ok(['alpha', 'beta'].includes(url.searchParams.get('dt_workspace') ?? ''))
    if (url.pathname === '/api/capabilities/registered') {
      catalogCalls++
      return Response.json({ capabilities: [{ id: 'example', available: false }] })
    }
    assert.equal(url.pathname, '/api/settings/readiness')
    return Response.json({}, { status: 503 })
  })
  try {
    assert.equal((await fetchCapabilityCatalog())[0].available, false)
    await fetchCapabilityCatalog()
    assert.equal(catalogCalls, 1)
    await fetchCapabilityCatalog({ force: true })
    assert.equal(catalogCalls, 2)
    env.navigate('beta')
    await fetchCapabilityCatalog()
    assert.equal(catalogCalls, 3)
    await assert.rejects(fetchSettingsReadiness, /Capability readiness could not be loaded/)
  } finally {
    env.restore()
  }
})

test('imported-session list caches by workspace and invalidates only after successful import', async () => {
  let listCalls = 0
  let importCalls = 0
  const env = fixture(async (input, init) => {
    const url = scoped(input)
    assert.equal(url.pathname, '/api/imports/chat-history')
    assert.equal(init?.credentials, 'include')
    if (init?.method === 'POST') {
      importCalls++
      const body = JSON.parse(String(init.body))
      assert.equal(body.source, 'chatgpt')
      assert.equal(body.sessions[0].external_id, 'fixture')
      return importCalls === 1
        ? Response.json({}, { status: 403 })
        : Response.json({ imported: 1, skipped: 0, sessions: [] })
    }
    listCalls++
    assert.equal(url.searchParams.get('limit'), '3')
    assert.equal(url.searchParams.get('offset'), '1')
    assert.equal(init?.cache, 'no-store')
    return Response.json({ sessions: [{ session_id: url.searchParams.get('dt_workspace') }] })
  })
  try {
    assert.equal((await listImportedSessions(3, 1))[0].session_id, 'alpha')
    await listImportedSessions(3, 1)
    assert.equal(listCalls, 1)
    env.navigate('beta')
    assert.equal((await listImportedSessions(3, 1))[0].session_id, 'beta')
    assert.equal(listCalls, 2)
    const sessions = [
      {
        external_id: 'fixture',
        title: '',
        source_cwd: '',
        created_at: 1,
        updated_at: 1,
        messages: [],
      },
    ]
    await assert.rejects(() => importChatHistory('chatgpt', sessions), /Import failed: 403/)
    await listImportedSessions(3, 1)
    assert.equal(listCalls, 2)
    await importChatHistory('chatgpt', sessions)
    await listImportedSessions(3, 1)
    assert.equal(listCalls, 3)
  } finally {
    env.restore()
  }
})

test('learning records and memory snapshots preserve scoped JSON requests and partial failure fallback', async () => {
  const calls: Array<{ url: URL; init?: RequestInit }> = []
  const entity = { id: 'book-1', label: 'Fixture', ts: '2026-12-25', content: 'Evidence' }
  const env = fixture(async (input, init) => {
    const url = scoped(input)
    calls.push({ url, init })
    if (url.pathname === '/api/mastery-paths/reading/records') {
      return Response.json({ progress: [], activities: [] })
    }
    if (url.pathname === '/api/memory/snapshot/chat') throw new TypeError('offline')
    if (url.pathname === '/api/memory/snapshot/book') {
      return Response.json({ entities: [entity] })
    }
    if (url.pathname.startsWith('/api/memory/snapshot/')) return Response.json({ entities: [] })
    return Response.json({ content: '# Fixture' })
  })
  try {
    assert.deepEqual(await listLearningRecords(), { progress: [], activities: [] })
    const snapshot = await fetchMemorySnapshot()
    assert.deepEqual(snapshot.l1.chat, [])
    assert.deepEqual(snapshot.l1.book, [entity])
    assert.equal(snapshot.l2.book.title, 'Fixture')
    assert.equal(snapshot.l3.profile.title, 'Fixture')
    // The snapshot intentionally catches each transport error. Assert the
    // captured requests here, beyond that fallback boundary.
    assert.deepEqual(
      calls.map(({ url }) => url.pathname).sort(),
      [
        '/api/mastery-paths/reading/records',
        ...SURFACES.map(surface => `/api/memory/snapshot/${surface}`),
        ...SURFACES.map(surface => `/api/memory/doc/L2/${surface}`),
        ...L3_SLOTS.map(slot => `/api/memory/doc/L3/${slot}`),
      ].sort()
    )
    for (const { url, init } of calls) {
      assert.equal(url.searchParams.get('dt_workspace'), 'alpha')
      assert.equal(init?.credentials, 'include')
    }
  } finally {
    env.restore()
  }
})

test('account transport keeps permission payloads, escaped learner ids, and refusal details', async () => {
  const permission = { create: false, default: 'read' as const, books: {} }
  let calls = 0
  const env = fixture(async (input, init) => {
    const url = scoped(input)
    assert.equal(url.searchParams.get('dt_workspace'), 'alpha')
    assert.equal(init?.credentials, 'include')
    calls++
    if (calls === 1) {
      assert.equal(url.pathname, '/api/multi-user/users/a%2Fb%3Fc/book-permission')
      assert.equal(init?.method, 'PUT')
      assert.deepEqual(JSON.parse(String(init.body)), permission)
      return Response.json({ permission })
    }
    assert.equal(url.pathname, '/api/multi-user/learners/a%2Fb%3Fc/guardian-report')
    return Response.json({ detail: 'Report is not granted' }, { status: 403 })
  })
  try {
    assert.deepEqual(await saveBookPermission('a/b?c', permission), permission)
    await assert.rejects(() => getGuardianReport('a/b?c'), /Report is not granted/)
    assert.equal(calls, 2)
  } finally {
    env.restore()
  }
})

test('profile avatar upload retains the multipart Blob, workspace, credentials, and versioned URL', async () => {
  const env = fixture(async (input, init) => {
    const url = scoped(input)
    assert.equal(url.pathname, '/api/auth/profile/avatar')
    assert.equal(url.searchParams.get('dt_workspace'), 'alpha')
    assert.equal(init?.method, 'PUT')
    assert.equal(init?.credentials, 'include')
    assert.ok(init?.body instanceof FormData)
    const file = init.body.get('file')
    assert.ok(file instanceof Blob)
    assert.equal(file.type, 'image/png')
    assert.equal(await file.text(), 'fixture')
    assert.equal(new Headers(init.headers).has('content-type'), false)
    return Response.json({ avatar: 'img:version-2' })
  })
  try {
    const marker = await uploadAvatarImage(new Blob(['fixture'], { type: 'image/png' }))
    const url = scoped(avatarImageUrl('user/a', marker))
    assert.equal(url.pathname, '/api/auth/avatar/user%2Fa')
    assert.equal(url.searchParams.get('v'), 'version-2')
    assert.equal(url.searchParams.get('dt_workspace'), 'alpha')
  } finally {
    env.restore()
  }
})
