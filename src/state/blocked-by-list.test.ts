import {describe, expect, it} from 'vitest'

import {theyBlockOnly} from '../lib/blocked-text'
import {blockingListName, blockingListsHeading, didOfUri, listHref} from './blocked-by-list'

describe('blocked through a list', () => {
  it('says it is a list, or lists, on a post and on a profile', () => {
    expect(blockingListsHeading(1, 'profile')).toBe('This account blocks you through a list:')
    expect(blockingListsHeading(2, 'profile')).toBe('This account blocks you through lists:')
    expect(blockingListsHeading(1, 'post')).toBe('Post from someone who blocks you through a list:')
  })
  it('names each list, or says it is a block list when its name is unknown', () => {
    expect(blockingListName({uri: 'at://x', name: 'Quiet please'})).toBe('Quiet please')
    expect(blockingListName({uri: 'at://x'})).toBe('A block list')
  })
  it('links the list and finds the author of a post', () => {
    expect(listHref('at://did:plc:owner/app.bsky.graph.list/abc')).toBe('/profile/did:plc:owner/lists/abc')
    expect(listHref('at://did:plc:owner/app.bsky.feed.post/abc')).toBeUndefined()
    expect(didOfUri('at://did:plc:author/app.bsky.feed.post/xyz')).toBe('did:plc:author')
  })
  it('looks for a list only when they block you and you do not block them', () => {
    expect(theyBlockOnly({author: {did: 'did:plc:a', viewer: {blockedBy: true}}})).toBe('did:plc:a')
    expect(theyBlockOnly({author: {did: 'did:plc:a', viewer: {blockedBy: true, blocking: 'at://x'}}})).toBeUndefined()
    expect(theyBlockOnly({author: {did: 'did:plc:a', viewer: {}}})).toBeUndefined()
  })
})
