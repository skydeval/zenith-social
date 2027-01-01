import {useNavigate} from '@solidjs/router'
import {createResource, createSignal, Show} from 'solid-js'

import {listPrismSubscriptions, putBlueskySubscription, putPrismSubscription} from '#/horizon/private/activity-subscriptions/api'
import {ACTIVITY_FEATURE} from '#/horizon/private/activity-subscriptions/common'
import {isNotedRestored, readRestored} from '#/horizon/refract/marker'
import {servesFeature} from '#/horizon/routing/features'

import {chat} from '../lexicons'
import {bellAllowed, type Flags, nextFlags, OFF} from '../lib/activity'
import {noteFiltersChanged} from '../lib/app-push'
import {displayName} from '../lib/paths'
import {useApp} from '../state/api-context'
import {showError, showMessage} from '../state/interactions'
import {setSettings, settings} from '../state/settings'
import type {ProfileDetailed} from '../types'
import {Dialog} from './Dialog'
import {BellIcon, ChatIcon} from './Icons'
import {isGuest, needAccount} from '../state/guest'
import {putPrismBell, readPrismBell} from '../lib/prism-bell'

/*
 * The profile header's round buttons: the post-alerts bell
 * (when the account allows it) and Message (when you can chat with them).
 */
/** `bellOnly`: just the bell, for a list of the accounts you get alerts for (no Message, no follow check). */
export function ProfileActions(props: {profile: ProfileDetailed; bellOnly?: boolean}) {
  const {bridge} = useApp()
  const navigate = useNavigate()
  const c = bridge.clients
  const [bell, setBell] = createSignal(false)
  const kryphShown = () => !!bridge.source() && servesFeature(ACTIVITY_FEATURE, c.did)
  /*
   * One Posts box and one Replies box, for every kind of post: the bell is
   * saved to each place that sends alerts of them, with the same ticks.
   * - Their public posts: Bluesky, or prism for an account Bluesky withholds
   *   (served by prism), since Bluesky never tells you of its posts.
   * - Their kryphocron posts: prism, where it serves them.
   */
  const viaPrism = () => kryphShown() && (!!readRestored(props.profile) || isNotedRestored(props.profile.did))
  const [pubSaved, setPubSaved] = createSignal<Flags>()
  const [kryphSaved, setKryphSaved] = createSignal<Flags>()
  /* Your prism-kept public bell for a withheld account. */
  const [prismPub] = createResource(
    () => (viaPrism() ? props.profile.did : undefined),
    (subject) => readPrismBell(c.pdsClient, subject),
  )
  /* Your kryphocron subscription to them, from prism's list (a few pages at most). */
  const [kryph] = createResource(
    () => (kryphShown() ? props.profile.did : undefined),
    async (subject) => {
      let cursor: string | undefined
      for (let i = 0; i < 10; i++) {
        const page = await listPrismSubscriptions(c.prismClient, {limit: 100, cursor})
        const row = page.rows.find((r) => r.subject === subject)
        if (row) return row.flags
        if (!page.cursor) break
        cursor = page.cursor
      }
      return OFF
    },
  )
  const pub = (): Flags =>
    pubSaved() ??
    (viaPrism()
      ? ((prismPub.error ? undefined : prismPub()) ?? OFF)
      : ((props.profile.viewer as {activitySubscription?: Flags} | undefined)?.activitySubscription ?? OFF))
  const kryphFlags = (): Flags => kryphSaved() ?? (kryph.error ? undefined : kryph()) ?? OFF
  /* What the boxes show: a kind is ticked when any place has it on (a save makes them match). */
  const shown = (): Flags => (kryphShown() ? {post: pub().post || kryphFlags().post, reply: pub().reply || kryphFlags().reply} : pub())
  const ringing = () => shown().post || shown().reply
  /* Kept in settings (synced through prism), so the phone's post alerts take in their public posts too. */
  const noteRefractBell = (on: boolean) => {
    const did = props.profile.did
    const had = settings.refractBells.includes(did)
    if (on && !had) setSettings('refractBells', [...settings.refractBells, did])
    if (!on && had) setSettings('refractBells', settings.refractBells.filter((d) => d !== did))
  }
  const same = (a: Flags, b: Flags) => a.post === b.post && a.reply === b.reply
  const putPub = (f: Flags) => (viaPrism() ? putPrismBell(c.pdsClient, props.profile.did, f) : putBlueskySubscription(c.appviewClient, props.profile.did, f))
  const save = (next: Flags) => {
    const beforePub = pub()
    const beforeK = kryphFlags()
    const wasOn = ringing()
    const anyOn = next.post || next.reply
    const withheld = viaPrism()
    const changedPub = !same(beforePub, next)
    const changedK = kryphShown() && !same(beforeK, next)
    setBell(false)
    if (changedPub) setPubSaved(next)
    if (changedK) setKryphSaved(next)
    const pubWrite = changedPub ? putPub(next).then(() => true) : Promise.resolve(false)
    const kWrite = changedK ? putPrismSubscription(c.prismClient, props.profile.did, next).then(() => true) : Promise.resolve(false)
    void Promise.allSettled([pubWrite, kWrite]).then(([p, k]) => {
      if (p.status === 'fulfilled' && k.status === 'fulfilled') {
        if (withheld) noteRefractBell(anyOn)
        /* The phone's post alerts follow (the push service is sent the new list). */
        if (changedPub) noteFiltersChanged()
        showMessage(!anyOn ? `You will no longer receive notifications for @${props.profile.handle}` : !wasOn ? `You'll start receiving notifications for @${props.profile.handle}!` : 'Changes saved')
        return
      }
      /* One place refused: put the other back, so the two never disagree. */
      if (p.status === 'fulfilled' && p.value) void putPub(beforePub).catch(() => undefined)
      if (k.status === 'fulfilled' && k.value) void putPrismSubscription(c.prismClient, props.profile.did, beforeK).catch(() => undefined)
      setPubSaved(beforePub)
      setKryphSaved(beforeK)
      showError('Could not save changes')
    })
  }

  const [availability] = createResource(
    /* Signed out there's no one to message as. */
    () => (props.bellOnly || isGuest() ? undefined : props.profile.did),
    async (did) =>
      (await bridge.chatClient.call(chat.bsky.convo.getConvoAvailability, {members: [did]} as never)) as unknown as {canChat: boolean; convo?: {id: string}},
  )
  const message = async () => {
    const a = availability()
    if (!a?.canChat) return
    try {
      const id = a.convo?.id ?? ((await bridge.chatClient.call(chat.bsky.convo.getConvoForMembers, {members: [props.profile.did]} as never)) as unknown as {convo: {id: string}}).convo.id
      navigate(`/messages/${encodeURIComponent(id)}`)
    } catch {
      showError('Failed to create conversation')
    }
  }

  return (
    <>
      <Show when={props.bellOnly || bellAllowed(props.profile)}>
        <button
          type="button"
          class="btn round-btn"
          classList={{active: ringing()}}
          aria-label={`Notifications for ${displayName(props.profile)}’s activity: ${ringing() ? 'on' : 'off'}`}
          aria-haspopup="dialog"
          onClick={() => needAccount() && setBell(true)}
        >
          <BellIcon />
        </button>
      </Show>
      <Show when={!props.bellOnly && !availability.error && availability()?.canChat}>
        <button type="button" class="btn round-btn" aria-label={`Message ${props.profile.handle}`} onClick={() => void message()}>
          <ChatIcon />
        </button>
      </Show>
      <Show when={bell()}>
        <BellDialog
          profile={props.profile}
          initial={shown()}
          stored={kryphShown() ? [pub(), kryphFlags()] : [pub()]}
          alsoKryphocron={kryphShown()}
          onClose={() => setBell(false)}
          onSave={save}
        />
      </Show>
    </>
  )
}

function BellDialog(props: {profile: ProfileDetailed; initial: Flags; stored: Flags[]; alsoKryphocron?: boolean; onClose: () => void; onSave: (next: Flags) => void}) {
  const [pick, setPick] = createSignal(props.initial)
  /* Savable when it differs from any place it's saved in (so a save also brings them into line). */
  const dirty = () => props.stored.some((f) => f.post !== pick().post || f.reply !== pick().reply)
  const anyOn = () => pick().post || pick().reply
  return (
    <Dialog open onClose={props.onClose} title="Keep me posted" description={`Get notified of ${displayName(props.profile)}’s activity`}>
      <fieldset class="bell-group" aria-describedby={props.alsoKryphocron ? 'bell-note' : undefined}>
        <legend class="sr">Subscribe to account activity</legend>
        <label class="check">
          <input type="checkbox" checked={pick().post} onChange={(e) => setPick((o) => nextFlags(o, {post: e.currentTarget.checked}))} />
          <span>Posts</span>
        </label>
        <label class="check">
          <input type="checkbox" checked={pick().reply} onChange={(e) => setPick((o) => nextFlags(o, {reply: e.currentTarget.checked}))} />
          <span>Replies</span>
        </label>
        <Show when={props.alsoKryphocron}>
          <p class="bell-note" id="bell-note">
            Their kryphocron and Umbrae posts and replies too.
          </p>
        </Show>
      </fieldset>
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button
          type="button"
          class="btn"
          classList={{primary: dirty() && anyOn(), danger: dirty() && !anyOn()}}
          disabled={!dirty()}
          onClick={() => props.onSave(pick())}
        >
          Save changes
        </button>
      </div>
    </Dialog>
  )
}
