import {describe, expect, it} from 'vitest'

import {addPage, countNew, keepAll, mergeFresh, oldestTime, onlyNew, newestTime, seenMark} from './notif-new'

const at = (iso: string) => ({indexedAt: iso})

describe('marking seen', () => {
  it('reaches the newest notification when this clock is behind the server', () => {
    const requestedAt = Date.parse('2026-11-21T10:00:00Z')
    const notifications = [at('2026-11-21T10:00:02Z'), at('2026-11-21T09:59:00Z')]
    expect(seenMark({requestedAt, notifications})).toBe(Date.parse('2026-11-21T10:00:02Z'))
  })
  it('uses the request time when it is later', () => {
    const requestedAt = Date.parse('2026-11-21T10:00:05Z')
    expect(seenMark({requestedAt, notifications: [at('2026-11-21T10:00:00Z')]})).toBe(requestedAt)
    expect(seenMark({requestedAt, notifications: []})).toBe(requestedAt)
  })
})

describe('new notifications', () => {
  it('counts only rows newer than the newest shown', () => {
    const shown = [at('2026-11-21T10:00:00Z'), at('2026-11-21T09:00:00Z')]
    const fresh = [at('2026-11-21T10:05:00Z'), at('2026-11-21T10:01:00Z'), at('2026-11-21T10:00:00Z'), at('2026-11-21T09:00:00Z')]
    expect(countNew(fresh, shown)).toBe(2)
  })
  it('finds nothing new in the same page', () => {
    const shown = [at('2026-11-21T10:00:00Z')]
    expect(countNew(shown, shown)).toBe(0)
  })
  it('treats an empty list as older than anything', () => {
    expect(newestTime([])).toBe(0)
    expect(countNew([at('2026-11-21T10:00:00Z')], [])).toBe(1)
  })
  it('ignores unreadable times', () => {
    expect(newestTime([at('nope'), at('2026-11-21T10:00:00Z')])).toBe(Date.parse('2026-11-21T10:00:00Z'))
  })

  it('puts a fresh page on top, keeping older pages and dropping rows it replaced', () => {
    const n = (id: string, h: number) => ({id, indexedAt: `2026-11-21T${String(h).padStart(2, '0')}:00:00Z`})
    const shown = [n('g1', 10), n('b', 9), n('c', 8), n('d', 7)]
    /* g1 grew into g2 (new id, newer); b is still on the first page. */
    const r = mergeFresh([n('g2', 11), n('b', 9), n('c', 8)], shown)
    expect(r.replaced).toBe(false)
    expect(r.list.map((x) => x.id)).toEqual(['g2', 'b', 'c', 'd'])
    /* A fresh page that doesn't reach the shown ones: there may be a gap, so it replaces them. */
    const g = mergeFresh([n('x', 13), n('y', 12)], shown)
    expect(g.replaced).toBe(true)
    expect(g.list.map((x) => x.id)).toEqual(['x', 'y'])
  })
})

describe('onlyNew: no shown row is taken away', () => {
  const g = (id: string, type: string, post: string, dids: string[], t = '2026-11-23T10:00:00Z') => ({id, type, indexedAt: t, post: {uri: post}, actors: dids.map((did) => ({did})), actorDids: dids, count: dids.length})
  it('a new like on a post you saw likes of comes in as its own row; the shown row stays where it was', () => {
    const shown = [g('like-b', 'like', 'at://p/2', ['bo'], '2026-11-23T10:30:00Z'), g('like-a', 'like', 'at://p/1', ['ann', 'dee'])]
    const fresh = [g('like-c', 'like', 'at://p/1', ['cat', 'ann', 'dee'], '2026-11-23T11:00:00Z'), g('like-b', 'like', 'at://p/2', ['bo'], '2026-11-23T10:30:00Z')]
    const cut = onlyNew(fresh, shown)
    expect(cut.map((n) => [n.id, n.actorDids, n.count])).toEqual([['like-c', ['cat'], 1], ['like-b', ['bo'], 1]])
    const {list} = keepAll(cut, shown)
    expect(list.map((n) => n.id)).toEqual(['like-c', 'like-b', 'like-a'])
    expect(list.find((n) => n.id === 'like-a')!.actorDids).toEqual(['ann', 'dee'])
  })
  it('drops a regrouped row holding only people shown already', () => {
    const shown = [g('like-a', 'like', 'at://p/1', ['ann']), g('like-x', 'like', 'at://p/1', ['bo'], '2026-11-22T10:00:00Z')]
    const fresh = [g('like-y', 'like', 'at://p/1', ['ann', 'bo'])]
    expect(onlyNew(fresh, shown)).toEqual([])
  })
  it('the same row read again updates in place', () => {
    const shown = [g('like-a', 'like', 'at://p/1', ['ann'])]
    const fresh = [g('like-a', 'like', 'at://p/1', ['ann', 'eve'])]
    expect(onlyNew(fresh, shown)[0]!.actorDids).toEqual(['ann', 'eve'])
  })
  it('leaves another post, another kind and replies alone', () => {
    const shown = [g('like-a', 'like', 'at://p/1', ['ann'])]
    const reply = {id: 'r', type: 'reply', indexedAt: '2026-11-23T10:00:00Z', post: {uri: 'at://p/1'}, actor: {did: 'ann'}}
    const fresh = [g('like-c', 'like', 'at://p/9', ['ann']), g('rp-d', 'repost', 'at://p/1', ['ann']), reply]
    expect(onlyNew(fresh as never[], shown as never[]).map((n: {id: string}) => n.id)).toEqual(['like-c', 'rp-d', 'r'])
  })
  it('a later page adds its rows without folding shown ones', () => {
    const shown = [g('like-a', 'like', 'at://p/1', ['ann'], '2026-11-23T10:00:00Z')]
    const more = [g('like-z', 'like', 'at://p/1', ['ann', 'old'], '2026-11-20T10:00:00Z')]
    const list = addPage(shown, more)
    expect(list.map((n) => [n.id, n.actorDids])).toEqual([['like-a', ['ann']], ['like-z', ['old']]])
  })
})

describe('oldestTime', () => {
  it('is the oldest parseable time, or Infinity for none', () => {
    expect(oldestTime([at('2026-12-31T10:00:00Z'), at('bad'), at('2026-12-29T10:00:00Z')])).toBe(Date.parse('2026-12-29T10:00:00Z'))
    expect(oldestTime([])).toBe(Infinity)
  })
})
