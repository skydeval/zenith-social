import {A} from '@solidjs/router'
import {createSignal, createUniqueId, For, Show} from 'solid-js'

import {blockingListName, blockingListsHeading, blockingListsOf, listHref} from '../state/blocked-by-list'

/**
 * A blocked post's or profile's wording: when `did` blocks you through
 * block lists they subscribe to, a line saying so with the lists in a
 * bullet list under it (each linking to the list), even when there's just
 * one; otherwise `fallback` as it was. On a post the lists wait behind
 * Show, so a thread's placeholders stay one line.
 */
export function BlockingListText(props: {did: string | undefined; fallback: string; what: 'post' | 'profile'}) {
  const lists = () => blockingListsOf(props.did)
  const [open, setOpen] = createSignal(false)
  const id = createUniqueId()
  const shown = () => props.what === 'profile' || open()
  return (
    <Show when={lists()?.length ? lists() : undefined} fallback={props.fallback}>
      {(ls) => (
        <span class="blocking-lists">
          <span class="blocking-lists-line">
            <span>{blockingListsHeading(ls().length, props.what).replace(/:$/, shown() ? ':' : '.')}</span>
            <Show when={props.what === 'post'}>
              <button type="button" class="linklike" aria-expanded={open()} aria-controls={`${id}-lists`} onClick={() => setOpen((o) => !o)}>
                {open() ? 'Hide' : 'Show'}
                <span class="sr"> {ls().length === 1 ? 'the list' : 'the lists'}</span>
              </button>
            </Show>
          </span>
          <ul id={`${id}-lists`} hidden={!shown()}>
              <For each={ls()}>
                {(l) => (
                  <li>
                    <Show when={listHref(l.uri)} fallback={blockingListName(l)}>
                      {(href) => <A href={href()}>{blockingListName(l)}</A>}
                    </Show>
                  </li>
                )}
              </For>
          </ul>
        </span>
      )}
    </Show>
  )
}
