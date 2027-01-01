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
  const [publicOn, setPublicOn] = createSignal<Flags>()
  const [kryphOn, setKryphOn] = createSignal<Flags>()
  const kryphShown = () => !!bridge.source() && servesFeature(ACTIVITY_FEATURE, c.did)
  /*
   * An account Bluesky withholds (served by prism): Bluesky won't tell you of
   * its posts, so its bell is kept at prism, which does. Prism keeps one
   * setting per account, for its public and kryphocron posts alike, so the
   * dialog shows Posts and Replies only.
   */
  const viaPrism = () => kryphShown() && (!!readRestored(props.profile) || isNotedRestored(props.profile.did))
  const pub = () =>
    publicOn() ?? (viaPrism() ? kryphFlags() : ((props.profile.viewer as {activitySubscription?: Flags} | undefined)?.activitySubscription ?? OFF))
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
  const kryphFlags = () => kryphOn() ?? (kryph.error ? undefined : kryph()) ?? OFF
  const ringing = () => pub().post || pub().reply || kryphFlags().post || kryphFlags().reply
  /* Kept in settings (synced through prism), so the phone's post alerts take in their public posts too. */
  const noteRefractBell = (on: boolean) => {
    const did = props.profile.did
    const had = settings.refractBells.includes(did)
    if (on && !had) setSettings('refractBells', [...settings.refractBells, did])
    if (!on && had) setSettings('refractBells', settings.refractBells.filter((d) => d !== did))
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
          initial={pub()}
          kryph={kryphShown() && !viaPrism() ? kryphFlags() : undefined}
          alsoKryphocron={viaPrism()}
          onClose={() => setBell(false)}
          onSave={(nextPub, nextKryph) => {
            if (viaPrism()) {
              const before = pub()
              const wasOn = before.post || before.reply
              const anyOn = nextPub.post || nextPub.reply
              setBell(false)
              setPublicOn(nextPub)
              setKryphOn(nextPub)
              void putPrismSubscription(c.prismClient, props.profile.did, nextPub).then(
                () => {
                  noteRefractBell(anyOn)
                  noteFiltersChanged()
                  showMessage(!anyOn ? `You will no longer receive notifications for @${props.profile.handle}` : !wasOn ? `You'll start receiving notifications for @${props.profile.handle}!` : 'Changes saved')
                },
                () => {
                  setPublicOn(undefined)
                  setKryphOn(undefined)
                  showError('Could not save changes')
                },
              )
              return
            }
            const before = pub()
            const beforeK = kryphFlags()
            const changedPub = before.post !== nextPub.post || before.reply !== nextPub.reply
            const changedK = !!nextKryph && (beforeK.post !== nextKryph.post || beforeK.reply !== nextKryph.reply)
            setBell(false)
            if (changedPub) setPublicOn(nextPub)
            if (changedK) setKryphOn(nextKryph)
            const anyOn = nextPub.post || nextPub.reply || !!(nextKryph?.post || nextKryph?.reply)
            const wasOn = before.post || before.reply || beforeK.post || beforeK.reply
            const writes: Promise<unknown>[] = []
            if (changedPub) writes.push(putBlueskySubscription(c.appviewClient, props.profile.did, nextPub))
            if (changedK) writes.push(putPrismSubscription(c.prismClient, props.profile.did, nextKryph!))
            void Promise.all(writes).then(
              () => {
                /* The phone's post alerts follow (the push service is sent the new list). */
                if (changedPub) noteFiltersChanged()
                showMessage(
                  !anyOn
                    ? `You will no longer receive notifications for @${props.profile.handle}`
                    : !wasOn
                      ? `You'll start receiving notifications for @${props.profile.handle}!`
                      : 'Changes saved',
                )
              },
              () => {
                setPublicOn(before)
                setKryphOn(beforeK)
                showError('Could not save changes')
              },
            )
          }}
        />
      </Show>
    </>
  )
}

function BellDialog(props: {profile: ProfileDetailed; initial: Flags; kryph?: Flags; alsoKryphocron?: boolean; onClose: () => void; onSave: (pub: Flags, kryph?: Flags) => void}) {
  const [pub, setPub] = createSignal(props.initial)
  const [kryph, setKryph] = createSignal(props.kryph ?? OFF)
  const dirty = () =>
    pub().post !== props.initial.post ||
    pub().reply !== props.initial.reply ||
    (!!props.kryph && (kryph().post !== props.kryph.post || kryph().reply !== props.kryph.reply))
  const anyOn = () => pub().post || pub().reply || (!!props.kryph && (kryph().post || kryph().reply))
  return (
    <Dialog open onClose={props.onClose} title="Keep me posted" description={`Get notified of ${displayName(props.profile)}’s activity`}>
      <fieldset class="bell-group">
        <legend class="sr">Subscribe to account activity</legend>
        <label class="check">
          <input type="checkbox" checked={pub().post} onChange={(e) => setPub((o) => nextFlags(o, {post: e.currentTarget.checked}))} />
          <span>Posts</span>
        </label>
        <label class="check">
          <input type="checkbox" checked={pub().reply} onChange={(e) => setPub((o) => nextFlags(o, {reply: e.currentTarget.checked}))} />
          <span>Replies</span>
        </label>
        <Show when={props.alsoKryphocron}>
          <p class="bell-note">Their kryphocron posts and replies too.</p>
        </Show>
      </fieldset>
      <Show when={props.kryph}>
        <fieldset class="bell-group">
          <legend>Kryphocron</legend>
          <label class="check">
            <input type="checkbox" checked={kryph().post} onChange={(e) => setKryph((o) => nextFlags(o, {post: e.currentTarget.checked}))} />
            <span>Kryphocron posts</span>
          </label>
          <label class="check">
            <input type="checkbox" checked={kryph().reply} onChange={(e) => setKryph((o) => nextFlags(o, {reply: e.currentTarget.checked}))} />
            <span>Kryphocron replies</span>
          </label>
        </fieldset>
      </Show>
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button
          type="button"
          class="btn"
          classList={{primary: dirty() && anyOn(), danger: dirty() && !anyOn()}}
          disabled={!dirty()}
          onClick={() => props.onSave(pub(), props.kryph ? kryph() : undefined)}
        >
          Save changes
        </button>
      </div>
    </Dialog>
  )
}
