/*
 * Hand-written subsets of the app.bsky view types: only the fields this shell
 * reads. Anything unknown is ignored.
 */

export type Label = {val: string; src: string}

export type ProfileBasic = {
  did: string
  handle: string
  displayName?: string
  avatar?: string
  /** When the account joined, as Bluesky's views carry it. */
  createdAt?: string
  labels?: Label[]
  viewer?: {following?: string; followedBy?: string; muted?: boolean; blocking?: string; blockedBy?: boolean}
  verification?: {verifiedStatus?: string; trustedVerifierStatus?: string; verifications?: Array<{issuer?: string; uri?: string; isValid?: boolean; createdAt?: string}>}
}

export type ProfileDetailed = ProfileBasic & {
  description?: string
  banner?: string
  followersCount?: number
  followsCount?: number
  postsCount?: number
  /** Bluesky's short pronouns field. */
  pronouns?: string
  /** The profile's links (app.bsky.actor.link), in display order. */
  links?: Array<{uri: string; cid: string; url: string; icon?: string; title?: string; labels?: unknown[]}>
  associated?: {chat?: {allowIncoming?: string; allowGroupInvites?: string}; labeler?: boolean; [k: string]: unknown}
  viewer?: {following?: string; followedBy?: string; blocking?: string; blockedBy?: boolean; muted?: boolean}
}

export type Facet = {
  index: {byteStart: number; byteEnd: number}
  features: Array<
    | {$type: 'app.bsky.richtext.facet#link'; uri: string}
    | {$type: 'app.bsky.richtext.facet#mention'; did: string}
    | {$type: 'app.bsky.richtext.facet#tag'; tag: string}
    | {$type: string}
  >
}

export type StrongRef = {uri: string; cid: string}

export type PostRecord = {
  text: string
  createdAt: string
  facets?: Facet[]
  reply?: {root: StrongRef; parent: StrongRef}
}

export type ImageView = {
  thumb: string
  fullsize: string
  alt: string
  aspectRatio?: {width: number; height: number}
}

export type EmbedView =
  | {$type: 'app.bsky.embed.images#view'; images: ImageView[]}
  | {
      $type: 'app.bsky.embed.external#view'
      external: {uri: string; title: string; description: string; thumb?: string}
    }
  | {$type: 'app.bsky.embed.record#view'; record: EmbeddedRecord}
  | {
      $type: 'app.bsky.embed.recordWithMedia#view'
      record: {record: EmbeddedRecord}
      media: EmbedView
    }
  | {
      $type: 'app.bsky.embed.video#view'
      cid?: string
      playlist: string
      thumbnail?: string
      alt?: string
      aspectRatio?: {width: number; height: number}
    }

export type EmbeddedRecord =
  | {
      $type: 'app.bsky.embed.record#viewRecord'
      uri: string
      cid: string
      author: ProfileBasic
      value: PostRecord
      indexedAt: string
      labels?: Label[]
      embeds?: EmbedView[]
    }
  | {$type: 'app.bsky.embed.record#viewNotFound'; uri: string}
  | {$type: 'app.bsky.embed.record#viewBlocked'; uri: string}
  | {$type: 'app.bsky.embed.record#viewDetached'; uri: string}
  | {$type: string; uri?: string}

export type PostView = {
  uri: string
  cid: string
  author: ProfileBasic
  record: PostRecord
  embed?: EmbedView
  replyCount?: number
  repostCount?: number
  likeCount?: number
  quoteCount?: number
  /** Sent only to the post's author, from 100 views. */
  viewCount?: number
  indexedAt: string
  labels?: Label[]
  viewer?: {like?: string; repost?: string; replyDisabled?: boolean; embeddingDisabled?: boolean; threadMuted?: boolean; pinned?: boolean}
}

export type FeedItem = {
  post: PostView
  reply?: {parent?: PostView | {$type: string}; root?: PostView | {$type: string}}
  reason?: {$type: string; by?: ProfileBasic}
}

export type ThreadNode =
  | {
      $type: 'app.bsky.feed.defs#threadViewPost'
      post: PostView
      parent?: ThreadNode
      replies?: ThreadNode[]
    }
  | {$type: 'app.bsky.feed.defs#notFoundPost'; uri: string}
  | {$type: 'app.bsky.feed.defs#blockedPost'; uri: string}

export type FeedGeneratorView = {
  uri: string
  displayName: string
  description?: string
  avatar?: string
  creator: ProfileBasic
  likeCount?: number
}

export type ListView = {
  uri: string
  name: string
  purpose: string
  description?: string
  avatar?: string
  creator: ProfileBasic
  listItemCount?: number
}

/** One entry of savedFeedsPrefV2. `timeline` is the Following feed. */
export type SavedFeed = {id: string; type: 'feed' | 'list' | 'timeline'; value: string; pinned: boolean}

export function isPostView(x: unknown): x is PostView {
  return !!x && typeof x === 'object' && 'uri' in x && 'record' in x && 'author' in x
}

export function isThreadPost(
  x: ThreadNode | undefined,
): x is Extract<ThreadNode, {$type: 'app.bsky.feed.defs#threadViewPost'}> {
  return x?.$type === 'app.bsky.feed.defs#threadViewPost'
}
