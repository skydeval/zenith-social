import {createSignal, For, Show} from 'solid-js'

import {type DraftPost} from '../horizon/compose'
import {gifPreviewUrl} from '../horizon/gifs'
import {focusAfter} from '../lib/focus'
import {CloseIcon, PlusIcon} from './Icons'

/*
 * A later post's pictures or GIF in the thread composer: each with an ALT
 * button that opens its alt text right under the row, and a remove button.
 * The first post has its own fuller set (spoilers, carousel, video).
 */
const MAX_ALT = 2000

type GifShape = {media_formats: {gif: {url: string; dims: [number, number]}; tinygif: {url: string}; preview?: {url: string}}}

export function ComposeMoreMedia(props: {post: DraftPost; n: number; fieldId: string; onChange: (next: (p: DraftPost) => DraftPost) => void}) {
  const [altFor, setAltFor] = createSignal<string>()
  const base = () => `cmp-more-${props.post.id}`
  const gif = () => props.post.gif as {gif: GifShape; alt: string} | undefined

  const altPanel = (key: string, label: string, thumb: string, value: () => string, set: (v: string) => void) => {
    const close = () => {
      setAltFor(undefined)
      document.getElementById(`${base()}-altbtn-${key}`)?.focus()
    }
    return (
    <div
      class="cmp-alt-panel"
      id={`${base()}-alt-${key}`}
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        /* Escape, or Cmd or Ctrl + Enter: done with the alt text (not post the thread), as in the first post. */
        if (e.key !== 'Escape' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <img class="cmp-alt-thumb" src={thumb} alt="" />
      <div class="cmp-alt-main">
        <div class="cmp-alt-head">
          <label for={`${base()}-alttext-${key}`}>{label}</label>
          <span class="ep-count" classList={{over: value().length > MAX_ALT}}>
            {value().length}/{MAX_ALT}
            <span class="sr"> characters</span>
          </span>
        </div>
        <textarea
          id={`${base()}-alttext-${key}`}
          class="input"
          rows={3}
          value={value()}
          ref={(el) => queueMicrotask(() => el.focus())}
          aria-invalid={value().length > MAX_ALT}
          aria-describedby={value().length > MAX_ALT ? `${base()}-altover-${key}` : undefined}
          onInput={(e) => set(e.currentTarget.value)}
        />
        <Show when={value().length > MAX_ALT}>
          <p id={`${base()}-altover-${key}`} class="error">
            Alt text is too long: {value().length - MAX_ALT} over {MAX_ALT} characters.
          </p>
        </Show>
        <div class="cmp-alt-foot">
          <button type="button" class="btn primary" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </div>
    )
  }

  const altButton = (key: string, named: string, has: boolean) => (
    <button
      type="button"
      class="cmp-pic-alt"
      classList={{done: has}}
      id={`${base()}-altbtn-${key}`}
      aria-expanded={altFor() === key}
      aria-controls={`${base()}-alt-${key}`}
      aria-label={has ? `Edit alt text for ${named}` : `Add alt text to ${named}`}
      onClick={() => setAltFor(altFor() === key ? undefined : key)}
    >
      <Show when={has} fallback={<><PlusIcon /> ALT</>}>
        ALT <span aria-hidden="true">✓</span>
      </Show>
    </button>
  )

  return (
    <>
      <Show when={props.post.images.length}>
        <ul class="cmp-pics" data-count={props.post.images.length} aria-label={`Images in post ${props.n}`}>
          <For each={props.post.images}>
            {(img, i) => (
              <li class="cmp-pic" style={props.post.images.length === 1 && img.source.width && img.source.height ? {'aspect-ratio': `${img.source.width} / ${img.source.height}`} : undefined}>
                <img src={img.source.path} alt="" draggable={false} />
                {altButton(img.source.id, `image ${i() + 1} in post ${props.n}`, !!img.alt.trim())}
                <div class="cmp-pic-tools">
                  <button
                    type="button"
                    class="cmp-pic-btn"
                    aria-label={`Remove image ${i() + 1} from post ${props.n}`}
                    title="Remove"
                    onClick={() => {
                      focusAfter(() => document.getElementById(props.fieldId))
                      if (altFor() === img.source.id) setAltFor(undefined)
                      URL.revokeObjectURL(img.source.path)
                      props.onChange((p) => ({...p, images: p.images.filter((x) => x.source.id !== img.source.id)}))
                    }}
                  >
                    <CloseIcon />
                  </button>
                </div>
              </li>
            )}
          </For>
        </ul>
        <Show when={props.post.images.find((x) => x.source.id === altFor())} keyed>
          {(img) =>
            altPanel(
              img.source.id,
              `Alt text for image ${props.post.images.findIndex((x) => x.source.id === img.source.id) + 1} in post ${props.n}`,
              img.source.path,
              () => props.post.images.find((x) => x.source.id === img.source.id)?.alt ?? '',
              (alt) => props.onChange((p) => ({...p, images: p.images.map((x) => (x.source.id === img.source.id ? {...x, alt} : x))})),
            )
          }
        </Show>
      </Show>
      <Show when={gif()}>
        {(g) => (
          <>
            <ul class="cmp-pics" data-count="1" aria-label={`GIF in post ${props.n}`}>
              <li class="cmp-pic cmp-pic-gif" style={{'aspect-ratio': `${g().gif.media_formats.gif.dims[0]} / ${g().gif.media_formats.gif.dims[1]}`}}>
                <img src={gifPreviewUrl(g().gif.media_formats.gif.url)} alt="" draggable={false} />
                <div class="cmp-pic-corner">
                  <span class="gif-badge cmp-pic-gif-badge" aria-hidden="true">
                    GIF
                  </span>
                  {altButton('gif', `the GIF in post ${props.n}`, !!g().alt.trim())}
                </div>
                <div class="cmp-pic-tools">
                  <button
                    type="button"
                    class="cmp-pic-btn"
                    aria-label={`Remove the GIF from post ${props.n}`}
                    title="Remove"
                    onClick={() => {
                      focusAfter(() => document.getElementById(props.fieldId))
                      setAltFor(undefined)
                      props.onChange((p) => ({...p, gif: undefined}))
                    }}
                  >
                    <CloseIcon />
                  </button>
                </div>
              </li>
            </ul>
            <Show when={altFor() === 'gif'}>
              {altPanel('gif', `Alt text for the GIF in post ${props.n}`, gifPreviewUrl(g().gif.media_formats.tinygif.url), () => gif()?.alt ?? '', (alt) => props.onChange((p) => ({...p, gif: p.gif ? {...p.gif, alt} : p.gif})))}
            </Show>
          </>
        )}
      </Show>
    </>
  )
}

/** The ring that fills as a post's characters are used, the first post's and each later post's alike. */
export function CharRing(props: {left: number; limit: number; id?: string; post?: number}) {
  const used = () => Math.min(1, Math.max(0, (props.limit - props.left) / props.limit))
  return (
    <span id={props.id} class="cmp-count" classList={{over: props.left < 0, near: props.left >= 0 && props.left <= 20}}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" class="cmp-count-track" />
        <circle cx="18" cy="18" r="15" class="cmp-count-fill" style={{'stroke-dasharray': `${used() * 94.25} 94.25`}} />
      </svg>
      <span class="cmp-count-n" aria-hidden="true">
        <Show when={props.left <= 20}>{props.left}</Show>
      </span>
      <span class="sr">
        {props.left < 0 ? `${-props.left} characters over the limit` : `${props.left} characters left`}
        {props.post ? ` in post ${props.post}` : ''}
      </span>
    </span>
  )
}
