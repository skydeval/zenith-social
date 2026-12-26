import {describe, expect, it} from 'vitest'

import {alertPosters, boxPostAlerts, POST_ALERTS_ID} from './post-alerts'

const post = (uri: string, t: string, did: string) => ({post: {uri, indexedAt: t}, actor: {did}})
const row = (id: string, type: string, t: string, extra: object = {}) => ({id, type, isRead: true, indexedAt: t, ...extra})

describe('post alerts in one box', () => {
  it('puts every post alert into one box where the newest one was, each post once, newest first', () => {
    const list = [
      row('like1', 'like', '2026-12-26T10:00:00Z'),
      row('s1', 'subscribedPost', '2026-12-26T09:00:00Z', {isRead: false, items: [post('p3', '2026-12-26T09:00:00Z', 'ann'), post('p2', '2026-12-26T08:00:00Z', 'bo')]}),
      row('reply1', 'reply', '2026-12-26T07:00:00Z'),
      row('s2', 'subscribedPost', '2026-12-25T09:00:00Z', {items: [post('p2', '2026-12-26T08:00:00Z', 'bo'), post('p1', '2026-12-25T09:00:00Z', 'ann')]}),
    ]
    const out = boxPostAlerts(list)
    expect(out.map((n) => n.id)).toEqual(['like1', POST_ALERTS_ID, 'reply1'])
    const box = out[1] as (typeof list)[number] & {items: ReturnType<typeof post>[]}
    expect(box.type).toBe('postAlerts')
    expect(box.isRead).toBe(false)
    expect(box.items.map((i) => i.post.uri)).toEqual(['p3', 'p2', 'p1'])
    expect(alertPosters(box.items).map((a) => a.did)).toEqual(['ann', 'bo'])
  })
  it('leaves a list without post alerts as it is', () => {
    const list = [row('like1', 'like', '2026-12-26T10:00:00Z')]
    expect(boxPostAlerts(list)).toBe(list)
  })
})
