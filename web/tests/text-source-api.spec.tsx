import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useTextSource } from '@/components/chat/preview/previewers/useTextSource'
import { rememberWorkspaceId } from '@/lib/workspace-scope'

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
  rememberWorkspaceId('')
})

it('keeps a served text file in its source workspace through the real shared client', async () => {
  window.history.replaceState({}, '', '/chat?dt_workspace=active')
  const fetch = vi.fn(async () => new Response('fixture'))
  vi.stubGlobal('fetch', fetch)
  const { result } = renderHook(() => useTextSource('/files/notes.txt?dt_workspace=source'))
  await waitFor(() => expect(result.current).toEqual({ kind: 'ready', text: 'fixture' }))
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    '/files/notes.txt?dt_workspace=source',
    expect.objectContaining({ credentials: 'include', signal: expect.any(AbortSignal) })
  )
})

it('aborts the old request and discards its late result while loading a newer source', async () => {
  let settleOld!: (response: Response) => void
  const old = new Promise<Response>(resolve => {
    settleOld = resolve
  })
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(old)
    .mockResolvedValueOnce(new Response('new'))
  vi.stubGlobal('fetch', fetch)
  const { result, rerender } = renderHook(({ url }) => useTextSource(url), {
    initialProps: { url: '/files/old.txt' },
  })
  rerender({ url: '/files/new.txt' })
  await waitFor(() => expect(result.current).toEqual({ kind: 'ready', text: 'new' }))
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
  let consumed!: () => void
  const bodyConsumed = new Promise<void>(resolve => {
    consumed = resolve
  })
  const text = vi.fn(async () => {
    consumed()
    return 'old'
  })
  await act(async () => {
    settleOld({ ok: true, headers: new Headers(), text } as unknown as Response)
    await bodyConsumed
  })
  expect(text).toHaveBeenCalledTimes(1)
  expect(result.current).toEqual({ kind: 'ready', text: 'new' })
})

it('retains inline fallback and size/error handling without reading an oversized body', async () => {
  const text = vi.fn(async () => 'oversized')
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ 'content-length': '8388609' }),
      text,
    } as unknown as Response)
    .mockResolvedValueOnce(Response.json({}, { status: 403 }))
  vi.stubGlobal('fetch', fetch)
  const { result, rerender } = renderHook(({ url }) => useTextSource(url, 'inline'), {
    initialProps: { url: null as string | null },
  })
  expect(result.current).toEqual({ kind: 'ready', text: 'inline' })
  expect(fetch).not.toHaveBeenCalled()
  rerender({ url: '/files/large.txt' })
  await waitFor(() =>
    expect(result.current).toEqual({
      kind: 'error',
      message: 'File is too large to preview as text. Use the Download button.',
    })
  )
  expect(text).not.toHaveBeenCalled()
  rerender({ url: '/files/private.txt' })
  await waitFor(() => expect(result.current).toEqual({ kind: 'error', message: 'HTTP 403' }))
})
