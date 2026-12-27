import {describe, expect, it} from 'vitest'

import {alertPosters, boxPostAlerts, POST_ALERTS_ID, splitPostAlerts} from './post-alerts'

const post = (uri: string, t: string, did: string) => ({post: {uri, indexedAt: t}, actor: {did}})
const row = (id: string, type: string, t: string, extra: object = {}) => ({id, type, isRead: true, indexedAt: t, ...extra})

describe('post alert boxes', () => {
  type Box = ReturnType<typeof row> & {items: ReturnType<typeof post>[]}
  const ids = (out: {id: string}[]) => out.map((n) => n.id)
  it('puts posts that come in together into one box, each post once, newest first', () => {
    const list = [
      row('like1', 'like', '2026-12-26T10:00:00Z'),
      row('s1', 'subscribedPost', '2026-12-26T09:03:00Z', {isRead: false, items: [post('p3', '2026-12-26T09:03:00Z', 'ann'), post('p2', '2026-12-26T09:01:00Z', 'bo')]}),
      row('s2', 'subscribedPost', '2026-12-26T09:00:00Z', {items: [post('p2', '2026-12-26T09:01:00Z', 'bo'), post('p1', '2026-12-26T09:00:00Z', 'ann')]}),
      row('reply1', 'reply', '2026-12-26T07:00:00Z'),
    ]
    const out = boxPostAlerts(list)
    expect(ids(out)).toEqual(['like1', `${POST_ALERTS_ID}:p3`, 'reply1'])
    const box = out[1] as Box
    expect(box.type).toBe('postAlerts')
    expect(box.isRead).toBe(false)
    expect(box.indexedAt).toBe('2026-12-26T09:03:00.000Z')
    expect(box.items.map((i) => i.post.uri)).toEqual(['p3', 'p2', 'p1'])
    expect(alertPosters(box.items).map((a) => a.did)).toEqual(['ann', 'bo'])
  })
  it('keeps posts hours apart, from different people, in one box', () => {
    const list = [row('s1', 'subscribedPost', '2026-12-26T20:00:00Z', {items: [post('p3', '2026-12-26T20:00:00Z', 'a'), post('p2', '2026-12-26T14:00:00Z', 'b'), post('p1', '2026-12-26T09:00:00Z', 'a')]})]
    const out = boxPostAlerts(list) as Box[]
    expect(ids(out)).toEqual([`${POST_ALERTS_ID}:p3`])
    expect(alertPosters(out[0]!.items).map((a) => a.did)).toEqual(['a', 'b'])
  })
  it('starts the next box down for posts more than two days before the newest', () => {
    const list = [row('s1', 'subscribedPost', '2026-12-26T09:00:00Z', {items: [post('p3', '2026-12-26T09:00:00Z', 'a'), post('p2', '2026-12-25T09:00:00Z', 'b'), post('p1', '2026-12-24T08:00:00Z', 'c')]})]
    const out = boxPostAlerts(list) as Box[]
    expect(ids(out)).toEqual([`${POST_ALERTS_ID}:p3`, `${POST_ALERTS_ID}:p1`])
    expect(out[0]!.items.map((i) => i.post.uri)).toEqual(['p3', 'p2'])
  })
  it("doesn't split a box when another notification comes in between", () => {
    const list = [
      row('s1', 'subscribedPost', '2026-12-26T09:02:00Z', {items: [post('p2', '2026-12-26T09:02:00Z', 'a'), post('p1', '2026-12-26T09:00:00Z', 'b')]}),
    ]
    const withLike = [row('like1', 'like', '2026-12-26T09:01:00Z'), ...list].sort((x, y) => y.indexedAt.localeCompare(x.indexedAt))
    expect(ids(boxPostAlerts(withLike))).toEqual([`${POST_ALERTS_ID}:p2`, 'like1'])
  })
  it('moves the box to the top when a new post comes in', () => {
    const list = [row('like1', 'like', '2026-12-26T09:05:00Z'), row('s1', 'subscribedPost', '2026-12-26T09:00:00Z', {items: [post('p1', '2026-12-26T09:00:00Z', 'a')]})]
    const later = [row('s2', 'subscribedPost', '2026-12-26T09:10:00Z', {items: [post('p2', '2026-12-26T09:10:00Z', 'b')]}), ...list]
    expect(ids(boxPostAlerts(list))).toEqual(['like1', `${POST_ALERTS_ID}:p1`])
    expect(ids(boxPostAlerts(later))).toEqual([`${POST_ALERTS_ID}:p2`, 'like1'])
  })
  it('leaves a list without post alerts as it is', () => {
    const list = [row('like1', 'like', '2026-12-26T10:00:00Z')]
    expect(boxPostAlerts(list)).toBe(list)
  })
})

describe('post alerts one by one', () => {
  const item = (uri: string, did: string, at: string) => ({post: {uri, indexedAt: at}, actor: {did}})
  it('splits a group into a row per post, each with its own key and time', () => {
    const group = {id: 'g1', type: 'subscribedPost', isRead: false, indexedAt: '2026-12-26T10:00:00Z', items: [item('at://a/1', 'a', '2026-12-26T10:00:00Z'), item('at://b/2', 'b', '2026-12-26T09:00:00Z')]}
    const like = {id: 'l1', type: 'like', isRead: true, indexedAt: '2026-12-26T08:00:00Z'}
    const out = splitPostAlerts([group, like])
    expect(out.map((n) => n.id)).toEqual(['g1|at://a/1', 'g1|at://b/2', 'l1'])
    expect(out[1]!.indexedAt).toBe('2026-12-26T09:00:00Z')
    expect((out[1] as typeof group).items).toHaveLength(1)
    expect(out[1]!.isRead).toBe(false)
  })
  it('leaves a one-post group as it is', () => {
    const group = {id: 'g1', type: 'subscribedPost', isRead: true, indexedAt: '2026-12-26T10:00:00Z', items: [item('at://a/1', 'a', '2026-12-26T10:00:00Z')]}
    expect(splitPostAlerts([group])[0]).toBe(group)
  })
})
