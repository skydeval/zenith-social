import {type AtUriString} from '@atproto/syntax'
import {createRoot, createSignal} from 'solid-js'
import {unblockActor} from '@bsky/sdk'

import {forgetBlock} from '#/horizon/blocks/state'
import {getCurrentClients} from '#/horizon/routing/current-clients'

import {noteFiltersChanged} from '../lib/app-push'
import {hiddenListAtView, setOnHiddenList} from './umbrae-lists'
import {noteViewer} from './viewer-overrides'

/*
 * Unblock an account you blocked, from a post (its menu, or its "Blocked"
 * cover): your own block record is deleted; a block through one of your
 * Umbrae lists takes them off that list. A block through a public list you
 * subscribe to can't be undone here (only on the list), so it isn't offered.
 * Shown unblocked at once, everywhere; put back if it fails.
 */
export type BlockState = {blocking?: string; blockingByList?: {uri?: string; name?: string}}

/*
 * Accounts unblocked this visit: the AppView (and Thread Lens) still send
 * the post as blocked for a few seconds after, so a blocked row says
 * "Unblocked" instead of offering it again.
 */
const unblocked = createRoot(() => createSignal<ReadonlySet<string>>(new Set()))
export const recentlyUnblocked = (did: string | undefined) => !!did && unblocked[0]().has(did)

/** How this block can be undone from a post: 'record' (yours), 'hidden' (your Umbrae list), or not at all here. */
export function unblockable(v: BlockState | undefined): 'record' | 'hidden' | undefined {
  if (!v?.blocking) return undefined
  if (hiddenListAtView(v.blockingByList?.uri ?? v.blocking)) return 'hidden'
  if (v.blockingByList?.uri || v.blocking === 'pending') return undefined
  return 'record'
}

/** Undo the block. Resolves with what to say when it's done; rejects (with the block put back) if it fails. */
export async function unblockAccount(did: string, v: BlockState): Promise<string> {
  const c = getCurrentClients()
  if (!c) throw new Error('Not signed in')
  const how = unblockable(v)
  if (!how) throw new Error('This block can’t be undone here')
  noteViewer(did, {blocking: undefined, blockingByList: undefined})
  try {
    if (how === 'hidden') {
      const list = hiddenListAtView(v.blockingByList?.uri ?? v.blocking)!
      await setOnHiddenList(list, did, false)
      noteFiltersChanged()
      unblocked[1]((set) => new Set(set).add(did))
      return `Unblocked: taken off ${list.list.name}`
    }
    /* prism's cached copy of this block no longer applies. */
    forgetBlock(c.did, did)
    await c.pdsClient.call(unblockActor, v.blocking as AtUriString)
    noteFiltersChanged()
    unblocked[1]((set) => new Set(set).add(did))
    return 'Account unblocked'
  } catch (e) {
    noteViewer(did, {blocking: v.blocking, blockingByList: v.blockingByList})
    throw e
  }
}
