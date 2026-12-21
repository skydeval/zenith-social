import {type Client} from '@atproto/lex'
import {toDatetimeString} from '@atproto/syntax'
import {RichText} from '@bsky/sdk/richtext'
import {nanoid} from 'nanoid'

import {post as corePost} from '#/lib/api/index'
import {isHidden} from '../lib/paths'
import {postUriToRelativePath, toBskyAppUrl} from '#/lib/strings/url-helpers'
import {type AudienceEntry, loadAudiences} from '#/horizon/private/api/audiences'
import {
  chooseComposeVisibility,
  type ComposeAudience,
  type ComposeVisibility,
  getComposeVisibility,
  initialComposeVisibility,
  setComposeReplyRef,
  startComposeVisibility,
} from '#/horizon/private/composer/state'
import {outboxNextUse, subscribeOutboxNotices} from '#/horizon/private/outbox'
import {isPrivatePostUri, privatePostPath, privateShareUrl} from '#/horizon/private/uri'
import {createPostgateRecord} from '#/state/queries/postgate/util'
import {threadgateRecordToAllowUISetting} from '#/state/queries/threadgate/util'
import {PRIVATE_POSTING} from '#/horizon/switches'
import {chooseHiddenFeeds, chooseHiddenGroup, type FeedRef, resetHiddenCompose, setHidden} from '#/horizon/umbrae/compose'

import {accountPrefs} from '../state/account-prefs'
import {isPrivateAccount} from '../state/private-account'
import {settings} from '../state/settings'
import type {PostView} from '../types'
import type {Bridge} from './bridge'
import {setComposePoll} from '#/horizon/poll-field'
import {createPoll, deletePoll} from './polls'
import {inlinePoll, type PollDraft} from '../lib/poll'
import {getPostingState} from '#/horizon/posting-as/compose-store'
import {showMessage} from '../state/interactions'

/*
 * Posting, through the core `post()`: one path for a new post, a reply
 * or a quote, public or kryphocron. `post()` routes a kryphocron
 * compose, or any reply to a kryphocron post, to `postPrivate` (its audience,
 * encoder, outbox and block checks); everything else goes public with
 * spoilers, content warnings, posting-as fronters, per-account TID
 * clock and interaction settings. The composer's Public/Kryphocron choice and
 * audience live in the core compose-visibility store.
 */
export type ComposeTarget = {replyTo?: PostView; quote?: PostView}

/**
 * An editor's Hidden choice (Umbrae): on, and the group it goes to (a
 * group's ref, or the shared ONLY_ME / FOLLOWERS), undefined while none is
 * chosen.
 */
/** `feeds`: community feeds the post is sent to too (a community post only, at most 3). */
export type HiddenChoice = {on: boolean; group?: string; feeds?: FeedRef[]}

export type {AudienceEntry, ComposeAudience, ComposeVisibility}

/**
 * Start a compose session: the reply ref and the starting visibility.
 * Resolves once the account's posting defaults have
 * been read and applied (they may change the starting visibility).
 */
function setReplyRefFor(target: ComposeTarget) {
  setComposeReplyRef(
    target.replyTo
      ? {
          uri: target.replyTo.uri,
          cid: target.replyTo.cid,
          text: target.replyTo.record.text,
          author: target.replyTo.author as never,
          embed: target.replyTo.embed as never,
        }
      : undefined,
  )
}

/*
 * Make the core compose store hold one editor's compose (what it replies
 * to, who can see it), as several editors share that store: right before
 * that editor sends, and before it changes who can see it.
 */
export function applyCompose(target: ComposeTarget, vis: Pick<ComposeVisibility, 'visibility' | 'audience'>, hidden?: HiddenChoice) {
  setReplyRefFor(target)
  /*
   * Hidden (Umbrae) lives in its own record beside Public/Kryphocron, as in
   * the shared code: Public underneath, so no kryphocron machinery runs, and
   * the shared post() sends it to its group.
   */
  if (hidden?.on) {
    chooseComposeVisibility({visibility: 'public', audience: vis.audience})
    if (hidden.group) {
      chooseHiddenGroup(hidden.group)
      if (hidden.feeds?.length) chooseHiddenFeeds(hidden.feeds)
    } else setHidden(true)
    return
  }
  resetHiddenCompose()
  chooseComposeVisibility({visibility: vis.visibility, audience: vis.audience})
}

export async function startCompose(bridge: Bridge, target: ComposeTarget): Promise<void> {
  const replyUri = target.replyTo?.uri
  const quoteUri = target.quote?.uri
  setReplyRefFor(target)
  /*
   * Zenith's own posting defaults (state/settings.ts), not
   * the synced record, while the client is built.
   */
  const member = !!bridge.source()
  startComposeVisibility(initialComposeVisibility(replyUri, member ? {...settings.postingDefaults} : undefined, quoteUri))
}

export function endCompose() {
  setComposeReplyRef(undefined)
  resetHiddenCompose()
}

export function chooseVisibility(change: Partial<Pick<ComposeVisibility, 'visibility' | 'audience'>>) {
  chooseComposeVisibility(change)
}

export const currentVisibility = getComposeVisibility

export {canPostKryphocron} from './posting'

export function listAudiences(bridge: Bridge): Promise<AudienceEntry[]> {
  const {did, pdsClient, prismClient} = bridge.clients
  return loadAudiences({did, pdsClient, prismClient})
}

/** The quote embed's link. */
function quoteLink(quote: PostView) {
  if (isPrivatePostUri(quote.uri)) {
    const m = /^at:\/\/([^/]+)\/[^/]+\/([^/]+)$/.exec(quote.uri)
    return m ? {type: 'link' as const, uri: privateShareUrl(privatePostPath(m[1]!, m[2]!))} : undefined
  }
  const path = postUriToRelativePath(quote.uri)
  return path ? {type: 'link' as const, uri: toBskyAppUrl(path)} : undefined
}

/** An attached image, in the shape `post()` takes (path is an object URL here). */
export type ComposeImage = {alt: string; source: {id: string; path: string; width: number; height: number; mime: string}}

/* Up to 10 pictures (a gallery embed); a grid holds 4, so more than 4 always go as a carousel. */
export const MAX_IMAGES = 10
export const GRID_MAX_IMAGES = 4

/** Read a picked file into a ComposeImage: its object URL and natural size. */
export function imageFromFile(file: File): Promise<ComposeImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () =>
      resolve({alt: '', source: {id: nanoid(), path: url, width: img.naturalWidth, height: img.naturalHeight, mime: file.type || 'image/jpeg'}})
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`Couldn’t read ${file.name} as an image.`))
    }
    img.src = url
  })
}

const interaction = () => accountPrefs()?.postInteractionSettings as {threadgateAllowRules?: unknown[]; postgateEmbeddingRules?: unknown[]} | undefined

/** One post of a thread being composed. `id` keys its content warning in the core compose store. */
/** A post of the thread; a GIF (from the GIF picker, with its alt text) takes the place of images. */
export type DraftPost = {id: string; text: string; images: ComposeImage[]; carousel?: boolean; labels?: string[]; gif?: {gif: unknown; alt: string}; video?: unknown; /** Its link card: the link it's made from. */ link?: string; /** Links whose card was removed with its ✕ (they stay away). */ noCards?: string[]; /** A poll on this post of the thread. */ poll?: PollDraft}

/** What the composer chose beyond the first post's text and images. */
export type ComposeExtra = {
  /** The first post's id, labels and GIF, then the posts after it. */
  firstId?: string
  firstLabels?: string[]
  firstGif?: {gif: unknown; alt: string}
  /** The first post's pictures as a carousel (a gallery embed) rather than a grid. */
  firstCarousel?: boolean
  /** The video's state, once its upload is done. */
  firstVideo?: unknown
  more?: DraftPost[]
  /** Who can reply; the account's default when left out. */
  threadgate?: unknown[]
  /** Quotes allowed; the account's default when left out. */
  quotes?: boolean
  langs?: string[]
  /** The first post's link card: the link it's made from (the core post() reads the page and uploads its picture). */
  firstLink?: string
  /** A poll on the first post (a later post's is on it, in `more`). Public: its record is made first, and the post points at it. */
  poll?: PollDraft
  /** The post is kryphocron or Umbrae: the poll goes inside it instead, so none of it is public. */
  pollInline?: boolean
}

export function buildThread(text: string, quote: PostView | undefined, images: ComposeImage[] = [], extra: ComposeExtra = {}) {
  const post = (p: DraftPost, withQuote: boolean, link?: string) => {
    const richtext = new RichText({text: p.text.trim()})
    return {
      id: p.id,
      richtext,
      shortenedGraphemeLength: richtext.graphemeLength,
      labels: p.labels ?? [],
      embed: {
        quote: withQuote && quote ? quoteLink(quote) : undefined,
        media: p.video
          ? {type: 'video' as const, video: p.video}
          : p.gif
            ? {type: 'gif' as const, gif: p.gif.gif, alt: p.gif.alt}
            : p.images.length
              ? p.carousel || p.images.length > GRID_MAX_IMAGES
                ? {type: 'gallery' as const, images: p.images}
                : {type: 'images' as const, images: p.images}
              : undefined,
        link: link ? {type: 'link' as const, uri: link} : undefined,
      },
    }
  }
  const first: DraftPost = {id: extra.firstId ?? nanoid(), text, images, carousel: extra.firstCarousel, labels: extra.firstLabels, gif: extra.firstGif, video: extra.firstVideo}
  const quotesOff = extra.quotes === undefined ? undefined : !extra.quotes
  return {
    posts: [post(first, true, extra.firstLink), ...(extra.more ?? []).map((p) => post(p, false, p.link))],
    /* The composer's choice, else the account's interaction defaults. */
    postgate: createPostgateRecord({
      post: '',
      embeddingRules:
        quotesOff === undefined ? (interaction()?.postgateEmbeddingRules ?? []) : quotesOff ? [{$type: 'app.bsky.feed.postgate#disableRule'}] : [],
    } as never),
    threadgate:
      extra.threadgate ??
      threadgateRecordToAllowUISetting({
        $type: 'app.bsky.feed.threadgate',
        post: '' as never,
        createdAt: toDatetimeString(new Date()),
        allow: interaction()?.threadgateAllowRules,
      }),
  }
}

export type SendClients = {pdsClient: Client; appviewClient: Client; chatClient: Client}

/** Send the compose through the core post(). Returns the new post URIs. */
export async function sendCompose(
  bridge: Bridge,
  target: ComposeTarget,
  text: string,
  onStateChange?: (s: string) => void,
  images: ComposeImage[] = [],
  extra: ComposeExtra = {},
): Promise<string[]> {
  const {pdsClient, appviewClient, queryClient} = bridge.clients
  /* The post language(s): the composer's choice, else Languages settings (comma-joined). */
  const langs = extra.langs ?? settings.languages.postLanguage.split(',').map((l) => l.trim()).filter(Boolean)
  /* A reply never gets a threadgate: only a thread's first post can have one (Bluesky ignores it on a reply). */
  const thread = buildThread(text.trim(), target.quote, images, target.replyTo ? {...extra, threadgate: [{type: 'everybody'}]} : extra)
  /*
   * Posting as one of this account's system accounts: its
   * own clients write the post, after its reply settings and audience are
   * checked as its own, and its front follows. As this account, nothing
   * changes here (the composer updates the front).
   */
  const s = getPostingState()
  const asOther = s.active && !!s.did && !!s.currentDid && s.did !== s.currentDid
  let clients = {appviewClient, chatClient: bridge.chatClient, pdsClient}
  let receipt: import('#/horizon/posting-as/publish').PostingReceipt | undefined
  if (asOther) {
    const {beginPostingPublish} = await import('#/horizon/posting-as/publish')
    receipt = beginPostingPublish(clients, thread as {threadgate?: unknown}, queryClient as never)
    clients = receipt.clients as typeof clients
  }
  /*
   * A poll on any post of the thread. Kryphocron or Umbrae: inside the post
   * itself. Public: its record first, in the posting account's repo; the
   * post points at it under its `app.nearhorizon.poll` key only. It doesn't
   * quote the poll: Bluesky's AppView shows a quote of a record it doesn't
   * know as "Deleted", while an unknown key leaves it a plain post there. If
   * the post fails, the public polls go too.
   */
  const drafts: Array<PollDraft | undefined> = [extra.poll, ...(extra.more ?? []).map((p) => p.poll)]
  const made: Array<{uri: string; cid: string}> = []
  /* Anything that sends this post somewhere private (a private reply or quote, a Private account) keeps the poll inside it too. */
  const pollAuthor = asOther && s.did ? s.did : bridge.clients.did
  const inline =
    drafts.some(Boolean) &&
    (extra.pollInline ||
      [target.replyTo?.uri, target.quote?.uri].some((u) => isHidden(u) || (!!u && isPrivatePostUri(u)) || (!!u && u.startsWith('at:space/'))) ||
      (await isPrivateAccount(pollAuthor)))
  try {
    for (const [i, d] of drafts.entries()) {
      if (!d) continue
      if (inline) {
        setComposePoll(inlinePoll(d), i)
        continue
      }
      const poll = await createPoll(clients.pdsClient, pollAuthor, d)
      made.push(poll)
      setComposePoll({uri: poll.uri, cid: poll.cid}, i)
    }
  } catch (e) {
    for (const poll of made) await deletePoll(clients.pdsClient, poll).catch(() => {})
    setComposePoll(undefined)
    throw e
  }
  const res = await corePost(queryClient as never, {
    thread: thread as never,
    replyTo: target.replyTo?.uri,
    langs: langs.length ? langs : undefined,
    /* An Umbrae post gives back where it went too, so a sent reply can open in its column. */
    returnUris: true,
    ...clients,
    onStateChange,
  })
    .catch(async (e: unknown) => {
      for (const poll of made) await deletePoll(clients.pdsClient, poll).catch(() => {})
      throw e
    })
    .finally(() => setComposePoll(undefined))
  /* Umbrae posts never move the front (as before they gave an address back). */
  receipt?.afterPublish(isHidden(res.uris[0]) ? undefined : res.uris[0])
  if (receipt?.postedAs) showMessage(`Posted as @${receipt.postedAs}`)
  return res.uris
}

/** The outbox's account-wide part: next use on start and on return. */
export function startOutbox(did: string, onNotice: (text: string) => void): () => void {
  if (!PRIVATE_POSTING) return () => {}
  const unsub = subscribeOutboxNotices((notice: {text: string}) => onNotice(notice.text))
  void outboxNextUse(did)
  const onVisible = () => {
    if (document.visibilityState === 'visible') void outboxNextUse(did)
  }
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    unsub()
    document.removeEventListener('visibilitychange', onVisible)
  }
}
