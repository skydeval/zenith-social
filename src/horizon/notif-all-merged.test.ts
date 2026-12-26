import {describe, expect, it} from 'vitest'

import {readMerged} from '#/horizon/notifications/grouped-fallback'

type N = {uri: string; reason: string; indexedAt: string; author: {did: string}; record: object}

/* A notifications server: newest first, `limit` per page, reasons filtered, a time cursor (as the AppView's). `all` can grow at the top between reads. */
function server(all: N[]) {
  const calls: Array<{reasons?: string[]; cursor?: string}> = []
  const client = {
    call: async (_m: unknown, p: {limit: number; cursor?: string; reasons?: string[]}) => {
      calls.push({reasons: p.reasons, cursor: p.cursor})
      const list = all.filter((n) => (p.reasons ? p.reasons.includes(n.reason) : true) && (!p.cursor || n.indexedAt < p.cursor))
      const page = list.slice(0, p.limit)
      return {notifications: page, seenAt: '2026-12-24T00:00:00.000Z', ...(list.length > p.limit ? {cursor: page[page.length - 1]!.indexedAt} : {})}
    },
  }
  return {client: client as never, calls}
}

/* `count` notifications a second apart, newest first, cycling through `reasons`. */
function make(count: number, reasons: string[], start = Date.parse('2026-12-24T12:00:00.000Z'), tag = 'a'): N[] {
  return Array.from({length: count}, (_, i) => ({
    uri: `at://did:plc:${tag}${i}/app.bsky.feed.like/${i}`,
    reason: reasons[i % reasons.length],
    indexedAt: new Date(start - i * 1000).toISOString(),
    author: {did: `did:plc:a${i}`},
    record: {},
  }))
}

async function walk(client: never) {
  const pages: string[][] = []
  let cursor: string | undefined
  do {
    const page = await readMerged(client, cursor)
    pages.push(page.notifications.map((n) => n.uri))
    cursor = page.cursor
  } while (cursor && pages.length < 100)
  return pages
}

describe('All: every tab merged', () => {
  it('a busy list and a quiet one come out in time order, page after page', async () => {
    /* An hour of likes a few seconds apart, and a follow a day for a week. */
    const start = Date.parse('2026-12-24T12:00:00.000Z')
    const likes = make(300, ['like'], start)
    const follows = make(7, ['follow'], start - 1500, 'f').map((n, i) => ({...n, indexedAt: new Date(start - 1500 - i * 86_400_000).toISOString()}))
    const all = [...likes, ...follows].sort((a, b) => b.indexedAt.localeCompare(a.indexedAt))
    const {client} = server(all)
    const pages = await walk(client)
    /* Each page is the next 50 newest: no likes turn up later above what's been shown. */
    expect(pages.flat()).toEqual(all.map((n) => n.uri))
    expect(pages[0]).toEqual(all.slice(0, 50).map((n) => n.uri))
  })

  it('new notifications arriving between pages change nothing further down', async () => {
    const start = Date.parse('2026-12-24T12:00:00.000Z')
    const all = make(200, ['like', 'like', 'like', 'reply', 'follow'], start)
    const {client} = server(all)
    const first = await readMerged(client, undefined)
    all.unshift(...make(20, ['like', 'reply'], start + 60_000, 'new'))
    const second = await readMerged(client, first.cursor)
    expect([...first.notifications, ...second.notifications].map((n) => n.uri)).toEqual(all.slice(20, 120).map((n) => n.uri))
  })

  it('shows every notification exactly once across its pages', async () => {
    const all = make(700, ['like', 'like', 'like', 'reply', 'like', 'follow', 'like-via-repost', 'repost', 'like', 'mention', 'subscribed-post'])
    const {client} = server(all)
    const pages = await walk(client)
    const flat = pages.flat()
    expect(flat.length).toBe(all.length)
    expect(new Set(flat)).toEqual(new Set(all.map((n) => n.uri)))
    expect(pages.length).toBeGreaterThan(1)
  })

  it('counts a follow-back as a follow', async () => {
    const all = make(4, ['follow-back', 'like', 'follow', 'reply'])
    const {client} = server(all)
    const page = await readMerged(client, undefined)
    expect(page.notifications.map((n) => n.reason)).toEqual(['follow', 'like', 'follow', 'reply'])
  })

  it('asks each tab for its own kinds', async () => {
    const {client, calls} = server([])
    await readMerged(client, undefined)
    const asked = calls.map((c) => c.reasons?.join(',') ?? '')
    for (const kinds of ['like,like-via-repost', 'reply,quote,mention', 'follow,follow-back', 'subscribed-post']) expect(asked).toContain(kinds)
    expect(asked).not.toContain('')
  })
})
