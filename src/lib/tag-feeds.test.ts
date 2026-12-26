import {describe, expect, it} from 'vitest'

import {isTagPinned, MAX_TAG_FEEDS, moveTagTo, parseTagFeeds, pinTag, stepTag, TAG_FEEDS_TYPE, tagFeedPath, unpinTag, withTagFeeds} from './tag-feeds'

const saved = {$type: 'app.bsky.actor.defs#savedFeedsPrefV2', items: [{id: 'a', type: 'timeline', value: 'following', pinned: true}]}
const entry = (feeds: unknown[]) => ({$type: TAG_FEEDS_TYPE, feeds})

describe('hashtags pinned as feeds', () => {
  it('reads the entry, leaving out anything malformed or repeated', () => {
    const raw = [
      saved,
      entry([
        {id: '1', tag: 'Election2028', sort: 'latest'},
        {id: '2', tag: '#cats', sort: 'odd'},
        {id: '3', tag: 'election2028', sort: 'top'},
        {id: '2', tag: 'dogs'},
        {tag: 'noid'},
        null,
        {id: '4', tag: ''},
      ]),
    ]
    expect(parseTagFeeds(raw)).toEqual([
      {id: '1', tag: 'Election2028', sort: 'latest'},
      {id: '2', tag: 'cats', sort: 'top'},
    ])
    expect(parseTagFeeds([saved])).toEqual([])
  })

  it('pins a hashtag to the end, or changes the sort of one already pinned', () => {
    const list = [{id: '1', tag: 'Election2028', sort: 'top' as const}]
    expect(pinTag('cats', 'latest', 'x')(list)).toEqual([...list, {id: 'x', tag: 'cats', sort: 'latest'}])
    expect(pinTag('#ELECTION2028', 'latest', 'x')(list)).toEqual([{id: '1', tag: 'Election2028', sort: 'latest'}])
    const full = Array.from({length: MAX_TAG_FEEDS}, (_, i) => ({id: String(i), tag: `t${i}`, sort: 'top' as const}))
    expect(pinTag('one-more', 'top')(full)).toBe(full)
  })

  it('applies a change to the list as saved, keeping every other preference', () => {
    const raw = [saved, entry([{id: 'other-device', tag: 'dogs', sort: 'top'}])]
    const next = withTagFeeds(raw, pinTag('cats', 'top', 'x'))
    expect(next[0]).toBe(saved)
    expect(parseTagFeeds(next).map((f) => f.tag)).toEqual(['dogs', 'cats'])
    /* Nothing left: no entry at all. */
    expect(withTagFeeds(next, (l) => unpinTag('cats')(unpinTag('DOGS')(l)))).toEqual([saved])
  })

  it('reorders by drop and by step', () => {
    const list = ['a', 'b', 'c'].map((t) => ({id: t, tag: t, sort: 'top' as const}))
    expect(moveTagTo('a', 'c', true)(list).map((f) => f.id)).toEqual(['b', 'c', 'a'])
    expect(moveTagTo('c', 'a', false)(list).map((f) => f.id)).toEqual(['c', 'a', 'b'])
    expect(stepTag('b', -1)(list).map((f) => f.id)).toEqual(['b', 'a', 'c'])
    expect(stepTag('c', 1)(list)).toBe(list)
  })

  it('opens Top at the tag’s own address and Latest with its sort', () => {
    expect(tagFeedPath({tag: 'Election2028', sort: 'top'})).toBe('/hashtag/Election2028')
    expect(tagFeedPath({tag: 'été', sort: 'latest'})).toBe('/hashtag/%C3%A9t%C3%A9?sort=latest')
    expect(isTagPinned([{id: '1', tag: 'Été', sort: 'top'}], 'été')).toBe(true)
    expect(isTagPinned(undefined, 'x')).toBe(false)
  })
})
