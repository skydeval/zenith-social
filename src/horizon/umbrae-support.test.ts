import {describe, expect, it} from 'vitest'

import {accountHasSpacesKey, docHasSpacesKey, pdsSupportsUmbrae} from '#/horizon/umbrae/support'

/* A fake server: each path's answer. */
const server = (answers: Record<string, {status: number; body: unknown}>) =>
  (async (url: string | URL) => {
    const path = new URL(String(url)).pathname
    const a = answers[path] ?? {status: 404, body: {error: 'NotFound'}}
    return {status: a.status, json: async () => a.body} as Response
  }) as typeof fetch

const authEverywhere = {status: 401, body: {error: 'AuthMissing'}}

describe('pdsSupportsUmbrae', () => {
  it('trusts a server whose health reports its spaces, though it asks for sign-in on every method', async () => {
    const fetchImpl = server({
      '/xrpc/com.atproto.server.describeServer': {status: 200, body: {did: 'did:web:a.test'}},
      '/xrpc/_health': {status: 200, body: {version: '0.4', spacesMigration: {total: 1}}},
      '/xrpc/com.atproto.space.getSpace': authEverywhere,
      '/xrpc/tools.umbrae.probe.noSuchMethod': authEverywhere,
    })
    expect(await pdsSupportsUmbrae('https://a.test', {fetchImpl, now: 1})).toBe(true)
  })

  it('says no for a server that asks for sign-in everywhere and reports nothing', async () => {
    const fetchImpl = server({
      '/xrpc/com.atproto.server.describeServer': {status: 200, body: {did: 'did:web:b.test'}},
      '/xrpc/_health': {status: 200, body: {version: '0.4'}},
      '/xrpc/com.atproto.space.getSpace': authEverywhere,
      '/xrpc/tools.umbrae.probe.noSuchMethod': authEverywhere,
    })
    expect(await pdsSupportsUmbrae('https://b.test', {fetchImpl, now: 1})).toBe(false)
  })

  const spacesServer = server({
    '/xrpc/com.atproto.server.describeServer': {status: 200, body: {did: 'did:web:c.test'}},
    '/xrpc/_health': {status: 200, body: {version: '0.4', spacesMigration: {total: 1}}},
    '/xrpc/com.atproto.space.getSpace': authEverywhere,
    '/xrpc/tools.umbrae.probe.noSuchMethod': authEverywhere,
  })

  it('tries again when a request gets no answer at all (the first one to a host sometimes fails)', async () => {
    let calls = 0
    const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
      if (calls++ === 0) throw new TypeError('Failed to fetch')
      return spacesServer(url, init)
    }) as typeof fetch
    expect(await pdsSupportsUmbrae('https://c.test', {fetchImpl, now: 1})).toBe(true)
  })

  it('doesn’t remember a server it couldn’t reach as one without Umbrae', async () => {
    const down = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    expect(await pdsSupportsUmbrae('https://d.test', {fetchImpl: down, now: 1})).toBe(false)
    expect(await pdsSupportsUmbrae('https://d.test', {fetchImpl: spacesServer, now: 2})).toBe(true)
  })
})

describe('the account’s spaces key', () => {
  const doc = (ids: string[]) => ({verificationMethod: ids.map((id) => ({id: `did:plc:x${id}`}))})

  it('is there when the DID document has an #atproto_kem method', () => {
    expect(docHasSpacesKey(doc(['#atproto', '#atproto_kem']))).toBe(true)
    expect(docHasSpacesKey(doc(['#atproto']))).toBe(false)
    expect(docHasSpacesKey(undefined)).toBe(false)
  })

  it('is read from the DID’s document, and a failure is a no', async () => {
    const reads: string[] = []
    const fetchImpl = (async (url: string | URL) => {
      reads.push(String(url))
      const has = String(url).includes('withkey')
      return {status: 200, json: async () => doc(has ? ['#atproto', '#atproto_kem'] : ['#atproto'])} as Response
    }) as typeof fetch
    expect(await accountHasSpacesKey('did:plc:withkey', {fetchImpl})).toBe(true)
    expect(await accountHasSpacesKey('did:plc:nokey', {fetchImpl})).toBe(false)
    expect(await accountHasSpacesKey('did:web:a.test', {fetchImpl})).toBe(false)
    expect(reads).toEqual(['https://plc.directory/did:plc:withkey', 'https://plc.directory/did:plc:nokey', 'https://a.test/.well-known/did.json'])
    const failing = (async () => {
      throw new Error('offline')
    }) as typeof fetch
    expect(await accountHasSpacesKey('did:plc:other', {fetchImpl: failing})).toBe(false)
  })
})
