import {createSignal, For, Show} from 'solid-js'

import {revealAuthorFeed, revealProfile, revealThread, RevealReadError, type RevealNode} from '../horizon/reveal-reads'
import {canReveal} from '../state/moderate'
import {placeholderButtons} from '../state/reveal-mode'
import {useApp} from '../state/api-context'
import type {PostView} from '../types'
import {PostCard} from './PostCard'
import {RichText} from './RichText'

/*
 * Reveal (Cairn-Mod): for holders of the moderation
 * service's reveal role, a blocked profile or post can be read as a
 * signed-out reader sees it, read-only, to moderate it without going around
 * the block another way. Nothing is shown to anyone else.
 */

const LOOK_ONLY = 'Shown for moderation (Reveal). You can’t interact with it here.'

function why(e: unknown): string {
  if (e instanceof RevealReadError) {
    if (e.notPermitted) return 'You don’t hold the reveal role for this.'
    if (e.error === 'AccountTakedown') return 'This account was taken down.'
    if (e.error === 'AccountDeactivated') return 'This account is deactivated.'
    if (e.error === 'Unavailable') return 'Couldn’t reveal this right now. Try again in a moment.'
    return e.detail || e.error || e.message
  }
  return 'Couldn’t reveal this right now.'
}

/**
 * A blocked profile: Reveal (moderation) reads it as a signed-out reader
 * sees it and hands it to the profile screen, which then shows it in full
 * (its header and every tab, read through the reveal reads), read-only.
 */
export function RevealProfileButton(props: {actor: string; label: string; onReveal: (profile: Record<string, unknown>) => void}) {
  const {bridge} = useApp()
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const go = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const p = await revealProfile(bridge.clients.pdsClient, props.actor)
      props.onReveal({...p, viewer: undefined})
    } catch (e) {
      setError(why(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="reveal">
      <button type="button" class="btn reveal-btn" disabled={busy()} aria-disabled={busy()} onClick={() => void go()}>
        {busy() ? 'Revealing…' : props.label}
      </button>
      <Show when={error()}>
        <p class="setting-error-inline" role="alert">
          {error()}
        </p>
      </Show>
    </div>
  )
}

/** One blocked post, as a signed-out reader sees it (none of its thread: the thread is laid out where it's shown). */
export async function revealOnePost(pdsClient: Parameters<typeof revealThread>[0], uri: string): Promise<PostView | undefined> {
  const t = await revealThread(pdsClient, uri, 0, 0)
  const node = (t.nodes ?? []).find((n) => n.uri === uri && n.post) ?? (t.nodes ?? []).find((n) => n.post)
  return node?.post as PostView | undefined
}

/** A blocked post outside Thread Lens: Reveal (moderation) shows that one post in place, read-only, with Hide. */
export function RevealThread(props: {uri: string}) {
  const {bridge} = useApp()
  const words = () => placeholderButtons()?.words ?? {action: 'Reveal', undo: 'Hide', marker: 'Revealed'}
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const [view, setView] = createSignal<PostView | null>()
  const load = async () => {
    setBusy(true)
    setError(undefined)
    try {
      setView((await revealOnePost(bridge.clients.pdsClient, props.uri)) ?? null)
    } catch (e) {
      setError(why(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Show when={!!placeholderButtons() && /\/app\.bsky\.feed\.post\//.test(props.uri)}>
      <Show
        when={view() !== undefined}
        fallback={
          <button type="button" class="btn reveal-mod-btn" disabled={busy()} aria-disabled={busy()} onClick={() => void load()}>
            {busy() ? 'Revealing…' : words().action}
          </button>
        }
      >
        <div class="reveal">
          <p class="reveal-note">
            {words().marker}. Read-only.{' '}
            <button type="button" class="linklike" onClick={() => setView(undefined)}>
              {words().undo}
            </button>
          </p>
          <Show when={view()} fallback={<p class="muted">Still unavailable.</p>}>
            {(v) => <PostCard post={v()} variant="reply" lookOnly={placeholderButtons()?.moderation === false ? 'You can’t interact with this post.' : LOOK_ONLY} />}
          </Show>
        </div>
      </Show>
      <Show when={error()}>
        <p class="setting-error-inline" role="alert">
          {error()}
        </p>
      </Show>
    </Show>
  )
}
