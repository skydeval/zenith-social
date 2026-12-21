import {describe, expect, it} from 'vitest'

import {draftThreadgate, fromServerDraft, toServerDraft} from './drafts'

describe('drafts', () => {
  it('writes posts, self-labels and reply and quote settings in the drafts service shape', () => {
    const d = toServerDraft([{text: 'one', labels: ['nudity']}, {text: 'two'}], [{$type: 'app.bsky.feed.threadgate#followingRule'}], true)
    expect(d.$type).toBe('app.bsky.draft.defs#draft')
    expect(d.posts).toEqual([
      {$type: 'app.bsky.draft.defs#draftPost', text: 'one', labels: {$type: 'com.atproto.label.defs#selfLabels', values: [{val: 'nudity'}]}},
      {$type: 'app.bsky.draft.defs#draftPost', text: 'two'},
    ])
    expect(d.threadgateAllow).toEqual([{$type: 'app.bsky.feed.threadgate#followingRule'}])
    expect(d.postgateEmbeddingRules).toEqual([{$type: 'app.bsky.feed.postgate#disableRule'}])
    expect(d.deviceName.length).toBeLessThanOrEqual(100)
  })

  it('turns the composer\'s reply choice into threadgate rules the service takes', () => {
    expect(draftThreadgate([{type: 'everybody'}])).toBeUndefined()
    expect(draftThreadgate([{type: 'nobody'}])).toEqual([])
    expect(draftThreadgate([{type: 'mention'}, {type: 'followers'}, {type: 'following'}, {type: 'list', list: 'at://did:plc:x/app.bsky.graph.list/1'}])).toEqual([
      {$type: 'app.bsky.feed.threadgate#mentionRule'},
      {$type: 'app.bsky.feed.threadgate#followerRule'},
      {$type: 'app.bsky.feed.threadgate#followingRule'},
      {$type: 'app.bsky.feed.threadgate#listRule', list: 'at://did:plc:x/app.bsky.graph.list/1'},
    ])
    const d = toServerDraft([{text: 'x'}], draftThreadgate([{type: 'everybody'}]), false) as Record<string, unknown>
    expect('threadgateAllow' in d).toBe(false)
  })

  it('leaves out settings that are the defaults', () => {
    const d = toServerDraft([{text: 'x'}], undefined, false) as Record<string, unknown>
    expect('threadgateAllow' in d).toBe(false)
    expect('postgateEmbeddingRules' in d).toBe(false)
  })

  it('reads a saved draft back', () => {
    const s = fromServerDraft({id: 'd1', updatedAt: '2026-11-21T00:00:00Z', draft: {posts: [{text: 'a', labels: {values: [{val: 'porn'}]}}, {text: 'b'}]}})
    expect(s).toEqual({id: 'd1', updatedAt: '2026-11-21T00:00:00Z', kryphocron: false, posts: [{text: 'a', labels: ['porn']}, {text: 'b', labels: undefined}]})
  })
})
