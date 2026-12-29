import {A, useNavigate} from '@solidjs/router'
import {createEffect, createMemo, createSignal, For, mergeProps, Show, useContext, onCleanup, onMount} from 'solid-js'

import {threadgateRecordToAllowUISetting} from '#/state/queries/threadgate/util'
import {shownReplyRules} from '#/horizon/umbrae/gates'
import {isShownAcrossBlock} from '#/horizon/thread-lens/public-views'
import {asterQuiet, placeholderButtons, prewarmRevealThread} from '../state/reveal-mode'

import {moderatePostView, moderateProfileView, umbraeWalled} from '../lib/moderation'
import type {AllowSetting} from '../lib/settings-edits'
import {whoCanReplyText} from '../lib/who-can-reply'
import {umbraeAvailable} from '../horizon/umbrae'
import {displayName, isHidden, isKryphocron, postPath, profilePath} from '../lib/paths'
import {ago, count, fullDate, now} from '../lib/time'
import {fitActions, type Tucked} from '../lib/fit-actions'
import {useApp} from '../state/api-context'
import {filledIn} from '../state/missing-profiles'
import {ViewCount} from './ViewCount'
import {isOn, showError, showMessage, shownCount, toggle} from '../state/interactions'
import {unblockable, unblockAccount} from '../state/undo-block'
import {withLiveViewer} from '../state/viewer-overrides'
import {pollOf} from '../horizon/polls'
import {POLLS_ON} from '../lib/poll'
import {PollCard} from './PollCard'
import {settings} from '../state/settings'
import {freshPost, notePost} from '../state/post-fresh'
import {isQuoted} from '../state/quoted'
import {canPostKryphocron} from '../horizon/posting'
import {openComposer, openReply, quoteBlockedReason, replyBlockedReason} from '../state/reply'
import {isDeleted} from '../state/post-actions'
import {isSaved, toggleSaved} from '../state/saved'
import {prewarmThread} from '../state/threads'
import {prefetch, whenDwelling} from '../state/prefetch'
import {detachedOverride} from '../state/gates'
import {withDetachedQuote} from '../lib/detach'
import type {PostView, ProfileBasic} from '../types'
import {AudienceLabel} from './AudienceLabel'
import {HiddenBadge, HiddenGroupLabel} from './HiddenLabel'
import {Avatar} from './Avatar'
import {LabelPill} from './LabelPill'
import {Embed} from './Embed'
import {BookmarkIcon, HeartIcon, PinIcon, QuoteIcon, ReplyIcon, RepostIcon} from './Icons'
import {HoverCard} from './HoverCard'
import {shownJoinedDate, JoinedPill, DeactivatedPill, shownDeactivated} from './JoinedPill'
import {NameBadges} from './NameBadges'
import {PostMenu} from './PostMenu'
import {ShareMenu, useShare} from './ShareMenu'
import {phone} from '../lib/phone'
import {inApp} from '../lib/app-links'
import type {MenuItem} from './Menu'
import {PendingStatus, usePendingStatus} from './Unsent'
import {AuthorPronouns, FronterNames, fronterAvatar, fronterLabel, usePostFronters} from './PostIdentity'
import {RichText} from './RichText'
import {focusAfter} from '../lib/focus'
import {hasSpoilers, postFacets, SpoilerText} from './SpoilerText'
import {ColumnBox, InColumnRoute, usePostOpener} from '../state/open-post'
import {openEngagementNext} from '../state/deck'
import {withEdit} from '../state/post-edits'
import {EditHistoryDialog, InlinePostEditor} from './PostEditDialogs'
import {coverText} from './LabelInfo'
import type {Engagement} from '../lib/deck'

type Variant = 'feed' | 'focus' | 'reply' | 'parent'

/*
 * Like and repost are real buttons that update at once (state/interactions).
 * Reply opens the shared composer; when replying isn't possible the button
 * stays focusable, says why, and does nothing.
 */
/** A post's place in its author's thread: Bluesky's opThreadPostIndex and opThreadPostCount. */
export type PostNumber = {index: number; count: number}

/** The numbering Bluesky sent with a post, when it's sound. */
export function postNumberOf(v: unknown): PostNumber | undefined {
  const o = v as {opThreadPostIndex?: unknown; opThreadPostCount?: unknown} | undefined
  return validNumber({index: o?.opThreadPostIndex as number, count: o?.opThreadPostCount as number})
}

function validNumber(n: PostNumber | undefined): PostNumber | undefined {
  if (!n || !Number.isInteger(n.index) || !Number.isInteger(n.count)) return undefined
  return n.index >= 1 && n.count >= 2 && n.index <= n.count ? n : undefined
}

/* How long a press is held to count as a hold. */
const HOLD_MS = 500

/** A count's noun for screen readers: one reply, two replies. */
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

const REVEALED_LOOK_ONLY = 'Shown for moderation (Reveal). You can’t interact with it here.'
/* Aster says nothing of the block: only that the post can't be acted on. */
const QUIET_LOOK_ONLY = 'You can’t interact with this post.'

export function PostCard(rawProps: {
  post: PostView
  variant?: Variant
  repostedBy?: ProfileBasic
  /** Pinned to its author's profile: marked with a stickpin. */
  pinned?: boolean
  /**
   * Shown to look at only: reply, repost, quote and like are off (greyed,
   * saying why), while their counts still open who did them.
   */
  lookOnly?: string
  /** The repost's own address, when the post came in as one. */
  repostUri?: string
  replyTo?: ProfileBasic
  /** The post this one answers, when it's known: its author's handle and a line of its text, linking to it (notifications). */
  replyParent?: PostView
  /** Draws the line down to the next post in a thread. */
  linked?: boolean
  /** The line from the post above comes down to this one: past its cover, or the bar over it, when it has one. */
  fromAbove?: boolean
  /** Said first to screen readers only, before the post (a thread reply's place: "Reply to @x, level 2."). */
  srContext?: string
  /** A stand-in (a reply still being sent): its text reads as usual, but it can't be opened or acted on yet. */
  inactive?: boolean
  /** Its place in its author's own thread (1/4, 2/4…), as Bluesky numbers it. */
  postNumber?: PostNumber
  /** Listed past a block by Reveal (a quote in a post's quotes): shown, read-only. */
  acrossBlock?: boolean
  /** The feed's context for this post and the page's request id, for feed feedback. */
  feedContext?: string
  reqId?: string
}) {
  const {api, bridge} = useApp()
  /* An edit made here shows at once, on every copy, until the AppView's own copy has it (state/post-edits). */
  const props = mergeProps(rawProps, {
    get post() {
      return withEdit(rawProps.post)
    },
    /* Shown across a block by Reveal (moderation): read-only, like any revealed post. Never your own: no block lies between you and yourself. */
    get lookOnly() {
      const yours = rawProps.post.author.did === bridge.clients.did
      return rawProps.lookOnly ?? (!yours && (rawProps.acrossBlock || isShownAcrossBlock(rawProps.post.uri)) ? (asterQuiet() || placeholderButtons()?.moderation === false ? QUIET_LOOK_ONLY : REVEALED_LOOK_ONLY) : undefined)
    },
  })
  const [history, setHistory] = createSignal(false)
  const [editing, setEditing] = createSignal(false)
  const editedAt = () => (props.post as {editedAt?: string}).editedAt
  const navigate = useNavigate()
  const openPost = usePostOpener()
  /* This copy joins the shared newest copy of the post, so every column shows the same counts. */
  createEffect(() => notePost(props.post))
  const variant = () => props.variant ?? 'feed'
  /* In a thread, an author Thread Lens left without a picture or name gets them from the signed-out profile. */
  const shownAuthor = () => (inThread() || variant() === 'focus' ? filledIn(props.post.author) : props.post.author)
  /* Look-only means shown by Reveal (moderation), across a block: the block covers nothing here. */
  const mod = createMemo(() => moderatePostView(props.post, variant() === 'focus' ? 'view' : 'list', {acrossBlock: !!props.lookOnly}))
  /* Why replying or quoting is off: a look-only post's reason first. */
  const replyOff = () => props.lookOnly ?? replyBlockedReason(props.post, canPostKryphocron(bridge))
  const quoteOff = () => props.lookOnly ?? quoteBlockedReason(props.post)
  /* A thread's parent or reply: covered, never dropped, when moderation filters it. */
  const inThread = () => variant() === 'parent' || variant() === 'reply'
  const umbraeWalledCard = () => !props.lookOnly && (variant() === 'focus' || inThread()) && umbraeWalled(props.post.author.did)
  /* The text's facets, with ||spoilers|| from other apps added when that's on. */
  const textFacets = createMemo(() => postFacets(props.post.record.text ?? '', props.post.record.facets))
  const [revealed, setRevealed] = createSignal(false)
  /* The post and its cover, for keeping focus when one replaces the other. */
  let articleEl: HTMLElement | undefined
  let coverEl: HTMLElement | undefined
  const coverId = () => `cover-${variant()}-${props.post.cid}`
  const href = () => postPath(props.post.uri)
  /*
   * On a touch screen, holding like, repost or quote opens who liked,
   * reposted or quoted the post (beside its column), as the counts on an
   * opened post do; a tap still likes, reposts or quotes. A held press
   * doesn't also tap, nor bring up a menu.
   */
  let holdTimer = 0
  let heldAt = 0
  let touching = false
  const held = () => {
    const was = heldAt > 0 && Date.now() - heldAt < 800
    heldAt = 0
    return was
  }
  const showWho = (of: Engagement) => {
    /* A column of its own beside this one, even from a post column. */
    if (columnBox) openEngagementNext(columnBox, of, props.post.uri)
    else if (inColumn) inColumn(`${href()}/${of}`)
    else navigate(`${href()}/${of}`)
  }
  /* A hidden post's (Umbrae) likes, reposts and quotes are counted, but prism doesn't list who: no list to open. */
  const listsWho = () => !isHidden(props.post.uri)
  /* Buttons the action row had no room for, offered in the ⋯ menu instead (lib/fit-actions). On a phone Share is always there. */
  const [tucked, setTucked] = createSignal<Tucked>('')
  const canSave = () => !isHidden(props.post.uri) || umbraeAvailable()
  const canShare = () => !isHidden(props.post.uri)
  /* On a phone in a host's web view, Share opens the share sheet (which has Save too; Save stays in the row as well). */
  const sheet = () => phone() && inApp()
  const shareInMenu = () => canShare() && ((phone() && !sheet()) || tucked().includes('share'))
  const share = useShare(() => props.post)
  const menuExtra = (): MenuItem[] => [
    ...(canSave() && tucked().includes('save') ? [{label: isSaved(props.post) ? 'Remove from saved' : 'Save post', onSelect: () => toggleSaved(bridge, props.post)}] : []),
    /* Copy link to post is in the ⋯ menu already. */
    ...(shareInMenu() ? [{section: 'Share'} as MenuItem, ...share.items().filter((i) => !(typeof i === 'object' && 'label' in i && i.label === 'Copy link to post'))] : []),
  ]
  /*
   * In a host's web view, a count is part of its button: a tap anywhere on it likes,
   * reposts or quotes (no near miss on a small number beside it), and
   * holding it opens who did.
   */
  const joined = inApp()
  const holdFor = (of: Engagement) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !listsWho()) return
      touching = true
      const x = e.clientX
      const y = e.clientY
      clearTimeout(holdTimer)
      holdTimer = window.setTimeout(() => {
        heldAt = Date.now()
        navigator.vibrate?.(25)
        showWho(of)
      }, HOLD_MS)
      const stop = (ev: PointerEvent) => {
        if (ev.type === 'pointermove' && Math.hypot(ev.clientX - x, ev.clientY - y) < 10) return
        clearTimeout(holdTimer)
        touching = false
        window.removeEventListener('pointermove', stop)
        window.removeEventListener('pointerup', stop)
        window.removeEventListener('pointercancel', stop)
      }
      window.addEventListener('pointermove', stop)
      window.addEventListener('pointerup', stop)
      window.addEventListener('pointercancel', stop)
    },
    /* A touch hold also fires the menu event: not here (the hold is the action). */
    onContextMenu: (e: MouseEvent) => {
      if (touching || heldAt) e.preventDefault()
    },
  })
  const nameId = () => `n-${variant()}-${props.post.cid}`

  /* A quote of your post you just detached shows the placeholder at once. */
  const shownEmbed = () => (detachedOverride(props.post.uri) ? withDetachedQuote(props.post.embed) : props.post.embed)

  /* Your kryphocron post while it is still sending, or after it failed: its status in place of the action row. */
  /* In a column, a reply opens in a column beside it. */
  const columnBox = useContext(ColumnBox)
  const inColumn = useContext(InColumnRoute)
  const pending = usePendingStatus(() => props.post.uri, bridge.clients.did)

  const allFronters = usePostFronters(
    () => props.post.author.did,
    () => props.post.record,
  )
  /* A hidden name hides its members' names too. */
  const fronters = () => (moderateProfileView(props.post.author).blurName ? undefined : allFronters())

  /* The who-can-reply line, on the focused post when it has a threadgate or quotes are off. */
  const replyRules = () => {
    if (variant() !== 'focus') return undefined
    const gate = (props.post as {threadgate?: {record?: unknown; lists?: Array<{uri: string; name: string}>}}).threadgate
    const noQuotes = !!(props.post.viewer as {embeddingDisabled?: boolean} | undefined)?.embeddingDisabled
    const parts: string[] = []
    if (isHidden(props.post.uri)) {
      /* An Umbrae thread's gate, as prism shows it (its lists cut to their kind). */
      const rules = shownReplyRules(props.post as never)
      if (rules) {
        const allow: AllowSetting[] = rules.length
          ? rules.map((r) => (r === 'list' ? ({type: 'list', list: ''} as AllowSetting) : ({type: r === 'follower' ? 'followers' : r} as AllowSetting)))
          : [{type: 'nobody'} as AllowSetting]
        parts.push(whoCanReplyText(allow, props.post.author.handle))
      }
    } else if (gate?.record && !(props.post.record as {reply?: unknown}).reply) {
      /* Only a thread's first post can be gated: one on a reply (older Zenith Social versions wrote those) does nothing, so it isn't shown. */
      const allow = threadgateRecordToAllowUISetting(gate.record) as AllowSetting[]
      parts.push(whoCanReplyText(allow, props.post.author.handle, gate.lists))
    }
    if (noQuotes) parts.push('No one but the author can quote this post.')
    return parts.length ? parts.join(' ') : undefined
  }

  /* Its thread is read ahead: on hover, focus or press, and steadily once the post has sat in view a moment (kryphocron ones too). */
  const warm = () => {
    if (variant() === 'focus') return
    prewarmThread(bridge, props.post.uri)
  }
  /* Pressed: also, with blocks ignored (Reveal), the unblocked read the thread will show; only on a press, as each one draws on prism. */
  const warmPressed = () => {
    warm()
    if (variant() !== 'focus') prewarmRevealThread(props.post.uri)
  }
  const watchInView = (el: HTMLElement) => {
    if (variant() === 'focus') return
    onCleanup(whenDwelling(el, () => prefetch(`thread:${props.post.uri}`, () => prewarmThread(bridge, props.post.uri))))
  }

  /*
   * The whole card opens the thread for pointer users. Keyboard and screen
   * reader users get the timestamp link, a real <a>. Clicks on links, buttons
   * or a text selection are left alone.
   */
  const onClick = (e: MouseEvent) => {
    if (variant() === 'focus' || props.inactive) return
    const t = e.target as HTMLElement
    if (t.closest('a, button, dialog')) return
    if (window.getSelection()?.toString()) return
    if (e.metaKey || e.ctrlKey) {
      window.open(href(), '_blank', 'noopener')
      return
    }
    if (openPost) openPost(props.post.uri)
    else navigate(href())
  }

  return (
    <Show when={!isDeleted(props.post.uri)} fallback={<Show when={variant() === 'focus'}><p class="muted pad">This post has been deleted.</p></Show>}>
    {/* An Umbrae block either way: in a thread (opened, parent or reply) the blocked card, as Bluesky sends one across a public block, with no Show. Lists drop it. */}
    <Show when={!umbraeWalledCard()} fallback={<div class="post post-hidden">Post from an account you blocked or that blocked you.</div>}>
    {/*
      * In a thread nothing is dropped, as on Bluesky: a muted or filtered
      * parent or reply gets its cover, with Show (a dropped reply would cut
      * the thread off under it). Feeds drop them.
      */}
    <Show when={!(mod().filter && variant() === 'feed')}>
    <Show
      when={!(mod().blur || (mod().filter && inThread())) || revealed()}
      fallback={
        <div class="post post-hidden" classList={{linked: !!props.linked, 'from-above': !!props.fromAbove}} role="group" aria-labelledby={coverId()} ref={(el) => (coverEl = el)}>
          <span id={coverId()}>
            {mod().reasons.length || mod().coveredBy.length ? coverText('Hidden', mod().coveredBy, mod().reasons) : 'This post is hidden.'}
          </span>
          <Show when={!mod().noOverride}>
            <button
              type="button"
              class="btn"
              onClick={() => {
                setRevealed(true)
                /* The cover is gone: focus its Hide, in the post that took its place. */
                focusAfter(() => articleEl?.querySelector('.post-rehide button'))
              }}
            >
              Show<span class="sr"> post</span>
            </button>
          </Show>
          {/* An account you blocked: undo it here, as its menu would (the cover has none). */}
          <Show when={unblockable(withLiveViewer(props.post.author).viewer as never)}>
            <button
              type="button"
              class="btn"
              onClick={() => {
                const author = withLiveViewer(props.post.author)
                void unblockAccount(author.did, author.viewer as never).then(showMessage, (e: unknown) =>
                  showError(`There was an issue! ${e instanceof Error ? e.message : String(e)}`),
                )
                focusAfter(() => articleEl)
              }}
            >
              Unblock account
            </button>
          </Show>
        </div>
      }
    >
      <article
        class={`post post-${variant()}`}
        data-uri={props.post.uri}
        classList={{linked: !!props.linked, 'from-above': !!props.fromAbove, 'look-only': !!props.lookOnly}}
        aria-labelledby={nameId()}
        onClick={onClick}
        ref={(el) => {
          articleEl = el
          watchInView(el)
        }}
        onPointerEnter={warm}
        onFocusIn={warm}
        onPointerDown={warmPressed}
      >
        <Show when={props.srContext}>
          <span class="sr">{props.srContext}</span>
        </Show>
        {/* Shown after its cover: the reason stays, with a way to cover it again. */}
        <Show when={(mod().blur || (mod().filter && inThread())) && revealed()}>
          <div class="post-rehide">
            <span>{mod().reasons.length || mod().coveredBy.length ? coverText('Shown', mod().coveredBy, mod().reasons) : 'This post was hidden.'}</span>
            <button
              type="button"
              class="btn"
              onClick={(e) => {
                e.stopPropagation()
                setRevealed(false)
                focusAfter(() => coverEl?.querySelector('button'))
              }}
            >
              Hide<span class="sr"> post again</span>
            </button>
          </div>
        </Show>
        <Show when={props.repostedBy}>
          {(by) => (
            <div class="post-context">
              <RepostIcon />
              <A href={profilePath(by().handle)}>
                Reposted by <HoverCard actor={by().did}>{displayName(by())}</HoverCard>
              </A>
            </div>
          )}
        </Show>
        <div class="post-grid">
          <A class="post-avatar" href={profilePath(props.post.author.handle)} tabIndex={-1} aria-hidden="true">
            <Avatar profile={shownAuthor()} size={variant() === 'focus' ? 48 : 40} image={fronterAvatar(props.post.author.did, fronters())} />
          </A>
          <div class="post-body">
            <div class="post-meta">
              <HoverCard actor={props.post.author.did}>
                <A class="post-name" id={nameId()} href={profilePath(props.post.author.handle)}>
                  <Show when={fronters()} fallback={displayName(shownAuthor())}>
                    {(f) => (
                      <>
                        <FronterNames fronters={f()} />
                        <span class="sr">{fronterLabel(f(), props.post.author)}</span>
                      </>
                    )}
                  </Show>
                </A>
              </HoverCard>
              <NameBadges profile={props.post.author} />
              <span class="handle">@{props.post.author.handle}</span>
              <AuthorPronouns did={props.post.author.did} fallback={(props.post.author as {pronouns?: string}).pronouns} fronters={fronters()} full={variant() === 'focus'} />
              <Show when={isKryphocron(props.post.uri)}>
                <span class="kryph-badge" title="Only its audience can see this post">
                  Kryphocron
                  <span class="sr">. Only its audience can see this post.</span>
                </span>
              </Show>
              <Show when={isHidden(props.post.uri)}>
                <HiddenBadge />
              </Show>
              {/* Pinned to its author's profile: a stickpin at the row's far end, named for screen readers. */}
              <Show when={props.pinned && !props.repostedBy}>
                <span class="post-pin" title="Pinned">
                  <PinIcon />
                  <span class="sr">Pinned.</span>
                </span>
              </Show>
              <Show when={variant() !== 'focus'}>
                <span class="dot" aria-hidden="true">
                  ·
                </span>
                <A class="post-time" href={href()} title={fullDate(props.post.record.createdAt)} inert={props.inactive ? true : undefined}>
                  <time datetime={props.post.record.createdAt}>
                    {ago(props.post.record.createdAt, now())}
                    {/* "2h" alone: the date it stands for, said too (only shown on hover). */}
                    <span class="sr">, {fullDate(props.post.record.createdAt)}</span>
                  </time>
                  <span class="sr">, open thread</span>
                </A>
                {/* Edited: a pencil after the time, opening what it said before. */}
                <Show when={editedAt()}>
                  <button type="button" class="post-edited" title={`Edited ${fullDate(editedAt()!)}`} aria-label={`Edited ${fullDate(editedAt()!)}. See the edit history`} onClick={(e) => (e.stopPropagation(), setHistory(true))}>
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />
                    </svg>
                  </button>
                </Show>
              </Show>
            </div>
            <Show
              when={props.replyParent}
              fallback={
                <Show when={props.replyTo}>
                  {(to) => (
                    <div class="post-replyto">
                      Replying to <HoverCard actor={to().did}>{displayName(to())}</HoverCard>
                    </div>
                  )}
                </Show>
              }
            >
              {(parent) => (
                /* Its name is just who it answers; the line of their post is its description. */
                <A
                  href={postPath(parent().uri)}
                  class="post-replyto reply-parent"
                  aria-label={`Replying to @${parent().author.handle}`}
                  aria-describedby={parent().record.text?.trim() ? `rp-${nameId()}` : undefined}
                >
                  {/* The handle shows their profile card on hover, to see who they're answering. */}
                  <span class="reply-parent-who">
                    Replying to{' '}
                    <HoverCard actor={parent().author.did}>@{parent().author.handle}</HoverCard>
                  </span>
                  <Show when={parent().record.text?.trim()}>
                    {(text) => (
                      <span class="reply-parent-text" id={`rp-${nameId()}`}>
                        {text()}
                      </span>
                    )}
                  </Show>
                </A>
              )}
            </Show>
            {/* Labels, and when the author joined (from Bluesky, not a labeler). */}
            <Show when={mod().labels.length || shownJoinedDate(props.post.author.createdAt) || shownDeactivated(props.post.author)}>
              <ul class="label-notes" aria-label="Labels">
                <DeactivatedPill view={props.post.author} />
                <JoinedPill createdAt={props.post.author.createdAt} />
                <For each={mod().labels}>{(l) => <LabelPill {...l} cid={l.cid ?? (l.uri === props.post.uri ? props.post.cid : undefined)} subject={props.post.author.did} />}</For>
              </ul>
            </Show>
            {/* Editing it (its menu's Edit post): the composer's field in place of its text, the rest of the post as it is around it. */}
            <Show when={editing()}>
              <InlinePostEditor post={props.post} onDone={() => setEditing(false)} />
            </Show>
            <Show when={!editing() && props.post.record.text}>
              <Show
                when={hasSpoilers(props.post.record.text, textFacets())}
                fallback={<RichText text={props.post.record.text} facets={props.post.record.facets} marks authorHandle={props.post.author.handle} />}
              >
                <SpoilerText text={props.post.record.text} facets={textFacets()} class="post-text" />
              </Show>
            </Show>
            <Show when={validNumber(props.postNumber)}>
              {(n) => (
                <p class="post-number">
                  <span aria-hidden="true">
                    {n().index}/{n().count}
                  </span>
                  <span class="sr">
                    Post {n().index} of {n().count} in this thread
                  </span>
                </p>
              )}
            </Show>
            <Show when={shownEmbed()}>
              {(e) => <Embed embed={e()} record={props.post.record} author={props.post.author.handle} blurMedia={mod().blurMedia} mediaReasons={mod().reasons} mediaBy={mod().coveredBy} mediaNoOverride={mod().noOverride} />}
            </Show>
            {/* Its poll: a public poll record it points at, or the poll inside a kryphocron or Umbrae post. */}
            <Show when={POLLS_ON ? pollOf(props.post) : undefined}>{(pl) => <PollCard uri={pl().uri} cid={pl().cid} inline={pl().inline} postUri={pl().postUri} />}</Show>
            <Show when={variant() === 'focus'}>
              <p class="post-fulltime">
                <time datetime={props.post.record.createdAt}>{fullDate(props.post.record.createdAt)}</time>
                <Show when={editedAt()}>
                  {' · '}
                  <button type="button" class="linklike post-edited-full" aria-label={`Edited ${fullDate(editedAt()!)}. See the edit history`} onClick={(e) => (e.stopPropagation(), setHistory(true))}>
                    Edited
                  </button>
                </Show>
                <Show when={settings.viewCounts}>
                  <ViewCount views={freshPost(props.post).viewCount} mine={props.post.author.did === bridge.clients.did} />
                </Show>
                <Show when={isKryphocron(props.post.uri)}>
                  <AudienceLabel uri={props.post.uri} ownerHandle={props.post.author.handle} />
                </Show>
                <Show when={isHidden(props.post.uri)}>
                  <HiddenGroupLabel uri={props.post.uri} post={props.post} />
                </Show>
              </p>
              <Show when={replyRules()}>{(text) => <p class="who-can-reply muted">{text()}</p>}</Show>
            </Show>
            <Show
              when={pending()}
              fallback={
              <div class="post-actions" role="group" aria-label="Post actions" inert={props.inactive ? true : undefined} ref={(el) => onMount(() => onCleanup(fitActions(el, setTucked)))}>
                <button
                  type="button"
                  class="act reply"
                  aria-disabled={!!replyOff()}
                  aria-describedby={replyOff() ? `rb-${nameId()}` : undefined}
                  title={replyOff()}
                  onClick={() => {
                    if (!replyOff()) openReply(props.post, columnBox)
                  }}
                >
                  <ReplyIcon />
                  <span class="sr">Reply, </span>
                  <span>{count(freshPost(props.post).replyCount)}</span>
                  <span class="sr"> {plural(freshPost(props.post).replyCount ?? 0, 'reply', 'replies')}</span>
                </button>
                <Show when={replyOff()}>
                  {(why) => (
                    <span id={`rb-${nameId()}`} class="sr">
                      {why()}
                    </span>
                  )}
                </Show>
                <button
                  type="button"
                  {...holdFor('reposted-by')}
                  class="act repost"
                  aria-pressed={props.lookOnly ? undefined : isOn(props.post, 'repost')}
                  aria-disabled={props.lookOnly ? true : undefined}
                  title={props.lookOnly}
                  onClick={() => !props.lookOnly && !held() && toggle(bridge.clients.pdsClient, props.post, 'repost')}
                >
                  <RepostIcon />
                  <span class="sr">Repost{props.lookOnly ? `, ${props.lookOnly}` : ''}</span>
                  <Show when={joined}>
                    <span class="act-count">
                      {count(shownCount(props.post, 'repost'))}
                      <span class="sr">
                        , {plural(shownCount(props.post, 'repost'), 'repost', 'reposts')}
                        {listsWho() ? '. Hold to see who reposted this' : ''}
                      </span>
                    </span>
                  </Show>
                </button>
                <Show
                  when={!joined && listsWho()}
                  fallback={
                    !joined && <span class="act-count">
                      {count(shownCount(props.post, 'repost'))}
                      <span class="sr"> {plural(shownCount(props.post, 'repost'), 'repost', 'reposts')}</span>
                    </span>
                  }
                >
                  <A class="act-count" href={`${href()}/reposted-by`}>
                    {count(shownCount(props.post, 'repost'))}
                    <span class="sr"> {plural(shownCount(props.post, 'repost'), 'repost', 'reposts')}: see who reposted this</span>
                  </A>
                </Show>
                <button
                  type="button"
                  {...holdFor('quotes')}
                  class="act quote-btn"
                  classList={{quoted: isQuoted(bridge.clients.did, props.post.uri)}}
                  aria-disabled={!!quoteOff()}
                  aria-describedby={quoteOff() ? `qb-${nameId()}` : undefined}
                  title={quoteOff()}
                  onClick={() => !held() && !quoteOff() && openComposer({quote: props.post}, columnBox)}
                >
                  <QuoteIcon />
                  <span class="sr">Quote post</span>
                  <Show when={isQuoted(bridge.clients.did, props.post.uri)}>
                    <span class="sr"> (you quoted this)</span>
                  </Show>
                  <Show when={joined}>
                    <span class="act-count">
                      {count(freshPost(props.post).quoteCount ?? 0)}
                      <span class="sr">
                        , {plural(freshPost(props.post).quoteCount ?? 0, 'quote', 'quotes')}
                        {listsWho() ? '. Hold to see the quotes' : ''}
                      </span>
                    </span>
                  </Show>
                </button>
                <Show
                  when={!joined && listsWho()}
                  fallback={
                    !joined && <span class="act-count">
                      {count(freshPost(props.post).quoteCount ?? 0)}
                      <span class="sr"> {plural(freshPost(props.post).quoteCount ?? 0, 'quote', 'quotes')}</span>
                    </span>
                  }
                >
                  <A class="act-count" href={`${href()}/quotes`}>
                    {count(freshPost(props.post).quoteCount ?? 0)}
                    <span class="sr"> {plural(freshPost(props.post).quoteCount ?? 0, 'quote', 'quotes')}: see the quotes</span>
                  </A>
                </Show>
                {/* Why quoting is off, for the button's description: after the count, so the count stays next to its button (`.act + .act-count`). */}
                <Show when={quoteOff()}>
                  {(why) => (
                    <span id={`qb-${nameId()}`} class="sr">
                      {why()}
                    </span>
                  )}
                </Show>
                <button
                  type="button"
                  {...holdFor('liked-by')}
                  class="act like"
                  aria-pressed={props.lookOnly ? undefined : isOn(props.post, 'like')}
                  aria-disabled={props.lookOnly ? true : undefined}
                  title={props.lookOnly}
                  onClick={() => !props.lookOnly && !held() && toggle(bridge.clients.pdsClient, props.post, 'like')}
                >
                  <HeartIcon />
                  <span class="sr">Like{props.lookOnly ? `, ${props.lookOnly}` : ''}</span>
                  <Show when={joined}>
                    <span class="act-count">
                      {count(shownCount(props.post, 'like'))}
                      <span class="sr">
                        , {plural(shownCount(props.post, 'like'), 'like', 'likes')}
                        {listsWho() ? '. Hold to see who liked this' : ''}
                      </span>
                    </span>
                  </Show>
                </button>
                <Show
                  when={!joined && listsWho()}
                  fallback={
                    !joined && <span class="act-count">
                      {count(shownCount(props.post, 'like'))}
                      <span class="sr"> {plural(shownCount(props.post, 'like'), 'like', 'likes')}</span>
                    </span>
                  }
                >
                  <A class="act-count" href={`${href()}/liked-by`}>
                    {count(shownCount(props.post, 'like'))}
                    <span class="sr"> {plural(shownCount(props.post, 'like'), 'like', 'likes')}: see who liked this</span>
                  </A>
                </Show>
                {/* An Umbrae post is saved in your Only me group (never Bluesky's bookmarks), and never shared (design §7.5). */}
                <Show when={canSave()}>
                  <button
                    type="button"
                    class="act save"
                    aria-pressed={isSaved(props.post)}
                    onClick={() => toggleSaved(bridge, props.post)}
                  >
                    <BookmarkIcon />
                    <span class="sr">Save post</span>
                  </button>
                </Show>
                <Show when={canShare() && !phone()}>
                  <ShareMenu post={props.post} />
                </Show>
                <Show when={canShare() && sheet()}>
                  <div class="menu share-menu">
                    <button type="button" class="btn menu-btn" aria-haspopup="dialog" aria-label="Share" onClick={() => share.openSheet()}>
                      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 4v11M7 9l5-5 5 5M5 14v5h14v-5" />
                      </svg>
                    </button>
                  </div>
                </Show>
                <PostMenu post={props.post} onEdit={() => setEditing(true)} feedContext={props.feedContext} reqId={props.reqId} repostUri={props.repostUri} repostedBy={props.repostedBy} extra={menuExtra} />
                {/* Share's dialogs and sheet, for its choices in the ⋯ menu or the sheet. */}
                {share.dialogs()}
              </div>
              }
            >
              {(st) => <PendingStatus status={st()} did={bridge.clients.did} onReply={() => openReply(props.post, columnBox)} />}
            </Show>
          </div>
        </div>
      <Show when={history()}>
            <EditHistoryDialog uri={props.post.uri} onClose={() => setHistory(false)} />
          </Show>
          </article>
    </Show>
    </Show>
    </Show>
    </Show>
  )
}
