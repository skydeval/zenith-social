/*
 * Writing in Private accounts (Umbrae 0.8.1): what a Private account's
 * owner posts, likes and reposts goes into their private space, never their
 * public repo; and what anyone its rules let in writes on its posts
 * (replies, quotes, likes and reposts) goes into the owner's space, in the
 * writer's own repo there. Native `app.bsky.feed.*` records throughout,
 * naming the space's records by their space form; a public record never
 * names one.
 *
 * Whether you're Private is read from your own declaration before a write,
 * and kept a minute. If it can't be read, nothing is sent.
 */

import {type Client} from '@atproto/lex'
import {withComposePoll} from '#/horizon/poll-field'
import {toDatetimeString} from '@atproto/syntax'
import {type QueryClient} from '@tanstack/react-query'

import {type PostOpts, resolveEmbed, resolveRT} from '#/lib/api'
import {computeCid} from '#/lib/api/computeCid'
import {createThreadgateRecord, threadgateAllowUISettingToAllowRecordValue} from '#/state/queries/threadgate'
import {nextTid} from '#/horizon/tid-clock'
import {app} from '#/lexicons'
import {getOwnPrivateDeclaration, getPrivateDeclaration, getPrivateRecords} from './private-account'
import {createSpaceRecord, deleteSpaceRecord} from './protocol'
import {isPrivateSpace, privateSpace, privateUri, validatePrivateRecord} from './rules/private'
import {SpaceRecordUri, type SpaceRef} from './rules/uri'

const POST = 'app.bsky.feed.post'
const LIKE = 'app.bsky.feed.like'
const REPOST = 'app.bsky.feed.repost'
const THREADGATE = 'app.bsky.feed.threadgate'
const POSTGATE = 'app.bsky.feed.postgate'

type Ref = {uri: string; cid: string}

/* ---- Who's Private ---- */

const OWN_TTL_MS = 60_000
const own = new Map<string, {at: number; private: boolean}>()

/** Whether you (`did`) are a Private account, from your own declaration; throws when it can't be read. */
export async function isOwnPrivate(pds: Client, did: string): Promise<boolean> {
  const hit = own.get(did)
  if (hit && Date.now() - hit.at < OWN_TTL_MS) return hit.private
  const yes = !!(await getOwnPrivateDeclaration(pds, did))
  own.set(did, {at: Date.now(), private: yes})
  return yes
}

/** After turning Private or public: what's known of you changes now. */
export function setOwnPrivate(did: string, yes: boolean) {
  own.set(did, {at: Date.now(), private: yes})
}

const others = new Map<string, Promise<boolean>>()

/** Whether `did` is a Private account (its public declaration), kept a few minutes. */
function isPrivateOwner(did: string): Promise<boolean> {
  let hit = others.get(did)
  if (!hit) {
    hit = getPrivateDeclaration(did).then(
      d => !!d,
      () => false,
    )
    others.set(did, hit)
    setTimeout(() => others.delete(did), 5 * 60_000)
  }
  return hit
}

/* ---- Where a write goes ---- */

/** A record address in a Private account's space, or undefined. */
function inPrivateSpace(uri: string | undefined): SpaceRecordUri | undefined {
  if (!uri) return undefined
  const parsed = SpaceRecordUri.parse(uri)
  return parsed.ok && isPrivateSpace(parsed.value.space) ? parsed.value : undefined
}

/**
 * `uri` in its space form, when it's a record of a Private account (its
 * space form already, or its owner's public alias of a post); undefined for
 * anything public.
 */
async function privateFormOf(uri: string | undefined): Promise<string | undefined> {
  if (!uri) return undefined
  if (inPrivateSpace(uri)) return uri
  const m = /^at:\/\/(did:[^/]+)\/app\.bsky\.feed\.post\/[^/]+$/.exec(uri)
  if (!m || !(await isPrivateOwner(m[1]!))) return undefined
  return privateUri(uri)
}

/**
 * The space a write on `subject` (a reply's parent, a quote, a like's or
 * repost's subject) goes into: the subject's own Private space, else your
 * own when you're Private, else none (it's public).
 */
async function spaceFor(pds: Client, did: string, subject: string | undefined): Promise<{space: SpaceRef; subject?: string} | undefined> {
  const form = await privateFormOf(subject)
  if (form) return {space: inPrivateSpace(form)!.space, subject: form}
  if (!(await isOwnPrivate(pds, did))) return undefined
  const mine = privateSpace(did)
  return mine.ok ? {space: mine.value} : undefined
}

/** Whether a post (reply, quotes) goes into a Private space; the composer's other routes come first. */
export async function postsInPrivateSpace(opts: PostOpts): Promise<boolean> {
  const did = opts.pdsClient.assertDid
  if (await privateFormOf(opts.replyTo)) return true
  for (const draft of opts.thread.posts) if (await privateFormOf(draft.embed.quote?.uri)) return true
  return isOwnPrivate(opts.pdsClient, did)
}

/** A Private record's strong ref and value, by its space form. */
async function readPrivate(pds: Client, uri: string): Promise<{ref: Ref; value: Record<string, unknown>}> {
  const owner = inPrivateSpace(uri)?.space.authority
  const [found] = owner ? await getPrivateRecords(pds, owner, [uri]) : []
  if (!found) throw new Error('That post can’t be found.')
  return {ref: {uri: found.uri, cid: found.cid}, value: found.value}
}

/** A public post's strong ref and its thread's root, from the AppView. */
async function readPublic(appview: Client, uri: string): Promise<{ref: Ref; value: Record<string, unknown>}> {
  const r = (await appview.call(app.bsky.feed.getPosts, {uris: [uri]} as never)) as unknown as {posts: {uri: string; cid: string; record: Record<string, unknown>}[]}
  const p = r.posts[0]
  if (!p) throw new Error('That post can’t be found.')
  return {ref: {uri: p.uri, cid: p.cid}, value: p.record}
}

function replyOf(parent: {ref: Ref; value: Record<string, unknown>}): {root: Ref; parent: Ref} {
  const reply = parent.value.reply as {root?: Partial<Ref>} | undefined
  const root = typeof reply?.root?.uri === 'string' && typeof reply.root.cid === 'string' ? {uri: reply.root.uri, cid: reply.root.cid} : parent.ref
  return {root, parent: parent.ref}
}

function check(space: SpaceRef, did: string, collection: string, rkey: string, record: Record<string, unknown>): void {
  const uri = space.record(did, collection, rkey)
  if (!uri.ok) throw new Error('That can’t be written here.')
  validatePrivateRecord(uri.value, record)
}

/* ---- Posting ---- */

/**
 * Post a thread into a Private space: a reply or quote of a Private
 * account's post into its owner's space, anything else of yours into your
 * own. Returns the posts' space-form addresses when asked for.
 */
export async function postPrivateSpace(queryClient: QueryClient, opts: PostOpts): Promise<{uris: string[]}> {
  const pds = opts.pdsClient
  const did = pds.assertDid
  const parentForm = await privateFormOf(opts.replyTo)
  const quoteForms = await Promise.all(opts.thread.posts.map(d => privateFormOf(d.embed.quote?.uri)))
  const quoted = quoteForms.find(q => !!q)
  const target = parentForm ?? quoted
  const where = await spaceFor(pds, did, target)
  if (!where) throw new Error('This post can’t be sent privately.')
  const space = where.space
  for (const q of quoteForms) {
    if (q && !inPrivateSpace(q)!.space.equals(space)) throw new Error('A post here can only quote posts from the same account.')
  }
  opts.onStateChange?.('Processing...')

  const parent = opts.replyTo ? (parentForm ? await readPrivate(pds, parentForm) : await readPublic(opts.appviewClient, opts.replyTo)) : undefined
  let reply = parent ? replyOf(parent) : undefined
  const langs = opts.langs?.slice(0, 3)
  const now = new Date()
  const written: Ref[] = []
  let tid: ReturnType<typeof nextTid> | undefined

  for (const [i, draft] of opts.thread.posts.entries()) {
    const rt = await resolveRT(opts.appviewClient, draft.richtext)
    const q = quoteForms[i]
    let embed: unknown
    if (q) {
      const quote = (await readPrivate(pds, q)).ref
      const media = await resolveEmbed(opts.appviewClient, opts.chatClient, pds, queryClient, {...draft, embed: {...draft.embed, quote: undefined}} as never, opts.onStateChange)
      const record = {$type: 'app.bsky.embed.record', record: quote}
      embed = media ? {$type: 'app.bsky.embed.recordWithMedia', record, media} : record
    } else {
      embed = await resolveEmbed(opts.appviewClient, opts.chatClient, pds, queryClient, draft, opts.onStateChange)
    }
    now.setMilliseconds(now.getMilliseconds() + 1)
    tid = nextTid(did, tid)
    const rkey = tid.toString()
    const record: Record<string, unknown> = {
      $type: POST,
      text: rt.text,
      createdAt: toDatetimeString(now),
      ...(rt.facets?.length ? {facets: rt.facets} : {}),
      ...(embed ? {embed} : {}),
      ...(langs?.length ? {langs} : {}),
      ...(reply ? {reply} : {}),
      ...(draft.labels.length ? {labels: {$type: 'com.atproto.label.defs#selfLabels', values: draft.labels.map(val => ({val}))}} : {}),
      // HORIZON: a poll on the first post, inline (core/horizon/poll-field.ts)
      ...(withComposePoll({}, i) as Record<string, unknown>),
    }
    check(space, did, POST, rkey, record)
    const out = await createSpaceRecord(pds, {space: space.toString(), repo: did, collection: POST, rkey, record})
    const uri = space.record(did, POST, rkey)
    if (!uri.ok) throw new Error('That can’t be written here.')
    const cid = typeof out?.cid === 'string' ? out.cid : await computeCid(record as never)
    const ref = {uri: uri.value.toString(), cid}
    written.push(ref)
    await writeGates(pds, space, did, rkey, ref.uri, {
      // Who can reply: a new thread's first post only, and only the owner's count.
      threadgate: i === 0 && !reply && space.authority === did ? opts.thread.threadgate : undefined,
      postgate: opts.thread.postgate,
      createdAt: record.createdAt as string,
    })
    reply = {root: reply?.root ?? ref, parent: ref}
  }
  return {uris: opts.returnUris ? written.map(w => w.uri) : []}
}

/**
 * A post's gates in its space, as the composer set them (at the post's own
 * key, as public gates are): who can reply, on a new thread of the owner's;
 * and quoting, on any of your own posts.
 */
async function writeGates(
  pds: Client,
  space: SpaceRef,
  did: string,
  rkey: string,
  post: string,
  {threadgate, postgate, createdAt}: {threadgate: PostOpts['thread']['threadgate'] | undefined; postgate: PostOpts['thread']['postgate']; createdAt: string},
) {
  if (threadgate?.some(tg => tg.type !== 'everybody')) {
    const record = createThreadgateRecord({createdAt, post, allow: threadgateAllowUISettingToAllowRecordValue(threadgate)}) as unknown as Record<string, unknown>
    check(space, did, THREADGATE, rkey, record)
    await createSpaceRecord(pds, {space: space.toString(), repo: did, collection: THREADGATE, rkey, record})
  }
  if (postgate.embeddingRules?.length || postgate.detachedEmbeddingUris?.length) {
    const record = {...postgate, $type: POSTGATE, createdAt, post} as Record<string, unknown>
    check(space, did, POSTGATE, rkey, record)
    await createSpaceRecord(pds, {space: space.toString(), repo: did, collection: POSTGATE, rkey, record})
  }
}

/* ---- Likes and reposts ---- */

/**
 * Like or repost `subject` in a Private space when it belongs in one (a
 * Private account's post, or you're Private). Returns the record's address,
 * or undefined when it's an ordinary public write.
 */
export async function interactPrivately(pds: Client, kind: 'like' | 'repost', subject: Ref): Promise<string | undefined> {
  const did = pds.assertDid
  const where = await spaceFor(pds, did, subject.uri)
  if (!where) return undefined
  const collection = kind === 'like' ? LIKE : REPOST
  const rkey = nextTid(did).toString()
  const record = {$type: collection, subject: {uri: where.subject ?? subject.uri, cid: subject.cid}, createdAt: toDatetimeString(new Date())}
  check(where.space, did, collection, rkey, record)
  await createSpaceRecord(pds, {space: where.space.toString(), repo: did, collection, rkey, record})
  const uri = where.space.record(did, collection, rkey)
  if (!uri.ok) throw new Error('That can’t be written here.')
  return uri.value.toString()
}

/** Whether `uri` is a record in a Private space (so it's deleted there). */
export function isPrivateSpaceRecord(uri: string | undefined): boolean {
  return !!inPrivateSpace(uri)
}

/** Delete your own record in a Private space: a post, like or repost. */
export async function deletePrivateSpaceRecord(pds: Client, uri: string): Promise<void> {
  const at = inPrivateSpace(uri)
  if (!at) throw new Error('That isn’t in a Private account.')
  await deleteSpaceRecord(pds, {space: at.space.toString(), repo: at.author, collection: at.collection, rkey: at.rkey})
}
