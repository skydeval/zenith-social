/*
 * Editing a post, as Bluesky's AppView takes edits (app.bsky.feed.post
 * updated in place, app.bsky.feed.getPostVersions for the history):
 *
 * - One edit, within five minutes of the post first being indexed.
 * - Only the text (and the links, mentions and tags found in it), the
 *   languages and the pictures' alt text change; everything else in the
 *   record is kept exactly, or the AppView would refuse the edit and keep
 *   showing the original while the account's own server holds the new one.
 * - Written with putRecord against the version it was read at (swapRecord),
 *   so an edit never overwrites a newer one.
 *
 * Public posts only: kryphocron and Umbrae posts live elsewhere.
 */

import {type Client, lexParse, lexStringify, type LexValue} from '@atproto/lex'
import {RichText} from '@bsky/sdk/richtext'

import {com} from '../lexicons'
import type {PostView} from '../types'

export const EDIT_WINDOW_MS = 5 * 60_000

/** No edits from an account younger than a week (as Bluesky's beta), so new accounts can't use edits to bait or harass. */
export const MIN_ACCOUNT_AGE_MS = 7 * 24 * 60 * 60_000

/** Whether the post's author is old enough to edit; an unknown join date isn't held against them. */
export function oldEnoughToEdit(post: PostView, now = Date.now()): boolean {
  const joined = Date.parse((post.author as {createdAt?: string}).createdAt ?? '')
  return !Number.isFinite(joined) || now - joined >= MIN_ACCOUNT_AGE_MS
}
const PUBLIC_POST = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/
const KRYPHOCRON_POST = /^at:\/\/([^/]+)\/tools\.kryphocron\.feed\.postPrivate\/([^/]+)$/
const SPACE_POST = /^at:space\/[^/]+\/[^/]+\/[^/]+\/([^/]+)\/([^/]+)\/([^/]+)$/

/** Whether kryphocron posts can be edited (their polls with them). */
export const KRYPHOCRON_EDITS = false

export type EditKind = 'public' | 'kryphocron' | 'umbrae'

/** What kind of post this is for editing, and whose it is; undefined for one that can't be edited. */
export function editKindOf(uri: string): {kind: EditKind; author: string} | undefined {
  const pub = PUBLIC_POST.exec(uri)
  if (pub) return {kind: 'public', author: pub[1]!}
  const kr = KRYPHOCRON_POST.exec(uri)
  if (kr) return {kind: 'kryphocron', author: kr[1]!}
  const sp = SPACE_POST.exec(uri)
  if (sp && (sp[2] === 'tools.umbrae.post' || sp[2] === 'app.bsky.feed.post')) return {kind: 'umbrae', author: sp[1]!}
  return undefined
}

/** When the post was first indexed (the edit window runs from then). */
export function postedAt(post: PostView): number {
  const t = Date.parse((post as {indexedAt?: string}).indexedAt ?? '') || Date.parse(post.record.createdAt ?? '')
  return Number.isFinite(t) ? t : 0
}

/** Milliseconds left to edit `post`, for `me`: 0 when it can't be edited (not yours, not public, already edited, too late). */
export function editTimeLeft(post: PostView, me: string | undefined, now = Date.now()): number {
  const m = PUBLIC_POST.exec(post.uri)
  if (!m || !me || m[1] !== me) return 0
  if (!oldEnoughToEdit(post, now)) return 0
  if ((post as {editedAt?: string}).editedAt) return 0
  const left = postedAt(post) + EDIT_WINDOW_MS - now
  return left > 0 ? left : 0
}

/**
 * A copy of a record to edit. Not structuredClone: a record read through the
 * lex client holds its blob refs as CID objects, which structuredClone turns
 * into plain objects, and the saved post then points at "[object Object]"
 * (every edit to a post with pictures, a video or a link card was refused).
 */
export function copyRecord(value: Record<string, unknown>): Record<string, unknown> {
  return lexParse(lexStringify(value as LexValue)) as Record<string, unknown>
}

type Img = {alt?: string; image?: unknown; aspectRatio?: unknown}

/** The pictures in a post's record (its own, or with a quote), whose alt text can change. */
export function recordImages(record: Record<string, unknown>): Img[] {
  const embed = record.embed as {$type?: string; images?: Img[]; media?: {$type?: string; images?: Img[]}} | undefined
  if (!embed) return []
  if (Array.isArray(embed.images)) return embed.images
  if (embed.media && Array.isArray(embed.media.images)) return embed.media.images
  return []
}

export class EditError extends Error {
  constructor(
    readonly reason: 'changed' | 'late' | 'empty' | 'facets' | 'failed',
    message: string,
  ) {
    super(message)
    this.name = 'EditError'
  }
}

type Facet = {index: {byteStart: number; byteEnd: number}; features: unknown[]; [k: string]: unknown}

const utf8 = new TextEncoder()
const fromUtf8 = new TextDecoder()

/** What a facet covers, as text. */
function facetText(text: Uint8Array, f: Facet): string {
  return fromUtf8.decode(text.slice(f.index.byteStart, f.index.byteEnd))
}

/**
 * The post's own links, mentions and tags, moved to where they now sit in
 * `text`: Bluesky takes an edit only when these stay as they were (only their
 * places may change), so one that's gone, or a new one, can't be saved as a
 * Bluesky edit. Throws an EditError naming what changed.
 */
export function keepFacets(oldText: string, oldFacets: unknown, text: string, detected: unknown): Facet[] | undefined {
  const before = utf8.encode(oldText)
  const facets = (Array.isArray(oldFacets) ? oldFacets : []) as Facet[]
  const kept: Facet[] = []
  let from = 0
  for (const f of facets) {
    if (!f?.index) continue
    const covered = facetText(before, f)
    const at = covered ? text.indexOf(covered, from) : -1
    if (at < 0) {
      throw new EditError('facets', `Bluesky only takes an edit that keeps the post’s links, mentions and tags. Put “${covered}” back to save it.`)
    }
    const byteStart = utf8.encode(text.slice(0, at)).length
    kept.push({...structuredClone(f), index: {byteStart, byteEnd: byteStart + utf8.encode(covered).length}})
    from = at + covered.length
  }
  const now = utf8.encode(text)
  for (const d of (Array.isArray(detected) ? detected : []) as Facet[]) {
    if (!d?.index) continue
    /* Inside one it keeps is the same one (a shortened link reads as a link too); anything else is new, or a kept one made longer. */
    const inside = kept.some((k) => d.index.byteStart >= k.index.byteStart && d.index.byteEnd <= k.index.byteEnd)
    if (!inside) {
      throw new EditError('facets', `Bluesky doesn’t take new links, mentions or tags in an edit (“${facetText(now, d)}”). Post it separately, or take it out to save the edit.`)
    }
  }
  return kept.length ? kept : undefined
}

/**
 * Save an edit: the record re-read at its current version, only its text,
 * facets, languages and alt texts changed, written back against that version.
 * Returns the record and CID written.
 */
export async function savePostEdit(
  clients: {pdsClient: Client; appviewClient: Client},
  post: PostView,
  edit: {text: string; langs?: string[]; alts: string[]},
): Promise<{record: Record<string, unknown>; cid: string}> {
  const m = PUBLIC_POST.exec(post.uri)
  if (!m) throw new EditError('failed', 'Only public posts can be edited.')
  const [, repo, rkey] = m
  const got = (await clients.pdsClient.call(com.atproto.repo.getRecord, {repo: repo as never, collection: 'app.bsky.feed.post' as never, rkey})) as unknown as {
    value: Record<string, unknown>
    cid?: string
  }
  if (got.cid && got.cid !== post.cid) throw new EditError('changed', 'This post changed since it was opened. Open it again to edit it.')
  const text = edit.text.trim()
  const images = recordImages(got.value)
  if (!text && !images.length && !got.value.embed) throw new EditError('empty', 'A post needs some text.')
  const rt = new RichText({text})
  await rt.detectFacets(clients.appviewClient as never)
  const record: Record<string, unknown> = copyRecord(got.value)
  record.text = rt.text
  /* The post's own links, mentions and tags, moved to where they now sit (Bluesky takes no others). */
  const facets = keepFacets(String(got.value.text ?? ''), got.value.facets, rt.text, rt.facets)
  if (facets?.length) record.facets = facets
  else delete record.facets
  if (edit.langs) record.langs = edit.langs
  const recImages = recordImages(record)
  recImages.forEach((img, i) => {
    if (i < edit.alts.length) img.alt = edit.alts[i]!.trim()
  })
  try {
    const res = (await clients.pdsClient.call(com.atproto.repo.putRecord, {
      repo: repo as never,
      collection: 'app.bsky.feed.post' as never,
      rkey,
      record: record as never,
      ...(got.cid ? {swapRecord: got.cid as never} : {}),
    })) as unknown as {cid: string}
    return {record, cid: res.cid}
  } catch (e) {
    const name = (e as {error?: string}).error
    if (name === 'InvalidSwap') throw new EditError('changed', 'This post changed since it was opened. Open it again to edit it.')
    throw new EditError('failed', e instanceof Error ? e.message : String(e))
  }
}

/** A post's versions, newest first, from Bluesky's AppView (the current one included; an unedited post has one). */
export async function getPostVersions(uri: string): Promise<PostView[]> {
  const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostVersions?uri=${encodeURIComponent(uri)}`)
  if (!res.ok) throw new Error(`Couldn’t load the post’s history (${res.status})`)
  const body = (await res.json()) as {versions?: PostView[]}
  return body.versions ?? []
}
