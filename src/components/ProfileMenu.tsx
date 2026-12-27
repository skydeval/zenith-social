import {type AtUriString, type DidString} from '@atproto/syntax'
import {noteViewer} from '../state/viewer-overrides'
import {blockActor, muteActor, unblockActor, unmuteActor} from '@bsky/sdk'
import {useNavigate} from '@solidjs/router'
import {createResource, createSignal, For, Show} from 'solid-js'

import {forgetBlock} from '#/horizon/blocks/state'
import {blockWalled} from '../lib/moderation'
import {withAccountMuteNoted} from '#/horizon/mutes/track'
import {toShareUrl} from '#/lib/strings/url-helpers'

import {displayName, readableLink} from '../lib/paths'
import {useApp} from '../state/api-context'
import {canModerate} from '../state/moderate'
import {ModerateDialog} from './ModerateDialog'
import {isFollowing, toggleFollow} from '../state/follows'
import {showError, showMessage} from '../state/interactions'
import type {ProfileDetailed} from '../types'
import {Dialog} from './Dialog'
import {ListsDialog} from './ListsDialog'
import {Menu, type MenuItem} from './Menu'
import {ReportDialog} from './ReportDialog'
import {openActAs} from '../state/act-as-request'
import {canActAsOthers} from '../state/system-accounts-store'
import {umbraeAvailable, umbraeReadable} from '../horizon/umbrae'
import {followRequested, followsPrivately, setFollowPrivately, setFollowRequest} from '../state/umbrae-social'
import {hiddenListAtView, isHiddenListViewUri, setOnHiddenList} from '../state/umbrae-lists'
import {exemptionsFor, type KeptExemption, unexempt} from '../state/umbrae-exemptions'
import {setUmbraeBlock, umbraeBlockGranted, umbraeBlocks} from '../state/umbrae-blocks'
import {requestUmbraePermissions} from '../auth'
import {VouchDialog} from './UmbraeVouch'
import {noteFiltersChanged} from '../lib/app-push'

/*
 * The profile's "More options" menu: copy link,
 * search posts, unfollow, add to lists, show or hide reposts, mute, block,
 * report, and copy the at:// URI or DID. Changes show at once and the
 * profile is read again after each write.
 */
type Viewer = {muted?: boolean; mutedOnlyReposts?: boolean; blocking?: string; blockedBy?: boolean; mutedByList?: {uri?: string}; blockingByList?: {uri?: string}}

export function ProfileMenu(props: {profile: ProfileDetailed; onChanged: () => void}) {
  const {bridge} = useApp()
  const c = bridge.clients
  const navigate = useNavigate()
  const [viewer, setViewer] = createSignal<Viewer>()
  const v = (): Viewer => viewer() ?? ((props.profile.viewer ?? {}) as Viewer)
  const [confirmBlock, setConfirmBlock] = createSignal(false)
  const [confirmUmbraeBlock, setConfirmUmbraeBlock] = createSignal(false)
  const [allowUmbraeBlock, setAllowUmbraeBlock] = createSignal(false)
  const [allowing, setAllowing] = createSignal(false)
  /* A sign-in from before Umbrae blocks: one fresh sign-in that also asks for their permission. */
  const allowBlocks = () => {
    if (allowing()) return
    setAllowing(true)
    requestUmbraePermissions(c.did).catch((e) => {
      setAllowing(false)
      showError(e instanceof Error ? e.message : 'Your server couldn’t be opened. Try again.')
    })
  }
  const [confirmLoggedOut, setConfirmLoggedOut] = createSignal(false)
  const [reporting, setReporting] = createSignal(false)
  const [moderating, setModerating] = createSignal(false)
  const [lists, setLists] = createSignal(false)
  const [vouching, setVouching] = createSignal(false)
  const [exemptions, setExemptions] = createSignal(false)
  const self = () => props.profile.did === c.did
  /* A block either way, public or Umbrae: nothing that reaches across it is offered. */
  const walled = () => blockWalled({did: props.profile.did, viewer: v()})
  const who = () => displayName(props.profile)
  const did = () => props.profile.did as DidString

  const copy = (text: string, done: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => showMessage(done),
      () => showError('Couldn’t copy to the clipboard.'),
    )
  const shareLink = () => copy(readableLink(toShareUrl(`/profile/${props.profile.handle}`)), 'Copied to clipboard')
  const loggedOutHidden = () => !self() && !!props.profile.labels?.some((l) => l.val === '!no-unauthenticated')

  const run = async (next: Viewer, write: () => Promise<unknown>, done: string) => {
    const before = v()
    setViewer(next)
    try {
      const out = await write()
      /* What changed, kept over the AppView's answer until it knows (state/viewer-overrides). */
      const made = (out as {uri?: string} | undefined)?.uri
      const patch: Record<string, unknown> = {}
      for (const key of new Set([...Object.keys(before), ...Object.keys(next)]) as Set<keyof Viewer>) {
        if (before[key] !== next[key]) patch[key] = key === 'blocking' && next[key] === 'pending' ? (made ?? 'pending') : next[key]
      }
      noteViewer(props.profile.did, patch)
      showMessage(done)
      props.onChanged()
    } catch (e) {
      setViewer(before)
      showError(`There was an issue! ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  /*
   * Muted or blocked through one of your Umbrae lists: there's no public
   * record to undo, so Unmute and Unblock take them off that list.
   */
  const hiddenMute = () => hiddenListAtView(v().mutedByList?.uri)
  const hiddenBlock = () => hiddenListAtView(v().blockingByList?.uri ?? v().blocking)
  const offHiddenList = (which: 'mute' | 'block') => {
    const list = which === 'mute' ? hiddenMute() : hiddenBlock()
    if (!list) return
    void run(
      which === 'mute' ? {...v(), muted: false, mutedByList: undefined} : {...v(), blocking: undefined, blockingByList: undefined},
      () => setOnHiddenList(list, props.profile.did, false),
      which === 'mute' ? `Unmuted: taken off ${list.list.name}` : `Unblocked: taken off ${list.list.name}`,
    )
  }
  const toggleMute = () =>
    hiddenMute() ? offHiddenList('mute') : v().muted
      ? run({...v(), muted: false}, () => withAccountMuteNoted(did(), false, () => c.appviewClient.call(unmuteActor, {actor: did()})), 'Account unmuted')
      : run({...v(), muted: true}, () => withAccountMuteNoted(did(), true, () => c.appviewClient.call(muteActor, {actor: did()})), 'Account muted')
  const toggleReposts = () =>
    v().mutedOnlyReposts
      ? run({...v(), mutedOnlyReposts: false}, () => c.appviewClient.call(unmuteActor, {actor: did()}), 'Reposts will be shown in feeds')
      : run({...v(), mutedOnlyReposts: true}, () => c.appviewClient.call(muteActor, {actor: did(), onlyReposts: true}), 'Reposts will be hidden in feeds')
  const toggleBlock = () => {
    if (blockIsUmbrae()) return void toggleUmbraeBlock()
    if (hiddenBlock()) return offHiddenList('block')
    const uri = v().blocking
    if (uri) {
      return run(
        {...v(), blocking: undefined},
        async () => {
          /* prism's cached copy of this block no longer applies. */
          forgetBlock(c.did, props.profile.did)
          await c.pdsClient.call(unblockActor, uri as AtUriString)
          noteFiltersChanged()
        },
        'Account unblocked',
      )
    }
    return run({...v(), blocking: 'pending'}, () => c.pdsClient.call(blockActor, {did: did()}).then(noteFiltersChanged), 'Account blocked')
  }

  /*
   * Umbrae: ask to see their followers-only posts, or withdraw the ask. Only
   * they see it (it goes through Horizon's push service, never a repo), and
   * it's never offered across a block.
   */
  const requestShown = () => umbraeReadable() && !self() && !walled()
  const asked = () => requestShown() && followRequested(props.profile.did)
  const toggleRequest = async () => {
    const on = !asked()
    try {
      await setFollowRequest(props.profile.did, on)
      showMessage(on ? 'Request sent. Only they can see it.' : 'Request withdrawn')
    } catch {
      showError('That didn’t work. Try again.')
    }
  }

  /* Umbrae: follow privately. Only you know; their public posts join your Following. */
  const privateFollowShown = () => umbraeAvailable() && !self() && !walled() && followsPrivately(props.profile.did) !== undefined
  const togglePrivateFollow = async () => {
    const on = !followsPrivately(props.profile.did)
    try {
      await setFollowPrivately(props.profile.did, on)
      showMessage(on ? 'Following privately. Only you know.' : 'No longer following privately')
    } catch (e) {
      showError(e instanceof Error ? e.message : 'That didn’t work. Try again.')
    }
  }

  /* Umbrae: a block kept in Umbrae, not published on your public account. */
  /*
   * The block the profile shows is your Umbrae block: hidden blocks reach your
   * views as a block list named `blocks` that's never a record, so it's
   * undone as an Umbrae block, never as a public one or a list entry.
   */
  const blockIsUmbrae = () => {
    const uri = v().blocking
    if (!uri || !isHiddenListViewUri(uri) || !umbraeBlocks(props.profile.did)) return false
    const list = hiddenBlock()
    return !list || list.rkey === 'blocks'
  }
  const umbraeBlockShown = () => umbraeAvailable() && !self() && (!v().blocking || blockIsUmbrae())
  const toggleUmbraeBlock = async () => {
    const on = !umbraeBlocks(props.profile.did)
    try {
      await setUmbraeBlock(props.profile.did, on)
      showMessage(on ? 'Blocked in Umbrae' : 'Unblocked in Umbrae')
      props.onChanged()
    } catch (e) {
      const text = e instanceof Error ? e.message : 'That didn’t work. Try again.'
      /* The server says this sign-in lacks the permission: offer the sign-in that grants it. */
      if (/ScopeMissing/i.test(text)) setAllowUmbraeBlock(true)
      else showError(text)
    }
  }

  const items = (): MenuItem[] => [
    {label: 'Copy link to profile', onSelect: () => (loggedOutHidden() ? setConfirmLoggedOut(true) : shareLink())},
    {label: 'Search posts', onSelect: () => navigate(`/search?q=${encodeURIComponent(`from:${props.profile.handle}`)}`)},
    'divider',
    {needsAccount: true, label: 'Unfollow account', hidden: self() || !isFollowing(props.profile), onSelect: () => toggleFollow(c.pdsClient, props.profile)},
    /* Act as: this account's system accounts follow as themselves. */
    {needsAccount: true, label: 'Follow as…', hidden: self() || !canActAsOthers(c.did, props.profile.did), onSelect: () => openActAs({kind: 'follow', profile: {did: props.profile.did, handle: props.profile.handle}})},
    {needsAccount: true, label: followsPrivately(props.profile.did) ? 'Unfollow privately' : 'Follow privately', hidden: !privateFollowShown(), onSelect: () => void togglePrivateFollow()},
    {needsAccount: true, label: asked() ? 'Withdraw follow request' : 'Request to follow privately', hidden: !requestShown(), onSelect: () => void toggleRequest()},
    {needsAccount: true, label: 'Add to lists', hidden: self(), onSelect: () => setLists(true)},
    {needsAccount: true, label: v().mutedOnlyReposts ? 'Show reposts' : 'Hide reposts', hidden: self() || !!v().blocking, onSelect: () => void toggleReposts()},
    {needsAccount: true, label: v().muted ? 'Unmute account' : 'Mute account', hidden: self() || !!v().blocking, onSelect: () => void toggleMute()},
    {needsAccount: true, label: v().blocking ? 'Unblock account' : 'Block account', hidden: self() || blockIsUmbrae(), danger: !v().blocking, onSelect: () => (v().blocking ? void toggleBlock() : setConfirmBlock(true))},
    {
      needsAccount: true,
      label: umbraeBlocks(props.profile.did) ? 'Unblock (Umbrae)' : 'Block (Umbrae)',
      hidden: !umbraeBlockShown(),
      danger: !umbraeBlocks(props.profile.did),
      onSelect: () => (umbraeBlocks(props.profile.did) ? void toggleUmbraeBlock() : umbraeBlockGranted() === false ? setAllowUmbraeBlock(true) : setConfirmUmbraeBlock(true)),
    },
    {needsAccount: true, label: 'Vouch (Umbrae)', hidden: !umbraeAvailable() || self() || walled(), onSelect: () => setVouching(true)},
    /* Umbrae: labels you chose not to apply to this account, each with a way to apply it again. */
    {needsAccount: true, label: 'Label exemptions', hidden: self() || !exemptionsFor(props.profile.did).length, onSelect: () => setExemptions(true)},
    {needsAccount: true, label: 'Report account', hidden: self(), danger: true, onSelect: () => setReporting(true)},
    /* For members of a labeler's team: moderate the account straight through the moderation service (ModerateDialog). */
    {needsAccount: true, label: 'Moderate', hidden: !canModerate(), onSelect: () => setModerating(true)},
    'divider',
    {label: 'Copy at:// URI', onSelect: () => copy(`at://${props.profile.did}`, 'Copied to clipboard')},
    {label: 'Copy DID', onSelect: () => copy(props.profile.did, 'Copied to clipboard')},
  ]

  return (
    <>
      <Menu label="More options" items={items()} floating />
      <Dialog
        open={confirmBlock()}
        onClose={() => setConfirmBlock(false)}
        title="Block account?"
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
              void toggleBlock()
            }}
          >
            Block
          </button>
        </div>
      </Dialog>
      <Dialog
        open={confirmUmbraeBlock()}
        onClose={() => setConfirmUmbraeBlock(false)}
        title="Block in Umbrae?"
        description="They won’t see your Umbrae posts, groups or profile, and they’re taken out of your Umbrae groups and followers. You won’t see them in Zenith Social. The block stays in Umbrae, so it isn’t published on your public account, which means it doesn’t cover your public posts: they can still see, reply to, quote and mention those on Bluesky, though Zenith Social hides that from you."
      >
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={() => setConfirmUmbraeBlock(false)}>
            Cancel
          </button>
          <button
            type="button"
            class="btn danger"
            onClick={() => {
              setConfirmUmbraeBlock(false)
              void toggleUmbraeBlock()
            }}
          >
            Block
          </button>
        </div>
      </Dialog>
      <Dialog
        open={allowUmbraeBlock()}
        onClose={() => setAllowUmbraeBlock(false)}
        title="Allow Umbrae blocks?"
        description="Umbrae blocks need one more permission from your server. You’ll sign in again to allow it, then come back here."
      >
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={() => setAllowUmbraeBlock(false)}>
            Cancel
          </button>
          <button type="button" class="btn primary" aria-busy={allowing()} onClick={allowBlocks}>
            {allowing() ? 'Opening your server…' : 'Sign in again'}
          </button>
        </div>
      </Dialog>
      <Dialog
        open={confirmLoggedOut()}
        onClose={() => setConfirmLoggedOut(false)}
        title="Note about sharing"
        description="This profile is only visible to logged-in users. It won't be visible to people who aren't signed in."
      >
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={() => setConfirmLoggedOut(false)}>
            Cancel
          </button>
          <button
            type="button"
            class="btn primary"
            onClick={() => {
              setConfirmLoggedOut(false)
              shareLink()
            }}
          >
            Copy link
          </button>
        </div>
      </Dialog>
      <Show when={reporting()}>
        <ReportDialog subject={{type: 'account', did: props.profile.did}} label={`Report ${who()}`} open onClose={() => setReporting(false)} />
      </Show>
      <Show when={moderating()}>
        <ModerateDialog target={{did: props.profile.did}} label={`Moderate ${who()}`} onClose={() => setModerating(false)} />
      </Show>
      <Dialog
        open={exemptions()}
        onClose={() => setExemptions(false)}
        title="Label exemptions"
        description="What you’ve chosen not to apply to this account. Only you see the difference."
      >
        <Show when={exemptionsFor(props.profile.did).length} fallback={<p class="muted">No exemptions for this account.</p>}>
          <ul class="member-list">
            <For each={exemptionsFor(props.profile.did)}>{(item) => <ExemptionRow item={item} />}</For>
          </ul>
        </Show>
        <div class="dialog-actions">
          <button type="button" class="btn primary" onClick={() => setExemptions(false)}>
            Done
          </button>
        </div>
      </Dialog>
      <Show when={lists()}>
        <ListsDialog profile={props.profile} open onClose={() => setLists(false)} onChanged={props.onChanged} />
      </Show>
      <Show when={vouching()}>
        <VouchDialog profile={props.profile} onClose={() => setVouching(false)} />
      </Show>
    </>
  )
}

/** One exemption: what it ignores, and Apply again. */
function ExemptionRow(props: {item: KeptExemption}) {
  const {api} = useApp()
  const [busy, setBusy] = createSignal(false)
  const kind = props.item.exemption.kind
  const labeler = kind.kind === 'list' ? undefined : kind.labeler
  const [source] = createResource(() => labeler, (did) => api.profile(did).catch(() => undefined))
  const from = () => {
    const p = source.state === 'ready' ? source() : undefined
    return p?.displayName || (p?.handle ? `@${p.handle}` : 'its labeler')
  }
  const text = () => (kind.kind === 'label' ? `The “${kind.val}” label from ${from()}` : kind.kind === 'labeler' ? `All labels from ${from()}` : 'A mute list')
  return (
    <li class="member">
      <span class="member-name">{text()}</span>
      <button
        type="button"
        class="btn"
        aria-busy={busy()}
        disabled={busy()}
        onClick={() => {
          setBusy(true)
          unexempt(props.item.uri).then(
            () => showMessage('Applied again. It shows as things load again.'),
            (e) => {
              setBusy(false)
              showError(e instanceof Error ? e.message : String(e))
            },
          )
        }}
      >
        Apply again<span class="sr">: {text()}</span>
      </button>
    </li>
  )
}
