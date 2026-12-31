import {createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, onMount, Show} from 'solid-js'

import {imdbIdOf} from '#/horizon/link-cards/imdb'
import {embedPlayerSources, exemptExternalEmbedSources, externalEmbedLabels, getPlayerAspect, parseEmbedPlayerFromUrl} from '#/lib/strings/embed-player'

import {safeHref, shortUrl} from '../lib/richtext'
import {provideContextMenu} from '../state/context-menu'
import {openContextMenu} from './ContextMenuHost'
import {copyText, type MediaApi, MediaControls, saveFile} from './MediaControls'
import {createPopOut, PopOutFrame} from './PopOut'
import type {MenuItem} from './Menu'
import {setSettings, settings} from '../state/settings'
import {Dialog} from './Dialog'
import {PlayIcon} from './Icons'
import {parseAltFromGIFDescription} from '#/lib/gif-alt-text'
import {gifFileUrl} from '../lib/file-name'
import {focusAfter} from '../lib/focus'

/*
 * A link card, with media players: YouTube, Twitch, Spotify and
 * the rest play in place once allowed. Nothing loads from the other site
 * until you press play. The first time,
 * you choose: all media players, this source only, or no thanks; the choice
 * is kept in Content and media > External media. GIFs from GIF services
 * play in place, and show still when autoplay is off.
 */
type External = {uri: string; title?: string; description?: string; thumb?: string}

/** `saveName`: what a saved GIF is called (no extension), from its post. */
export function ExternalEmbed(props: {external: External; blurMedia: boolean; saveName?: string}) {
  const params = createMemo(() => parseEmbedPlayerFromUrl(props.external.uri))
  const [playing, setPlaying] = createSignal(false)
  const [asking, setAsking] = createSignal(false)
  const allowed = () => {
    const p = params()
    if (!p) return false
    if (exemptExternalEmbedSources.has(p.source)) return true
    return settings.externalEmbeds[p.source] === 'show'
  }
  const blocked = () => {
    const p = params()
    return !p || (!exemptExternalEmbedSources.has(p.source) && settings.externalEmbeds[p.source] === 'hide')
  }
  /* The player shows in place of the card's picture; with the player turned off, the card keeps its picture and text. */
  const playerShown = () => !!params() && !blocked() && !props.blurMedia
  const play = (e: Event) => {
    e.stopPropagation()
    if (allowed()) setPlaying(true)
    else setAsking(true)
  }
  const consent = (choice: 'all' | 'one' | 'none') => {
    const p = params()!
    if (choice === 'all') {
      for (const source of embedPlayerSources) setSettings('externalEmbeds', source, 'show')
    } else if (choice === 'one') setSettings('externalEmbeds', p.source, 'show')
    else setSettings('externalEmbeds', p.source, 'hide')
    setAsking(false)
    if (choice !== 'none') {
      setPlaying(true)
      focusAfter([() => playerBox?.querySelector('.mc-play'), () => playerBox?.querySelector('.embed-bar-btn')])
    }
  }
  let playerBox: HTMLDivElement | undefined
  /* The player's shape (width over height), for its pop-out. */
  const ratio = () => {
    const p = params()!
    const a = getPlayerAspect({type: p.type, hasThumb: !!props.external.thumb, width: 600})
    return a.aspectRatio ?? (a.height ? 600 / a.height : undefined)
  }
  const frameStyle = () => {
    const p = params()!
    const a = getPlayerAspect({type: p.type, hasThumb: !!props.external.thumb, width: 600})
    return a.height ? {height: `${a.height}px`} : {'aspect-ratio': String(a.aspectRatio ?? 16 / 9)}
  }

  const card = (
    <Show when={safeHref(props.external.uri)}>
      {(href) => (
        <a class="external" classList={{poster: !!imdbIdOf(props.external.uri)}} href={href()} target="_blank" rel="noopener noreferrer nofollow" onClick={(ev) => ev.stopPropagation()}>
          <Show when={props.external.thumb && !props.blurMedia && !playerShown()}>
            <img src={props.external.thumb} alt="" loading="lazy" />
          </Show>
          <span class="external-body">
            <span class="external-host">{shortUrl(props.external.uri)}</span>
            <Show when={props.external.title}>
              <span class="external-title">{props.external.title}</span>
            </Show>
            <Show when={props.external.description && !(playerShown() && params()?.hideDetails)}>
              <span class="external-desc">{props.external.description}</span>
            </Show>
            <span class="sr">, opens in a new tab</span>
          </span>
        </a>
      )}
    </Show>
  )

  const gifAlt = createMemo(() => parseAltFromGIFDescription(props.external.description ?? ''))
  const [altOpen, setAltOpen] = createSignal(false)
  const altId = createUniqueId()
  let altBtn: HTMLButtonElement | undefined
  let altPop: HTMLDivElement | undefined
  let gifEl: HTMLVideoElement | undefined
  /* Paused until it says it plays (autoplay may be off, or refused). */
  const [gifPaused, setGifPaused] = createSignal(true)
  /* Open, it closes on Escape or a press anywhere else. */
  createEffect(() => {
    if (!altOpen()) return
    const away = (e: PointerEvent) => {
      const t = e.target as Node
      if (!altPop?.contains(t) && !altBtn?.contains(t)) setAltOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAltOpen(false)
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', esc)
    onCleanup(() => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', esc)
    })
  })
  return (
    <div class="external-wrap">
      <Show when={params() && !blocked() && !props.blurMedia}>
        <Show
          when={params()!.isGif}
          fallback={
            <div class="player" style={frameStyle()} ref={playerBox}>
              <Show
                when={playing()}
                fallback={
                  <button type="button" class="player-start" onClick={(e) => {
                    play(e)
                    /* This button goes once it plays: on to the player's own controls. */
                    focusAfter([() => playerBox?.querySelector('.mc-play'), () => playerBox?.querySelector('.embed-bar-btn')])
                  }} style={props.external.thumb ? {'background-image': `url("${props.external.thumb}")`} : {}}>
                    <PlayIcon />
                    <span class="sr">Play {externalEmbedLabels[params()!.source]} media: {props.external.title ?? shortUrl(props.external.uri)}</span>
                  </button>
                }
              >
                <Show
                  when={isOwnYouTube(params()!.playerUri)}
                  fallback={
                    <EmbedPlayer
                      ratio={ratio()}
                      src={params()!.playerUri}
                      title={props.external.title ?? `${externalEmbedLabels[params()!.source]} player`}
                      site={externalEmbedLabels[params()!.source]}
                      link={props.external.uri}
                      onClose={() => setPlaying(false)}
                    />
                  }
                >
                  <YouTubePlayer ratio={ratio()} src={params()!.playerUri} title={props.external.title ?? 'YouTube video'} link={props.external.uri} onClose={() => setPlaying(false)} />
                </Show>
              </Show>
            </div>
          }
        >
          <div
            class="gif-box"
            ref={(box) => onMount(() => onCleanup(provideContextMenu(box, (x, y) => !!gifEl && openContextMenu({x, y, from: box, label: 'GIF options', items: gifMenu(gifEl, params()!.playerUri, props.external.uri, props.saveName || 'gif')}))))}
          >
            <video
              ref={gifEl}
              class="gif"
              src={params()!.playerUri}
              poster={props.external.thumb}
              autoplay={!settings.disableAutoplay}
              loop
              muted
              playsinline
              aria-hidden="true"
              tabIndex={-1}
              onPlay={() => setGifPaused(false)}
              onPause={() => setGifPaused(true)}
            />
            {/* Pressing the GIF plays or pauses it: a real button over it, as an uploaded GIF has. */}
            <button
              type="button"
              class="gif-toggle"
              aria-label={`Pause GIF: ${gifAlt().alt || props.external.title || 'GIF'}`}
              aria-pressed={gifPaused()}
              onClick={(e) => {
                e.stopPropagation()
                if (!gifEl) return
                if (gifEl.paused) void gifEl.play()
                else gifEl.pause()
              }}
            >
              <span class="gif-badge" aria-hidden="true">
                GIF
              </span>
            </button>
            {/*
             * The badge marks alt text the poster gave (or kept), not the GIF site's own.
             * Pressing it drops the alt text down over the GIF (pressing the GIF itself plays or pauses it).
             */}
            <Show when={gifAlt().isPreferred && gifAlt().alt}>
              <button
                ref={altBtn}
                type="button"
                class="alt-badge alt-btn"
                classList={{large: settings.largeAltBadge}}
                aria-expanded={altOpen()}
                aria-controls={altId}
                aria-label={altOpen() ? 'Hide alt text' : 'Show alt text'}
                onClick={(e) => {
                  e.stopPropagation()
                  const open = !altOpen()
                  setAltOpen(open)
                  /* Into the text, so it scrolls by keyboard and Escape closes it. */
                  if (open) focusAfter(() => altPop)
                }}
              >
                ALT
              </button>
              <Show when={altOpen()}>
                <div
                  id={altId}
                  ref={altPop}
                  class="gif-alt-pop"
                  role="note"
                  aria-label="Alt text"
                  tabIndex={0}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return
                    e.stopPropagation()
                    setAltOpen(false)
                    altBtn?.focus()
                  }}
                >
                  {gifAlt().alt}
                </div>
              </Show>
            </Show>
          </div>
        </Show>
      </Show>
      {/* A GIF plays in place and is the whole embed: no link card under it. */}
      <Show when={!(params()?.isGif && !blocked() && !props.blurMedia)}>{card}</Show>
      <Dialog
        open={asking()}
        onClose={() => setAsking(false)}
        title="External Media"
        description={`This content is hosted by ${params() ? externalEmbedLabels[params()!.source] : 'another site'}. Do you want to enable external media?`}
      >
        <p class="setting-tip">External media may allow websites to collect information about you and your device. No information is sent or requested until you press the “play” button.</p>
        <div class="dialog-actions">
          <button type="button" class="btn primary" onClick={() => consent('all')}>
            Enable external media
          </button>
          <button type="button" class="btn" onClick={() => consent('one')}>
            Enable {params() ? externalEmbedLabels[params()!.source] : ''} only
          </button>
          <button type="button" class="btn" onClick={() => consent('none')}>
            No thanks
          </button>
        </div>
      </Dialog>
    </div>
  )
}

/*
 * A GIF's menu. Save only when there's a real .gif to save (not the video
 * copy it plays as), named for its post; the link copied is the .gif's too.
 */
function gifMenu(v: HTMLVideoElement, src: string, uri: string, name: string): MenuItem[] {
  const gif = gifFileUrl(uri)
  return [
    {label: v.paused ? 'Play' : 'Pause', onSelect: () => (v.paused ? void v.play() : v.pause())},
    'divider',
    {label: 'Copy GIF link', onSelect: () => copyText(gif ?? src)},
    ...(gif ? [{label: 'Save GIF as…', onSelect: () => void saveFile(gif, `${name}.gif`, 'image/gif')} as MenuItem] : []),
  ]
}

/* YouTube plays in Zenith's own wrapper page (public/iframe/youtube.html), which takes Zenith's controls. */
const isOwnYouTube = (uri: string) => {
  try {
    const u = new URL(uri)
    return u.origin === location.origin && u.pathname === '/iframe/youtube.html'
  } catch {
    return false
  }
}

type YtState = {state: number; time: number; duration: number; muted: boolean; volume: number; tracks: Array<{code: string; name: string}>; cc: string}

function YouTubePlayer(props: {src: string; title: string; link: string; onClose: () => void; ratio?: number}) {
  let frame: HTMLIFrameElement | undefined
  let wrap: HTMLDivElement | undefined
  const [st, setSt] = createSignal<YtState>({state: -1, time: 0, duration: 0, muted: false, volume: 100, tracks: [], cc: ''})
  const [reported, setReported] = createSignal(false)
  /* Only what this player's own page says. */
  const onMessage = (e: MessageEvent) => {
    if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow) return
    const m = e.data as Partial<YtState> & {hz?: string}
    if (m?.hz !== 'yt') return
    setReported(true)
    setSt({state: Number(m.state ?? -1), time: Number(m.time ?? 0), duration: Number(m.duration ?? 0), muted: !!m.muted, volume: Number(m.volume ?? 100), tracks: Array.isArray(m.tracks) ? m.tracks.filter((t) => t && typeof t.code === 'string').map((t) => ({code: t.code, name: String(t.name ?? t.code)})) : [], cc: typeof m.cc === 'string' ? m.cc : ''})
  }
  window.addEventListener('message', onMessage)
  onCleanup(() => window.removeEventListener('message', onMessage))
  const send = (cmd: string, arg?: number | string) => frame?.contentWindow?.postMessage({hz: 'yt', cmd, arg}, location.origin)
  /* Shown at once; the player's own report follows. */
  const set = (patch: Partial<YtState>) => setSt((s) => ({...s, ...patch}))
  /* Loop is on from the start: told to the player once it's there to hear it. */
  const [loop, setLoop] = createSignal(true)
  createEffect(on(reported, (r) => r && send('loop', loop() ? 1 : 0)))
  const po = createPopOut(() => props.ratio)
  const api: MediaApi = {
    /* Starting, until the player first says otherwise (it may not start, if the browser blocks autoplay). */
    playing: () => (reported() ? st().state === 1 || st().state === 3 : true),
    muted: () => st().muted,
    time: () => st().time,
    duration: () => st().duration,
    play: () => (set({state: 1}), send('play')),
    pause: () => (set({state: 2}), send('pause')),
    stop: () => (set({state: 2, time: 0}), send('stop')),
    setMuted: (m) => (set({muted: m}), send(m ? 'mute' : 'unmute')),
    seek: (s) => {
      const t = Math.max(0, Math.min(s, st().duration || s))
      set({time: t})
      send('seek', t)
    },
    volume: () => st().volume / 100,
    setVolume: (v) => {
      const pct = Math.round(v * 100)
      set({volume: pct, muted: pct === 0})
      if (pct === 0) send('mute')
      else send('volume', pct)
    },
    loop,
    setLoop: (on) => {
      setLoop(on)
      send('loop', on ? 1 : 0)
    },
    popOut: {active: po.active, toggle: po.toggle},
    /* YouTube's own caption tracks (the uploader's, and automatic ones). */
    captions: {
      tracks: () => st().tracks.map((t, i) => ({id: i, label: t.name})),
      current: () => st().tracks.findIndex((t) => t.code === st().cc),
      choose: (id) => {
        const code = id >= 0 ? (st().tracks[id]?.code ?? '') : ''
        set({cc: code})
        send('captions', code as never)
      },
    },
  }
  const videoId = () => new URL(props.src).searchParams.get('videoId') ?? ''
  const extra = (): MenuItem[] => [
    {label: 'Copy video link', onSelect: () => copyText(props.link)},
    {label: 'Copy link at current time', hidden: !videoId(), onSelect: () => copyText(`https://youtu.be/${videoId()}?t=${Math.floor(st().time)}`)},
    {label: 'Open on YouTube', onSelect: () => window.open(props.link, '_blank', 'noopener,noreferrer')},
  ]
  return (
    <PopOutFrame ctl={po} title={props.title} class="yt" onClose={props.onClose} ref={(el) => (wrap = el)}>
      <iframe ref={frame} src={props.src} title={props.title} allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" tabIndex={-1} />
      <MediaControls api={api} label={props.title} frame={() => wrap} extra={extra} onClose={props.onClose} />
    </PopOutFrame>
  )
}

/*
 * Another site's player (Twitch, Vimeo, Spotify…). That site runs it, so
 * Zenith can't play, pause or change its volume; it can pop it out, open
 * it on the site, or close it, from a slim bar under it (right-click the bar
 * for the same).
 */
function EmbedPlayer(props: {src: string; title: string; site: string; link: string; onClose: () => void; ratio?: number}) {
  const po = createPopOut(() => props.ratio)
  let bar: HTMLDivElement | undefined
  const items = (): MenuItem[] => [
    {label: po.active() ? 'Bring back into the post' : 'Pop out', onSelect: po.toggle},
    {label: `Open on ${props.site}`, onSelect: () => window.open(props.link, '_blank', 'noopener,noreferrer')},
    {label: 'Copy link', onSelect: () => copyText(props.link)},
    'divider',
    {label: 'Close player', onSelect: props.onClose},
  ]
  onMount(() => {
    if (bar) onCleanup(provideContextMenu(bar, (x, y) => openContextMenu({x, y, from: bar!, label: `${props.site} player options`, items: items()})))
  })
  return (
    <>
      <PopOutFrame ctl={po} title={props.title} class="embed-frame" onClose={props.onClose}>
        <iframe src={props.src} title={props.title} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" />
      </PopOutFrame>
      <div class="embed-bar" ref={bar} role="toolbar" aria-label={`${props.site} player`} onClick={(e) => e.stopPropagation()}>
        <button type="button" class="embed-bar-btn" aria-pressed={po.active()} onClick={po.toggle}>
          {po.active() ? 'Bring back' : 'Pop out'}
        </button>
        <button type="button" class="embed-bar-btn" onClick={() => window.open(props.link, '_blank', 'noopener,noreferrer')}>
          Open on {props.site}
        </button>
        <button type="button" class="embed-bar-btn" onClick={props.onClose}>
          Close
        </button>
      </div>
    </>
  )
}
