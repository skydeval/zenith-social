import {createEffect, createRoot, createSignal, createUniqueId, For, on, onCleanup, onMount, Show} from 'solid-js'
import {cdnDownloadUrl, savedName} from '../lib/save-image'
import {pictureBlob} from '../lib/post-image'
import {followDownload, hostSaves, saveBlob, shareBlobThroughHost} from '../lib/save-blob'

import {provideContextMenu} from '../state/context-menu'
import {showError, showMessage} from '../state/interactions'
import {openContextMenu} from './ContextMenuHost'
import {reducedMotion} from '../lib/motion'
import {phone} from '../lib/phone'
import {phoneViewerShown} from '../state/phone-nav'

/*
 * One image viewer for the whole app, in a native modal <dialog> (focus
 * trap, Escape, focus return). Opened for post images, avatars and banners.
 *
 * A post's images sit side by side in a strip, the current one in the
 * middle with its neighbours showing at the edges. Drag, the scroll wheel,
 * the arrow keys, the Previous and Next buttons, or a click on a neighbour
 * move along it; a click on the middle one (not a drag) closes it; a right-click on an image opens Zenith's menu
 * to save, copy or share it.
 */
export type LightboxImage = {src: string; alt: string; kind?: 'image' | 'avatar' | 'banner'}

const state = createRoot(() => {
  const [images, setImages] = createSignal<LightboxImage[]>([])
  const [index, setIndex] = createSignal(0)
  return {images, setImages, index, setIndex}
})

export function openLightbox(images: LightboxImage[], start = 0) {
  state.setImages(images)
  state.setIndex(start)
}

/* Movement under this many pixels is a click, not a drag. */
const CLICK_SLOP = 6
/* One wheel gesture moves one image; a burst of wheel events within this counts as one gesture. */
const WHEEL_GAP_MS = 260

export function Lightbox() {
  let dialog: HTMLDialogElement | undefined
  let strip: HTMLDivElement | undefined
  const current = () => state.images()[state.index()]
  const many = () => state.images().length > 1
  const reduced = () => reducedMotion()

  const slideAt = (i: number) => strip?.children[i] as HTMLElement | undefined
  const scrollToIndex = (i: number, smooth = true) => {
    const s = slideAt(i)
    if (!strip || !s) return
    strip.scrollTo({left: s.offsetLeft - (strip.clientWidth - s.offsetWidth) / 2, behavior: smooth && !reduced() ? 'smooth' : 'auto'})
  }
  const go = (d: number) => {
    const n = state.images().length
    if (n < 2) return
    const i = Math.max(0, Math.min(n - 1, state.index() + d))
    state.setIndex(i)
    scrollToIndex(i)
  }
  /* Which image is in the middle, as the strip scrolls. */
  const nearest = () => {
    if (!strip) return state.index()
    const mid = strip.scrollLeft + strip.clientWidth / 2
    let best = 0
    let dist = Infinity
    ;[...strip.children].forEach((c, i) => {
      const el = c as HTMLElement
      const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid)
      if (d < dist) (dist = d), (best = i)
    })
    return best
  }

  /* On a phone, Back closes it (not the page under it). */
  let closedOtherwise: (() => void) | undefined
  createEffect(() => {
    if (!dialog) return
    if (state.images().length && !dialog.open) {
      dialog.showModal()
      if (phone()) closedOtherwise = phoneViewerShown(() => state.setImages([]))
    }
    if (!state.images().length && dialog.open) dialog.close()
  })
  /* Opened: start at the image that was clicked, without sliding there. */
  createEffect(
    on(state.images, (imgs) => {
      if (imgs.length) requestAnimationFrame(() => scrollToIndex(state.index(), false))
    }),
  )

  /* Dragging with a mouse or pen (touch scrolls natively). */
  let drag: {x: number; left: number; moved: boolean; id: number} | undefined
  let justDragged = false
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || e.pointerType === 'touch' || !strip) return
    drag = {x: e.clientX, left: strip.scrollLeft, moved: false, id: e.pointerId}
  }
  const onMove = (e: PointerEvent) => {
    if (!drag || !strip || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x
    if (!drag.moved && Math.abs(dx) < CLICK_SLOP) return
    if (!drag.moved) {
      drag.moved = true
      strip.classList.add('grabbing')
      try {
        strip.setPointerCapture(e.pointerId)
      } catch {
        /* Pointer already gone. */
      }
    }
    strip.scrollLeft = drag.left - dx
  }
  const onUp = () => {
    if (!drag || !strip) return
    const moved = drag.moved
    drag = undefined
    strip.classList.remove('grabbing')
    if (!moved) return
    justDragged = true
    setTimeout(() => (justDragged = false), 0)
    const i = nearest()
    state.setIndex(i)
    scrollToIndex(i)
  }

  let wheelAt = 0
  const onWheel = (e: WheelEvent) => {
    if (!many()) return
    e.preventDefault()
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (!d) return
    const now = performance.now()
    const fresh = now - wheelAt > WHEEL_GAP_MS
    wheelAt = now
    if (fresh) go(d > 0 ? 1 : -1)
  }
  /* Touch scrolling ends: settle the count on the image in the middle. */
  let settle = 0
  const onScroll = () => {
    if (drag) return
    clearTimeout(settle)
    settle = window.setTimeout(() => state.setIndex(nearest()), 120)
  }
  onCleanup(() => clearTimeout(settle))

  const close = () => dialog?.close()

  /*
   * Pinch to zoom, on touch screens: two fingers zoom the image in the
   * middle (only it, never the page), one finger pans it while it's zoomed,
   * and a double tap zooms in where it lands, or back out. Swiping between
   * images works as before while it isn't zoomed.
   */
  const MAX_ZOOM = 5
  let zoom = {s: 1, x: 0, y: 0}
  let pinch: {d0: number; s0: number; q: {x: number; y: number}} | undefined
  let pan: {x0: number; y0: number; tx: number; ty: number} | undefined
  let lastTap = {at: 0, x: 0, y: 0}
  let gestured = 0
  const currentImg = () => slideAt(state.index())?.querySelector('img') ?? undefined
  /*
   * While fingers move it, the image is a ready-drawn layer (smooth); once
   * they stop, it's drawn again at its zoomed size from the full picture, so
   * a zoomed image is sharp rather than an enlarged screen-sized copy.
   */
  const moving = (on: boolean) => currentImg()?.classList.toggle('moving', on)
  const applyZoom = () => {
    const img = currentImg()
    if (img) img.style.transform = zoom.s === 1 ? '' : `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`
    /* While zoomed, a swipe pans the image instead of moving to the next. */
    strip?.classList.toggle('zoomed', zoom.s > 1)
  }
  const resetZoom = () => {
    zoom = {s: 1, x: 0, y: 0}
    applyZoom()
    for (const img of strip?.querySelectorAll('img') ?? []) (img.style.transform = ''), img.classList.remove('moving')
  }
  /* The image's centre without the zoom's move (scaling keeps the centre where it is). */
  const centre = () => {
    const r = currentImg()?.getBoundingClientRect()
    return r ? {x: r.left + r.width / 2 - zoom.x, y: r.top + r.height / 2 - zoom.y} : {x: 0, y: 0}
  }
  /* Kept so the image can't be panned off the screen. */
  const clampPan = () => {
    const img = currentImg()
    if (!img) return
    /* As far as its edges reach past the screen's, and no further: every edge can be brought into view. */
    const mx = Math.max(0, (img.offsetWidth * zoom.s - window.innerWidth) / 2)
    const my = Math.max(0, (img.offsetHeight * zoom.s - window.innerHeight) / 2)
    zoom.x = Math.max(-mx, Math.min(mx, zoom.x))
    zoom.y = Math.max(-my, Math.min(my, zoom.y))
  }
  const dist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY)
  const mid = (t: TouchList) => ({x: (t[0]!.clientX + t[1]!.clientX) / 2, y: (t[0]!.clientY + t[1]!.clientY) / 2})
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      const c = centre()
      const m = mid(e.touches)
      /* The point of the image under the fingers, which stays under them. */
      pinch = {d0: dist(e.touches), s0: zoom.s, q: {x: (m.x - c.x - zoom.x) / zoom.s, y: (m.y - c.y - zoom.y) / zoom.s}}
      pan = undefined
      moving(true)
      e.preventDefault()
    } else if (e.touches.length === 1 && zoom.s > 1) {
      pan = {x0: e.touches[0]!.clientX, y0: e.touches[0]!.clientY, tx: zoom.x, ty: zoom.y}
      moving(true)
    }
  }
  const onTouchMove = (e: TouchEvent) => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault()
      const c = centre()
      const m = mid(e.touches)
      zoom.s = Math.max(1, Math.min(MAX_ZOOM, (pinch.s0 * dist(e.touches)) / pinch.d0))
      zoom.x = m.x - c.x - pinch.q.x * zoom.s
      zoom.y = m.y - c.y - pinch.q.y * zoom.s
      gestured = Date.now()
      applyZoom()
    } else if (pan && e.touches.length === 1 && zoom.s > 1) {
      e.preventDefault()
      zoom.x = pan.tx + e.touches[0]!.clientX - pan.x0
      zoom.y = pan.ty + e.touches[0]!.clientY - pan.y0
      clampPan()
      gestured = Date.now()
      applyZoom()
    }
  }
  const onTouchEnd = (e: TouchEvent) => {
    if (!e.touches.length) moving(false)
    if (pinch && e.touches.length < 2) {
      pinch = undefined
      if (zoom.s < 1.05) resetZoom()
      else (clampPan(), applyZoom())
      return
    }
    pan = undefined
    /* A double tap: zoom in where it lands, or back out. */
    const t = e.changedTouches[0]
    if (!t || e.touches.length) return
    const now = Date.now()
    if (now - lastTap.at < 300 && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 30) {
      e.preventDefault()
      lastTap.at = 0
      gestured = now
      if (zoom.s > 1) return resetZoom()
      const c = centre()
      zoom.s = 2.5
      zoom.x = (c.x - t.clientX) * (zoom.s - 1)
      zoom.y = (c.y - t.clientY) * (zoom.s - 1)
      clampPan()
      applyZoom()
      return
    }
    lastTap = {at: now, x: t.clientX, y: t.clientY}
  }
  /* Safari's own page zoom, which touch handlers alone don't stop. */
  const noGesture = (e: Event) => e.preventDefault()
  onMount(() => {
    if (!dialog) return
    dialog.addEventListener('touchstart', onTouchStart, {passive: false})
    dialog.addEventListener('touchmove', onTouchMove, {passive: false})
    dialog.addEventListener('touchend', onTouchEnd, {passive: false})
    dialog.addEventListener('gesturestart', noGesture)
    dialog.addEventListener('gesturechange', noGesture)
    onCleanup(() => {
      dialog?.removeEventListener('touchstart', onTouchStart)
      dialog?.removeEventListener('touchmove', onTouchMove)
      dialog?.removeEventListener('touchend', onTouchEnd)
      dialog?.removeEventListener('gesturestart', noGesture)
      dialog?.removeEventListener('gesturechange', noGesture)
    })
  })
  /* Another image, or closed: back to no zoom. */
  createEffect(on([state.index, state.images], () => resetZoom(), {defer: true}))

  return (
    <dialog
      ref={dialog}
      class="lightbox"
      classList={{avatar: current()?.kind === 'avatar'}}
      aria-label={current()?.kind === 'avatar' ? 'Profile picture' : current()?.kind === 'banner' ? 'Banner' : many() ? `Image ${state.index() + 1} of ${state.images().length}` : 'Image'}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') (e.preventDefault(), go(1))
        else if (e.key === 'ArrowLeft') (e.preventDefault(), go(-1))
      }}
      onClose={() => {
        state.setImages([])
        closedOtherwise?.()
        closedOtherwise = undefined
      }}
    >
      <div
        ref={strip}
        class="lightbox-strip"
        classList={{single: !many()}}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        onScroll={onScroll}
        onClick={(e) => {
          /* A click on a neighbouring image brings it to the middle; on the middle one, or around them, closes. The end of a drag is neither. */
          /* Nor does a tap on a zoomed image, or the end of a pinch or pan. */
          if (justDragged || (e.target as Element).closest('button') || zoom.s > 1 || Date.now() - gestured < 400) return
          const slide = (e.target as Element).closest('.lightbox-slide')
          const i = slide ? [...strip!.children].indexOf(slide) : -1
          if (i >= 0 && i !== state.index()) {
            state.setIndex(i)
            scrollToIndex(i)
            return
          }
          close()
        }}
      >
        <For each={state.images()}>
          {(img, i) => (
            <figure class="lightbox-slide" aria-hidden={i() !== state.index()}>
              <img
                src={img.src}
                alt={img.alt}
                draggable={false}
                /* Its size is only known once it loads: keep the current one centred. */
                onLoad={() => i() === state.index() && scrollToIndex(i(), false)}
                ref={(el) =>
                  onCleanup(
                    provideContextMenu(el, (x, y) =>
                      openContextMenu({x, y, from: el, label: 'Image options', items: imageMenu(img.src)}),
                    ),
                  )
                }
              />
            </figure>
          )}
        </For>
      </div>
      <div class="lightbox-foot">
        <Show when={current()?.alt} keyed>
          {(alt) => <AltText text={alt} />}
        </Show>
        <Show when={many()}>
          {/* One dot per image, the current one filled; a dot goes to its image. */}
          <div class="lightbox-dots" role="group" aria-label="Images">
            <For each={state.images()}>
              {(_, i) => (
                <button
                  type="button"
                  class="lightbox-dot"
                  aria-label={`Image ${i() + 1} of ${state.images().length}`}
                  aria-current={i() === state.index() ? 'true' : undefined}
                  onClick={() => go(i() - state.index())}
                />
              )}
            </For>
          </div>
          <p class="lightbox-count sr" aria-live="polite">
            {state.index() + 1} of {state.images().length}
          </p>
        </Show>
      </div>
      <div class="lightbox-controls">
        <Show when={many()}>
          {/* At either end it says so but keeps focus (a disabled button would drop it). */}
          <button type="button" class="btn" aria-disabled={state.index() === 0} onClick={() => go(-1)}>
            Previous
          </button>
          <button type="button" class="btn" aria-disabled={state.index() === state.images().length - 1} onClick={() => go(1)}>
            Next
          </button>
        </Show>
        <Show when={current()}>
          {(img) => (
            <button type="button" class="btn" onClick={() => void saveImage(img().src)}>
              Save image
            </button>
          )}
        </Show>
        <button type="button" class="btn" onClick={close}>
          Close
        </button>
      </div>
    </dialog>
  )
}

/*
 * The image's alt text, its own line breaks kept: two lines at first, and
 * if there's more, a button opens it into a taller box that scrolls on its
 * own. Clicking the text itself opens and closes it too (not when the
 * click ends a text selection); the button stays for the keyboard and
 * screen readers. A new image starts closed again.
 */
function AltText(props: {text: string}) {
  const [open, setOpen] = createSignal(false)
  const [more, setMore] = createSignal(false)
  const id = createUniqueId()
  let box: HTMLDivElement | undefined
  onMount(() => requestAnimationFrame(() => box && setMore(box.scrollHeight > box.clientHeight + 1)))
  return (
    <div class="lightbox-alt" classList={{open: open()}}>
      <div
        ref={box}
        id={id}
        class="lightbox-alt-text"
        classList={{toggles: more() || open()}}
        tabIndex={open() ? 0 : undefined}
        aria-label={open() ? 'Alt text' : undefined}
        /* Closed, it's the image's own alt text again, which the image already says: read once. */
        aria-hidden={open() ? undefined : 'true'}
        onClick={() => {
          if (!(more() || open()) || String(getSelection() ?? '')) return
          setOpen((v) => !v)
        }}
      >
        {props.text}
      </div>
      <Show when={more() || open()}>
        <button type="button" class="linklike lightbox-alt-more" aria-expanded={open()} aria-controls={id} onClick={() => setOpen((v) => !v)}>
          {open() ? 'Show less' : 'Show all'}
        </button>
      </Show>
    </div>
  )
}

function imageMenu(src: string) {
  const canShare = typeof navigator.share === 'function'
  return [
    {label: 'Save image', onSelect: () => void saveImage(src)},
    {label: 'Copy image', onSelect: () => void copyImage(src)},
    {label: 'Copy image link', onSelect: () => void navigator.clipboard?.writeText(src).then(() => showMessage('Copied to clipboard'), () => showError('Couldn’t copy'))},
    {label: 'Share image', hidden: !canShare, onSelect: () => void shareImage(src)},
    'divider' as const,
    {label: 'Open image in a new tab', onSelect: () => window.open(src, '_blank', 'noopener')},
  ]
}

/* A Bluesky picture comes from its author's server (the image server won't let a page read it); others straight from where they are. */
async function fetchBlob(src: string) {
  return (await pictureBlob(src)) ?? (await fetch(src)).blob()
}

/** Copy the picture itself; clipboards take PNG, so others are redrawn as one. */
async function copyImage(src: string) {
  try {
    let blob = await fetchBlob(src)
    if (blob.type !== 'image/png') {
      const bmp = await createImageBitmap(blob)
      const canvas = document.createElement('canvas')
      canvas.width = bmp.width
      canvas.height = bmp.height
      canvas.getContext('2d')!.drawImage(bmp, 0, 0)
      blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('no image'))), 'image/png'))
    }
    await navigator.clipboard.write([new ClipboardItem({'image/png': blob})])
    showMessage('Image copied')
  } catch {
    showError('Couldn’t copy the image')
  }
}

async function shareImage(src: string) {
  try {
    const blob = await fetchBlob(src)
    const file = new File([blob], fileName(src, blob), {type: blob.type})
    if (await shareBlobThroughHost(blob, file.name)) return
    if (navigator.canShare?.({files: [file]})) await navigator.share({files: [file]})
    else await navigator.share({url: src})
  } catch (e) {
    if ((e as Error)?.name !== 'AbortError') showError('Couldn’t share the image')
  }
}

function fileName(src: string, blob: Blob) {
  const ext = (blob.type.split('/')[1] ?? 'jpeg').replace('jpeg', 'jpg')
  const name = (src.split('/').pop()?.split('@')[0] ?? 'image').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'image'
  return `${name}.${ext}`
}


/**
 * Download the full-size image as a file, never a new tab: Bluesky's
 * pictures through the image server's download link (lib/save-image.ts),
 * others (a PDS's) fetched first so the name sticks.
 */
async function saveImage(src: string) {
  const cdn = cdnDownloadUrl(src)
  /* A host that saves files itself ignores download links: it's handed the picture. */
  if (cdn && !hostSaves()) return followDownload(cdn, savedName(src))
  try {
    const blob = await fetchBlob(src)
    await saveBlob(blob, fileName(src, blob))
  } catch {
    if (hostSaves()) showError('Couldn’t save the image')
    else followDownload(src, 'image')
  }
}
