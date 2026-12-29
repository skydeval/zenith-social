import {A} from '@solidjs/router'
import {ignoringBlocks, asterQuiet, modWords, placeholderButtons} from '../state/reveal-mode'
import {revealOnePost} from './RevealPanel'
import {announceDeck} from '../state/deck'
import {focusAfter} from '../lib/focus'
import {i18n} from '@lingui/core'
import {createEffect, createMemo, createSignal, createUniqueId, Match, onCleanup, Show, Switch, type JSX} from 'solid-js'

import {asterQuoteRecord, offersAsterQuote} from '#/horizon/thread-lens/aster'
import {refractPost} from '#/horizon/refract/reads'
import {lookupPost} from '../state/post-lookup'

import {mediaItemKeys, mediaSpoilerState} from '#/horizon/media-spoilers/read'

import {blockWalled, moderateQuoted} from '../lib/moderation'
import {useApp} from '../state/api-context'
import {displayName, postPath, profilePath, starterPackPath} from '../lib/paths'
import {feedPath} from '../state/saved-feeds'
import {ago, fullDate, now} from '../lib/time'
import type {EmbeddedRecord, EmbedView} from '../types'
import {Avatar} from './Avatar'
import {FronterNames, fronterAvatar, fronterLabel, usePostFronters} from './PostIdentity'
import {ExternalEmbed} from './ExternalEmbed'
import {pollUriOf} from '../horizon/polls'
import {Images} from './Images'
import {RichText} from './RichText'
import {hasSpoilers, postFacets, SpoilerText} from './SpoilerText'
import {Video} from './Video'
import {mediaFileName} from '../lib/file-name'
import {coverText} from './LabelInfo'
import type {CoverCause} from '../lib/moderation'
import {parseAltFromGIFDescription} from '#/lib/gif-alt-text'

type Of<T extends EmbedView['$type']> = Extract<EmbedView, {$type: T}>
type GalleryView = {
  $type: 'app.bsky.embed.gallery#view'
  items: Array<{$type: string; thumbnail: string; fullsize: string; alt: string; aspectRatio?: {width: number; height: number}}>
}

/*
 * Media behind a labelled cover until the reader chooses to show it. Once
 * shown, the label and its button stay above the media, so it can be
 * hidden again.
 */
export function MediaGate(props: {blur: boolean; reasons?: string[]; by?: CoverCause[]; noOverride?: boolean; children: JSX.Element}) {
  const [shown, setShown] = createSignal(false)
  const id = createUniqueId()
  return (
    <Show when={props.blur} fallback={props.children}>
      <div class="media-gate" classList={{open: shown()}}>
        {/* What covered it and who: the author's own label, or which labeler's. */}
        <span>{props.by?.length || props.reasons?.length ? coverText(shown() ? 'Media labeled' : 'Media hidden', props.by, props.reasons) : 'This media has a content label.'}</span>
        <Show when={!props.noOverride}>
          <button
            type="button"
            class="btn"
            aria-expanded={shown()}
            aria-controls={id}
            onClick={(e) => {
              e.stopPropagation()
              setShown((v) => !v)
            }}
          >
            {shown() ? 'Hide media' : 'Show media'}
          </button>
        </Show>
      </div>
      <div id={id} hidden={!shown()}>
        <Show when={shown()}>{props.children}</Show>
      </div>
    </Show>
  )
}

export function Embed(props: {
  embed: EmbedView
  /** The post's record, for Horizon's media spoiler flags (and a saved video's name). */
  record?: unknown
  /** Who posted it, for a saved video's name. */
  author?: string
  blurMedia: boolean
  mediaReasons?: string[]
  /** Who covered the media: the author or which labeler. */
  mediaBy?: CoverCause[]
  mediaNoOverride?: boolean
  depth?: number
}) {
  const depth = () => props.depth ?? 0
  return (
    <Switch>
      <Match when={props.embed.$type === 'app.bsky.embed.images#view' && (props.embed as Of<'app.bsky.embed.images#view'>)}>
        {(e) => {
          const spoil = createMemo(() => mediaSpoilerState(props.record, e() as never))
          const keys = () => mediaItemKeys(e() as never)
          const [revealed, setRevealed] = createSignal(new Set<string>(), {equals: false})
          return (
            <MediaGate blur={props.blurMedia} reasons={props.mediaReasons} by={props.mediaBy} noOverride={props.mediaNoOverride}>
              <Images
                images={e().images}
                covered={spoil().flags.map((f, i) => f && !revealed().has(keys()[i]!))}
                contentWarning={spoil().contentWarning}
                onReveal={(i) => setRevealed((r) => (r.add(keys()[i]!), r))}
                revealed={spoil().flags.some((f, i) => f && revealed().has(keys()[i]!))}
                onHide={() => setRevealed(new Set<string>())}
              />
            </MediaGate>
          )
        }}
      </Match>
      <Match when={(props.embed.$type as string) === 'app.bsky.embed.gallery#view' && (props.embed as unknown as GalleryView)}>
        {(e) => {
          /* Every gallery is a carousel; only its image items show. */
          const images = () =>
            e()
              .items.filter((it) => it.$type === 'app.bsky.embed.gallery#viewImage')
              .map((it) => ({thumb: it.thumbnail, fullsize: it.fullsize, alt: it.alt, aspectRatio: it.aspectRatio}))
          const spoil = createMemo(() => mediaSpoilerState(props.record, e() as never))
          const keys = () => mediaItemKeys(e() as never)
          const [revealed, setRevealed] = createSignal(new Set<string>(), {equals: false})
          return (
            <MediaGate blur={props.blurMedia} reasons={props.mediaReasons} by={props.mediaBy} noOverride={props.mediaNoOverride}>
              <Images
                images={images()}
                carousel
                covered={spoil().flags.map((f, i) => f && !revealed().has(keys()[i]!))}
                contentWarning={spoil().contentWarning}
                onReveal={(i) => setRevealed((r) => (r.add(keys()[i]!), r))}
                revealed={spoil().flags.some((f, i) => f && revealed().has(keys()[i]!))}
                onHide={() => setRevealed(new Set<string>())}
              />
            </MediaGate>
          )
        }}
      </Match>
      <Match when={props.embed.$type === 'app.bsky.embed.video#view' && (props.embed as Of<'app.bsky.embed.video#view'>)}>
        {(e) => (
          <MediaGate blur={props.blurMedia} reasons={props.mediaReasons} by={props.mediaBy} noOverride={props.mediaNoOverride}>
            <Video
              playlist={e().playlist}
              thumbnail={e().thumbnail}
              alt={e().alt}
              saveName={mediaFileName({handle: props.author, text: (props.record as {text?: string} | undefined)?.text, alt: e().alt})}
              aspectRatio={e().aspectRatio}
              gif={(e() as {presentation?: string}).presentation === 'gif'}
              spoiler={mediaSpoilerState(props.record, e() as never).flags[0] ? (mediaSpoilerState(props.record, e() as never).contentWarning ? 'Content warning' : 'Spoiler') : undefined}
            />
          </MediaGate>
        )}
      </Match>
      <Match when={props.embed.$type === 'app.bsky.embed.external#view' && (props.embed as Of<'app.bsky.embed.external#view'>)}>
        {(e) => <ExternalEmbed external={e().external} blurMedia={props.blurMedia} saveName={mediaFileName({handle: props.author, text: (props.record as {text?: string} | undefined)?.text, alt: parseAltFromGIFDescription(e().external.description ?? '').alt}, 'gif')} />}
      </Match>
      <Match when={props.embed.$type === 'app.bsky.embed.record#view' && (props.embed as Of<'app.bsky.embed.record#view'>)}>
        {(e) => (
          /* A post quoting its own poll record: the post shows the poll card itself (PostCard), so nothing here. */
          <Show when={!pollUriOf(props.record)}>
            <Quote record={e().record} depth={depth()} quotedAt={(props.record as {createdAt?: string} | undefined)?.createdAt} />
          </Show>
        )}
      </Match>
      <Match
        when={props.embed.$type === 'app.bsky.embed.recordWithMedia#view' && (props.embed as Of<'app.bsky.embed.recordWithMedia#view'>)}
      >
        {(e) => (
          <>
            <Embed embed={e().media} record={props.record} author={props.author} blurMedia={props.blurMedia} mediaReasons={props.mediaReasons} mediaBy={props.mediaBy} mediaNoOverride={props.mediaNoOverride} depth={depth()} />
            <Show when={!pollUriOf(props.record)}>
              <Quote record={e().record.record} depth={depth()} quotedAt={(props.record as {createdAt?: string} | undefined)?.createdAt} />
            </Show>
          </>
        )}
      </Match>
    </Switch>
  )
}

/*
 * Embedded feeds, lists, starter packs and labelers:
 * a feed or list opens in this client; a labeler opens its profile.
 */
type CardView = {
  $type: string
  uri: string
  displayName?: string
  name?: string
  description?: string
  avatar?: string
  purpose?: string
  likeCount?: number
  creator: {did: string; handle: string; displayName?: string; avatar?: string}
  record?: {name?: string; description?: string}
}

function RecordCard(props: {view: CardView}) {
  const v = () => props.view
  const kind = () => {
    switch (v().$type) {
      case 'app.bsky.feed.defs#generatorView':
        return {label: 'Feed', title: v().displayName ?? 'Feed', href: feedPath('feed', v().uri)}
      case 'app.bsky.graph.defs#listView':
        return {
          label: v().purpose?.endsWith('#modlist') ? 'Moderation list' : 'User list',
          title: v().name ?? 'List',
          href: feedPath('list', v().uri),
        }
      case 'app.bsky.graph.defs#starterPackViewBasic':
        return {label: 'Starter pack', title: v().record?.name ?? 'Starter pack', href: starterPackPath(v().uri)}
      case 'app.bsky.labeler.defs#labelerView':
        return {label: 'Labeler', title: v().creator.displayName || `@${v().creator.handle}`, href: profilePath(v().creator.handle)}
      default:
        return undefined
    }
  }
  return (
    <Show when={kind()}>
      {(k) => {
        const body = (
          <>
            <Avatar profile={{did: v().uri, handle: k().title, avatar: v().avatar ?? (v().$type === 'app.bsky.labeler.defs#labelerView' ? v().creator.avatar : undefined)}} size={36} />
            <span class="record-card-body">
              <b>{k().title}</b>
              <span class="muted">
                {k().label} by @{v().creator.handle}
                {v().likeCount ? ` · Liked by ${v().likeCount}` : ''}
              </span>
              <Show when={v().description ?? v().record?.description}>{(d) => <span class="record-card-desc">{d()}</span>}</Show>
            </span>
          </>
        )
        return (
          <Show when={k().href} fallback={<div class="record-card">{body}</div>}>
            <A class="record-card" href={k().href!} onClick={(e) => e.stopPropagation()}>
              {body}
            </A>
          </Show>
        )
      }}
    </Show>
  )
}

const CARD_TYPES = new Set([
  'app.bsky.feed.defs#generatorView',
  'app.bsky.graph.defs#listView',
  'app.bsky.graph.defs#starterPackViewBasic',
  'app.bsky.labeler.defs#labelerView',
])

/*
 * A quote of an account in an Umbrae block with you shows as a blocked quote,
 * as Bluesky sends one across a public block. Umbrae's answer can come after
 * the first draw, so this is checked as it changes.
 */
function Quote(props: {record: EmbeddedRecord; depth: number; noLink?: boolean; quotedAt?: string}) {
  const author = () =>
    props.record.$type === 'app.bsky.embed.record#viewRecord' ? (props.record as {author?: {did?: string}}).author?.did : undefined
  const walled = () => {
    const did = author()
    return !!did && blockWalled({did})
  }
  return (
    <Show when={!walled()} fallback={<BlockedQuote uri={(props.record as {uri: string}).uri} depth={props.depth} />}>
      <Show when={props.record.$type === 'app.bsky.embed.record#viewNotFound'} fallback={<QuoteBody {...props} />}>
        <MissingQuote {...props} />
      </Show>
    </Show>
  )
}

/*
 * A quote that came back missing says so at once. If you can see the post
 * signed in, or prism still serves it, it takes the card's place. A post read
 * signed out (as moderation reads are) loses quotes of accounts that hide from
 * signed-out readers, though you may see them.
 */
function MissingQuote(props: {record: EmbeddedRecord; depth: number; noLink?: boolean; quotedAt?: string}) {
  const {bridge} = useApp()
  const [found, setFound] = createSignal<EmbeddedRecord>()
  createEffect(() => {
    const uri = (props.record as {uri: string}).uri
    let gone = false
    onCleanup(() => (gone = true))
    setFound(undefined)
    void lookupPost(bridge, uri)
      .then((view) => view ?? refractPost(uri))
      .then(
        (view) => view && !gone && setFound(asterQuoteRecord(view as never) as unknown as EmbeddedRecord),
        () => {},
      )
  })
  return (
    <Show when={found()} keyed fallback={<QuoteBody {...props} />}>
      {(r) => <Quote {...props} record={r} />}
    </Show>
  )
}

function QuoteBody(props: {record: EmbeddedRecord; depth: number; noLink?: boolean; quotedAt?: string}) {
  if (CARD_TYPES.has(props.record.$type)) return <RecordCard view={props.record as unknown as CardView} />
  if (props.record.$type === 'app.bsky.embed.record#viewBlocked') return <BlockedQuote uri={(props.record as {uri: string}).uri} depth={props.depth} />
  type ViewRecord = Extract<EmbeddedRecord, {$type: 'app.bsky.embed.record#viewRecord'}>
  const rec = () => (props.record.$type === 'app.bsky.embed.record#viewRecord' ? (props.record as ViewRecord) : undefined)
  const mod = () => {
    const r = rec()
    return r ? moderateQuoted(r) : undefined
  }
  /*
   * A quote is never filtered out (that's for whole posts in
   * lists). A label that covers the post covers the quote, with Show unless
   * the label forbids it; a label on its media covers only the media.
   */
  const [uncovered, setUncovered] = createSignal(false)
  /* The button that takes the other's place gets focus, so the keyboard never loses its spot. */
  let showBtn: HTMLButtonElement | undefined
  let hideBtn: HTMLButtonElement | undefined
  const flip = (to: boolean) => {
    setUncovered(to)
    requestAnimationFrame(() => (to ? hideBtn : showBtn)?.focus({preventScroll: true}))
  }
  const covered = () => !!mod()?.blur && !uncovered()
  const reasonText = () => (mod()?.coveredBy.length || mod()?.reasons.length ? coverText('Covered', mod()!.coveredBy, mod()!.reasons) : 'Content warning')
  const unavailable = () => {
    switch (props.record.$type) {
      case 'app.bsky.embed.record#viewNotFound':
        return 'This post was deleted.'
      case 'app.bsky.embed.record#viewDetached':
        return 'The author removed this quote.'
      /* Umbrae v0.8.0: a community post you can't see, the same whether deleted or removed, with no author. */
      case 'tools.umbrae.community.defs#unavailablePost':
        return 'Post unavailable.'
      default:
        return undefined
    }
  }
  return (
    <Show
      /*
       * Keyed: what's inside gets the record itself, not the Show's accessor.
       * Covering it again unmounts a video whose cleanup still reads it; through
       * the accessor that threw ("stale value from <Show>") and the cover never came back.
       */
      keyed
      when={rec() && !covered() && rec()}
      fallback={
        <Show
          when={unavailable()}
          fallback={
            <Show when={rec() && covered()}>
              <div class="quote quote-covered" role="group" aria-label="Quoted post, covered">
                <span>{reasonText()}</span>
                <Show when={!mod()?.noOverride}>
                  <button
                    type="button"
                    class="btn quote-cover-show"
                    ref={showBtn}
                    onClick={(e) => {
                      e.stopPropagation()
                      e.preventDefault()
                      flip(true)
                    }}
                  >
                    Show
                  </button>
                </Show>
              </div>
            </Show>
          }
        >
          {(msg) => (
            <div class="quote quote-missing" role="group" aria-label="Quoted post">
              {msg()}
            </div>
          )}
        </Show>
      }
    >
      {(rv) => {
        const r = () => rv
        /* A quoted post's fronters, as on any post. */
        const fronters = usePostFronters(
          () => r().author.did,
          () => r().value,
        )
        const quoteFacets = () => postFacets(r().value.text ?? '', r().value.facets)
        return (
        <div class="quote" role="group" aria-label={`Quoted post by ${displayName(r().author)}`}>
          {/* Shown after its cover: the reason stays, with a way to cover it again. */}
          <Show when={mod()?.blur && uncovered()}>
            <div class="quote-cover-note">
              <span>{reasonText()}</span>
              <button
                type="button"
                class="btn"
                ref={hideBtn}
                onClick={(e) => {
                  e.stopPropagation()
                  e.preventDefault()
                  flip(false)
                }}
              >
                Hide
              </button>
            </div>
          </Show>
          <div class="quote-meta">
            <Avatar profile={r().author} size={18} image={fronterAvatar(r().author.did, fronters())} />
            <b>
              <Show when={fronters()} fallback={displayName(r().author)}>
                {(f) => (
                  <>
                    <FronterNames fronters={f()} />
                    <span class="sr">{fronterLabel(f(), r().author)}</span>
                  </>
                )}
              </Show>
            </b>
            <span class="handle">@{r().author.handle}</span>
            <span class="dot" aria-hidden="true">
              ·
            </span>
            <time datetime={r().indexedAt}>
              {ago(r().value.createdAt ?? r().indexedAt, now())}
              <span class="sr">, {fullDate(r().value.createdAt ?? r().indexedAt)}</span>
            </time>
            {/* Edited: a pencil, and said when that was after this quote was written. */}
            <Show when={(r() as {editedAt?: string}).editedAt}>
              {(ed) => {
                const after = () => !!props.quotedAt && Date.parse(ed()) > Date.parse(props.quotedAt)
                return (
                  <span class="quote-edited" title={`Edited ${fullDate(ed())}`}>
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />
                    </svg>
                    <span classList={{sr: !after()}}>{after() ? 'edited after it was quoted' : 'edited'}</span>
                  </span>
                )
              }}
            </Show>
          </div>
          {/* Spoilers in a quoted post are covered too (its own, or ||text|| from another app). */}
          <Show
            when={hasSpoilers(r().value.text ?? '', quoteFacets())}
            fallback={<RichText text={r().value.text ?? ''} facets={r().value.facets} class="quote-text" marks authorHandle={r().author.handle} />}
          >
            <SpoilerText text={r().value.text ?? ''} facets={quoteFacets()} class="quote-text" compact />
          </Show>
          <Show when={props.depth < 1 && r().embeds?.[0]}>
            {(inner) => (
              <Embed
                embed={inner()}
                record={r().value}
                author={r().author.handle}
                blurMedia={!!mod()?.blurMedia}
                mediaReasons={mod()?.reasons}
                mediaBy={mod()?.coveredBy}
                mediaNoOverride={mod()?.noOverride}
                depth={props.depth + 1}
              />
            )}
          </Show>
          <Show when={!props.noLink}>
            <A class="quote-open" href={postPath(r().uri)}>
              Open quoted post by {displayName(r().author)}
            </A>
          </Show>
        </div>
        )
      }}
    </Show>
  )
}

/*
 * A quote of a post across a block. Which way the block runs can't be told
 * from a quote, so the card just says Blocked. While a Reveal switch has
 * blocks ignored, the quoted post is read past the block and shows in the
 * card's place, read-only, still linked so its post and thread can be read.
 */
function BlockedQuote(props: {uri: string; depth: number}) {
  const {bridge} = useApp()
  const [modRec, setModRec] = createSignal<EmbeddedRecord>()
  /* Reveal's Buttons: this card's own Reveal was pressed (and not undone). */
  const [pressed, setPressed] = createSignal(false)
  const [state, setState] = createSignal<'idle' | 'loading' | 'error' | 'gone'>('idle')
  let modBtn: HTMLButtonElement | undefined
  let modUndo: HTMLButtonElement | undefined
  const words = () => placeholderButtons()?.words ?? modWords()
  const read = () =>
    revealOnePost(bridge.clients.pdsClient, props.uri).then((view) => {
      if (view) setModRec(asterQuoteRecord(view) as unknown as EmbeddedRecord)
      return !!view
    })
  createEffect(() => {
    if (!ignoringBlocks() || !offersAsterQuote(props.uri) || modRec()) return
    /* Nothing came back (its account deleted, say): the card says so rather than Blocked. */
    void read().then(
      (found) => !found && setState('gone'),
      (e: unknown) => /NotFound/i.test(String((e as {error?: unknown})?.error ?? '')) && setState('gone'),
    )
  })
  const press = () => {
    if (state() === 'loading') return
    const hadFocus = document.activeElement === modBtn
    if (modRec()) {
      setPressed(true)
      if (hadFocus) focusAfter(() => modUndo)
      return
    }
    setState('loading')
    void read().then(
      (found) => {
        setState(found ? 'idle' : 'gone')
        if (!found) return announceDeck('Still unavailable')
        setPressed(true)
        if (hadFocus) focusAfter(() => modUndo)
      },
      () => {
        setState('error')
        announceDeck('Couldn’t reveal this post')
      },
    )
  }
  const offersButton = () => !ignoringBlocks() && !!placeholderButtons() && offersAsterQuote(props.uri)
  return (
    <Show
      when={!((ignoringBlocks() || pressed()) && modRec())}
      fallback={
        <div class="quote-shown">
          <Show when={pressed() && !ignoringBlocks()} fallback={
            <Show when={!asterQuiet()}>
              <div class="quote-marker">
                <span>{modWords().marker}. Read-only.</span>
              </div>
            </Show>
          }>
            <div class="quote-marker quote-blocked">
              <span>{words().marker}. Read-only.</span>
              <button
                type="button"
                class="btn"
                ref={modUndo}
                onClick={() => {
                  setPressed(false)
                  focusAfter(() => modBtn)
                }}
              >
                {words().undo}
              </button>
            </div>
          </Show>
          <Quote record={modRec()!} depth={props.depth} />
        </div>
      }
    >
      <div class="quote quote-missing quote-blocked">
        <span>{ignoringBlocks() && state() === 'gone' ? 'This post is no longer available.' : 'Blocked'}</span>
        <Show when={offersButton()}>
          <span class="quote-blocked-actions">
            <Show when={state() === 'error' || state() === 'gone'}>
              <span class="muted">{state() === 'error' ? 'Couldn’t reveal this post' : 'Still unavailable'}</span>
            </Show>
            <button type="button" class="btn reveal-mod-btn" ref={modBtn} aria-disabled={state() === 'loading'} aria-busy={state() === 'loading'} onClick={press}>
              {words().action}
            </button>
          </span>
        </Show>
      </div>
    </Show>
  )
}
