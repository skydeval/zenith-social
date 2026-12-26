import {createEffect, createSignal, onCleanup, onMount, Show} from 'solid-js'

import {provideContextMenu} from '../state/context-menu'
import {showError, showMessage} from '../state/interactions'
import {saveBlob} from '../lib/save-blob'
import {openContextMenu} from './ContextMenuHost'
import {formatTime} from '../lib/media-time'
import {phone} from '../lib/phone'
import {phoneViewerShown} from '../state/phone-nav'
import type {MenuItem} from './Menu'

/*
 * Zenith's own video controls, the same for a post's video and a YouTube
 * player: a bar along the bottom (shown while the pointer is over the video,
 * while focus is in it, or while it's paused; on a touch screen, from a touch
 * until half a second after the last one) and a right-click menu. Loop and
 * pop out are in the menu and on their keys, which keeps the bar short
 * enough for a phone.
 * A click on the picture plays or pauses; a double-click goes full screen.
 * Keys, with focus in the player: Space or K plays and pauses, M mutes,
 * the left and right arrows step back and forward five seconds, up and down
 * change the volume, L loops, P pops it out, I goes picture-in-picture, C
 * turns captions on and off.
 */
export type MediaApi = {
  playing: () => boolean
  muted: () => boolean
  /** Seconds. */
  time: () => number
  duration: () => number
  play(): void
  pause(): void
  stop(): void
  setMuted(muted: boolean): void
  seek(seconds: number): void
  /** 0 to 1. */
  volume: () => number
  setVolume(v: number): void
  loop: () => boolean
  setLoop(on: boolean): void
  /** A small window of its own that stays on screen while you scroll and move about (where the player can). */
  popOut?: {active: () => boolean; toggle(): void}
  /** The setting: a video you're watching pops out when scrolled away instead of stopping. */
  popOnScroll?: {on: () => boolean; set(on: boolean): void}
  /** Caption tracks, where the video has any: choose one by id, or -1 for none. */
  captions?: {tracks: () => Array<{id: number; label: string}>; current: () => number; choose(id: number): void}
  /** The browser's picture-in-picture: a system window over other tabs and apps (uploaded videos only). */
  pip?: {active: () => boolean; toggle(): void}
}

/* How long the bar stays up after the last touch. */
const TOUCH_BAR_MS = 500
/* How long the volume slider, opened by a touch, waits to be used. */
const VOL_WAIT_MS = 4000

export const copyText = (text: string) =>
  void navigator.clipboard?.writeText(text).then(
    () => showMessage('Copied to clipboard'),
    () => showError('Couldn’t copy that'),
  )

const EXT: Record<string, string> = {'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/mpeg': 'mpeg'}

/**
 * Save a file, from this site or another: fetched, then handed to the browser to save (a plain download link is ignored across sites).
 * A `name` ending in ".*" takes its extension from the file's type.
 * `type`: the only kind of file to save (say image/gif); anything else is refused.
 */
export async function saveFile(src: string, name: string, type?: string) {
  try {
    const res = await fetch(src)
    if (!res.ok) throw new Error(String(res.status))
    const blob = await res.blob()
    if (type && blob.type.split(';')[0] !== type) throw new Error(`not ${type}`)
    if (name.endsWith('.*')) name = `${name.slice(0, -2)}.${EXT[blob.type.split(';')[0]!] ?? 'mp4'}`
    await saveBlob(blob, name)
  } catch {
    showError('Couldn’t save that')
  }
}


export function MediaControls(props: {
  api: MediaApi
  /** What's playing, for the controls' names. */
  label: string
  /** The element that goes full screen. */
  frame: () => HTMLElement | undefined
  /** More menu items: copy or save the video, open it elsewhere. */
  extra?: () => MenuItem[]
  /** Close the player (back to its preview), where there's one to go back to. */
  onClose?: () => void
}) {
  let surface: HTMLDivElement | undefined
  const [full, setFull] = createSignal(false)
  /*
   * Touch: the bar is up from a touch on the player until half a second
   * after the last finger lifts, so it doesn't sit over the picture (and
   * its captions). The volume slider, opened from the speaker, goes the
   * moment you let go of it.
   */
  const [awake, setAwake] = createSignal(false)
  const [volOpen, setVolOpen] = createSignal(false)
  const fingers = new Set<number>()
  let sleep: ReturnType<typeof setTimeout> | undefined
  const lifted = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || fingers.size) return
    clearTimeout(sleep)
    sleep = setTimeout(goDown, TOUCH_BAR_MS)
  }
  /* The volume slider open and not yet used keeps the bar up a while longer, so there's time to reach it. */
  const goDown = () => {
    if (volOpen() && !volWait) {
      volWait = true
      sleep = setTimeout(goDown, VOL_WAIT_MS)
      return
    }
    volWait = false
    setAwake(false)
    setVolOpen(false)
  }
  let volWait = false
  let speakerTouched = false
  const touched = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return
    fingers.add(e.pointerId)
    clearTimeout(sleep)
    volWait = false
    setAwake(true)
  }
  window.addEventListener('pointerup', lifted)
  window.addEventListener('pointercancel', lifted)
  onCleanup(() => {
    clearTimeout(sleep)
    window.removeEventListener('pointerup', lifted)
    window.removeEventListener('pointercancel', lifted)
  })
  const toggle = () => (props.api.playing() ? props.api.pause() : props.api.play())
  /* CC turns back on the track last chosen. */
  let lastTrack = -1
  createEffect(() => {
    const c = props.api.captions?.current() ?? -1
    if (c >= 0) lastTrack = c
  })
  const toggleFull = () => {
    const f = props.frame()
    if (!f) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void f.requestFullscreen?.().catch(() => {})
  }
  /* On a phone, Back leaves full screen (not the page under it). */
  let leftOtherwise: (() => void) | undefined
  const onFull = () => {
    const now = !!document.fullscreenElement && document.fullscreenElement === props.frame()
    setFull(now)
    if (now && phone() && !leftOtherwise) leftOtherwise = phoneViewerShown(() => void document.exitFullscreen().catch(() => {}))
    else if (!now && leftOtherwise) {
      leftOtherwise()
      leftOtherwise = undefined
    }
  }
  document.addEventListener('fullscreenchange', onFull)
  onCleanup(() => {
    document.removeEventListener('fullscreenchange', onFull)
    leftOtherwise?.()
  })

  const items = (): MenuItem[] => {
    const extra = props.extra?.() ?? []
    return [
      {label: props.api.playing() ? 'Pause' : 'Play', onSelect: toggle},
      {label: 'Loop', checked: props.api.loop(), tickAfter: true, onSelect: () => props.api.setLoop(!props.api.loop())},
      ...(props.api.popOnScroll
        ? [{label: 'Pop out when scrolled away', checked: props.api.popOnScroll.on(), tickAfter: true, onSelect: () => props.api.popOnScroll!.set(!props.api.popOnScroll!.on())} as MenuItem]
        : []),
      {label: props.api.muted() ? 'Unmute' : 'Mute', onSelect: () => props.api.setMuted(!props.api.muted())},
      {label: full() ? 'Exit full screen' : 'Full screen', onSelect: toggleFull},
      ...(props.api.popOut ? [{label: props.api.popOut.active() ? 'Bring back into the post' : 'Pop out', onSelect: () => props.api.popOut!.toggle()} as MenuItem] : []),
      ...(props.api.captions?.tracks().length
        ? ([
            {section: 'Captions'},
            {label: 'Off', radio: true, checked: props.api.captions.current() < 0, onSelect: () => props.api.captions!.choose(-1)},
            ...props.api.captions.tracks().map((t) => ({label: t.label, radio: true, checked: props.api.captions!.current() === t.id, onSelect: () => props.api.captions!.choose(t.id)})),
            'divider',
          ] as MenuItem[])
        : []),
      ...(props.api.pip ? [{label: props.api.pip.active() ? 'Leave picture in picture' : 'Picture in picture', onSelect: () => props.api.pip!.toggle()} as MenuItem] : []),
      ...(extra.length ? (['divider', ...extra] as MenuItem[]) : []),
      ...(props.onClose ? (['divider', {label: 'Close player', onSelect: props.onClose}] as MenuItem[]) : []),
    ]
  }
  onMount(() => {
    if (!surface) return
    onCleanup(provideContextMenu(surface, (x, y) => openContextMenu({x, y, from: surface!, label: `${props.label} options`, items: items()})))
  })

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return
    const k = e.key.toLowerCase()
    if (k === ' ' || k === 'k' || (k === 'enter' && e.target === surface)) {
      if (e.target instanceof HTMLButtonElement && k === ' ') return
      toggle()
    } else if (k === 'm') props.api.setMuted(!props.api.muted())
    else if (k === 'arrowleft') props.api.seek(props.api.time() - 5)
    else if (k === 'arrowright') props.api.seek(props.api.time() + 5)
    else if (k === 'f') toggleFull()
    else if (k === 'arrowup' && !(e.target instanceof HTMLInputElement)) props.api.setVolume(Math.min(1, props.api.volume() + 0.1))
    else if (k === 'arrowdown' && !(e.target instanceof HTMLInputElement)) props.api.setVolume(Math.max(0, props.api.volume() - 0.1))
    else if (k === 'l') props.api.setLoop(!props.api.loop())
    else if (k === 'p' && props.api.popOut) props.api.popOut.toggle()
    else if (k === 'i' && props.api.pip) props.api.pip.toggle()
    else if (k === 'c' && props.api.captions?.tracks().length) (e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('.mc-cc')?.click()
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div class="mc" classList={{paused: !props.api.playing(), awake: awake()}} onKeyDown={onKey} onClick={(e) => e.stopPropagation()} onPointerDown={touched}>
      {/*
       * The picture: click to play or pause, double-click for full screen, right-click for the menu.
       * Out of the Tab order: the bar's Play button does the same, and is the way in by keyboard.
       */}
      <div
        ref={surface}
        class="mc-surface"
        role="button"
        tabIndex={-1}
        aria-label={`${props.api.playing() ? 'Pause' : 'Play'} ${props.label}`}
        onClick={toggle}
        onDblClick={toggleFull}
      />
      <div class="mc-bar">
        <button type="button" class="mc-btn mc-play" aria-label={props.api.playing() ? 'Pause' : 'Play'} onClick={toggle}>
          <Show when={props.api.playing()} fallback={<PlayGlyph />}>
            <PauseGlyph />
          </Show>
        </button>
        <span class="mc-time" aria-hidden="true">
          {formatTime(props.api.time())}
          <span class="mc-dur"> / {formatTime(props.api.duration())}</span>
        </span>
        <input
          class="mc-seek"
          type="range"
          min="0"
          max={Math.max(1, props.api.duration())}
          step="1"
          value={props.api.time()}
          aria-label="Seek"
          aria-valuetext={`${formatTime(props.api.time())} of ${formatTime(props.api.duration())}`}
          onInput={(e) => props.api.seek(Number(e.currentTarget.value))}
          style={{'--done': `${props.api.duration() ? (props.api.time() / props.api.duration()) * 100 : 0}%`}}
        />
        {/* Volume: a slider that rises from the speaker button while it's pointed at or focused. */}
        <div class="mc-volwrap" classList={{open: volOpen()}}>
          <button
            type="button"
            class="mc-btn"
            aria-label={props.api.muted() ? 'Unmute' : 'Mute'}
            aria-pressed={props.api.muted()}
            onPointerDown={(e) => (speakerTouched = e.pointerType !== 'mouse')}
            onClick={() => {
              /* A touch opens the slider (unmuting a muted video); once it's open, the speaker mutes and unmutes. */
              const touch = speakerTouched
              speakerTouched = false
              if (touch && !volOpen()) {
                setVolOpen(true)
                if (props.api.muted()) props.api.setMuted(false)
              } else props.api.setMuted(!props.api.muted())
            }}
          >
            <Show when={props.api.muted()} fallback={<SoundGlyph />}>
              <MutedGlyph />
            </Show>
          </button>
          <div class="mc-volpop">
            <input
              class="mc-vol"
              type="range"
              min="0"
              max="100"
              step="5"
              value={Math.round((props.api.muted() ? 0 : props.api.volume()) * 100)}
              aria-label="Volume"
              aria-valuetext={props.api.muted() ? 'Muted' : `${Math.round(props.api.volume() * 100)}%`}
              onInput={(e) => props.api.setVolume(Number(e.currentTarget.value) / 100)}
              onPointerDown={(e) => {
                /* Held open while it's dragged; let go and it goes at once, and gives up focus (the keyboard keeps it). */
                const el = e.currentTarget
                setVolOpen(true)
                const done = () => {
                  window.removeEventListener('pointerup', done)
                  window.removeEventListener('pointercancel', done)
                  setVolOpen(false)
                  el.blur()
                }
                window.addEventListener('pointerup', done)
                window.addEventListener('pointercancel', done)
              }}
              style={{'--done': `${(props.api.muted() ? 0 : props.api.volume()) * 100}%`}}
            />
          </div>
        </div>
        <Show when={props.api.captions?.tracks().length}>
          <button
            type="button"
            class="mc-btn mc-cc"
            aria-label="Captions"
            aria-pressed={props.api.captions!.current() >= 0}
            title={props.api.captions!.current() >= 0 ? 'Captions on' : 'Captions off'}
            onClick={() => {
              const c = props.api.captions!
              c.choose(c.current() >= 0 ? -1 : (lastTrack >= 0 && c.tracks().some((t) => t.id === lastTrack) ? lastTrack : c.tracks()[0]!.id))
            }}
          >
            <span aria-hidden="true">CC</span>
          </button>
        </Show>
        <button type="button" class="mc-btn" aria-label={full() ? 'Exit full screen' : 'Full screen'} onClick={toggleFull}>
          <FullGlyph />
        </button>
        <Show when={props.onClose}>
          <button type="button" class="mc-btn" aria-label="Close player" onClick={() => props.onClose?.()}>
            <span aria-hidden="true">×</span>
          </button>
        </Show>
      </div>
    </div>
  )
}

const svg = (d: string) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
    <path d={d} />
  </svg>
)
const PlayGlyph = () => svg('M8 5v14l11-7z')
const PauseGlyph = () => svg('M6 5h4v14H6zM14 5h4v14h-4z')
const SoundGlyph = () => svg('M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z')
const MutedGlyph = () => svg('M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z')
const FullGlyph = () => svg('M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z')
