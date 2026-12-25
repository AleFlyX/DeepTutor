import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'

import { getMarginNote4Status } from '../lib/marginnote4-api'
import {
  getSpaceMcpState,
  getMcpSettings,
  MCP_SPACE_BASE_PATH,
  MCP_ADMIN_BASE_PATH,
  McpApiError,
} from '../lib/mcp-api'
import { rememberWorkspaceId } from '../lib/workspace-scope'

test('resource and preview clients depend directly on the shared API boundary', () => {
  const files = [
    'lib/marginnote4-api.ts',
    'lib/mcp-api.ts',
    'components/chat/preview/previewers/OfficePdfPreview.tsx',
    'components/chat/preview/previewers/useTextSource.ts',
    'hooks/useTopicSourceLibrary.ts',
  ]
  for (const file of files) {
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

test('device and MCP requests preserve workspace isolation, credentials, library name and typed refusal', async () => {
  const original = globalThis.fetch
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: new URL('/space?dt_workspace=demo', 'https://example.test') },
  })
  const calls: Array<{ url: URL; init?: RequestInit }> = []
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), 'https://example.test')
    calls.push({ url, init })
    if (url.pathname === '/api/marginnote4/status') {
      return Response.json({ status: 'ok', devices: 1, objects: 2 })
    }
    if (url.pathname === '/api/space/mcp/servers') {
      return Response.json({ servers: {}, status: [], limits: { max_servers: 3 } })
    }
    return Response.json(
      { detail: { code: 'mcp.admin_only', message: 'Admin required' } },
      { status: 403 }
    )
  }
  try {
    assert.deepEqual(await getMarginNote4Status('Demo library'), {
      status: 'ok',
      devices: 1,
      objects: 2,
    })
    assert.equal((await getSpaceMcpState(MCP_SPACE_BASE_PATH)).user?.maxServers, 3)
    await assert.rejects(
      () => getMcpSettings(MCP_ADMIN_BASE_PATH),
      error =>
        error instanceof McpApiError &&
        error.code === 'mcp.admin_only' &&
        error.message === 'Admin required'
    )
    assert.deepEqual(
      calls.map(({ url }) => url.pathname),
      ['/api/marginnote4/status', '/api/space/mcp/servers', '/api/settings/mcp']
    )
    for (const { url, init } of calls) {
      assert.equal(url.searchParams.get('dt_workspace'), 'demo')
      assert.equal(init?.credentials, 'include')
      assert.equal(init?.cache, 'no-store')
    }
    assert.equal(new Headers(calls[0].init?.headers).get('X-MN4-KB'), 'Demo library')
  } finally {
    globalThis.fetch = original
    rememberWorkspaceId('')
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
