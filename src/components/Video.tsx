import {createEffect, createSignal, on, onCleanup, onMount, Show} from 'solid-js'

import {directSourceUrl, playsAsDirectSource, videoPreload} from '#/horizon/video/playback'

import {popOutOnScrollNow, setPopOutOnScrollNow, settings} from '../state/settings'
import {copyText, type MediaApi, MediaControls, saveFile} from './MediaControls'
import {createPopOut, PopOutFrame} from './PopOut'
import type {MenuItem} from './Menu'
import {DownloadIcon, PlayIcon} from './Icons'
import {uploadedVideoRef} from '../lib/video-ref'
import {resolvePdsForIdentifier} from '#/state/queries/pds-detection'
import {showError, showMessage} from '../state/interactions'
import {focusAfter} from '../lib/focus'
import {claimAudio} from '../lib/audio-focus'

/*
 * A post's video: HLS through Bluesky's small player, or hls.js if that
 * fails (natively where the browser plays HLS), and a kryphocron video's MP4 from its
 * author's PDS as the element's own source (horizon/video/playback). It
 * starts muted when it scrolls into view unless autoplay is off in Content
 * and media; captions follow the video's own setting.
 */
type HlsLike = {
  loadSource(url: string): void
  attachMedia(el: HTMLVideoElement): void
  destroy(): void
  subtitleDisplay: boolean
  subtitleTrack: number
  subtitleTracks: Array<{name?: string; lang?: string}>
  on(event: string, cb: () => void): void
}

/** `gif`: a GIF uploaded as video (Bluesky's presentation "gif"): it plays as a GIF does, looping and silent, without the controls; a click pauses it. */
async function saveUploadedVideo(ref: {did: string; cid: string}, name: string) {
  const identity = await resolvePdsForIdentifier(ref.did).catch(() => null)
  if (!identity?.pdsUrl) return showError('Couldn’t find where that video is kept')
  const url = `${identity.pdsUrl.replace(/\/$/, '')}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(ref.did)}&cid=${encodeURIComponent(ref.cid)}`
  showMessage('Saving the video…')
  await saveFile(url, `${name}.*`)
}

/* Whether streams can be fed to a video element (Media Source, or Safari's Managed Media Source). */
const hasMediaSource = () => typeof window !== 'undefined' && ('MediaSource' in window || 'ManagedMediaSource' in window)

/* The video that popped out on scrolling away, put back (and paused) when another one does. */
let poppedOne: (() => void) | undefined

/** `saveName`: what a saved copy is called (no extension), from the post. */
export function Video(props: {playlist: string; thumbnail?: string; alt?: string; saveName?: string; aspectRatio?: {width: number; height: number}; spoiler?: string; gif?: boolean}) {
  const [uncovered, setUncovered] = createSignal(false)
  const covered = () => !!props.spoiler && !uncovered()
  let el: HTMLVideoElement | undefined
  /* The video's place in its post, which stays put while the player floats. */
  let place: HTMLDivElement | undefined
  let hls: HlsLike | undefined
  let light: {destroy(): void; setLoop(on: boolean): void} | undefined
  const [started, setStarted] = createSignal(false)
  const [error, setError] = createSignal<string>()

  /*
   * Captions: the stream's caption tracks (through hls.js), or the element's
   * own text tracks (a browser playing HLS itself, or a file with tracks).
   * They start as Settings > Accessibility says; CC and the menu choose.
   */
  type Track = {id: number; label: string}
  const [tracks, setTracks] = createSignal<Track[]>([])
  const [track, setTrack] = createSignal(-1)
  const label = (name: string | undefined, lang: string | undefined, i: number) => name || (lang ? (new Intl.DisplayNames(undefined, {type: 'language'}).of(lang) ?? lang) : `Track ${i + 1}`)
  const textTracks = () => (el ? [...el.textTracks].filter((t) => t.kind === 'subtitles' || t.kind === 'captions') : [])
  const readTracks = () => {
    if (hls) {
      setTracks(hls.subtitleTracks.map((t, i) => ({id: i, label: label(t.name, t.lang, i)})))
      setTrack(hls.subtitleDisplay ? hls.subtitleTrack : -1)
      return
    }
    const list = textTracks()
    setTracks(list.map((t, i) => ({id: i, label: label(t.label, t.language, i)})))
    setTrack(list.findIndex((t) => t.mode === 'showing'))
  }
  const chooseTrack = (id: number) => {
    if (hls) {
      hls.subtitleDisplay = id >= 0
      if (id >= 0) hls.subtitleTrack = id
    } else textTracks().forEach((t, i) => (t.mode = i === id ? 'showing' : 'disabled'))
    setTrack(id)
  }
  const attach = async () => {
    if (!el || started()) return
    setStarted(true)
    try {
      if (playsAsDirectSource(props.playlist)) {
        el.src = directSourceUrl(props.playlist)
      } else if (!hasMediaSource() && el.canPlayType('application/vnd.apple.mpegurl')) {
        /*
         * The browser's own HLS only where there's no Media Source (an
         * iPhone): Android's web view says it can play HLS ("maybe") and
         * then can't.
         */
        el.src = props.playlist
      } else {
        await attachLight().catch(() => attachHlsJs())
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  /*
   * Bluesky's own small HLS player first (made for exactly the streams its
   * video service serves); hls.js, much larger, only if that can't start or
   * fails while playing, picking up where it stopped.
   */
  /* How far past its playlist's length a stream may run before it's taken as misread. */
  const LENGTH_SLACK_S = 60
  const attachLight = async () => {
    const {canPlayHls, createHlsPlayer} = await import('@bsky.app/hls')
    if (!el || !canPlayHls()) throw new Error('unsupported')
    const video = el
    /* Just its details until it plays (it may be set up before it's on screen), then all of it. */
    /* Loop goes in as the element has it: the player sets the element's own loop from this, off when left out. */
    const p = createHlsPlayer(video, {src: props.playlist, subtitles: settings.subtitlesEnabled, preload: video.paused ? 'metadata' : 'auto', loop: video.loop})
    light = p
    video.addEventListener('play', () => light === p && p.setPreload('auto'), {once: true})
    /* Its captions are the element's own tracks: the CC menu reads them as they come. */
    p.on('subtitles', () => readTracks())
    const fallBack = () => {
      if (light !== p) return
      video.removeEventListener('durationchange', checkLength)
      const at = video.currentTime
      const wasPlaying = !video.paused
      p.destroy()
      light = undefined
      void attachHlsJs(listed !== undefined && at > listed ? 0 : at, wasPlaying).catch((e) => setError(e instanceof Error ? e.message : String(e)))
    }
    p.on('error', fallBack)
    /*
     * A stream whose first timestamps sit just below zero (a slow frame rate
     * with reordered frames) wraps round to about 26½ hours in MPEG-TS's
     * clock. This player doesn't undo that wrap and raises no error: the
     * video shows a length of a day or more and never plays. Longer than its
     * playlist by far, it goes to hls.js, which does.
     */
    let listed: number | undefined
    const checkLength = () => {
      const d = video.duration
      if (!Number.isFinite(d) || d <= 0) return
      if (listed === undefined) listed = d
      else if (d > listed * 2 + LENGTH_SLACK_S) fallBack()
    }
    video.addEventListener('durationchange', checkLength)
  }
  const attachHlsJs = async (at = 0, resume = false) => {
    if (!el) return
    const video = el
    const {default: Hls} = await import('hls.js')
    if (!Hls.isSupported()) throw new Error('This browser can’t play this video.')
    const h = new Hls({capLevelToPlayerSize: true, ...(at > 0 ? {startPosition: at} : {})}) as unknown as HlsLike
    h.subtitleDisplay = settings.subtitlesEnabled
    /* Its caption tracks, once the stream lists them. */
    h.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, readTracks)
    h.on(Hls.Events.SUBTITLE_TRACK_SWITCH, readTracks)
    if (resume) h.on(Hls.Events.MANIFEST_PARSED, () => void video.play().catch(() => {}))
    h.loadSource(props.playlist)
    h.attachMedia(video)
    hls = h
  }

  /*
   * Scrolling. Into view, it starts muted unless autoplay is off. Out of
   * view, it pauses, unless "Pop out when scrolled away" is on and it's a
   * video you chose to watch (pressed play, or turned the sound on) and it
   * isn't muted (sound turned on and off again, or played muted): then it
   * pops out into Zenith's floating window and keeps playing, and goes
   * back into its post when the post comes back into view. Only one
   * pops out like this at a time. Watched on the video's place in the post,
   * which stays where it was while the player floats.
   *
   * A video you chose to watch is never muted or started over by this:
   * back in view it goes on (as you left its sound) only if scrolling
   * paused it. And it pauses only once it's been out of view for a moment,
   * so the page shifting under it (a thread reading new replies) doesn't
   * stop it.
   */
  let chosen = false
  let autoPopped = false
  /* How much of the video's place in its post is on screen, as last seen. */
  let onScreen = 1
  /* Closing the floating window to go into the browser's picture-in-picture: it keeps playing there. */
  let toPip = false
  /* Paused by scrolling away (not by you), so it goes on when it's back. */
  let pausedByView = false
  let pauseSoon: ReturnType<typeof setTimeout> | undefined
  /* How long it must stay out of view before it pauses. */
  const PAUSE_AFTER_MS = 400
  const putBack = () => {
    autoPopped = false
    if (poppedOne === putBackPaused) poppedOne = undefined
    po.close()
  }
  const putBackPaused = () => {
    el?.pause()
    putBack()
  }
  onCleanup(() => poppedOne === putBackPaused && (poppedOne = undefined))
  onMount(() => {
    if (!place) return
    const io = new IntersectionObserver(
      (es) => {
        const e = es[es.length - 1]!
        const ratio = e.isIntersecting ? e.intersectionRatio : 0
        onScreen = ratio
        if (!el) return
        if (ratio >= 0.6) {
          clearTimeout(pauseSoon)
          if (autoPopped) return putBack()
          if (po.active() || props.spoiler) return
          if (chosen) {
            if (el.paused && pausedByView) void el.play().catch(() => {})
            pausedByView = false
            return
          }
          if (settings.disableAutoplay || !el.paused) return
          void attach().then(() => {
            if (!el) return
            el.muted = true
            if (props.gif) el.loop = true
            void el.play().catch(() => {})
          })
        } else if (!po.active() && document.pictureInPictureElement !== el && !el.paused) {
          const keep = popOutOnScrollNow() && chosen && !props.gif && !el.muted && el.volume > 0
          if (keep && ratio < 0.3) {
            poppedOne?.()
            autoPopped = true
            poppedOne = putBackPaused
            po.open()
          } else if (!keep) {
            clearTimeout(pauseSoon)
            pauseSoon = setTimeout(() => {
              if (!el || el.paused || onScreen >= 0.6 || po.active() || document.pictureInPictureElement === el) return
              el.pause()
              pausedByView = true
            }, PAUSE_AFTER_MS)
          }
        }
      },
      {threshold: [0, 0.3, 0.6]},
    )
    io.observe(place)
    onCleanup(() => {
      io.disconnect()
      clearTimeout(pauseSoon)
    })
    /*
     * Set up a little before it's on screen (half a screen ahead), so it's
     * ready to play when it gets there; behind a spoiler, only once shown.
     */
    const ahead = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting) && !covered()) void attach()
      },
      {rootMargin: '50% 0px'},
    )
    ahead.observe(place)
    onCleanup(() => ahead.disconnect())
  })
  onCleanup(() => {
    light?.destroy()
    hls?.destroy()
  })
  /* Caption tracks the element gains (the small player adds them as <track>s): the CC menu reads them. */
  onMount(() => {
    const list = el?.textTracks
    if (!list) return
    const onAdd = () => !hls && readTracks()
    list.addEventListener('addtrack', onAdd)
    onCleanup(() => list.removeEventListener('addtrack', onAdd))
  })

  /* Zenith's controls, following the element. */
  const [playing, setPlaying] = createSignal(false)
  const [muted, setMuted] = createSignal(false)
  const [time, setTime] = createSignal(0)
  const [duration, setDuration] = createSignal(0)
  const [volume, setVolumeSig] = createSignal(1)
  const [loop, setLoopSig] = createSignal(true)
  const [pip, setPip] = createSignal(false)
  const sync = () => {
    if (!el) return
    setPlaying(!el.paused && !el.ended)
    setMuted(el.muted)
    setVolumeSig(el.volume)
    setLoopSig(el.loop)
    setPip(document.pictureInPictureElement === el)
    setTime(el.currentTime)
    setDuration(Number.isFinite(el.duration) ? el.duration : 0)
  }
  /* Its own shape: from the post, or from the video once it's loaded. */
  const po = createPopOut(() => (props.aspectRatio ? props.aspectRatio.width / props.aspectRatio.height : el && el.videoWidth ? el.videoWidth / el.videoHeight : undefined))
  /*
   * The floating window closed, however it was closed: the video goes back
   * into its post, and if that's scrolled away it pauses, as a video out of
   * view does (unless it's going on in picture-in-picture).
   */
  createEffect(
    on(
      () => po.active(),
      (active, was) => {
        if (!was || active) return
        if (toPip) return void (toPip = false)
        if (el && !el.paused && onScreen < 0.6 && document.pictureInPictureElement !== el) el.pause()
      },
      {defer: true},
    ),
  )
  const api: MediaApi = {
    playing,
    muted,
    time,
    duration,
    play: () => {
      chosen = true
      void attach().then(() => void el?.play().catch(() => {}))
    },
    pause: () => {
      pausedByView = false
      el?.pause()
    },
    stop: () => {
      if (!el) return
      el.pause()
      el.currentTime = 0
    },
    setMuted: (m) => {
      if (!m) chosen = true
      if (el) el.muted = m
    },
    seek: (s) => {
      if (el) el.currentTime = Math.max(0, Math.min(s, el.duration || s))
    },
    volume,
    setVolume: (v) => {
      if (!el) return
      if (v > 0) chosen = true
      el.volume = v
      el.muted = v === 0
    },
    loop,
    setLoop: (on) => {
      if (!el) return
      /* Through the small player when it's playing, so it fetches ahead for the loop too. */
      if (light) light.setLoop(on)
      else el.loop = on
      setLoopSig(on)
    },
    captions: {tracks, current: track, choose: chooseTrack},
    /* Zenith's floating window, inside the tab, as every player has. */
    popOut: {
      active: () => po.active(),
      toggle: () => {
        if (autoPopped) putBack()
        else po.toggle()
      },
    },
    popOnScroll: {on: popOutOnScrollNow, set: setPopOutOnScrollNow},
    /* The browser's own picture-in-picture: a system window that stays on top of other tabs and apps. */
    pip: document.pictureInPictureEnabled
      ? {
          active: pip,
          toggle: () => {
            if (!el) return
            if (document.pictureInPictureElement === el) void document.exitPictureInPicture().catch(() => {})
            else {
              if (po.active()) toPip = true
              po.close()
              void el.requestPictureInPicture().catch(() => {})
            }
          },
        }
      : undefined,
  }
  /*
   * Saving: a kryphocron video is a plain file; an uploaded Bluesky video
   * streams in pieces, so Save Video fetches the original upload from the
   * poster's own server instead.
   */
  const extra = (): MenuItem[] => {
    if (playsAsDirectSource(props.playlist))
      return [
        {label: 'Copy video link', onSelect: () => copyText(directSourceUrl(props.playlist))},
        {label: 'Save Video', icon: () => <DownloadIcon />, onSelect: () => void saveFile(directSourceUrl(props.playlist), `${props.saveName || 'video'}.mp4`)},
      ]
    const ref = uploadedVideoRef(props.playlist)
    return ref ? [{label: 'Save Video', icon: () => <DownloadIcon />, onSelect: () => void saveUploadedVideo(ref, props.saveName || 'video')}] : []
  }
  let frame: HTMLDivElement | undefined

  const ratio = () => (props.aspectRatio ? `${props.aspectRatio.width} / ${props.aspectRatio.height}` : '16 / 9')
  return (
    <div ref={place} class="video" classList={{covered: covered()}} data-popped={po.active() ? "" : undefined} style={{'aspect-ratio': ratio()}} onClick={(e) => e.stopPropagation()}>
      <PopOutFrame ctl={po} title={props.alt || 'Video'} class="video-frame" ref={(f) => (frame = f)}>
      {/* Loop is on from the start (its button and L turn it off). */}
      <video
        ref={el}
        loop
        onPlay={() => {
          pausedByView = false
          sync()
          if (el) claimAudio(el)
        }}
        onPause={sync}
        onEnded={sync}
        onTimeUpdate={sync}
        onDurationChange={sync}
        onVolumeChange={() => {
          sync()
          /* Unmuted while playing: its sound takes over from the music and any other video. */
          if (el) claimAudio(el)
        }}
        onLoadedMetadata={() => {
          sync()
          if (!hls) {
            readTracks()
            /* Off unless captions are on in Settings. */
            if (settings.subtitlesEnabled && tracks().length && track() < 0) chooseTrack(0)
            else if (!settings.subtitlesEnabled) chooseTrack(-1)
          }
        }}
        onEnterPictureInPicture={sync}
        onLeavePictureInPicture={sync}
        playsinline
        preload={videoPreload({playlist: props.playlist, thumbnail: props.thumbnail})}
        poster={props.thumbnail}
        aria-label={props.alt || 'Video'}
      />
      <Show when={covered()}>
        <button
          type="button"
          class="video-play media-cover"
          onClick={() => {
            setUncovered(true)
            /* The cover is gone: on to the video's play button. */
            focusAfter(() => place?.querySelector('.video-play, .mc-play, .gif-toggle'))
          }}
        >
          <span class="media-pill">
            {props.spoiler}
            <span class="sr">, click to reveal the video</span>
          </span>
        </button>
      </Show>
      <Show when={!started() && !covered()}>
        <button
          type="button"
          class="video-play"
          onClick={() => {
            chosen = true
            void attach().then(() => {
              if (el && props.gif) {
                el.loop = true
                el.muted = true
              }
              void el?.play().catch(() => {})
            })
            /* This button goes once it starts: on to the controls that take its place. */
            focusAfter(() => place?.querySelector('.mc-play, .gif-toggle'))
          }}
        >
          <PlayIcon />
          <span class="sr">Play video{props.alt ? `: ${props.alt}` : ''}</span>
        </button>
      </Show>
      <Show when={props.gif && started() && !error()}>
        <button
          type="button"
          class="gif-toggle"
          aria-label={`Pause GIF${props.alt ? `: ${props.alt}` : ''}`}
          aria-pressed={!playing()}
          onClick={() => (playing() ? el?.pause() : void el?.play().catch(() => {}))}
        >
          <span class="gif-badge" aria-hidden="true">
            GIF
          </span>
        </button>
      </Show>
      <Show when={!props.gif && started() && !error()}>
        <MediaControls api={api} label={props.alt ? `video: ${props.alt}` : 'video'} frame={() => frame} extra={extra} />
      </Show>
      </PopOutFrame>
      <Show when={error()}>
        <p class="media-error" role="alert">
          {error()}
        </p>
      </Show>
    </div>
  )
}

