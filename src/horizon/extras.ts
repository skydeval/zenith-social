import {type AtUriString} from '@atproto/syntax'
import {exactActor, withExactFirst} from '../lib/handle-query'

import {
  createPrivateBookmark,
  deletePrivateBookmark,
  fetchPrivateBookmarksPage,
} from '#/horizon/private/api/bookmarks'
import {fetchPrivateLikesPage, fetchPrivateQuotesPage, fetchPrivateRepostedByPage} from '#/horizon/private/api/interactions'
import {fetchPrivateSearchLoad} from '#/horizon/private/search/fetch'
import {isPrivatePostUri} from '#/horizon/private/uri'
import {toStockPostViews} from '#/horizon/umbrae/adapt'
import {getCommunityFeedPosts} from '#/horizon/umbrae/feeds'
import {getHiddenFeed} from '#/horizon/umbrae/read'
import {bookmarkHidden, listHiddenBookmarks, unbookmarkHidden} from '#/horizon/umbrae/bookmarks'
import {isHiddenPostUri} from '#/horizon/umbrae/post-uri'

import {app} from '../lexicons'
import type {FeedItem, PostView, ProfileDetailed} from '../types'
import type {Bridge} from './bridge'

/*
 * Search, saved posts and people lists. Public reads go through the AppView
 * client; kryphocron search and saved posts go through the core
 * functions (prism, adapted posts, quoted kryphocron posts resolved).
 */
type Page<T> = {items: T[]; cursor?: string}

const call = <T>(bridge: Bridge, method: unknown, params: Record<string, unknown>) => {
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(params)) if (v !== undefined) clean[k] = v
  return (bridge.clients.appviewClient.call as unknown as (m: unknown, p: unknown) => Promise<T>)(method, clean)
}

const asFeed = (posts: PostView[]): FeedItem[] => posts.map((post) => ({post}))

export async function searchPosts(bridge: Bridge, q: string, sort: 'top' | 'latest', cursor?: string) {
  const r = await call<{posts: PostView[]; cursor?: string}>(bridge, app.bsky.feed.searchPosts, {q, sort, limit: 25, cursor})
  return {feed: asFeed(r.posts), cursor: r.cursor}
}

export async function searchKryphocron(bridge: Bridge, q: string, cursor?: string) {
  const source = bridge.source()
  if (!source) return {feed: [] as FeedItem[]}
  const r = await fetchPrivateSearchLoad(source, q, cursor)
  return {feed: asFeed(r.posts as unknown as PostView[]), cursor: r.cursor}
}

/**
 * People matching a search. A whole handle or DID is also looked up directly
 * and put first, as Search's dropdown does, so an account search leaves out
 * (one you block or mute, say) still turns up when it's named in full.
 */
export async function searchPeople(bridge: Bridge, q: string, cursor?: string): Promise<Page<ProfileDetailed>> {
  const exact = cursor ? undefined : exactActor(q)
  const [found, r] = await Promise.all([
    exact ? call<ProfileDetailed>(bridge, app.bsky.actor.getProfile, {actor: exact}).catch(() => undefined) : undefined,
    call<{actors: ProfileDetailed[]; cursor?: string}>(bridge, app.bsky.actor.searchActors, {q, limit: 25, cursor}),
  ])
  return {items: withExactFirst(found, r.actors), cursor: r.cursor}
}

/** Followers of `actor` whom you follow ("Followed by …"). */
export async function knownFollowers(bridge: Bridge, actor: string, cursor?: string): Promise<Page<ProfileDetailed>> {
  const r = await call<{followers: ProfileDetailed[]; cursor?: string}>(bridge, app.bsky.graph.getKnownFollowers, {actor, limit: 50, cursor})
  return {items: r.followers, cursor: r.cursor}
}

export async function followers(bridge: Bridge, actor: string, cursor?: string): Promise<Page<ProfileDetailed>> {
  const r = await call<{followers: ProfileDetailed[]; cursor?: string}>(bridge, app.bsky.graph.getFollowers, {actor, limit: 50, cursor})
  return {items: r.followers, cursor: r.cursor}
}

export async function follows(bridge: Bridge, actor: string, cursor?: string): Promise<Page<ProfileDetailed>> {
  const r = await call<{follows: ProfileDetailed[]; cursor?: string}>(bridge, app.bsky.graph.getFollows, {actor, limit: 50, cursor})
  return {items: r.follows, cursor: r.cursor}
}

export async function likedBy(bridge: Bridge, uri: string, cursor?: string): Promise<Page<ProfileDetailed>> {
  if (isPrivatePostUri(uri)) {
    const p = await fetchPrivateLikesPage(uri, cursor, 50)
    return {items: p.likes.map((l) => l.actor as ProfileDetailed), cursor: p.cursor}
  }
  const r = await call<{likes: Array<{actor: ProfileDetailed}>; cursor?: string}>(bridge, app.bsky.feed.getLikes, {uri, limit: 50, cursor})
  return {items: r.likes.map((l) => l.actor), cursor: r.cursor}
}

export async function repostedBy(bridge: Bridge, uri: string, cursor?: string): Promise<Page<ProfileDetailed>> {
  if (isPrivatePostUri(uri)) {
    const p = await fetchPrivateRepostedByPage(uri, cursor, 50)
    return {items: p.repostedBy as ProfileDetailed[], cursor: p.cursor}
  }
  const r = await call<{repostedBy: ProfileDetailed[]; cursor?: string}>(bridge, app.bsky.feed.getRepostedBy, {uri, limit: 50, cursor})
  return {items: r.repostedBy, cursor: r.cursor}
}

/* Saved posts. */
export async function savedPublic(bridge: Bridge, cursor?: string) {
  const r = await call<{bookmarks: Array<{item: PostView | {$type: string}}>; cursor?: string}>(bridge, app.bsky.bookmark.getBookmarks, {
    limit: 30,
    cursor,
  })
  const posts = r.bookmarks.map((b) => b.item).filter((i): i is PostView => 'uri' in i && 'record' in i)
  return {feed: asFeed(posts), cursor: r.cursor}
}

/** Your saved Umbrae posts, from prism, as stock posts. */
export async function savedHidden(bridge: Bridge, cursor?: string) {
  const c = bridge.clients
  const r = await listHiddenBookmarks(c.pdsClient, {cursor, limit: 30})
  const posts = (await toStockPostViews(c.pdsClient, c.appviewClient, r.bookmarks.map((b) => b.post))) as unknown as PostView[]
  return {feed: asFeed(posts), cursor: r.cursor}
}

/** A community's Umbrae posts (prism's getFeed for its space). */
/** A community's posts (v0.8.0): read across its members' spaces by the community's app. */
export async function communityPosts(bridge: Bridge, community: {app: string; key: string}, cursor?: string) {
  const c = bridge.clients
  const r = await getHiddenFeed(c.pdsClient, {community, cursor, limit: 30})
  const posts = (await toStockPostViews(c.pdsClient, c.appviewClient, r.feed)) as unknown as PostView[]
  return {feed: asFeed(posts), cursor: r.cursor}
}

/** A community feed's posts: what its current authors sent to it. */
export async function communityFeedPosts(bridge: Bridge, feedUri: string, cursor?: string) {
  const c = bridge.clients
  const r = await getCommunityFeedPosts(c.pdsClient, feedUri, {cursor, limit: 30})
  const posts = (await toStockPostViews(c.pdsClient, c.appviewClient, r.feed)) as unknown as PostView[]
  return {feed: asFeed(posts), cursor: r.cursor}
}

export async function savedKryphocron(bridge: Bridge, cursor?: string) {
  const source = bridge.source()
  if (!source) return {feed: [] as FeedItem[]}
  const r = await fetchPrivateBookmarksPage(source, cursor)
  return {feed: asFeed(r.bookmarks.map((b) => b.item as unknown as PostView)), cursor: r.cursor}
}

/**
 * Save or unsave a post: kryphocron posts with prism; public
 * ones with the AppView. Decided from the post's own URI, so no caller can
 * send a kryphocron post to the public AppView.
 */
export async function setSaved(bridge: Bridge, post: PostView, saved: boolean) {
  /* An Umbrae post is saved in your Only me group, never with Bluesky. */
  if (isHiddenPostUri(post.uri)) {
    const pds = bridge.clients.pdsClient
    if (saved) await bookmarkHidden(pds, {uri: post.uri, cid: post.cid})
    else await unbookmarkHidden(pds, post.uri)
    return
  }
  if (isPrivatePostUri(post.uri)) {
    const prism = bridge.clients.prismClient
    if (saved) await createPrivateBookmark(prism, {uri: post.uri, cid: post.cid})
    else await deletePrivateBookmark(prism, {uri: post.uri})
    return
  }
  const av = bridge.clients.appviewClient as unknown as {call: (m: unknown, b: unknown) => Promise<unknown>}
  if (saved) await av.call(app.bsky.bookmark.createBookmark, {uri: post.uri as AtUriString, cid: post.cid})
  else await av.call(app.bsky.bookmark.deleteBookmark, {uri: post.uri as AtUriString})
}

/** A post's quotes; a kryphocron post's come from prism. */
export async function quotes(bridge: Bridge, uri: string, cursor?: string): Promise<{feed: FeedItem[]; cursor?: string}> {
  const r = isPrivatePostUri(uri)
    ? ((await fetchPrivateQuotesPage(uri, cursor, 30)) as unknown as {posts: PostView[]; cursor?: string})
    : await call<{posts: PostView[]; cursor?: string}>(bridge, app.bsky.feed.getQuotes, {uri, limit: 30, cursor})
  return {feed: r.posts.map((post) => ({post}) as FeedItem), cursor: r.cursor}
}
