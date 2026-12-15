import {beforeEach, describe, expect, it, vi} from 'vitest'

const spaceWrites: Array<{op: string; ref: Record<string, unknown>; record?: unknown}> = []
let hasKey = true

vi.mock('#/horizon/umbrae/protocol', () => ({
  putSpaceRecord: async (_pds: unknown, a: Record<string, unknown>) => void spaceWrites.push({op: 'put', ref: a, record: a.record}),
  deleteSpaceRecord: async (_pds: unknown, a: Record<string, unknown>) => void spaceWrites.push({op: 'delete', ref: a}),
  getSpaceRecord: async () => ({}),
}))
vi.mock('#/horizon/umbrae/groups', () => ({ensureOnlyMe: async (_pds: unknown, me: string) => `at:space/${me}/tools.umbrae.space/self`}))
vi.mock('#/horizon/umbrae/support', () => ({accountHasSpacesKey: async () => hasKey}))

import {VOTE_COLLECTION, voteRkey} from '../lib/poll'
import {castVote, movePublicVotes, voteWhere, withdrawVote} from './polls'

const ME = 'did:plc:me'
const POLL = {uri: 'at://did:plc:a/app.nearhorizon.poll/3k1', cid: 'c1'}

/** A fake PDS: the calls it got, and the public votes in the repo. */
function pds(repo: Array<{uri: string; value: Record<string, unknown>}> = []) {
  const calls: Array<{nsid: string; params: Record<string, unknown>}> = []
  return {
    calls,
    repo,
    call: async (method: {$type?: string; nsid?: string} | unknown, params: Record<string, unknown>) => {
      const nsid = JSON.stringify(method) ?? ''
      calls.push({nsid, params})
      if (nsid.includes('listRecords')) return {records: repo}
      return {}
    },
  }
}

beforeEach(() => {
  spaceWrites.length = 0
  hasKey = true
})

describe('where a vote goes', () => {
  it('in public without spaces; in the space with them and the permission; else asks', async () => {
    hasKey = false
    expect(await voteWhere(ME, undefined)).toBe('public')
    hasKey = true
    expect(await voteWhere(ME, true)).toBe('space')
    expect(await voteWhere(ME, false)).toBe('grant')
    expect(await voteWhere(ME, undefined)).toBeUndefined()
  })

  it('a public vote is a record in the voter’s repo, keyed by the poll', async () => {
    const p = pds()
    await castVote(p as never, ME, POLL, [1], 'public')
    expect(spaceWrites).toEqual([])
    const put = p.calls.find((c) => c.nsid.includes('putRecord'))!
    expect(put.params).toMatchObject({repo: ME, collection: VOTE_COLLECTION, rkey: await voteRkey(POLL.uri), record: {subject: POLL, options: [1]}})
  })

  it('never a public vote on a kryphocron or Umbrae post’s poll', async () => {
    const p = pds()
    const inline = {uri: 'at:space/did:plc:a/tools.umbrae.space/g/did:plc:a/tools.umbrae.post/1', cid: 'p'}
    await expect(castVote(p as never, ME, inline, [0], 'public')).rejects.toThrow()
    expect(p.calls).toEqual([])
  })

  it('a space vote goes in the only-me space', async () => {
    const p = pds()
    await castVote(p as never, ME, POLL, [0], 'space')
    expect(p.calls.some((c) => c.nsid.includes('putRecord'))).toBe(false)
    expect(spaceWrites[0]).toMatchObject({op: 'put', ref: {repo: ME, collection: VOTE_COLLECTION, rkey: await voteRkey(POLL.uri)}})
  })

  it('taking a vote back deletes it wherever it is', async () => {
    const p = pds()
    await withdrawVote(p as never, ME, POLL.uri, 'space')
    expect(p.calls.some((c) => c.nsid.includes('deleteRecord'))).toBe(true)
    expect(spaceWrites[0]?.op).toBe('delete')
  })
})

describe('moving public votes into the space', () => {
  it('writes each into the space under the same key, then deletes the public one', async () => {
    const rkey = await voteRkey(POLL.uri)
    const value = {$type: VOTE_COLLECTION, subject: POLL, options: [2], createdAt: '2026-12-14T00:00:00Z'}
    const p = pds([
      {uri: `at://${ME}/${VOTE_COLLECTION}/${rkey}`, value},
      {uri: `at://${ME}/${VOTE_COLLECTION}/notthepollskey`, value},
    ])
    expect(await movePublicVotes(p as never, ME)).toBe(1)
    expect(spaceWrites).toEqual([{op: 'put', ref: expect.objectContaining({rkey}), record: value}])
    const del = p.calls.filter((c) => c.nsid.includes('deleteRecord'))
    expect(del.map((c) => c.params.rkey)).toEqual([rkey])
    /* Once per account and session. */
    expect(await movePublicVotes(p as never, ME)).toBe(0)
  })
})
