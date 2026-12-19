import {describe, expect, it} from 'vitest'

import {goneText, whyGone} from './account-gone'

/* A fetch that answers from a table of URL prefixes. */
function fakeFetch(table: Array<[string, number, unknown]>): typeof fetch {
  return (async (url: string) => {
    const hit = table.find(([prefix]) => String(url).startsWith(prefix))
    if (!hit) return new Response('{}', {status: 404})
    return new Response(JSON.stringify(hit[2]), {status: hit[1]})
  }) as typeof fetch
}

const err = (error: string, message: string) => Object.assign(new Error(message), {error})
const DID = 'did:plc:gone'
const relay = `https://bsky.network/xrpc/com.atproto.sync.getRepoStatus?did=${encodeURIComponent(DID)}`
const resolve = 'https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=gone.test'

describe('why a profile cannot be shown', () => {
  it('says taken down for AccountTakedown, and suspended when the relay says so', async () => {
    const e = err('AccountTakedown', 'Account has been suspended')
    expect(await whyGone(e, DID, fakeFetch([[relay, 200, {active: false, status: 'takendown'}]]))).toEqual({kind: 'takendown', did: DID})
    expect(await whyGone(e, DID, fakeFetch([[relay, 200, {active: false, status: 'suspended'}]]))).toEqual({kind: 'suspended', did: DID})
    expect((await whyGone(e, DID, fakeFetch([])))?.kind).toBe('takendown')
  })

  it('says deactivated for AccountDeactivated', async () => {
    expect((await whyGone(err('AccountDeactivated', 'Account is deactivated'), DID, fakeFetch([])))?.kind).toBe('deactivated')
  })

  it('tells a deleted account from a handle that points nowhere', async () => {
    const nf = err('InvalidRequest', 'Profile not found')
    expect(await whyGone(nf, 'gone.test', fakeFetch([[resolve, 400, {error: 'InvalidRequest'}]]))).toEqual({kind: 'missing'})
    expect(await whyGone(nf, DID, fakeFetch([[relay, 200, {active: false, status: 'deleted'}]]))).toEqual({kind: 'deleted', did: DID})
    expect(await whyGone(nf, DID, fakeFetch([[relay, 404, {error: 'RepoNotFound'}], [`https://plc.directory/${DID}`, 410, {}]]))).toEqual({kind: 'deleted', did: DID})
    expect(await whyGone(nf, '@gone.test', fakeFetch([[resolve, 200, {did: DID}], [relay, 200, {active: false, status: 'deactivated'}]]))).toEqual({kind: 'deactivated', did: DID})
  })

  it('leaves other failures to "Couldn’t load"', async () => {
    expect(await whyGone(new TypeError('Failed to fetch'), DID, fakeFetch([]))).toBeUndefined()
    expect(await whyGone(err('InternalServerError', 'oops'), DID, fakeFetch([]))).toBeUndefined()
  })

  it('words each case', () => {
    expect(goneText({kind: 'missing'}, 'gone.test')).toBe('No account has the handle @gone.test.')
    expect(goneText({kind: 'missing', did: DID}, 'gone.test')).toBe('This account couldn’t be found.')
    expect(goneText({kind: 'suspended'})).toBe('This account is suspended.')
  })
})
