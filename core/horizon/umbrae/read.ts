/*
 * Reading hidden posts (Umbrae design §6): prism's `getFeed` and `getBlob`,
 * straight to prism with the direct header (`prism.ts`). Hidden-post and
 * group addresses travel in POST bodies only.
 *
 * Nothing here is kept on the device: feeds live in React Query's memory
 * cache (never persisted), images in object URLs that are revoked when
 * pushed out of a small in-memory cache.
 */

import {type Client} from '@atproto/lex'

import {IS_WEB} from '#/env'
import {type BlockedPostView, readBlockedPost} from './blocked-post'
import {UMBRAE_METHODS, umbraeCall, umbraeCallBytes} from './prism'
import {type CommunityRef, readCommunityRef} from './rules/community-key'
import {UNAVAILABLE_POST} from './rules/lexicons'

/** A hidden post as prism returns it. */
export type HiddenPostView = {
  uri: string
  cid: string
  author: {did: string; handle: string}
  record: {
    $type?: string
    text?: string
    facets?: unknown[]
    createdAt?: string
    embed?: unknown
    reply?: unknown
  }
  indexedAt: string
  likeCount?: number
  /** Direct replies the viewer may see, once prism serves it. */
  replyCount?: number
  repostCount?: number
  quoteCount?: number
  viewer?: {
    like?: string
    repost?: string
    /** The thread's gate keeps the viewer from replying (prism A-149). */
    replyDisabled?: boolean
    /** The post's gate keeps the viewer from quoting it. */
    embeddingDisabled?: boolean
    /** The viewer has bookmarked it (top-level views only). */
    bookmarked?: boolean
  }
  /** The thread gate, on a gated thread's root only. */
  threadgate?: unknown
  /** The post gate, on a gated post; read with `shownPostgate`. */
  postgate?: unknown
  labels?: unknown[]
  /** The group's ref. */
  space: string
  /** A community post's community (v0.8.0); read with `postCommunity`. */
  community?: unknown
  /** prism's hydrated quote (A-146); Horizon hydrates its own. */
  embed?: unknown
  /**
   * The community feeds the post currently shows in (v0.7.0), on a thread's
   * first post only. Read with {@link postFeeds}.
   */
  feeds?: unknown
}

/**
 * The community a post is in, as prism serves it (v0.8.0); undefined for a
 * group's post, or a malformed one.
 */
export function postCommunity(view: {
  community?: unknown
}): CommunityRef | undefined {
  try {
    return view.community === undefined
      ? undefined
      : readCommunityRef(view.community)
  } catch {
    return undefined
  }
}

/** The community feeds a post shows in, as prism serves them; checked. */
export function postFeeds(view: {
  feeds?: unknown
}): {uri: string; name: string}[] {
  if (!Array.isArray(view.feeds)) return []
  return view.feeds.flatMap(f => {
    const feed = (f ?? {}) as {uri?: unknown; name?: unknown}
    return typeof feed.uri === 'string' && typeof feed.name === 'string'
      ? [{uri: feed.uri, name: feed.name}]
      : []
  })
}

/** Who reposted a feed item's post into its group (prism A-146). */
export type HiddenRepostReason = {
  by: {did: string; handle: string}
  uri: string
  indexedAt: string
}

/** One item of a hidden feed: a post, or a repost of one. */
export type HiddenFeedItem = {post: HiddenPostView; reason?: HiddenRepostReason}

export type HiddenFeedPage = {
  feed: HiddenPostView[]
  items: HiddenFeedItem[]
  cursor?: string
}

/**
 * A community read asked of the serving app for a community another app
 * manages: the serving app holds only its own communities, so read it from
 * that app instead.
 */
export class UmbraeCommunityElsewhereError extends Error {
  constructor() {
    super('That community is read from its own app.')
    this.name = 'UmbraeCommunityElsewhereError'
  }
}

/**
 * Throws `UmbraeCommunityElsewhereError` unless the serving app manages
 * `community` (its `#umbrae_app` is the ref's app). Loaded on first use, so
 * nothing here loads the profile helpers until a community is read.
 */
export async function assertServedHere(community: CommunityRef) {
  const {servingManagingApp} = await import('./profile-scopes')
  if ((await servingManagingApp()) !== community.app) {
    throw new UmbraeCommunityElsewhereError()
  }
}

/**
 * One page of hidden posts: one group's (`space`), one community's across
 * its members' spaces (`community`, sent as its key: v0.8.0, only one the
 * serving app manages, else `UmbraeCommunityElsewhereError`), or every
 * group the viewer reads. With neither, communities are left out unless
 * `communities` is set.
 */
export async function getHiddenFeed(
  pdsClient: Client,
  {
    space,
    community,
    cursor,
    limit = 30,
    communities,
  }: {
    space?: string
    community?: CommunityRef
    cursor?: string
    limit?: number
    communities?: boolean
  },
): Promise<HiddenFeedPage> {
  if (space && community) {
    throw new Error('A feed is one group’s or one community’s, not both.')
  }
  if (community) await assertServedHere(community)
  const page = await umbraeCall<{feed?: unknown; cursor?: string}>(
    pdsClient,
    UMBRAE_METHODS.getFeed,
    {
      method: 'POST',
      body: {
        ...(space ? {space} : {}),
        ...(community ? {community: community.key} : {}),
        ...(cursor ? {cursor} : {}),
        ...(!space && !community && communities ? {communities: true} : {}),
        limit,
      },
    },
  )
  return {
    feed: feedPosts(page.feed),
    items: feedItems(page.feed),
    ...(page.cursor ? {cursor: page.cursor} : {}),
  }
}

/**
 * One author's hidden posts and replies, from groups the viewer reads
 * (prism A-145). Anyone sharing no group with the viewer gets an empty page.
 */
export async function getHiddenAuthorFeed(
  pdsClient: Client,
  {actor, cursor, limit = 30}: {actor: string; cursor?: string; limit?: number},
): Promise<HiddenFeedPage> {
  const page = await umbraeCall<{feed?: unknown; cursor?: string}>(
    pdsClient,
    UMBRAE_METHODS.getAuthorFeed,
    {method: 'POST', body: {actor, ...(cursor ? {cursor} : {}), limit}},
  )
  return {
    feed: feedPosts(page.feed),
    items: feedItems(page.feed),
    ...(page.cursor ? {cursor: page.cursor} : {}),
  }
}

/** A hidden notification as prism lists it (A-145). */
export type HiddenNotification = {
  /** `reply`, `like`, `mention`, or `post` (a new post in your audience). */
  reason: string
  author: {did: string; handle: string}
  /** The reply, like, mentioning post or new post. */
  uri: string
  cid: string
  record: {text?: string; facets?: unknown[]; createdAt?: string}
  /** The viewer's post, for a reply or like. */
  subject?: string
  /** When prism first saw it. */
  indexedAt: string
  isRead: boolean
}

/**
 * An invitation to a community (`communityInvite`): it has no record, so it
 * comes as its own item, with the invitation's state now.
 */
export type CommunityInviteNotification = {
  /** Absent unless the moderator chose to be named. */
  author?: {did: string; handle: string}
  indexedAt: string
  isRead: boolean
  community: {app: string; key: string; name?: string}
  invitation: {
    role?: 'reader' | 'writer'
    state: 'pending' | 'joined' | 'declined' | 'withdrawn'
    updatedAt?: string
  }
}

export type HiddenNotificationsPage = {
  notifications: HiddenNotification[]
  invites: CommunityInviteNotification[]
  /** Poll notifications (poll-vote, poll-ending, poll-ended), as prism served them: no author, by design. */
  polls: Record<string, unknown>[]
  cursor?: string
  seenAt?: string
}

const POLL_REASONS = new Set(['poll-vote', 'poll-ending', 'poll-ended'])

const INVITE_STATES = new Set(['pending', 'joined', 'declined', 'withdrawn'])

/** A `communityInvite` item as Zenith uses it, or undefined when it isn't one or is malformed. */
export function readCommunityInvite(each: unknown): CommunityInviteNotification | undefined {
  const n = each as Partial<CommunityInviteNotification> & {reason?: unknown}
  if (!n || n.reason !== 'communityInvite') return undefined
  if (typeof n.indexedAt !== 'string') return undefined
  if (typeof n.community?.app !== 'string' || typeof n.community.key !== 'string') return undefined
  const state = n.invitation?.state
  return {
    /* The inviter only when the moderator chose to be named. */
    ...(typeof n.author?.did === 'string'
      ? {author: {did: n.author.did, handle: typeof n.author.handle === 'string' ? n.author.handle : 'handle.invalid'}}
      : {}),
    indexedAt: n.indexedAt,
    isRead: n.isRead === true,
    community: {app: n.community.app, key: n.community.key, ...(typeof n.community.name === 'string' ? {name: n.community.name} : {})},
    invitation: {
      ...(n.invitation?.role === 'reader' || n.invitation?.role === 'writer' ? {role: n.invitation.role} : {}),
      /* An unknown state reads as handled: never offer Join on something prism didn't say is pending. */
      state: typeof state === 'string' && INVITE_STATES.has(state) ? state : 'withdrawn',
      ...(typeof n.invitation?.updatedAt === 'string' ? {updatedAt: n.invitation.updatedAt} : {}),
    },
  }
}

/** The viewer's hidden notifications, newest first. */
export async function listHiddenNotifications(
  pdsClient: Client,
  {cursor, limit = 50}: {cursor?: string; limit?: number} = {},
): Promise<HiddenNotificationsPage> {
  const page = await umbraeCall<{
    notifications?: unknown
    cursor?: string
    seenAt?: string
  }>(pdsClient, UMBRAE_METHODS.listNotifications, {
    method: 'POST',
    body: {...(cursor ? {cursor} : {}), limit},
  })
  const notifications = Array.isArray(page.notifications)
    ? (page.notifications as HiddenNotification[]).filter(
        each =>
          !!each &&
          typeof each.uri === 'string' &&
          typeof each.author?.did === 'string' &&
          !POLL_REASONS.has(each.reason),
      )
    : []
  const polls = Array.isArray(page.notifications)
    ? (page.notifications as Array<Record<string, unknown> | null>).flatMap(each =>
        each && POLL_REASONS.has(each.reason as string) ? [each] : [],
      )
    : []
  const invites = Array.isArray(page.notifications)
    ? page.notifications.flatMap(each => readCommunityInvite(each) ?? [])
    : []
  return {
    notifications,
    invites,
    polls,
    ...(page.cursor ? {cursor: page.cursor} : {}),
    ...(page.seenAt ? {seenAt: page.seenAt} : {}),
  }
}

/** How many hidden notifications are unread (at most 100). */
export async function getHiddenUnreadCount(pdsClient: Client): Promise<number> {
  const answer = await umbraeCall<{count?: unknown}>(
    pdsClient,
    UMBRAE_METHODS.getUnreadCount,
    {method: 'POST', body: {}},
  )
  return typeof answer.count === 'number' ? answer.count : 0
}

/** Mark hidden notifications seen up to `seenAt` (it never moves back). */
export async function updateHiddenSeen(
  pdsClient: Client,
  seenAt: string,
): Promise<void> {
  await umbraeCall<unknown>(pdsClient, UMBRAE_METHODS.updateSeen, {
    method: 'POST',
    body: {seenAt},
  })
}

/**
 * Whether `error` is prism refusing a list's cursor (sealed to its viewer,
 * method and scope; also after prism's key rotation): reload from the top.
 */
export function isInvalidCursor(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as {error?: unknown}).error === 'InvalidCursor'
  )
}

/**
 * A feed page's items as bare post views. prism moves from bare views to
 * `{post}` items (agreed 2026-11-17); both forms are read.
 */
export function feedPosts(items: unknown): HiddenPostView[] {
  if (!Array.isArray(items)) return []
  return items.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const wrapped = (item as {post?: unknown}).post
    const view = (wrapped ?? item) as Partial<HiddenPostView>
    return typeof view.uri === 'string' && typeof view.space === 'string'
      ? [view as HiddenPostView]
      : []
  })
}

/** A feed page's items, each with its repost reason when it has one. */
export function feedItems(items: unknown): HiddenFeedItem[] {
  if (!Array.isArray(items)) return []
  return items.flatMap(item => {
    const [post] = feedPosts([item])
    if (!post) return []
    const reason = (
      item as {reason?: Partial<HiddenRepostReason> & {$type?: string}}
    ).reason
    const isRepost =
      reason?.$type === 'app.bsky.feed.defs#reasonRepost' &&
      typeof reason.uri === 'string' &&
      typeof reason.by?.did === 'string'
    return [
      isRepost
        ? {
            post,
            reason: {
              by: {did: reason.by!.did, handle: reason.by!.handle ?? ''},
              uri: reason.uri!,
              indexedAt: String(reason.indexedAt ?? post.indexedAt),
            },
          }
        : {post},
    ]
  })
}

/** A blob reference's CID, from either JSON form. */
export function blobCid(blob: unknown): string | undefined {
  if (!blob || typeof blob !== 'object') return undefined
  const ref = (blob as {ref?: unknown; cid?: unknown}).ref
  if (ref && typeof ref === 'object' && '$link' in ref) {
    const link = (ref as {$link?: unknown}).$link
    return typeof link === 'string' ? link : undefined
  }
  const cid = (blob as {cid?: unknown}).cid
  return typeof cid === 'string' ? cid : undefined
}

/** The images a hidden post embeds: CID and alt text. */
export function hiddenPostImages(
  post: HiddenPostView,
): {cid: string; alt: string}[] {
  const embed = post.record.embed as
    | {
        $type?: string
        images?: {image?: unknown; alt?: string}[]
        media?: {$type?: string; images?: {image?: unknown; alt?: string}[]}
      }
    | undefined
  const images =
    embed?.$type === 'app.bsky.embed.images'
      ? embed.images
      : embed?.$type === 'app.bsky.embed.recordWithMedia' &&
          embed.media?.$type === 'app.bsky.embed.images'
        ? embed.media.images
        : undefined
  return (images ?? []).flatMap(each => {
    const cid = blobCid(each.image)
    return cid ? [{cid, alt: each.alt ?? ''}] : []
  })
}

/**
 * The bytes as an image address held in memory: an object URL where there
 * is one (web), else a data URI (native, until the temporary-file path of
 * design §6.4 is built).
 */
/** Image bytes held in memory as a URL the image components can show. */
export function toImageUrl(bytes: ArrayBuffer, type: string): string {
  const mime = /^image\//.test(type) ? type : 'image/jpeg'
  // Web only: Expo's native URL has `createObjectURL` but no blob store.
  if (IS_WEB && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(new Blob([bytes], {type: mime}))
  }
  const view = new Uint8Array(bytes)
  let binary = ''
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000))
  }
  return `data:${mime};base64,${btoa(binary)}`
}

/** Image object URLs by `post uri + cid`, newest last; at most a few dozen. */
const images = new Map<string, Promise<string>>()
const MAX_IMAGES = 60

function evict() {
  while (images.size > MAX_IMAGES) {
    const [oldest, url] = images.entries().next().value as [
      string,
      Promise<string>,
    ]
    images.delete(oldest)
    void url
      .then(each => {
        if (each.startsWith('blob:')) URL.revokeObjectURL(each)
      })
      .catch(() => {})
  }
}

/**
 * An image of a hidden post, as an in-memory object URL (web). Fetched from
 * prism once and reused while it stays in the cache.
 */
export function hiddenImageUrl(
  pdsClient: Client,
  uri: string,
  cid: string,
): Promise<string> {
  const key = `${uri} ${cid}`
  const held = images.get(key)
  if (held) {
    images.delete(key)
    images.set(key, held)
    return held
  }
  const url = umbraeCallBytes(pdsClient, UMBRAE_METHODS.getBlob, {
    method: 'POST',
    body: {uri, cid},
  }).then(({bytes, type}) => toImageUrl(bytes, type))
  url.catch(() => images.delete(key))
  images.set(key, url)
  evict()
  return url
}

/**
 * Whether a node or post is a community app's placeholder
 * (`tools.umbrae.community.defs#unavailablePost`, v0.8.0): a post the
 * viewer can't see, deleted or by someone no longer a writer, with no
 * author, text or reason. Shown as a generic "post unavailable".
 */
export function isUnavailablePost(v: unknown): boolean {
  return (
    !!v &&
    typeof v === 'object' &&
    (v as {$type?: unknown}).$type === UNAVAILABLE_POST
  )
}

export {type BlockedPostView, readBlockedPost} from './blocked-post'

/** One row of a hidden thread, top to bottom. */
export type HiddenThreadRow =
  | {
      kind: 'hidden'
      post: HiddenPostView
      role: 'parent' | 'anchor' | 'reply'
      depth: number
    }
  | {kind: 'public'; post: unknown}
  | {kind: 'notFound'; uri: string}
  /** A post across a block (v0.10.8); nothing below it is shown. */
  | {kind: 'blocked'; post: BlockedPostView; depth: number}

type ThreadNode = {
  $type?: string
  post?: unknown
  parent?: ThreadNode
  replies?: ThreadNode[]
  uri?: string
  notFound?: boolean
}

/**
 * A hidden post's thread (prism's `getPostThread`, nested like
 * `app.bsky.feed.getPostThread`), as rows: its parents oldest first (a public
 * root as a stock view, an unseen one as not found), the post, then its
 * replies depth first.
 */
export async function getHiddenThread(
  pdsClient: Client,
  uri: string,
  sort: string = 'oldest',
): Promise<HiddenThreadRow[]> {
  const answer = await umbraeCall<{thread?: ThreadNode}>(
    pdsClient,
    UMBRAE_METHODS.getPostThread,
    {method: 'POST', body: {uri}},
  )
  return threadRows(answer.thread, sort, pdsClient.assertDid)
}

/** Siblings in the reader's chosen order: oldest (prism's), newest, or top. */
function sortReplies(nodes: ThreadNode[], sort: string): ThreadNode[] {
  if (sort !== 'newest' && sort !== 'top') return nodes
  const when = (node: ThreadNode) => {
    const at = (node.post as {indexedAt?: unknown})?.indexedAt
    return typeof at === 'string' ? at : ''
  }
  const likes = (node: ThreadNode) =>
    Number((node.post as {likeCount?: unknown})?.likeCount ?? 0)
  return [...nodes].sort((x, y) =>
    sort === 'top'
      ? likes(y) - likes(x) || when(x).localeCompare(when(y))
      : when(y).localeCompare(when(x)),
  )
}

export function threadRows(
  thread: ThreadNode | undefined,
  sort: string = 'oldest',
  me?: string,
): HiddenThreadRow[] {
  if (!thread) return []
  const above: HiddenThreadRow[] = []
  for (let node = thread.parent; node; node = node.parent) {
    // Across a block, as in a stock thread: nothing above it shows.
    const blocked = readBlockedPost(node, me)
    if (blocked) {
      above.unshift({kind: 'blocked', post: blocked, depth: 0})
      break
    }
    // A community's placeholder: the post above isn't shown, but what's
    // above it may be, and the reply below shows anyway.
    if (isUnavailablePost(node) || isUnavailablePost(node.post)) {
      above.unshift({kind: 'notFound', uri: String(node.uri ?? '')})
      continue
    }
    if (node.notFound) {
      above.unshift({kind: 'notFound', uri: String(node.uri ?? '')})
      break
    }
    if (node.$type === 'app.bsky.feed.defs#threadViewPost') {
      above.unshift({kind: 'public', post: node.post})
      break
    }
    const [view] = feedPosts([node.post])
    if (!view) break
    above.unshift({kind: 'hidden', post: view, role: 'parent', depth: 0})
  }
  const rows = [...above]
  const blockedAnchor = readBlockedPost(thread, me)
  if (blockedAnchor) {
    rows.push({kind: 'blocked', post: blockedAnchor, depth: 0})
    return rows
  }
  const [anchor] = feedPosts([thread.post])
  if (anchor)
    rows.push({kind: 'hidden', post: anchor, role: 'anchor', depth: 0})
  const down = (nodes: ThreadNode[] | undefined, depth: number) => {
    for (const node of sortReplies(nodes ?? [], sort)) {
      const blocked = readBlockedPost(node, me)
      if (blocked) {
        rows.push({kind: 'blocked', post: blocked, depth})
        continue
      }
      const [view] = feedPosts([node.post])
      if (!view) continue
      rows.push({kind: 'hidden', post: view, role: 'reply', depth})
      down(node.replies, depth + 1)
    }
  }
  down(thread.replies, 1)
  return rows
}

/**
 * Hidden posts by address (prism's `getPosts`, at most 25 a call). Posts the
 * viewer can't see, or that don't exist, are left out.
 */
export async function getHiddenPosts(
  pdsClient: Client,
  uris: string[],
): Promise<HiddenPostView[]> {
  return (await getHiddenPostsAndBlocked(pdsClient, uris)).posts
}

/**
 * Hidden posts by address, and those across a block (v0.10.8), which prism
 * serves as Bluesky's `blockedPost`. Others are left out.
 */
export async function getHiddenPostsAndBlocked(
  pdsClient: Client,
  uris: string[],
): Promise<{posts: HiddenPostView[]; blocked: BlockedPostView[]}> {
  const posts: HiddenPostView[] = []
  const blocked: BlockedPostView[] = []
  for (let i = 0; i < uris.length; i += 25) {
    const page = await umbraeCall<{posts?: unknown}>(
      pdsClient,
      UMBRAE_METHODS.getPosts,
      {method: 'POST', body: {uris: uris.slice(i, i + 25)}},
    )
    posts.push(...feedPosts(page.posts))
    for (const raw of Array.isArray(page.posts) ? page.posts : []) {
      const b = readBlockedPost(raw, pdsClient.assertDid)
      if (b) blocked.push(b)
    }
  }
  return {posts, blocked}
}
