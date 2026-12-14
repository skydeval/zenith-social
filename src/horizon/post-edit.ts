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

import {type Client} from '@atproto/lex'
import {RichText} from '@bsky/sdk/richtext'

import {com} from '../lexicons'
import type {PostView} from '../types'

export const EDIT_WINDOW_MS = 5 * 60_000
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
  if ((post as {editedAt?: string}).editedAt) return 0
  const left = postedAt(post) + EDIT_WINDOW_MS - now
  return left > 0 ? left : 0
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
    readonly reason: 'changed' | 'late' | 'empty' | 'failed',
    message: string,
  ) {
    super(message)
    this.name = 'EditError'
  }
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
  const record: Record<string, unknown> = structuredClone(got.value)
  record.text = rt.text
  if (rt.facets?.length) record.facets = rt.facets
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
