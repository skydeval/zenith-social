import {createSignal, Show} from 'solid-js'

import {useApp} from '../state/api-context'
import {showError, showMessage} from '../state/interactions'
import {rereadThreads} from '../state/threads'
import {type BlockState, recentlyUnblocked, unblockable, unblockAccount} from '../state/undo-block'

/*
 * "Unblock account" on a post hidden because you blocked its author (a
 * thread's blocked row, or Thread Lens's placeholder), which has no menu.
 * `viewer`: your block as the post came with it; without it (the lens names
 * only the post), the block is read from their profile when pressed. The
 * thread is read again once it's undone, a few times over the next seconds
 * (the AppView takes seconds to know, Thread Lens up to a minute or two),
 * so the post takes the row's place;
 * meanwhile the row says it's unblocked.
 */
const REREAD_AFTER = [1500, 4000, 8000, 15000, 30000, 60000, 90000, 120000]
export function UnblockFromPost(props: {did: string | undefined; viewer?: BlockState}) {
  const {api} = useApp()
  const [busy, setBusy] = createSignal(false)
  const done = () => recentlyUnblocked(props.did)
  const shown = () => !!props.did && !done() && (props.viewer ? !!unblockable(props.viewer) : true)
  const run = async () => {
    const did = props.did
    if (!did || busy()) return
    setBusy(true)
    try {
      const viewer = props.viewer ?? ((await api.profile(did)).viewer as BlockState | undefined)
      if (!viewer?.blocking) {
        /* Already unblocked (elsewhere, or a moment ago): read the thread again. */
        rereadThreads()
        return
      }
      if (!unblockable(viewer)) {
        showError('This block can’t be undone here: it comes from a list you subscribe to.')
        return
      }
      showMessage(await unblockAccount(did, viewer))
      for (const ms of REREAD_AFTER) setTimeout(rereadThreads, ms)
    } catch (e) {
      showError(`There was an issue! ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Show when={shown()} fallback={<Show when={done()}><span class="muted">Unblocked</span></Show>}>
      <button type="button" class="btn" aria-disabled={busy()} aria-busy={busy()} onClick={() => void run()}>
        Unblock account
      </button>
    </Show>
  )
}
