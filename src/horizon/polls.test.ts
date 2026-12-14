import {describe, expect, it} from 'vitest'

import {pollOf} from './polls'

const POLL = 'at://did:plc:a/app.nearhorizon.poll/3k1'

describe('finding a post’s poll', () => {
  it('follows the key’s pointer to a public poll, quote or not', () => {
    expect(pollOf({uri: 'at://did:plc:a/app.bsky.feed.post/1', cid: 'p', record: {'app.nearhorizon.poll': {uri: POLL, cid: 'c'}, embed: {$type: 'app.bsky.embed.record', record: {uri: 'at://did:plc:b/app.bsky.feed.post/9'}}}})).toEqual({uri: POLL, cid: 'c'})
  })

  it('reads a poll inside a kryphocron or Umbrae post, addressed by the post', () => {
    const inline = {options: [{text: 'A'}, {text: 'B'}], endsAt: '2026-12-14T00:00:00Z'}
    expect(pollOf({uri: 'at:space/did:plc:a/tools.umbrae.space/g/did:plc:a/tools.umbrae.post/1', cid: 'p', record: {'app.nearhorizon.poll': inline}})).toEqual({
      uri: 'at:space/did:plc:a/tools.umbrae.space/g/did:plc:a/tools.umbrae.post/1',
      cid: 'p',
      inline,
      postUri: 'at:space/did:plc:a/tools.umbrae.space/g/did:plc:a/tools.umbrae.post/1',
    })
  })

  it('addresses a Private-account post’s poll by the post’s public alias, so votes survive going public', () => {
    const inline = {options: [{text: 'A'}, {text: 'B'}], endsAt: '2026-12-14T00:00:00Z'}
    const spaceUri = 'at:space/did:plc:a/tools.umbrae.private/self/did:plc:a/app.bsky.feed.post/3k9'
    expect(pollOf({uri: spaceUri, cid: 'p', record: {'app.nearhorizon.poll': inline}})?.uri).toBe('at://did:plc:a/app.bsky.feed.post/3k9')
  })

  it('falls back to an embed quoting a poll record, and ignores ordinary quotes', () => {
    expect(pollOf({uri: 'x', cid: 'p', record: {embed: {$type: 'app.bsky.embed.record', record: {uri: POLL, cid: 'c'}}}})).toEqual({uri: POLL, cid: ''})
    expect(pollOf({uri: 'x', cid: 'p', record: {embed: {$type: 'app.bsky.embed.record', record: {uri: 'at://did:plc:b/app.bsky.feed.post/9'}}}})).toBeUndefined()
    expect(pollOf({uri: 'x', cid: 'p', record: {text: 'hi'}})).toBeUndefined()
  })
})
