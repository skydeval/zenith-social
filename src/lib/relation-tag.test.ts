import {describe, expect, it} from 'vitest'

import {relationTag} from './moderation'

describe('relationTag', () => {
  it('names a block either way, then a mute, and nothing otherwise', () => {
    expect(relationTag({viewer: {blocking: 'at://x/app.bsky.graph.block/1'}})).toBe('Blocked')
    expect(relationTag({viewer: {blockedBy: true}})).toBe('Blocks you')
    expect(relationTag({viewer: {muted: true}})).toBe('Muted')
    expect(relationTag({viewer: {blocking: 'at://x/app.bsky.graph.block/1', muted: true}})).toBe('Blocked')
    expect(relationTag({viewer: {}})).toBeUndefined()
    expect(relationTag(undefined)).toBeUndefined()
  })
})
