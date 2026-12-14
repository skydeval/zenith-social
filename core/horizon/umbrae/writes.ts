/*
 * Writing hidden posts (Umbrae design §7.3): each post of the compose is a
 * `tools.umbrae.post` record written with `com.atproto.space.createRecord`
 * into the chosen group, in the author's own repo, on their own PDS. Never
 * through prism, never through any public write.
 *
 * - A thread's posts all go to the same group, each replying to the one
 *   before.
 * - Images are uploaded with the ordinary `uploadBlob` and referenced as-is;
 *   writing the record links them to the group.
 * - Video isn't offered yet. A reply to a hidden post goes
 *   into that post's group; a hidden reply to a public post goes into the
 *   group the author picks.
 * - The answer names no post: the composer's stock after-publish steps would
 *   ask the public AppView for it, or navigate to its URI, and a hidden
 *   post's address must never be in a URL to a public service.
 */

import {type Client} from '@atproto/lex'
import {withComposePoll} from '#/horizon/poll-field'
import {type AtUriString, toDatetimeString} from '@atproto/syntax'
import {t} from '@lingui/core/macro'
import {type QueryClient} from '@tanstack/react-query'

import {type PostOpts, resolveEmbed, resolveRT} from '#/lib/api'
import {computeCid} from '#/lib/api/computeCid'
import {postThreadQueryKeyRoot} from '#/state/queries/usePostThread/types'
import {fetchPublicAuthors} from '#/horizon/private/adapt/profiles'
import {
  combineVerdicts,
  readAppviewRelationships,
  REPLY_BLOCK_CHECK,
} from '#/horizon/private/api/reply-block'
import {nextTid} from '#/horizon/tid-clock'
import {app} from '#/lexicons'
import {
  CommunityError,
  communityForSpace,
  ensureOwnCommunitySpace,
} from './communities'
import {FOLLOWERS, getHiddenCompose, ONLY_ME} from './compose'
import {
  getHiddenPostFacts,
  rememberShownHiddenPost,
  setHiddenPostFacts,
} from './facts'
import {ensureFollowersGroup} from './followers'
import {composeGates, writeGates} from './gates'
import {ensureOnlyMe} from './groups'
import {
  HIDDEN_QUOTES_SERVED,
  hiddenPostParts,
  isHiddenPostUri,
} from './post-uri'
import {createSpaceRecord, deleteSpaceRecord} from './protocol'
import {hiddenQuoteTarget} from './quote-link'
import {LIKE, POST, REPOST} from './rules/lexicons'
import {likeSpace, quoteSpace, replySpace, repostSpace} from './rules/placement'
import {isCommunitySpace} from './rules/space'
import {SpaceRecordUri, SpaceRef} from './rules/uri'
import {parseTarget, validateRecord} from './rules/validate'
import {keepHiddenWrite} from './success'

/** The query roots of every list of hidden posts. */
const HIDDEN_LISTS = [
  'horizon-umbrae-feed',
  'horizon-umbrae-author-feed',
  'horizon-umbrae-thread',
]

/** A hidden compose that can't be sent; carries a message for the user. */
export class HiddenComposeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HiddenComposeError'
  }
}

/**
 * Ready `space` for a write when it's a community space (v0.8.0): it must be
 * your own, for a community you're in, and is made and announced to the
 * community's app on first use. Anything else is left as it is.
 */
async function readyToWrite(pdsClient: Client, did: string, space: SpaceRef) {
  if (!isCommunitySpace(space)) return
  if (space.authority !== did) {
    throw new HiddenComposeError(
      t`In a community, you can only write in your own space.`,
    )
  }
  const community = await communityForSpace(pdsClient, space)
  if (!community) {
    throw new HiddenComposeError(t`You’re not in that community.`)
  }
  try {
    await ensureOwnCommunitySpace(pdsClient, did, community)
  } catch (error) {
    if (error instanceof CommunityError && error.reason === 'NotAllowed') {
      throw new HiddenComposeError(t`Only writers can post in this community.`)
    }
    throw error
  }
}

async function groupOf(
  pdsClient: Client,
  did: string,
  group: string | undefined,
): Promise<SpaceRef> {
  if (!group) throw new HiddenComposeError(t`Choose who this is for.`)
  if (group === ONLY_ME) return ensureOnlyMe(pdsClient, did)
  if (group === FOLLOWERS) return ensureFollowersGroup(pdsClient, did)
  const parsed = SpaceRef.parse(group)
  if (!parsed.ok) throw new HiddenComposeError(t`That group can’t be used.`)
  return parsed.value
}

/**
 * Like a hidden post (design §7.3): a `tools.umbrae.like` in the liked
 * post's own group, in the liker's repo; in a community, the liker's own
 * space for it (v0.8.0). Returns the like's URI.
 */
export async function likeHidden(
  pdsClient: Client,
  subject: {uri: string; cid: string},
): Promise<string> {
  const target = SpaceRecordUri.parse(subject.uri)
  if (!target.ok) throw new HiddenComposeError(t`That post can’t be liked.`)
  const did = pdsClient.assertDid
  const space = likeSpace(did, target.value)
  await readyToWrite(pdsClient, did, space)
  const rkey = nextTid(did).toString()
  const uri = space.record(did, LIKE, rkey)
  if (!uri.ok) throw new HiddenComposeError(t`That post can’t be liked.`)
  const record = {
    $type: LIKE,
    subject: {uri: subject.uri, cid: subject.cid},
    createdAt: toDatetimeString(new Date()),
  }
  validateRecord(uri.value, record)
  await createSpaceRecord(pdsClient, {
    space: space.toString(),
    repo: did,
    collection: LIKE,
    rkey,
    record,
  })
  return uri.value.toString()
}

/**
 * Repost a hidden post (Umbrae v0.4.0): a `tools.umbrae.repost` in the
 * reposted post's own group, in the reposter's repo, naming nothing but its
 * subject; in a community, the reposter's own space for it (v0.8.0).
 * Returns the repost's URI.
 */
export async function repostHidden(
  pdsClient: Client,
  subject: {uri: string; cid: string},
): Promise<string> {
  const target = SpaceRecordUri.parse(subject.uri)
  if (!target.ok) throw new HiddenComposeError(t`That post can’t be reposted.`)
  const did = pdsClient.assertDid
  const space = repostSpace(did, target.value)
  await readyToWrite(pdsClient, did, space)
  const rkey = nextTid(did).toString()
  const uri = space.record(did, REPOST, rkey)
  if (!uri.ok) throw new HiddenComposeError(t`That post can’t be reposted.`)
  const record = {
    $type: REPOST,
    subject: {uri: subject.uri, cid: subject.cid},
    createdAt: toDatetimeString(new Date()),
  }
  validateRecord(uri.value, record)
  await createSpaceRecord(pdsClient, {
    space: space.toString(),
    repo: did,
    collection: REPOST,
    rkey,
    record,
  })
  return uri.value.toString()
}

/** Undo a repost: delete the reposter's own repost record from its group. */
export async function unrepostHidden(pdsClient: Client, repostUri: string) {
  const repost = SpaceRecordUri.parse(repostUri)
  if (
    !repost.ok ||
    repost.value.author !== pdsClient.assertDid ||
    repost.value.collection !== REPOST
  ) {
    throw new HiddenComposeError(t`That repost can’t be removed.`)
  }
  await deleteSpaceRecord(pdsClient, {
    space: repost.value.space.toString(),
    repo: repost.value.author,
    collection: REPOST,
    rkey: repost.value.rkey,
  })
}

/**
 * The hidden post a draft quotes, with its group and strong ref; undefined
 * for no quote or a public one (Umbrae v0.4.0: a hidden quote goes into the
 * quoted post's own group).
 */
function hiddenQuote(did: string, quoteUri: string | undefined) {
  if (!quoteUri) return undefined
  const parsed = parseTarget(quoteUri)
  if (!parsed.ok || parsed.value.kind !== 'hidden') return undefined
  if (!HIDDEN_QUOTES_SERVED) {
    throw new HiddenComposeError(t`Quoting hidden posts isn’t available yet.`)
  }
  const space = quoteSpace(did, parsed.value)
  const facts = getHiddenPostFacts(quoteUri)
  if (!space || parsed.value.uri.collection !== POST) {
    throw new HiddenComposeError(t`That post can’t be quoted.`)
  }
  if (!facts) {
    throw new HiddenComposeError(
      t`Open the post again from your feed to quote it.`,
    )
  }
  return {space, ref: {uri: quoteUri, cid: facts.cid}}
}

/** A draft's embed with its hidden quote built here, never asked of the AppView. */
async function hiddenQuoteEmbed(
  queryClient: QueryClient,
  opts: PostOpts,
  draft: PostOpts['thread']['posts'][number],
  ref: {uri: string; cid: string},
) {
  const media = await resolveEmbed(
    opts.appviewClient,
    opts.chatClient,
    opts.pdsClient,
    queryClient,
    {...draft, embed: {...draft.embed, quote: undefined}},
    opts.onStateChange,
  )
  const record = {$type: 'app.bsky.embed.record', record: ref}
  return media
    ? {$type: 'app.bsky.embed.recordWithMedia', record, media}
    : record
}

/** Undo a like: delete the liker's own like record from its group. */
export async function unlikeHidden(pdsClient: Client, likeUri: string) {
  const like = SpaceRecordUri.parse(likeUri)
  if (!like.ok || like.value.author !== pdsClient.assertDid) {
    throw new HiddenComposeError(t`That like can’t be removed.`)
  }
  await deleteSpaceRecord(pdsClient, {
    space: like.value.space.toString(),
    repo: like.value.author,
    collection: like.value.collection,
    rkey: like.value.rkey,
  })
}

/**
 * The group and reply refs for a reply to `replyTo`: the parent's own group
 * (design §7.3), its CID and its thread's root from what was shown.
 */
function hiddenParent(did: string, replyTo: string) {
  const parsed = SpaceRecordUri.parse(replyTo)
  if (!parsed.ok || parsed.value.collection !== POST) {
    throw new HiddenComposeError(t`That post can’t be replied to.`)
  }
  const facts = getHiddenPostFacts(replyTo)
  if (!facts) {
    throw new HiddenComposeError(
      t`Open the post again from your feed to reply.`,
    )
  }
  const space = replySpace(did, {kind: 'hidden', uri: parsed.value})
  if (!space) throw new HiddenComposeError(t`That post can’t be replied to.`)
  const ref = {uri: replyTo, cid: facts.cid}
  return {space, reply: {root: facts.root ?? ref, parent: ref}}
}

/** The account behind a post address, hidden or public. */
function authorOf(uri: string): string | undefined {
  const hidden = hiddenPostParts(uri)
  if (hidden) return hidden.author
  if (!uri.startsWith('at://')) return undefined
  return uri.slice('at://'.length).split('/')[0] || undefined
}

/**
 * A hidden reply is never written across a block, the
 * same check a kryphocron reply takes (`private/api/reply-block.ts`): public
 * and list blocks, either way, between the replier and the parent's author
 * and the thread's original poster. A check that can't be made refuses too,
 * so nothing is written on a guess.
 */
async function assertNoReplyBlock(
  appview: Client,
  did: string,
  refs: {root: {uri: string}; parent: {uri: string}},
) {
  if (!REPLY_BLOCK_CHECK) return
  const others = [
    ...new Set(
      [authorOf(refs.parent.uri), authorOf(refs.root.uri)].filter(
        (author): author is string => !!author && author !== did,
      ),
    ),
  ]
  if (others.length === 0) return
  const verdicts = await readAppviewRelationships(appview, did, others)
  const verdict = combineVerdicts(
    others.map(other => verdicts.get(other) ?? 'unknown'),
  )
  if (verdict === 'blocked') {
    throw new HiddenComposeError(t`You can’t reply to this post.`)
  }
  if (verdict === 'unknown') {
    throw new HiddenComposeError(
      t`Couldn’t reach the post you’re replying to. Try again in a moment.`,
    )
  }
}

/**
 * Delete one of the viewer's own hidden posts from its group.
 */
export async function deleteHidden(pdsClient: Client, uri: string) {
  const post = SpaceRecordUri.parse(uri)
  if (
    !post.ok ||
    post.value.collection !== POST ||
    post.value.author !== pdsClient.assertDid
  ) {
    throw new HiddenComposeError(t`That post can’t be deleted.`)
  }
  await deleteSpaceRecord(pdsClient, {
    space: post.value.space.toString(),
    repo: post.value.author,
    collection: POST,
    rkey: post.value.rkey,
  })
}

/**
 * The reply refs for a hidden reply to a public post: its CID and its
 * thread's root, from the public AppView. The reply goes into the group the
 * author picks (Umbrae placement).
 */
async function publicParent(appview: Client, replyTo: string) {
  const {posts} = await appview.call(app.bsky.feed.getPosts, {
    uris: [replyTo as AtUriString],
  })
  const post = posts[0]
  if (!post) {
    throw new HiddenComposeError(t`That post can’t be replied to.`)
  }
  const ref = {uri: post.uri as string, cid: post.cid}
  const record = post.record as {reply?: {root?: {uri?: string; cid?: string}}}
  const root =
    typeof record.reply?.root?.uri === 'string' &&
    typeof record.reply.root.cid === 'string'
      ? {uri: record.reply.root.uri, cid: record.reply.root.cid}
      : ref
  return {root, parent: ref}
}

export async function postHidden(
  queryClient: QueryClient,
  opts: PostOpts,
): Promise<{uris: string[]}> {
  const {group, feeds} = getHiddenCompose()
  for (const draft of opts.thread.posts) {
    if (draft.embed.media?.type === 'video') {
      throw new HiddenComposeError(t`Hidden posts can’t include video yet.`)
    }
  }
  const did = opts.pdsClient.assertDid
  // A reply to a hidden post goes into the parent's group; a hidden reply to
  // a public post goes into the group the author picks.
  const parent =
    opts.replyTo && isHiddenPostUri(opts.replyTo)
      ? hiddenParent(did, opts.replyTo)
      : undefined
  // A hidden reply to a public post: refs from the AppView, group picked.
  const publicReply =
    opts.replyTo && !parent
      ? await publicParent(opts.appviewClient, opts.replyTo)
      : undefined
  // A reply never crosses a block (as a kryphocron reply doesn't).
  const replyRefs = parent?.reply ?? publicReply
  if (replyRefs) {
    await assertNoReplyBlock(opts.appviewClient, did, replyRefs)
  }
  // A quote of a hidden post goes into that post's group; with a hidden
  // parent too, both must be the same group.
  // The composer holds a quote as its `hpost` link; read back its address.
  const quotes = opts.thread.posts.map(draft =>
    hiddenQuote(did, hiddenQuoteTarget(draft.embed.quote?.uri)),
  )
  const quoted = quotes.find(each => each !== undefined)
  for (const each of quotes) {
    if (each && quoted && !each.space.equals(quoted.space)) {
      throw new HiddenComposeError(
        t`Quotes from different groups can’t go in one thread.`,
      )
    }
  }
  if (parent && quoted && !parent.space.equals(quoted.space)) {
    throw new HiddenComposeError(
      t`A reply can only quote a post from the same group.`,
    )
  }
  const space = parent
    ? parent.space
    : quoted
      ? quoted.space
      : await groupOf(opts.pdsClient, did, group)
  // In a community, your own space, made and announced on first use.
  await readyToWrite(opts.pdsClient, did, space)
  // Feeds belong to one community; a post can't go to a group and a feed.
  if (feeds.length && !replyRefs && !isCommunitySpace(space)) {
    throw new HiddenComposeError(
      t`Feeds can only be chosen for a post to a community.`,
    )
  }
  opts.onStateChange?.(t`Processing...`)

  const langs = opts.langs?.slice(0, 3)
  const now = new Date()
  const wrote: Written[] = []
  let tid: ReturnType<typeof nextTid> | undefined
  let reply:
    | {root: {uri: string; cid: string}; parent: {uri: string; cid: string}}
    | undefined = parent?.reply ?? publicReply

  for (const [index, draft] of opts.thread.posts.entries()) {
    const rt = await resolveRT(opts.appviewClient, draft.richtext)
    const quote = quotes[index]
    const embed = quote
      ? await hiddenQuoteEmbed(queryClient, opts, draft, quote.ref)
      : await resolveEmbed(
          opts.appviewClient,
          opts.chatClient,
          opts.pdsClient,
          queryClient,
          draft,
          opts.onStateChange,
        )
    now.setMilliseconds(now.getMilliseconds() + 1)
    tid = nextTid(did, tid)
    const rkey = tid.toString()
    const uriResult = space.record(did, POST, rkey)
    if (!uriResult.ok) {
      throw new HiddenComposeError(t`That group can’t be used.`)
    }
    const record: Record<string, unknown> = {
      $type: POST,
      text: rt.text,
      createdAt: toDatetimeString(now),
      ...(rt.facets?.length ? {facets: rt.facets} : {}),
      ...(embed ? {embed} : {}),
      ...(langs?.length ? {langs} : {}),
      ...(reply ? {reply} : {}),
      // Community feeds go on a new thread's first post only (v0.7.0).
      ...(index === 0 && !reply && feeds.length
        ? {feeds: feeds.map(f => ({uri: f.uri, cid: f.cid}))}
        : {}),
      ...(draft.labels.length
        ? {
            labels: {
              $type: 'com.atproto.label.defs#selfLabels',
              values: draft.labels.map(val => ({val})),
            },
          }
        : {}),
      // HORIZON: a poll on the first post, inline (core/horizon/poll-field.ts)
      ...(withComposePoll({}, index) as Record<string, unknown>),
    }
    // Umbrae's own rules, before anything is sent (throws `Invalid`).
    validateRecord(uriResult.value, record)
    // Who may reply (a thread's root only) and quote, as the composer set
    // them; built and checked before the post goes out.
    const gates = composeGates(uriResult.value, {
      isRoot: index === 0 && !reply,
      threadgate: opts.thread.threadgate,
      postgate: opts.thread.postgate,
    })
    const written = await createSpaceRecord(opts.pdsClient, {
      space: space.toString(),
      repo: did,
      collection: POST,
      rkey,
      record,
    })
    await writeGates(opts.pdsClient, gates)
    // The server's CID is the one that counts; computed only if it's missing.
    const cid =
      typeof written?.cid === 'string'
        ? written.cid
        : await computeCid(record as never)
    const ref = {uri: uriResult.value.toString(), cid}
    wrote.push({ref, record, reply})
    reply = {root: reply?.root ?? ref, parent: ref}
  }
  // What was written shows at once in the open thread (success.ts)...
  await keepWritten(opts, did, space.toString(), wrote)
  // ...and wherever hidden posts are listed, and in hidden threads.
  for (const root of HIDDEN_LISTS) {
    void queryClient.invalidateQueries?.({queryKey: [root]})
  }
  void queryClient.invalidateQueries?.({
    queryKey: [postThreadQueryKeyRoot],
    // The thread key's params are its second part; the other-replies key has
    // the string 'other' there (whose `.anchor` is String's own method).
    predicate: query => {
      const params = query.queryKey[1]
      const anchor =
        typeof params === 'object' && params !== null
          ? (params as {anchor?: unknown}).anchor
          : undefined
      return typeof anchor === 'string' && isHiddenPostUri(anchor)
    },
  })
  // The stock composer takes no address back (it shows its own success
  // then); a caller that opens the sent post by its address asks for them.
  return {uris: opts.returnUris ? wrote.map(w => w.ref.uri) : []}
}

type Written = {
  ref: {uri: string; cid: string}
  record: Record<string, unknown>
  reply: {root: Ref; parent: Ref} | undefined
}
type Ref = {uri: string; cid: string}

/**
 * Stock views of what a hidden compose wrote, kept for the composer's
 * success step and for their links: the author's public profile, the text
 * and links, no counts yet.
 */
async function keepWritten(
  opts: PostOpts,
  did: string,
  space: string,
  written: Written[],
) {
  if (written.length === 0) return
  const authors = await fetchPublicAuthors(opts.appviewClient, [did]).catch(
    () => new Map<string, app.bsky.actor.defs.ProfileViewBasic>(),
  )
  const author = authors.get(did) ?? {
    $type: 'app.bsky.actor.defs#profileViewBasic',
    did,
    handle: 'handle.invalid',
  }
  const now = new Date().toISOString()
  const views = written.map(({ref, record, reply}) => {
    setHiddenPostFacts(ref.uri, {
      space,
      cid: ref.cid,
      authorDid: did,
      ...(reply ? {root: reply.root, parent: reply.parent} : {}),
    })
    const {$type: _type, reply: _reply, embed: _embed, ...fields} = record
    const view = {
      $type: 'app.bsky.feed.defs#postView',
      uri: ref.uri,
      cid: ref.cid,
      author,
      record: {...fields, $type: 'app.bsky.feed.post'},
      indexedAt: now,
      likeCount: 0,
      replyCount: 0,
      repostCount: 0,
      quoteCount: 0,
      viewer: {},
      labels: [],
    } as unknown as app.bsky.feed.defs.PostView
    rememberShownHiddenPost(view)
    return view
  })
  keepHiddenWrite(opts.replyTo, views)
}
