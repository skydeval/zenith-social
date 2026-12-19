import {A} from '@solidjs/router'
import {createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, useContext} from 'solid-js'

import {directSourceUrl, playsAsDirectSource} from '#/horizon/video/playback'

import {moderatePostView} from '../lib/moderation'
import {displayName, postPath} from '../lib/paths'
import type {Feed} from '../state/feed'
import {useColumnRefresher, useScrollRoot} from '../state/scroll-root'
import type {EmbedView, PostView} from '../types'
import {placeStripes, stripeStyle} from '../lib/stripes'

/*
 * A profile's Media and Videos tabs as a grid of square tiles.
 * Media is posts with images (a badge when there are several),
 * Videos is posts with a video. A tile opens its post. Media a label covers
 * stays covered here, with its reason. More load as you scroll, as in a feed.
 */
type Tile = {post: PostView; thumb?: string; count: number; alts: string[]; video: boolean; playlist?: string; ratio?: number}

function mediaOf(embed: EmbedView | undefined): EmbedView | undefined {
  if (!embed) return undefined
  return embed.$type === 'app.bsky.embed.recordWithMedia#view' ? embed.media : embed
}

export function tileOf(post: PostView, kind: 'images' | 'videos'): Tile | undefined {
  const m = mediaOf((post as {embed?: EmbedView}).embed)
  if (kind === 'images' && m?.$type === 'app.bsky.embed.images#view' && m.images.length) {
    return {post, thumb: m.images[0]!.thumb, count: m.images.length, alts: m.images.map((i) => i.alt).filter(Boolean), video: false}
  }
  if (kind === 'videos' && m?.$type === 'app.bsky.embed.video#view') {
    const ar = m.aspectRatio
    return {post, thumb: m.thumbnail, count: 1, alts: m.alt ? [m.alt] : [], video: true, playlist: m.playlist, ratio: ar?.width && ar.height ? ar.height / ar.width : undefined}
  }
  return undefined
}

const PREFETCH_MARGIN = '1200px'

export function MediaGrid(props: {feed: Feed; kind: 'images' | 'videos'; label: string; empty: string}) {
  let sentinel: HTMLDivElement | undefined
  const scroll = useScrollRoot()
  const tiles = createMemo(() => {
    const seen = new Set<string>()
    const out: Tile[] = []
    for (const item of props.feed.items()) {
      /* Reposts belong to someone else; each post once. */
      if (item.reason || seen.has(item.post.uri)) continue
      const t = tileOf(item.post, props.kind)
      if (!t || moderatePostView(item.post, 'list').filter) continue
      seen.add(item.post.uri)
      out.push(t)
    }
    return out
  })

  useColumnRefresher({
    run: () => {
      scroll.scrollTo(0)
      return props.feed.refresh()
    },
    busy: () => props.feed.loading(),
  })

  onMount(() => {
    props.feed.start()
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && void props.feed.more(), {
      root: scroll.root() ?? null,
      rootMargin: `0px 0px ${PREFETCH_MARGIN} 0px`,
    })
    if (sentinel) io.observe(sentinel)
    onCleanup(() => io.disconnect())
  })

  /* A page with few of these leaves the end still in view, which the observer won't report again: keep loading until it's past the bottom. */
  createEffect(
    on([() => props.feed.items().length, () => props.feed.loading()], ([, busy]) => {
      if (busy || props.feed.done() || !sentinel) return
      const root = scroll.root()
      const bottom = root ? root.getBoundingClientRect().bottom : innerHeight
      if (sentinel.getBoundingClientRect().top < bottom + 1200) requestAnimationFrame(() => void props.feed.more())
    }),
  )

  /*
   * Videos in stripes: three columns, each video its own shape (tall ones
   * tall), stacked with no gaps. Images stay square tiles.
   */
  const COLS = 3
  const GAP = 4
  let list: HTMLUListElement | undefined
  const [colWidth, setColWidth] = createSignal(0)
  onMount(() => {
    if (props.kind !== 'videos' || !list) return
    const measure = () => list && setColWidth((list.clientWidth - 8 - GAP * (COLS - 1)) / COLS)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(list)
    onCleanup(() => ro.disconnect())
  })
  const striped = () => props.kind === 'videos' && colWidth() > 0
  const spots = createMemo(() => (striped() ? placeStripes(tiles().map((t) => t.ratio ?? 16 / 9), colWidth(), COLS, GAP).spots : []))

  const name = (t: Tile) => {
    const who = displayName(t.post.author)
    const what = t.video ? 'Video' : t.count > 1 ? `${t.count} images` : 'Image'
    const alt = t.alts.length ? `: ${t.alts.join('; ')}` : ''
    return `${what} from ${who}${alt}`
  }

  return (
    <>
      <ul ref={list} class="media-grid" classList={{'media-stripes': striped()}} aria-label={props.label} aria-busy={props.feed.loading()}>
        <For each={tiles()}>
          {(t, i) => {
            const mod = moderatePostView(t.post, 'list')
            const covered = mod.blurMedia || mod.blur
            return (
              <li class="media-tile" style={striped() && spots()[i()] ? stripeStyle(spots()[i()]!) : undefined}>
                <A href={postPath(t.post.uri)} aria-label={covered ? `${name(t)} (covered: ${mod.reasons.join(', ') || 'content warning'})` : name(t)}>
                  <Show
                    when={t.thumb}
                    fallback={
                      /* A kryphocron video is a plain file without a thumbnail: its first frame stands in. */
                      <Show when={t.playlist && playsAsDirectSource(t.playlist)} fallback={<span class="media-tile-empty" />}>
                        <FirstFrame src={directSourceUrl(t.playlist!)} covered={covered} />
                      </Show>
                    }
                  >
                    <img src={t.thumb} alt="" loading="lazy" classList={{covered}} />
                  </Show>
                  <Show when={covered}>
                    <span class="media-tile-cover" aria-hidden="true">
                      {mod.reasons[0] ?? 'Content warning'}
                    </span>
                  </Show>
                  <Show when={t.count > 1}>
                    <span class="media-tile-badge" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="18" height="18">
                        <path d="M8 3h13v13H8z" fill="none" stroke="currentColor" stroke-width="2" />
                        <path d="M3 8v13h13" fill="none" stroke="currentColor" stroke-width="2" />
                      </svg>
                    </span>
                  </Show>
                  <Show when={t.video}>
                    <span class="media-tile-badge" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="16" height="16">
                        <path d="M8 5v14l11-7z" fill="currentColor" />
                      </svg>
                    </span>
                  </Show>
                </A>
              </li>
            )
          }}
        </For>
      </ul>
      <div ref={sentinel} class="feed-end">
        <Show when={props.feed.error()}>
          {(err) => (
            <div class="notice" role="alert">
              <span>Couldn't load more: {err()}</span>
              <button type="button" class="btn" onClick={() => void props.feed.more()}>
                Try again
              </button>
            </div>
          )}
        </Show>
        <Show when={props.feed.loading()}>
          <span class="muted">Loading…</span>
        </Show>
        <Show when={props.feed.done() && !props.feed.loading()}>
          <span class="muted">{tiles().length ? 'That’s everything.' : props.empty}</span>
        </Show>
      </div>
    </>
  )
}

/* A video's first frame, fetched only once its tile comes near the screen (only the start of the file is read). */
function FirstFrame(props: {src: string; covered: boolean}) {
  const scroll = useScrollRoot()
  const [near, setNear] = createSignal(false)
  let box: HTMLSpanElement | undefined
  onMount(() => {
    if (!box) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (setNear(true), io.disconnect()), {root: scroll.root() ?? null, rootMargin: '400px'})
    io.observe(box)
    onCleanup(() => io.disconnect())
  })
  return (
    <span class="media-tile-empty" ref={box}>
      <Show when={near()}>
        <video class="media-tile-frame" classList={{covered: props.covered}} src={props.src} preload="metadata" muted playsinline tabIndex={-1} aria-hidden="true" />
      </Show>
    </span>
  )
}
