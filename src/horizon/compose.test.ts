import {describe, expect, it} from 'vitest'

import type {PostView} from '../types'
import type {Bridge} from './bridge'
import {chooseVisibility, currentVisibility, sendCompose} from './compose'

/*
 * The guarantee that matters most in posting: a kryphocron compose, or any
 * reply to a kryphocron post, never writes a public post record. These run
 * the real post() through the same imports the composer uses.
 */
function fakes() {
  const writes: unknown[] = []
  const pdsClient = {
    assertDid: 'did:plc:tester',
    did: 'did:plc:tester',
    async call(_m: unknown, input: unknown) {
      writes.push(input)
      return {}
    },
  }
  /*
   * Answers the reply lookup (getPosts) as a real AppView would, so a reply
   * that wrongly took the public path would succeed and write, and the test
   * would see it. Anything else is refused.
   */
  const appviewClient = {
    async call(_m: unknown, params: {uris?: string[]}) {
      if (params?.uris) {
        return {
          posts: params.uris.map((uri) => ({
            uri,
            cid: 'bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy',
            record: {$type: 'app.bsky.feed.post', text: 'parent', createdAt: new Date().toISOString()},
          })),
        }
      }
      throw new Error('not answered in this test')
    },
  }
  const queryClient = {getQueryData: () => undefined, getQueriesData: () => [], setQueryData() {}, invalidateQueries() {}}
  const bridge = {clients: {did: 'did:plc:tester', pdsClient, appviewClient, queryClient}, chatClient: appviewClient} as unknown as Bridge
  const publicPostWrites = () => writes.filter((w) => JSON.stringify(w ?? {}).includes('"app.bsky.feed.post"')).length
  return {bridge, writes, publicPostWrites}
}

const kryphocronPost: PostView = {
  uri: 'at://did:plc:x/tools.kryphocron.feed.postPrivate/abc',
  cid: 'c',
  author: {did: 'did:plc:x', handle: 'x.test'},
  record: {text: 'k', createdAt: new Date().toISOString()},
  indexedAt: new Date().toISOString(),
}

describe('kryphocron composes never go public', () => {
  it('refuses a kryphocron compose with no audience, writing nothing public', async () => {
    const f = fakes()
    chooseVisibility({visibility: 'private', audience: {kind: 'unpicked'}})
    expect(currentVisibility().visibility).toBe('private')
    await expect(sendCompose(f.bridge, {}, 'secret')).rejects.toThrow(/Choose who can see this post/)
    expect(f.publicPostWrites()).toBe(0)
  })

  it('takes the kryphocron path for a reply to a kryphocron post even when the compose says Public', async () => {
    const f = fakes()
    chooseVisibility({visibility: 'public', audience: {kind: 'unpicked'}})
    await expect(sendCompose(f.bridge, {replyTo: kryphocronPost}, 'reply')).rejects.toThrow()
    expect(f.publicPostWrites()).toBe(0)
  })

  it('writes one public post for a public compose', async () => {
    const f = fakes()
    chooseVisibility({visibility: 'public', audience: {kind: 'mode', mode: 'everyone'}})
    const uris = await sendCompose(f.bridge, {}, 'hello #test')
    expect(uris).toHaveLength(1)
    expect(f.publicPostWrites()).toBe(1)
  })

  it('writes a thread of posts with the chosen gates, labels and language', async () => {
    const f = fakes()
    chooseVisibility({visibility: 'public', audience: {kind: 'mode', mode: 'everyone'}})
    const uris = await sendCompose(f.bridge, {}, 'first', undefined, [], {
      more: [{id: 'p2', text: 'second', images: []}],
      threadgate: [{type: 'mention'}],
      quotes: false,
      langs: ['de'],
    })
    expect(uris).toHaveLength(2)
    const all = JSON.stringify(f.writes)
    expect(all).toContain('"text":"second"')
    expect(all).toContain('app.bsky.feed.threadgate#mentionRule')
    expect(all).toContain('app.bsky.feed.postgate#disableRule')
    expect(all).toContain('"langs":["de"]')
  })

  it('never writes a threadgate on a reply, whatever the reply setting', async () => {
    const f = fakes()
    chooseVisibility({visibility: 'public', audience: {kind: 'mode', mode: 'everyone'}})
    const parent: PostView = {
      uri: 'at://did:plc:other/app.bsky.feed.post/parent1',
      cid: 'bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy',
      author: {did: 'did:plc:other', handle: 'other.test'},
      record: {text: 'parent', createdAt: new Date().toISOString()},
      indexedAt: new Date().toISOString(),
    }
    await sendCompose(f.bridge, {replyTo: parent}, 'a reply', undefined, [], {threadgate: [{type: 'following'}, {type: 'followers'}]})
    expect(f.publicPostWrites()).toBe(1)
    expect(JSON.stringify(f.writes)).not.toContain('app.bsky.feed.threadgate')
  })

  it('posts an uploaded video as a video embed, with its alt text and shape', async () => {
    const f = fakes()
    chooseVisibility({visibility: 'public', audience: {kind: 'mode', mode: 'everyone'}})
    const blobRef = {$type: 'blob', ref: {$link: 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy'}, mimeType: 'video/mp4', size: 1000}
    await sendCompose(f.bridge, {}, 'a clip', undefined, [], {
      firstVideo: {
        status: 'done',
        progress: 1,
        asset: {uri: 'blob:x', width: 640.4, height: 360},
        video: {mimeType: 'video/mp4'},
        altText: 'a dog running',
        captions: [],
        pendingPublish: {blobRef},
      },
    })
    const all = JSON.stringify(f.writes)
    expect(all).toContain('"$type":"app.bsky.embed.video"')
    expect(all).toContain('"alt":"a dog running"')
    expect(all).toContain('"aspectRatio":{"width":640,"height":360}')
    expect(all).toContain('bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy')
  })
})
