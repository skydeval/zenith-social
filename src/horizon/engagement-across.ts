import {isNotedRestored} from '#/horizon/refract/marker'
import {PRISM_URL} from '#/horizon/routing/prism'
import {isPrivatePostUri} from '#/horizon/private/uri'
import {isHiddenPostUri} from '#/horizon/umbrae/post-uri'
import {PUBLIC_BSKY_SERVICE} from '#/lib/constants'

import {umbraeWalled, withoutBlocks} from '../lib/moderation'
import {app} from '../lexicons'
import type {FeedItem, PostView, ProfileDetailed} from '../types'
import type {Bridge} from './bridge'

/*
 * Who liked, reposted or quoted a public post, nobody left out for a block:
 * for Reveal (Cairn-Mod). Signed in, the AppView drops every account with a
 * block either way between it and the reader. So the list is read signed
 * out, where there is no reader to block, and what is the reader's own
 * (follows, mutes, blocks, likes) is then read signed in and laid over it.
 * Public posts only: a kryphocron or Umbrae post is never asked about here.
 */

const BATCH = 25

/** Whether this post's (or feed's) lists can be read this way. */
export const canReadAcross = (uri: string) => !isPrivatePostUri(uri) && !isHiddenPostUri(uri)

async function signedOut<T>(method: string, uri: string, limit: number, cursor?: string): Promise<T> {
  if (!canReadAcross(uri)) throw new Error('Not a public post')
  const q = new URLSearchParams({uri, limit: String(limit), ...(cursor ? {cursor} : {})})
  /* A post Bluesky doesn't have is prism's to answer for, signed out as well. */
  const from = isNotedRestored(/^at:\/\/(did:[^/]+)\//.exec(uri)?.[1]) ? PRISM_URL : PUBLIC_BSKY_SERVICE
  const res = await fetch(`${from}/xrpc/${method}?${q}`)
  if (!res.ok) throw new Error(`Bluesky answered ${res.status}`)
  return (await res.json()) as T
}

const signedIn = <T>(bridge: Bridge, method: unknown, params: unknown) =>
  (bridge.clients.appviewClient.call as unknown as (m: unknown, p: unknown) => Promise<T>)(method, params)

async function inBatches<T>(all: string[], read: (some: string[]) => Promise<T[]>): Promise<T[]> {
  const unique = [...new Set(all)]
  const asks: Promise<T[]>[] = []
  for (let i = 0; i < unique.length; i += BATCH) asks.push(read(unique.slice(i, i + BATCH)))
  return (await Promise.all(asks)).flat()
}

type Viewer = ProfileDetailed['viewer']

/* What lies between the reader and each account. A failed read fails the page: without it, a followed account would offer Follow again. */
async function viewersOf(bridge: Bridge, dids: string[]): Promise<Map<string, Viewer>> {
  const found = await inBatches(dids, async (actors) => (await signedIn<{profiles: ProfileDetailed[]}>(bridge, app.bsky.actor.getProfiles, {actors})).profiles)
  return new Map(found.map((p) => [p.did as string, p.viewer]))
}

async function withViewers(bridge: Bridge, people: ProfileDetailed[]): Promise<ProfileDetailed[]> {
  const viewers = await viewersOf(bridge, people.map((p) => p.did))
  return people.map((p) => ({...p, viewer: viewers.get(p.did)}))
}

export async function likedByAcross(bridge: Bridge, uri: string, cursor?: string) {
  const r = await signedOut<{likes: {actor: ProfileDetailed}[]; cursor?: string}>('app.bsky.feed.getLikes', uri, 50, cursor)
  return {items: await withViewers(bridge, r.likes.map((l) => l.actor)), cursor: r.cursor}
}

export async function repostedByAcross(bridge: Bridge, uri: string, cursor?: string) {
  const r = await signedOut<{repostedBy: ProfileDetailed[]; cursor?: string}>('app.bsky.feed.getRepostedBy', uri, 50, cursor)
  return {items: await withViewers(bridge, r.repostedBy), cursor: r.cursor}
}

/** Quotes: a post across a block is marked `acrossBlock`, so its card shows it, read-only, with the block taken off its author as in a revealed thread. */
export async function quotesAcross(bridge: Bridge, uri: string, cursor?: string): Promise<{feed: FeedItem[]; cursor?: string}> {
  const r = await signedOut<{posts: PostView[]; cursor?: string}>('app.bsky.feed.getQuotes', uri, 30, cursor)
  const [own, viewers] = await Promise.all([
    inBatches(r.posts.map((p) => p.uri), async (uris) => (await signedIn<{posts: PostView[]}>(bridge, app.bsky.feed.getPosts, {uris})).posts),
    viewersOf(bridge, r.posts.map((p) => p.author.did)),
  ])
  const mine = new Map(own.map((p) => [p.uri as string, p]))
  return {
    feed: r.posts.map((p) => {
      const viewer = viewers.get(p.author.did)
      const post = mine.get(p.uri) ?? ({...p, author: {...p.author, viewer}} as PostView)
      const v = (post.author.viewer ?? viewer) as {blocking?: unknown; blockingByList?: unknown; blockedBy?: unknown} | undefined
      const acrossBlock = p.author.did !== bridge.clients.did && (!!(v?.blocking || v?.blockingByList || v?.blockedBy) || umbraeWalled(p.author.did))
      return (acrossBlock ? {post: {...post, author: withoutBlocks(post.author)}, acrossBlock} : {post}) as FeedItem
    }),
    cursor: r.cursor,
  }
}
