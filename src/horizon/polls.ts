import {type Client} from '@atproto/lex'

import {ensureOnlyMe} from '#/horizon/umbrae/groups'
import {deleteSpaceRecord, getSpaceRecord, putSpaceRecord} from '#/horizon/umbrae/protocol'
import {publicUri} from '#/horizon/umbrae/rules/private'

import {app, com} from '../lexicons'
import {editKindOf, KRYPHOCRON_EDITS} from './post-edit'
import {POLL_KEY} from '#/horizon/poll-field'
import {applyPollEdit, POLL_COLLECTION, type PollDraft, type PollEdit, pollFromRecord, pollRecord, type PollView, readPollView, VOTE_COLLECTION, voteRecord, voteRkey} from '../lib/poll'

/*
 * Polls over the network (see lib/poll.ts): making the public poll record,
 * voting into the voter's only-me Umbrae space, and reading polls from prism
 * (with the record itself, from the author's own server, until prism has it).
 */

type Ref = {uri: string; cid: string}

const LENIENT = {strictResponseProcessing: false, validateResponse: false}

/** Make the poll record in `repo` (the posting account), before its post. */
export async function createPoll(pds: Client, repo: string, draft: PollDraft): Promise<Ref> {
  const res = (await pds.call(com.atproto.repo.createRecord, {repo: repo as never, collection: POLL_COLLECTION as never, record: pollRecord(draft) as never})) as unknown as Ref
  return {uri: res.uri, cid: res.cid}
}

/** Take back a poll whose post didn't go out. */
export async function deletePoll(pds: Client, poll: Ref): Promise<void> {
  const m = /^at:\/\/([^/]+)\/[^/]+\/([^/]+)$/.exec(poll.uri)
  if (!m) return
  await pds.call(com.atproto.repo.deleteRecord, {repo: m[1] as never, collection: POLL_COLLECTION as never, rkey: m[2]!})
}

/** A change to your poll: an edit, or ending it now (final; prism won't reopen it). */
export type PollChange = {edit: PollEdit} | {close: true}

function changed(value: Record<string, unknown>, change: PollChange): Record<string, unknown> {
  if ('close' in change) return value.closedAt ? value : {...value, closedAt: new Date().toISOString()}
  return applyPollEdit(value, change.edit)
}

/**
 * Change your poll where it lives: its own public record, or inside your
 * kryphocron or Umbrae post (`postUri`), each written against the version
 * read so a newer change isn't overwritten.
 */
export async function changePoll(pds: Client, where: {pollUri: string; postUri?: string}, change: PollChange): Promise<void> {
  const rec = /^at:\/\/([^/]+)\/app\.nearhorizon\.poll\/([^/]+)$/.exec(where.pollUri)
  if (rec && !where.postUri) {
    const [, repo, rkey] = rec as unknown as [string, string, string]
    const got = (await pds.call(com.atproto.repo.getRecord, {repo: repo as never, collection: POLL_COLLECTION as never, rkey})) as unknown as {cid?: string; value?: Record<string, unknown>}
    if (!got.value) throw new Error('The poll couldn’t be read.')
    await pds.call(com.atproto.repo.putRecord, {repo: repo as never, collection: POLL_COLLECTION as never, rkey, record: changed(got.value, change) as never, ...(got.cid ? {swapRecord: got.cid as never} : {})})
    return
  }
  const postUri = where.postUri ?? where.pollUri
  const k = editKindOf(postUri)
  if (k?.kind === 'umbrae') {
    const m = /^(at:space\/[^/]+\/[^/]+\/[^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(postUri)!
    const ref = {space: m[1]!, repo: m[2]!, collection: m[3]!, rkey: m[4]!}
    const got = await getSpaceRecord(pds, ref)
    const poll = got.value?.[POLL_KEY] as Record<string, unknown> | undefined
    if (!got.value || !poll) throw new Error('The poll couldn’t be read.')
    await putSpaceRecord(pds, {...ref, record: {...got.value, [POLL_KEY]: changed(poll, change)}})
    return
  }
  if (k?.kind === 'kryphocron' && KRYPHOCRON_EDITS) {
    const rkey = postUri.slice(postUri.lastIndexOf('/') + 1)
    const got = (await pds.call(com.atproto.repo.getRecord, {repo: k.author as never, collection: 'tools.kryphocron.feed.postPrivate' as never, rkey})) as unknown as {cid?: string; value?: Record<string, unknown>}
    const poll = got.value?.[POLL_KEY] as Record<string, unknown> | undefined
    if (!got.value || !poll) throw new Error('The poll couldn’t be read.')
    await pds.call(com.atproto.repo.putRecord, {repo: k.author as never, collection: 'tools.kryphocron.feed.postPrivate' as never, rkey, record: {...got.value, [POLL_KEY]: changed(poll, change)} as never, ...(got.cid ? {swapRecord: got.cid as never} : {})})
    return
  }
  throw new Error('This poll can’t be changed yet.')
}

/** Whether `changePoll` can change this poll now. */
export function pollChangeable(where: {pollUri: string; postUri?: string}): boolean {
  if (!where.postUri && /^at:\/\/[^/]+\/app\.nearhorizon\.poll\//.test(where.pollUri)) return true
  const k = editKindOf(where.postUri ?? where.pollUri)
  return k?.kind === 'umbrae' || (k?.kind === 'kryphocron' && KRYPHOCRON_EDITS)
}

async function voteRef(pds: Client, me: string, pollUri: string) {
  return {space: (await ensureOnlyMe(pds, me)).toString(), repo: me, collection: VOTE_COLLECTION, rkey: await voteRkey(pollUri)}
}

/**
 * Where a vote goes: `space`, the voter's only-me space (only they and prism
 * read it), for an account with spaces (its DID document has the atproto KEM
 * key) and Zenith Social's permission for them; `public`, a plain record in
 * the voter's repo that anyone can read, for an account without spaces;
 * `grant`, spaces but not the permission yet (the poll asks for it);
 * undefined while that's still being found out.
 */
export type VoteWhere = 'space' | 'public' | 'grant'

export async function voteWhere(me: string, granted: boolean | undefined): Promise<VoteWhere | undefined> {
  const {accountHasSpacesKey} = await import('#/horizon/umbrae/support')
  if (!(await accountHasSpacesKey(me))) return 'public'
  if (granted === undefined) return undefined
  return granted ? 'space' : 'grant'
}

/** Vote (or change the vote), in the voter's only-me space or, without spaces, in their repo for all to see. */
export async function castVote(pds: Client, me: string, poll: Ref, options: number[], where: 'space' | 'public' = 'space'): Promise<void> {
  const record = voteRecord(poll, options)
  if (where === 'public') {
    /* Never a public vote on an inline poll: its subject is a kryphocron or Umbrae post's address. */
    if (!isPublicPollUri(poll.uri)) throw new Error('This poll can only be voted on with spaces.')
    await pds.call(com.atproto.repo.putRecord, {repo: me as never, collection: VOTE_COLLECTION as never, rkey: await voteRkey(poll.uri), record: record as never})
    return
  }
  await putSpaceRecord(pds, {...(await voteRef(pds, me, poll.uri)), record})
}

/** Take the vote back (before the poll ends; after, the count stays as it was), from wherever it is. */
export async function withdrawVote(pds: Client, me: string, pollUri: string, where: 'space' | 'public' = 'space'): Promise<void> {
  const rkey = await voteRkey(pollUri)
  await Promise.all([
    pds.call(com.atproto.repo.deleteRecord, {repo: me as never, collection: VOTE_COLLECTION as never, rkey}).catch((e) => {
      if (where === 'public') throw e
    }),
    where === 'space' ? deleteSpaceRecord(pds, await voteRef(pds, me, pollUri)) : undefined,
  ])
}

/**
 * Votes an account made in public before it had spaces, moved into its
 * only-me space now that it has them: each is written there under the same
 * key, then the public one deleted (prism counts one vote per voter per poll
 * either way). Returns how many moved. Once only per account and session.
 */
const moved = new Set<string>()
export async function movePublicVotes(pds: Client, me: string): Promise<number> {
  if (moved.has(me)) return 0
  moved.add(me)
  let n = 0
  let cursor: string | undefined
  do {
    const page = (await pds.call(com.atproto.repo.listRecords, {repo: me as never, collection: VOTE_COLLECTION as never, limit: 100, ...(cursor ? {cursor} : {})})) as unknown as {
      cursor?: string
      records?: Array<{uri: string; value: Record<string, unknown>}>
    }
    for (const r of page.records ?? []) {
      const subject = (r.value as {subject?: {uri?: unknown}}).subject
      if (typeof subject?.uri !== 'string' || !isPublicPollUri(subject.uri)) continue
      const ref = await voteRef(pds, me, subject.uri)
      if (r.uri.split('/').pop() !== ref.rkey) continue
      await putSpaceRecord(pds, {...ref, record: r.value})
      await pds.call(com.atproto.repo.deleteRecord, {repo: me as never, collection: VOTE_COLLECTION as never, rkey: ref.rkey})
      n++
    }
    cursor = page.cursor
  } while (cursor)
  return n
}

/**
 * prism's views of these polls, by URI; missing ones are left out. A poll in
 * an Umbrae post (an at:space URI) never goes in a URL: it's asked straight
 * of prism as a POST on the Umbrae channel (umbrae.getPolls), as every
 * hidden-post address is. The rest go to getPolls.
 */
export async function getPolls(prism: Client, uris: string[], pds?: Client): Promise<Map<string, PollView>> {
  const out = new Map<string, PollView>()
  const hidden = uris.filter((u) => u.startsWith('at:space/'))
  const open = uris.filter((u) => !u.startsWith('at:space/'))
  const read = (polls: unknown[] | undefined) => {
    for (const p of polls ?? []) {
      const v = readPollView(p)
      if (v) out.set(v.uri, v)
    }
  }
  await Promise.all([
    open.length
      ? /* readPollView checks each poll itself, so the answer isn't held to the lexicon (a newer prism may add fields). */
        (prism.call as unknown as (m: unknown, p: unknown, o: unknown) => Promise<{polls?: unknown[]}>)(app.nearhorizon.poll.getPolls, {uris: open}, LENIENT).then((r) => read(r.polls))
      : undefined,
    hidden.length && pds
      ? import('#/horizon/umbrae/prism').then(({umbraeCall}) => umbraeCall<{polls?: unknown[]}>(pds, 'app.nearhorizon.umbrae.getPolls', {method: 'POST', body: {uris: hidden}}).then((r) => read(r.polls)))
      : undefined,
  ])
  return out
}

/** The poll as its record says (no counts), from the author's own server, for when prism hasn't got it yet. */
export async function pollFromAuthor(uri: string, fetchImpl: typeof fetch = fetch): Promise<PollView | undefined> {
  const m = /^at:\/\/(did:[a-z]+:[a-zA-Z0-9._:%-]+)\/app\.nearhorizon\.poll\/([a-zA-Z0-9._:~-]+)$/.exec(uri)
  if (!m) return undefined
  const {resolvePds} = await import('#/horizon/link-cards/fetch')
  const pds = await resolvePds(m[1]!, fetchImpl as never)
  if (!pds) return undefined
  const res = await fetchImpl(`${pds}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(m[1]!)}&collection=${POLL_COLLECTION}&rkey=${encodeURIComponent(m[2]!)}`)
  if (!res.ok) return undefined
  const body = (await res.json()) as {uri?: string; cid?: string; value?: unknown}
  return body.cid ? pollFromRecord(uri, body.cid, body.value) : undefined
}

const POLL_URI = /^at:\/\/[^/]+\/app\.nearhorizon\.poll\/[^/]+$/

/** A public poll record's address (not a kryphocron or Umbrae post's inline poll). */
export const isPublicPollUri = (uri: string) => POLL_URI.test(uri)

/**
 * A post's poll: from its `app.nearhorizon.poll` key (a pointer to a public
 * poll record, or the poll itself inside a kryphocron or Umbrae post, whose
 * address is then the post's own), else from an embed quoting a poll record.
 */
export function pollOf(post: {uri: string; cid: string; record: unknown}): {uri: string; cid: string; inline?: unknown; postUri?: string} | undefined {
  const field = (post.record as Record<string, unknown> | undefined)?.['app.nearhorizon.poll'] as {uri?: unknown; cid?: unknown; options?: unknown} | undefined
  if (field && typeof field === 'object') {
    if (typeof field.uri === 'string' && POLL_URI.test(field.uri)) return {uri: field.uri, cid: typeof field.cid === 'string' ? field.cid : ''}
    /* A Private-account post moves when its owner goes public: its public alias stays, so votes keep matching (Umbrae). */
    if (Array.isArray(field.options)) return {uri: publicUri(post.uri) ?? post.uri, cid: post.cid, inline: field, postUri: post.uri}
  }
  const uri = pollUriOf(post.record)
  return uri ? {uri, cid: ''} : undefined
}

/** The poll a post points at, from its record's embed (a quote of the poll, with or without media). */
export function pollUriOf(record: unknown): string | undefined {
  const embed = (record as {embed?: {$type?: string; record?: {uri?: string; record?: {uri?: string}}}} | undefined)?.embed
  const uri = embed?.$type === 'app.bsky.embed.recordWithMedia' ? embed.record?.record?.uri : embed?.$type === 'app.bsky.embed.record' ? embed.record?.uri : undefined
  return typeof uri === 'string' && POLL_URI.test(uri) ? uri : undefined
}
