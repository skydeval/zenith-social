import {describe, expect, it} from 'vitest'

import {addPage, keepAll} from './notif-new'

const row = (id: string, min: number) => ({id, indexedAt: new Date(Date.UTC(2026, 11, 24, 12, min)).toISOString()})

describe('a notification once shown stays', () => {
  it('keeps a shown like the fresh read left out, in its place by time', () => {
    const shown = [row('alert-a', 50), row('like-b', 45), row('alert-c', 40)]
    const fresh = [row('new-d', 55), row('alert-a', 50), row('alert-c', 40)]
    const {list, replaced} = keepAll(fresh, shown)
    expect(list.map((n) => n.id)).toEqual(['new-d', 'alert-a', 'like-b', 'alert-c'])
    expect(replaced).toBe(false)
  })

  it('takes the fresh version of a row it already shows', () => {
    const shown = [{...row('like-b', 45), count: 1}]
    const fresh = [{...row('like-b', 45), count: 3}]
    expect(keepAll(fresh, shown).list).toEqual(fresh)
  })

  it('keeps everything over a gap, and pages on from the fresh page', () => {
    const shown = [row('old-a', 10), row('old-b', 5)]
    const fresh = [row('new-c', 50), row('new-d', 40)]
    const {list, replaced} = keepAll(fresh, shown)
    expect(list.map((n) => n.id)).toEqual(['new-c', 'new-d', 'old-a', 'old-b'])
    expect(replaced).toBe(true)
  })

  it('puts a later page in by time, without repeating a shown row', () => {
    const shown = [row('a', 50), row('b', 30)]
    const more = [row('b', 30), row('c', 40), row('d', 20)]
    expect(addPage(shown, more).map((n) => n.id)).toEqual(['a', 'c', 'b', 'd'])
  })
})
