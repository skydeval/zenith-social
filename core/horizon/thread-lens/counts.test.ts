import {QueryClient} from '@tanstack/react-query'
import {describe, expect, it} from 'vitest'

import {refreshLensCounts} from './counts'

const KEY = ['thread-lens', {anchor: 'at://did:plc:a/app.bsky.feed.post/1'}]
const URI = 'at://did:plc:b/app.bsky.feed.post/2'

function snapshot(runId: string, likeCount: number) {
  const view = {uri: URI, cid: 'c', author: {did: 'did:plc:b', handle: 'b.test'}, record: {}, indexedAt: '', likeCount, viewer: {}}
  return {
    lens: {
      form: 'snapshot',
      runId,
      anchor: {uri: URI, prismAnchor: URI},
      nodes: new Map([[URI, {kind: 'post', uri: URI, view}]]),
      markers: new Map(),
      stopped: new Set(),
      hidden: new Set(),
      bridging: [],
    },
  }
}

const likesOf = (qc: QueryClient) =>
  ((qc.getQueryData(KEY) as {lens: {nodes: Map<string, {view: {likeCount: number}}>}}).lens.nodes.get(URI)!.view.likeCount)

/* The AppView, answering after `ms`: the post has 4 likes; prism said 3. */
const appview = (ms = 0) => ({
  call: async () => {
    await new Promise((r) => setTimeout(r, ms))
    return {posts: [{uri: URI, cid: 'c', author: {did: 'did:plc:b', handle: 'b.test'}, record: {}, indexedAt: '', likeCount: 4, viewer: {}}]}
  },
})

describe('Thread Lens counts land on a run stored after the AppView answers', () => {
  it('a refresh: the old run is still stored when the counts arrive', async () => {
    const qc = new QueryClient()
    qc.setQueryData(KEY, snapshot('old', 3))
    const done = refreshLensCounts({qc, queryKey: KEY, runId: 'new', appview: appview() as never, uris: [URI]})
    await new Promise((r) => setTimeout(r, 20))
    qc.setQueryData(KEY, snapshot('new', 3))
    await done
    expect(likesOf(qc)).toBe(4)
  })

  it('a first open: nothing is stored yet when the counts arrive', async () => {
    const qc = new QueryClient()
    const done = refreshLensCounts({qc, queryKey: KEY, runId: 'first', appview: appview() as never, uris: [URI]})
    await new Promise((r) => setTimeout(r, 20))
    qc.setQueryData(KEY, snapshot('first', 3))
    await done
    expect(likesOf(qc)).toBe(4)
  })

  it('the run already stored: patched at once', async () => {
    const qc = new QueryClient()
    qc.setQueryData(KEY, snapshot('r', 3))
    await refreshLensCounts({qc, queryKey: KEY, runId: 'r', appview: appview(5) as never, uris: [URI]})
    expect(likesOf(qc)).toBe(4)
  })
})
