import {type ModerationCause, type ModerationDecision, moderatePost, moderateProfile} from '@bsky/sdk/moderation'

import {moderationOpts as baseOpts} from '../horizon/moderation'
import {settings} from '../state/settings'
import {umbraeBlocks, umbraeBlocksYou} from '../state/umbrae-blocks'
import {withLiveViewer} from '../state/viewer-overrides'
import type {EmbeddedRecord, Label, PostView, ProfileBasic} from '../types'

/*
 * Moderation decisions from the SDK, with the viewer's real options (their
 * label preferences, subscribed and member labelers, mute words, mutes and
 * blocks). Until the options load, a conservative
 * fallback hides and covers on the global label values alone.
 */
export type Decision = {
  /** Drop from lists. */
  filter: boolean
  /** Cover the whole post. */
  blur: boolean
  /** Cover the media only. */
  blurMedia: boolean
  /** The cover can't be lifted (the label forbids it). */
  noOverride: boolean
  /** Why it's covered, for the cover's text. */
  reasons: string[]
  /** The same, with who covered it: the author's own label, a labeler's (by DID), or something of yours (a muted word). */
  coveredBy: CoverCause[]
  /** Labels to show as small notes. */
  notes: string[]
  /** The same notes with who gave each (a label's labeler, for its colour and to show who it was). */
  labels: LabelNote[]
}

/**
 * A label shown on a post or profile: its name, what it means, and the
 * labeler that gave it. `account`: given to the whole account (so it shows
 * on all its posts). `exp`: when it ends.
 */
/** One reason a post or its media is covered, and who put it there. */
export type CoverCause = {name: string; by: 'author' | 'labeler' | 'you'; src?: string}

export type LabelNote = {name: string; src?: string; desc?: string; account?: boolean; exp?: string; val?: string; uri?: string; cid?: string}

/** The viewer's options with the posts they hid on this device. */
function moderationOpts() {
  const o = baseOpts()
  if (!o || !settings.hiddenPosts.length) return o
  return {...o, prefs: {...o.prefs, hiddenPosts: [...settings.hiddenPosts] as typeof o.prefs.hiddenPosts}}
}

const FALLBACK_HIDE = new Set(['!hide', '!takedown', '!suspend'])
const FALLBACK_MEDIA = new Set(['porn', 'sexual', 'nudity', 'graphic-media', 'gore'])

function fallback(labels: Label[] | undefined, author: ProfileBasic): Decision {
  const vals = [...(labels ?? []), ...(author.labels ?? [])].map((l) => l.val)
  const hide = vals.some((v) => FALLBACK_HIDE.has(v))
  return {
    filter: false,
    blur: hide || vals.includes('!warn'),
    blurMedia: vals.some((v) => FALLBACK_MEDIA.has(v)),
    noOverride: false,
    reasons: hide ? ['Moderation label'] : vals.includes('!warn') ? ['Content warning'] : [],
    coveredBy: [...(labels ?? []), ...(author.labels ?? [])]
      .filter((l) => FALLBACK_HIDE.has(l.val) || l.val === '!warn' || FALLBACK_MEDIA.has(l.val))
      .map((l) => ({name: l.val, by: (l as {src?: string}).src === author.did ? 'author' : 'labeler', src: (l as {src?: string}).src})),
    notes: [],
    labels: [],
  }
}

/** A label's name as its labeler defines it, in your language where it can; its value otherwise. */
export function labelNameFor(val: string, src: string): string {
  const defs = (moderationOpts()?.labelDefs as Record<string, Array<{identifier?: string; locales?: Array<{lang: string; name: string}>}>> | undefined)?.[src]
  const def = defs?.find((d) => d.identifier === val)
  const lang = navigator.language?.split('-')[0]
  return def?.locales?.find((l) => l.lang === lang)?.name ?? def?.locales?.[0]?.name ?? val
}

function causeName(c: ModerationCause): string {
  switch (c.type) {
    case 'label': {
      const def = c.labelDef as {locales?: Array<{lang: string; name: string}>; identifier?: string}
      const lang = navigator.language?.split('-')[0]
      return def.locales?.find((l) => l.lang === lang)?.name ?? def.locales?.[0]?.name ?? c.label.val
    }
    case 'muted':
      return 'Muted account'
    case 'mute-word':
      return 'Muted word'
    case 'blocking':
      return 'Blocked account'
    case 'blocked-by':
    case 'block-other':
      return 'Blocked'
    case 'hidden':
      return 'Hidden by you'
  }
}

/* Each cover reason once, with who put it there. */
function coverCauses(cs: ModerationCause[]): CoverCause[] {
  const seen = new Set<string>()
  const out: CoverCause[] = []
  for (const c of cs) {
    const name = causeName(c)
    let cause: CoverCause
    if (c.type === 'label') {
      const source = (c as {source?: {type?: string; did?: string}}).source
      const src = (c.label as {src?: string}).src
      cause = source?.type === 'user' ? {name, by: 'author', src} : {name, by: 'labeler', src: source?.did ?? src}
    } else cause = {name, by: 'you'}
    const key = `${cause.name}|${cause.by}|${cause.src ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cause)
  }
  return out
}

/* A label's own explanation, in the viewer's language where its labeler gives one. */
function causeDesc(c: ModerationCause): string | undefined {
  if (c.type !== 'label') return undefined
  const def = c.labelDef as {locales?: Array<{lang: string; description?: string}>}
  const lang = navigator.language?.split('-')[0]
  return (def.locales?.find((l) => l.lang === lang) ?? def.locales?.[0])?.description || undefined
}

/**
 * Labels in the order of the viewer's labeler list (Moderation, where they
 * can drag it), so a post's pills read in the order they chose. Labels from
 * a labeler not in the list (Bluesky's own, the author's) keep their place,
 * after the listed ones. Stable: one labeler's labels stay in their order.
 */
export function orderBySource<T extends {src?: string}>(labels: T[], order: readonly string[] | undefined): T[] {
  if (!order?.length || labels.length < 2) return labels
  const rank = new Map(order.map((did, i) => [did, i]))
  const at = (l: T) => (l.src !== undefined ? (rank.get(l.src) ?? order.length) : order.length)
  return labels
    .map((l, i) => ({l, i}))
    .sort((a, b) => at(a.l) - at(b.l) || a.i - b.i)
    .map((x) => x.l)
}

/* Each note once, with the labeler that gave it (for a label), in the viewer's labeler order. */
function withSources(cs: ModerationCause[]): LabelNote[] {
  const seen = new Set<string>()
  const out: LabelNote[] = []
  for (const c of cs) {
    const name = causeName(c)
    const label = c.type === 'label' ? (c.label as {src?: string; uri?: string; cid?: string; exp?: string; val?: string}) : undefined
    const src = label?.src
    const key = `${name}|${src ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({name, src, desc: causeDesc(c), account: label?.uri?.startsWith('did:'), exp: label?.exp, val: label?.val, uri: label?.uri, cid: label?.cid})
  }
  return orderBySource(
    out,
    baseOpts()?.prefs.labelers.map((l) => l.did),
  )
}

function fromDecision(d: ModerationDecision, context: 'contentList' | 'contentView'): Decision {
  const ui = d.ui(context)
  const media = d.ui('contentMedia')
  const names = (cs: ModerationCause[]) => [...new Set(cs.map(causeName))]
  return {
    filter: context === 'contentList' && ui.filter,
    blur: ui.blur,
    blurMedia: media.blur,
    noOverride: ui.noOverride || (media.blur && media.noOverride),
    reasons: names(ui.blur ? ui.blurs : media.blurs),
    coveredBy: coverCauses(ui.blur ? ui.blurs : media.blurs),
    notes: names([...ui.alerts, ...ui.informs]),
    labels: withSources([...ui.alerts, ...ui.informs]),
  }
}

/** The decision for a post in a list (feeds, replies) or opened on its own. */
export function moderatePostView(read: PostView, context: 'list' | 'view', how?: {acrossBlock?: boolean}): Decision {
  /* With the mutes and blocks you made since it was read, so it changes as you make them. */
  const withLive = withLiveViewer(read.author)
  /* Shown by Reveal (moderation): across the block, so no block covers or drops it; mutes and labels still do. */
  const author = how?.acrossBlock ? withoutBlocks(withLive) : withLive
  const live = author === read.author ? read : {...read, author}
  /*
   * Judged on its own: a quote of a muted or blocked account, a post you hid,
   * or a muted word only in the quoted text covers the quote card (Embed's
   * own decision), never the post around it. The SDK would fold those into
   * this post's decision and drop it from lists. Its own media stays judged:
   * the SDK reads that from the record, not the view's embed.
   */
  const post = isQuoteView(live.embed) ? {...live, embed: undefined} : live
  const opts = moderationOpts()
  const ruled = opts ? fromDecision(moderatePost(post as never, opts), context === 'list' ? 'contentList' : 'contentView') : fallback(post.labels, post.author)
  /* A post you unhid shows, labels and all, unless its cover can't be lifted. */
  const d = !ruled.noOverride && settings.unhiddenPosts.includes(post.uri) ? {...ruled, filter: false, blur: false} : ruled
  /* An Umbrae block either way drops their posts from lists, as a public block does (the AppView can't know of it). */
  if (context === 'list' && !d.filter && !how?.acrossBlock && umbraeWalled(post.author.did)) return {...d, filter: true}
  return d
}

/** The account as if no block lay between it and the reader (shown by Reveal). */
export function withoutBlocks<T extends {viewer?: object}>(a: T): T {
  const v = a.viewer as {blocking?: unknown; blockingByList?: unknown; blockedBy?: unknown} | undefined
  if (!v || !(v.blocking || v.blockingByList || v.blockedBy)) return a
  const {blocking: _b, blockingByList: _l, blockedBy: _by, ...rest} = v
  return {...a, viewer: rest}
}

function isQuoteView(embed: unknown): boolean {
  const t = (embed as {$type?: string} | undefined)?.$type
  return t === 'app.bsky.embed.record#view' || t === 'app.bsky.embed.recordWithMedia#view'
}

/** An Umbrae block between you and `did`, either way (public blocks are the AppView's to apply). */
export function umbraeWalled(did: string): boolean {
  return umbraeBlocks(did) || umbraeBlocksYou(did)
}

/** A quoted record, moderated as a post. */
export function moderateQuoted(r: Extract<EmbeddedRecord, {$type: 'app.bsky.embed.record#viewRecord'}>): Decision {
  const asPost: PostView = {
    uri: r.uri,
    cid: r.cid,
    author: r.author,
    record: r.value,
    indexedAt: r.indexedAt,
    labels: r.labels,
  }
  return moderatePostView(asPost, 'list')
}

/** A profile's avatar and page cover. */
export function moderateProfileView(p: ProfileBasic): {blurAvatar: boolean; blurProfile: boolean; blurName: boolean; notes: string[]; labels: LabelNote[]} {
  const opts = moderationOpts()
  if (!opts) return {blurAvatar: false, blurProfile: false, blurName: false, notes: [], labels: []}
  const d = moderateProfile(p as never, opts)
  const view = d.ui('profileView')
  return {
    blurAvatar: d.ui('avatar').blur,
    blurProfile: view.blur,
    /* A hidden name hides a plural system's members' names too. */
    blurName: d.ui('displayName').blur,
    notes: [...new Set([...view.alerts, ...view.informs].map(causeName))],
    /* Only labels: a mute or block isn't something a labeler gave. */
    labels: withSources([...view.alerts, ...view.informs].filter((c) => c.type === 'label')),
  }
}

/**
 * A block stands between you and this account, either way. Across it you see
 * their handle and pronouns only: no name, bio, counts or links, and their
 * pictures blurred.
 */
export function blockWalled(p: BlockSubject | undefined): boolean {
  return youBlock(p) || blocksYou(p)
}

type BlockSubject = {did?: string; viewer?: {blocking?: string; blockedBy?: boolean}}

/**
 * You've muted this account, in words: by yourself, or through a mute list
 * (one of yours in Umbrae included, which comes as a list too). Undefined
 * when it isn't muted.
 */
export function muteNote(p: {viewer?: {muted?: boolean; mutedByList?: {name?: string}}} | undefined): string | undefined {
  const v = p?.viewer
  if (!v?.muted) return undefined
  const list = v.mutedByList?.name
  return list ? `You muted this account through the list “${list}”.` : 'You muted this account.'
}

/**
 * What stands between you and this account, in a word, for the search
 * dropdowns: Bluesky's app shows such an account, blurred, once its whole
 * handle is typed. Undefined when nothing does.
 */
export function relationTag(p: (BlockSubject & {viewer?: {muted?: boolean}}) | undefined): 'Blocked' | 'Blocks you' | 'Muted' | undefined {
  if (youBlock(p)) return 'Blocked'
  if (blocksYou(p)) return 'Blocks you'
  return p?.viewer?.muted ? 'Muted' : undefined
}

/** You block this account: publicly (Bluesky's answer) or in Umbrae (your block space). */
export function youBlock(p: BlockSubject | undefined): boolean {
  return !!(p?.viewer?.blocking || (p?.did && umbraeBlocks(p.did)))
}

/** This account blocks you: publicly (Bluesky's answer) or in Umbrae (prism's answer). */
export function blocksYou(p: BlockSubject | undefined): boolean {
  return !!(p?.viewer?.blockedBy || (p?.did && umbraeBlocksYou(p.did)))
}
