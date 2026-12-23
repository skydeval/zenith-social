import {describe, expect, it} from 'vitest'
import {mergeModLists} from './mod-lists'

describe('mergeModLists', () => {
  it('shows your own lists first, then subscribed ones, each once', () => {
    const own = [{uri: 'a'}, {uri: 'b'}]
    const blocks = [{uri: 'c'}, {uri: 'a'}]
    const mutes = [{uri: 'd'}, {uri: 'c'}]
    expect(mergeModLists(own, blocks, mutes).map((l) => l.uri)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('shows subscribed lists when you have none of your own', () => {
    expect(mergeModLists([], [{uri: 'x'}], []).map((l) => l.uri)).toEqual(['x'])
  })
})
