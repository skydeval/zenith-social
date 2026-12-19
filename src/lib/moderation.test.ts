import {type ModerationOpts} from '@bsky/sdk/moderation'
import {afterEach, describe, expect, it} from 'vitest'

import {setModerationOptsForTests} from '../horizon/moderation'
import type {PostView} from '../types'
import {moderatePostView, moderateQuoted} from './moderation'

const ME = 'did:plc:me'

function opts(over: Partial<ModerationOpts['prefs']> = {}): ModerationOpts {
  return {
    userDid: ME as ModerationOpts['userDid'],
    prefs: {
      adultContentEnabled: false,
      labels: {},
      /* The SDK only acts on labels from labelers the viewer subscribes to. */
      labelers: [{did: 'did:plc:labeler' as never, labels: {}}],
      mutedWords: [],
      hiddenPosts: [],
      ...over,
    },
    labelDefs: {},
  }
}

let n = 0
function post(over: Partial<PostView> = {}): PostView {
  n++
  return {
    uri: `at://did:plc:author/app.bsky.feed.post/p${n}`,
    cid: `cid${n}`,
    author: {did: 'did:plc:author', handle: 'author.test', viewer: {}} as PostView['author'],
    record: {text: 'just a post', createdAt: new Date().toISOString(), $type: 'app.bsky.feed.post'} as PostView['record'],
    indexedAt: new Date().toISOString(),
    labels: [],
    ...over,
  }
}

const label = (val: string) => ({src: 'did:plc:labeler', uri: 'at://x', val, cts: new Date().toISOString()})

afterEach(() => setModerationOptsForTests(undefined))

describe('moderation decisions', () => {
  it('leaves a clean post alone', () => {
    setModerationOptsForTests(opts())
    const d = moderatePostView(post(), 'list')
    expect(d).toMatchObject({filter: false, blur: false, blurMedia: false})
  })

  it('filters a !hide post from lists and allows no reveal', () => {
    setModerationOptsForTests(opts())
    const p = post({labels: [label('!hide')]})
    expect(moderatePostView(p, 'list').filter).toBe(true)
    const view = moderatePostView(p, 'view')
    expect(view.blur).toBe(true)
    expect(view.noOverride).toBe(true)
  })

  it('covers a post with a muted word', () => {
    setModerationOptsForTests(
      opts({mutedWords: [{value: 'spoiler', targets: ['content'], actorTarget: 'all'} as never]}),
    )
    const d = moderatePostView(post({record: {text: 'big spoiler here', createdAt: new Date().toISOString(), $type: 'app.bsky.feed.post'} as never}), 'list')
    expect(d.filter || d.blur).toBe(true)
    expect(d.reasons.join(' ')).toMatch(/Muted word/)
  })

  it('covers a muted account in lists', () => {
    setModerationOptsForTests(opts())
    const p = post({author: {did: 'did:plc:author', handle: 'author.test', viewer: {muted: true}} as never})
    const d = moderatePostView(p, 'list')
    expect(d.filter || d.blur).toBe(true)
  })

  it('ignores labels from a labeler the viewer does not subscribe to', () => {
    setModerationOptsForTests(opts({labelers: []}))
    const p = post({labels: [{...label('!hide'), src: 'did:plc:stranger'}]})
    expect(moderatePostView(p, 'list').filter).toBe(false)
  })

  it('hides adult media when adult content is off', () => {
    setModerationOptsForTests(opts({adultContentEnabled: false}))
    const d = moderatePostView(post({labels: [label('porn')]}), 'list')
    expect(d.filter || d.blur || d.blurMedia).toBe(true)
  })
})

describe('quote posts are judged on their own', () => {
  const now = () => new Date().toISOString()
  const quoted = (author: Record<string, unknown>, text = 'the quoted post') => ({
    $type: 'app.bsky.embed.record#viewRecord',
    uri: 'at://did:plc:other/app.bsky.feed.post/q1',
    cid: 'cidq',
    author: {did: 'did:plc:other', handle: 'other.test', ...author},
    value: {text, createdAt: now(), $type: 'app.bsky.feed.post'},
    indexedAt: now(),
    labels: [],
  })
  const quoting = (record: unknown, withMedia = false) =>
    post({
      embed: (withMedia
        ? {$type: 'app.bsky.embed.recordWithMedia#view', record: {record}, media: {$type: 'app.bsky.embed.images#view', images: []}}
        : {$type: 'app.bsky.embed.record#view', record}) as never,
    })

  it('shows a quote of a muted account, and covers only the quote card', () => {
    setModerationOptsForTests(opts())
    const q = quoted({viewer: {muted: true}})
    for (const withMedia of [false, true]) {
      expect(moderatePostView(quoting(q, withMedia), 'list')).toMatchObject({filter: false, blur: false})
    }
    expect(moderateQuoted(q as never).blur).toBe(true)
  })

  it('shows a quote of an account you block, or that blocks you', () => {
    setModerationOptsForTests(opts())
    const blocked = {$type: 'app.bsky.embed.record#viewBlocked', uri: 'at://did:plc:other/app.bsky.feed.post/q1', blocked: true, author: {did: 'did:plc:other', viewer: {blocking: 'at://x'}}}
    expect(moderatePostView(quoting(blocked), 'list')).toMatchObject({filter: false, blur: false})
    expect(moderatePostView(quoting(quoted({viewer: {blockedBy: true}})), 'list')).toMatchObject({filter: false, blur: false})
  })

  it('shows a quote of a post you hid, and covers only the quote card', () => {
    const q = quoted({viewer: {}})
    setModerationOptsForTests(opts({hiddenPosts: [q.uri as never]}))
    expect(moderatePostView(quoting(q), 'list')).toMatchObject({filter: false, blur: false})
    expect(moderateQuoted(q as never).blur).toBe(true)
  })

  it('a muted word only in the quoted text covers only the quote card', () => {
    setModerationOptsForTests(opts({mutedWords: [{value: 'spoiler', targets: ['content'], actorTarget: 'all'} as never]}))
    const q = quoted({viewer: {}}, 'big spoiler here')
    expect(moderatePostView(quoting(q), 'list')).toMatchObject({filter: false, blur: false})
    expect(moderateQuoted(q as never).blur).toBe(true)
  })

  it('still covers the quoting post for its own muted word or its muted author', () => {
    setModerationOptsForTests(opts({mutedWords: [{value: 'spoiler', targets: ['content'], actorTarget: 'all'} as never]}))
    const own = quoting(quoted({viewer: {}}))
    own.record = {text: 'a spoiler of mine', createdAt: now(), $type: 'app.bsky.feed.post'} as never
    const d = moderatePostView(own, 'list')
    expect(d.filter || d.blur).toBe(true)
    const mutedAuthor = {...quoting(quoted({viewer: {}})), author: {did: 'did:plc:author', handle: 'author.test', viewer: {muted: true}} as never}
    expect(moderatePostView(mutedAuthor, 'list').filter).toBe(true)
  })
})

describe('a post shown by Reveal (across a block)', () => {
  const blockedBy = (viewer: object) => post({author: {did: 'did:plc:author', handle: 'author.test', viewer} as never})

  it('is covered by the block normally, but not when shown across it', () => {
    setModerationOptsForTests(opts())
    for (const viewer of [{blocking: 'at://did:plc:me/app.bsky.graph.block/b1'}, {blockedBy: true}, {blocking: 'at://did:plc:me/app.bsky.graph.list/l1', blockingByList: {uri: 'at://did:plc:me/app.bsky.graph.list/l1', name: 'L'}}]) {
      const p = blockedBy(viewer)
      const normal = moderatePostView(p, 'list')
      expect(normal.filter || normal.blur).toBe(true)
      expect(moderatePostView(p, 'list', {acrossBlock: true})).toMatchObject({filter: false, blur: false})
      expect(moderatePostView(p, 'view', {acrossBlock: true})).toMatchObject({filter: false, blur: false})
    }
  })

  it('keeps its other covers: a mute or a !hide label', () => {
    setModerationOptsForTests(opts())
    const muted = moderatePostView(blockedBy({blocking: 'at://b', muted: true}), 'list', {acrossBlock: true})
    expect(muted.filter || muted.blur).toBe(true)
    const hidden = post({labels: [label('!hide')], author: {did: 'did:plc:author', handle: 'author.test', viewer: {blocking: 'at://b'}} as never})
    expect(moderatePostView(hidden, 'list', {acrossBlock: true}).filter).toBe(true)
  })
})
