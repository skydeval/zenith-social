import {type AtUriString, type DidString} from '@atproto/syntax'
import {blockActor, muteActor, unblockActor, unmuteActor} from '@bsky/sdk'
import {A} from '@solidjs/router'
import {createSignal, For, type JSX, onCleanup, onMount, Show} from 'solid-js'

import {forgetBlock} from '#/horizon/blocks/state'
import {withAccountMuteNoted} from '#/horizon/mutes/track'

import {blockWalled} from '../lib/moderation'
import {displayName, profilePath} from '../lib/paths'
import {useApp} from '../state/api-context'
import {isFollowing, toggleFollow} from '../state/follows'
import type {ProfileDetailed} from '../types'
import {isGuest} from '../state/guest'
import {showError, showMessage} from '../state/interactions'
import {Avatar} from './Avatar'
import {Dialog} from './Dialog'
import {noteFiltersChanged} from '../lib/app-push'

/**
 * A paged list of accounts with Follow buttons, loading ahead as it scrolls.
 * `action` puts another control in place of Follow (Unmute, Unblock).
 * `moderate`: Mute and Block beside Follow too (who liked or reposted a post).
 */
export function PeopleList(props: {
  label: string
  /** Mark who follows you (on Liked by and Reposted by; a Followers list would mark everyone). */
  followsYou?: boolean
  load: (cursor?: string) => Promise<{items: ProfileDetailed[]; cursor?: string}>
  empty?: string
  action?: (p: ProfileDetailed) => JSX.Element
  moderate?: boolean
  /** Shown past blocks (Reveal): names, bios and pictures as without one. */
  pastBlocks?: boolean
}) {
  const {bridge} = useApp()
  const [items, setItems] = createSignal<ProfileDetailed[]>([])
  const [cursor, setCursor] = createSignal<string>()
  const [loading, setLoading] = createSignal(false)
  const [done, setDone] = createSignal(false)
  const [error, setError] = createSignal<string>()
  let sentinel: HTMLDivElement | undefined

  const more = async () => {
    if (loading() || done()) return
    setLoading(true)
    setError(undefined)
    try {
      const page = await props.load(cursor())
      setItems((prev) => [...prev, ...page.items])
      setCursor(page.cursor)
      if (!page.cursor || page.items.length === 0) setDone(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void more()
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && void more(), {rootMargin: '0px 0px 1200px 0px'})
    if (sentinel) io.observe(sentinel)
    onCleanup(() => io.disconnect())
  })

  return (
    <>
      <ul class="people" aria-label={props.label} aria-busy={loading()}>
        <For each={items()}>
          {(p) => (
            <li class="person">
              <A href={profilePath(p.handle)} class="person-link">
                <Avatar profile={p} size={40} pastBlock={props.pastBlocks} />
                <span class="person-names">
                  {/* Across a block: the handle only, no name or bio. */}
                  <Show when={props.pastBlocks || !blockWalled(p)} fallback={<b>@{p.handle}</b>}>
                    <b>{displayName(p)}</b>
                    <span class="handle">
                      @{p.handle}
                      <Show when={props.followsYou && p.viewer?.followedBy}>
                        {' '}
                        <span class="pill person-follows">Follows you</span>
                      </Show>
                    </span>
                    <Show when={p.description}>{(d) => <span class="person-bio">{d()}</span>}</Show>
                  </Show>
                </span>
              </A>
              <Show when={props.action} fallback={<PersonActions p={p} moderate={!!props.moderate} />}>
                {(action) => action()(p)}
              </Show>
            </li>
          )}
        </For>
      </ul>
      <div ref={sentinel} class="feed-end">
        <Show when={error()}>
          {(err) => (
            <div class="notice" role="alert">
              <span>Couldn't load: {err()}</span>
              <button type="button" class="btn" onClick={() => void more()}>
                Try again
              </button>
            </div>
          )}
        </Show>
        <Show when={loading()}>
          <span class="muted">Loading…</span>
        </Show>
        <Show when={done() && !loading() && !items().length}>
          <span class="muted">{props.empty ?? 'Nobody here yet.'}</span>
        </Show>
      </div>
    </>
  )
}

type Viewer = {muted?: boolean; blocking?: string; blockedBy?: boolean}

/*
 * A row's buttons: Follow, and (where asked) Mute and Block, as the
 * profile's menu does them. Each shows its state (Muted, Blocked) and
 * undoes on a second press; blocking asks first. A blocked account has no
 * Follow.
 */
function PersonActions(props: {p: ProfileDetailed; moderate: boolean}) {
  const {bridge} = useApp()
  const c = bridge.clients
  const [viewer, setViewer] = createSignal<Viewer>((props.p.viewer ?? {}) as Viewer)
  const [confirmBlock, setConfirmBlock] = createSignal(false)
  const self = () => props.p.did === c.did
  const name = () => displayName(props.p)
  const did = () => props.p.did as DidString
  const run = async (next: Viewer, write: () => Promise<unknown>, done: string) => {
    const before = viewer()
    setViewer(next)
    try {
      await write()
      showMessage(done)
    } catch (e) {
      setViewer(before)
      showError(`There was an issue! ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const toggleMute = () =>
    viewer().muted
      ? run({...viewer(), muted: false}, () => withAccountMuteNoted(did(), false, () => c.appviewClient.call(unmuteActor, {actor: did()})), `Unmuted ${name()}`)
      : run({...viewer(), muted: true}, () => withAccountMuteNoted(did(), true, () => c.appviewClient.call(muteActor, {actor: did()})), `Muted ${name()}`)
  const block = () =>
    run(
      {...viewer(), blocking: 'pending'},
      async () => {
        const res = (await c.pdsClient.call(blockActor, {did: did()})) as {uri?: string} | undefined
        if (res?.uri) setViewer((v) => ({...v, blocking: res.uri}))
        noteFiltersChanged()
      },
      `Blocked ${name()}`,
    )
  const unblock = () => {
    const uri = viewer().blocking
    if (!uri || uri === 'pending') return
    return run(
      {...viewer(), blocking: undefined},
      async () => {
        /* prism's cached copy of this block no longer applies. */
        forgetBlock(c.did, props.p.did)
        await c.pdsClient.call(unblockActor, uri as AtUriString)
        noteFiltersChanged()
      },
      `Unblocked ${name()}`,
    )
  }
  return (
    <Show when={!self()}>
      <div class="person-actions">
        <Show when={!viewer().blocking && !viewer().blockedBy}>
          <button type="button" class="btn follow-btn" classList={{primary: !isFollowing(props.p)}} onClick={() => toggleFollow(c.pdsClient, props.p)}>
            {isFollowing(props.p) ? 'Following' : 'Follow'}
            <span class="sr"> {name()}</span>
          </button>
        </Show>
        <Show when={props.moderate && !isGuest()}>
          <Show when={!viewer().blocking}>
            <button type="button" class="btn person-mod" aria-pressed={!!viewer().muted} onClick={() => void toggleMute()}>
              {viewer().muted ? 'Muted' : 'Mute'}
              <span class="sr"> {name()}</span>
            </button>
          </Show>
          <button
            type="button"
            class="btn person-mod"
            classList={{danger: !viewer().blocking}}
            aria-pressed={!!viewer().blocking}
            onClick={() => (viewer().blocking ? void unblock() : setConfirmBlock(true))}
          >
            {viewer().blocking ? 'Blocked' : 'Block'}
            <span class="sr"> {name()}</span>
          </button>
          <Dialog
            open={confirmBlock()}
            onClose={() => setConfirmBlock(false)}
            title={`Block ${name()}?`}
            description="Blocked accounts cannot reply in your threads, mention you, or otherwise interact with you."
          >
            <div class="dialog-actions">
              <button type="button" class="btn" onClick={() => setConfirmBlock(false)}>
                Cancel
              </button>
              <button
                type="button"
                class="btn danger"
                onClick={() => {
                  setConfirmBlock(false)
                  void block()
                }}
              >
                Block
              </button>
            </div>
          </Dialog>
        </Show>
      </div>
    </Show>
  )
}
