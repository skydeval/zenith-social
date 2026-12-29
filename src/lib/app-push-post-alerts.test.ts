import {describe, expect, it} from 'vitest'

import {postAlertLists} from './app-push'

const ME = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'
const A = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb'
const B = 'did:plc:cccccccccccccccccccccccc'
const C = 'did:web:example.com'

const sub = (did: string, f: {post?: boolean; reply?: boolean}, extra: {following?: boolean; followedBy?: boolean; allow?: string} = {following: true}) =>
  ({
    did,
    handle: did,
    viewer: {activitySubscription: f, following: extra.following ? 'at://x' : undefined, followedBy: extra.followedBy ? 'at://y' : undefined},
    ...(extra.allow ? {associated: {activitySubscription: {allowSubscriptions: extra.allow}}} : {}),
  }) as never

describe('the post alert list sent to the push service', () => {
  it('puts each account under posts, replies or both', () => {
    expect(postAlertLists([sub(A, {post: true}), sub(B, {post: true, reply: true}), sub(C, {reply: true})], ME)).toEqual({posts: [A, B], replies: [B, C]})
  })

  it('leaves out accounts with nothing on, the account itself, repeats and odd ids', () => {
    expect(postAlertLists([sub(A, {}), sub(ME, {post: true}), sub(B, {post: true}), sub(B, {post: true}), sub('nope', {post: true})], ME)).toEqual({posts: [B], replies: []})
  })

  it('leaves out someone whose setting no longer allows the account, but keeps one whose answer says nothing', () => {
    const list = postAlertLists(
      [sub(A, {post: true}, {following: false, allow: 'followers'}), sub(B, {post: true}, {following: true, allow: 'mutuals'}), sub(C, {post: true}, {following: false})],
      ME,
    )
    expect(list).toEqual({posts: [C], replies: []})
  })

  it('sends at most 1,000 accounts', () => {
    const many = Array.from({length: 1005}, (_, i) => sub(`did:web:h${i}.example`, {post: true}))
    expect(postAlertLists(many, ME).posts).toHaveLength(1000)
  })
})
