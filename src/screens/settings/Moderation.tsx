import {Client as LexClient} from '@atproto/lex'
import {canReveal} from '../../state/moderate'
import {asterButtonsSwitch, asterLabels, asterSwitch, modWords, revealButtonsSwitch, setAsterButtons, revealModeSwitch, setAster, setRevealButtons, setRevealMode} from '../../state/reveal-mode'
import {accountLabel} from '../../state/handles'
import {removeLabeler, setAdultContentEnabled, setContentLabelPref, setVerificationPrefs} from '@bsky/sdk'
import {A} from '@solidjs/router'
import {createResource, createSignal, For, onCleanup, Show} from 'solid-js'

import {isNonConfigurableModerationAuthority} from '#/state/session/additional-moderation-authorities'

import {Avatar} from '../../components/Avatar'
import {Dialog} from '../../components/Dialog'
import {GripDotsIcon} from '../../components/Icons'
import {Choice, Group, LinkRows, type LinkRowDef, PrefsStatus, SettingsPage, Toggle} from '../../components/settings'
import {bskyModerationLockFor, bskyModerationOn} from '../../horizon/bsky-moderation'
import {app} from '../../lexicons'
import {focusAfter} from '../../lib/focus'
import {profilePath} from '../../lib/paths'
import {accountPrefs, accountPrefsError, changeAccountPrefs} from '../../state/account-prefs'
import {useApp} from '../../state/api-context'
import {setLabelerOrder} from '../../state/labeler-subscription'
import {showError} from '../../state/interactions'
import {setSettings, settings} from '../../state/settings'
import type {ProfileBasic} from '../../types'

/*
 * Moderation: the tools, content filters (adult
 * content and the global labels), "Use Bluesky's moderation", and the
 * account's moderation services. Filters and services are the account's;
 * the Bluesky switch is this client's, per account.
 */

/** The global label strings (useGlobalLabelStrings) for the four adult labels. */
const ADULT_LABELS: Array<{id: string; name: string; description: string}> = [
  {id: 'porn', name: 'Adult Content', description: 'Explicit sexual images.'},
  {id: 'sexual', name: 'Sexually Suggestive', description: 'Does not include nudity.'},
  {id: 'graphic-media', name: 'Graphic Media', description: 'Explicit or potentially disturbing media.'},
  {id: 'nudity', name: 'Non-sexual Nudity', description: 'E.g. artistic nudes.'},
]

type Visibility = 'ignore' | 'warn' | 'hide'

/** The moderation tools that exist in this client so far. */
export const MODERATION_TOOLS: LinkRowDef[] = [
  {href: '/moderation/inbox', label: 'Moderation inbox'},
  {href: '/moderation/interaction-settings', label: 'Interaction settings'},
  {href: '/moderation/muted-words', label: 'Muted words & tags'},
  {href: '/moderation/modlists', label: 'Moderation lists'},
  {href: '/moderation/muted-accounts', label: 'Muted accounts'},
  {href: '/moderation/blocked-accounts', label: 'Blocked accounts'},
  {href: '/moderation/verification-settings', label: 'Verification settings'},
]

function ContentFilters() {
  const mod = () => accountPrefs()?.moderationPrefs
  const adult = () => !!mod()?.adultContentEnabled
  const setAdult = (enabled: boolean) =>
    void changeAccountPrefs(
      (p) => ({...p, moderationPrefs: {...p.moderationPrefs, adultContentEnabled: enabled}}),
      (pds) => pds.call(setAdultContentEnabled, enabled),
    ).catch(() => {})
  const setLabel = (key: string, value: Visibility) =>
    void changeAccountPrefs(
      (p) => ({...p, moderationPrefs: {...p.moderationPrefs, labels: {...p.moderationPrefs.labels, [key]: value}}}),
      (pds) => pds.call(setContentLabelPref, {key, value}),
    ).catch(() => {})
  return (
    <Group title="Content filters">
      <Toggle id="adult-content" label="Enable adult content" checked={adult()} onChange={setAdult} />
      <Show when={adult()}>
        <For each={ADULT_LABELS}>
          {(l) => (
            <Choice
              legend={l.name}
              description={l.description}
              name={`label-${l.id}`}
              value={(mod()?.labels[l.id] as Visibility | undefined) ?? 'warn'}
              options={[
                {value: 'hide', label: 'Hide'},
                {value: 'warn', label: 'Warn'},
                {value: 'ignore', label: 'Show'},
              ]}
              onChange={(v) => setLabel(l.id, v)}
            />
          )}
        </For>
      </Show>
    </Group>
  )
}

function BskyModerationSwitch() {
  const lock = () => bskyModerationLockFor(accountPrefs())
  const on = () => bskyModerationOn(accountPrefs())
  return (
    <div class="bsky-moderation">
      <Toggle
        id="bsky-moderation"
        label="Use Bluesky’s moderation"
        checked={on()}
        disabled={lock() !== null}
        describedBy={lock() !== null ? 'bsky-moderation-lock' : undefined}
        onChange={(v) => setSettings('bskyModerationOff', !v)}
        description="Bluesky’s moderation service labels and hides posts and accounts across the network. Turning it off stops its labels in Zenith Social for this account on this device. Posts Bluesky has taken down, and legal blocks where you live, still apply."
      />
      <Show when={lock() === 'underAge' || lock() === 'ageCheck'}>
        <p id="bsky-moderation-lock" class="muted setting-desc">
          Only adults can turn it off.
        </p>
      </Show>
      <Show when={lock() === 'noAge'}>
        <p id="bsky-moderation-lock" class="muted setting-desc">
          Only adults can turn it off. Add your birthdate in account settings to change it.
        </p>
      </Show>
    </div>
  )
}

export type LabelerView = {creator: ProfileBasic & {description?: string}}

function Labelers() {
  const {bridge} = useApp()
  const dids = () => accountPrefs()?.moderationPrefs?.labelers?.map((l) => l.did)
  const [labelers] = createResource(
    () => dids()?.join(' '),
    async () => {
      const list = dids() ?? []
      if (!list.length) return [] as LabelerView[]
      const res = await bridge.clients.appviewClient.call(app.bsky.labeler.getServices, {dids: list as never, detailed: false})
      return res.views as unknown as LabelerView[]
    },
  )
  const unavailable = () => {
    const found = new Set((labelers() ?? []).map((l) => l.creator.did))
    return (dids() ?? []).filter((d) => !found.has(d) && !LexClient.appLabelers.includes(d as never) && !isNonConfigurableModerationAuthority(d))
  }
  const [confirmCleanup, setConfirmCleanup] = createSignal(false)
  const cleanup = () => {
    const gone = unavailable()
    void (async () => {
      for (const did of gone) {
        await changeAccountPrefs(
          (p) => ({...p, moderationPrefs: {...p.moderationPrefs, labelers: p.moderationPrefs.labelers.filter((l) => l.did !== did)}}),
          (pds) => pds.call(removeLabeler, did as never),
        )
      }
    })().catch(() => {})
  }
  /*
   * Reordering (the order posts show labels in): a grip per labeler, dragged
   * or moved with the arrow keys. The list moves at once; the account's list
   * is written when a drag ends, or shortly after the last key press.
   */
  const [moving, setMoving] = createSignal<string[]>()
  const [dragging, setDragging] = createSignal<string>()
  const [said, setSaid] = createSignal('')
  let list: HTMLUListElement | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const order = () => moving() ?? dids() ?? []
  const shown = () => {
    const rank = new Map(order().map((d, i) => [d, i]))
    return [...(labelers() ?? [])].sort((a, b) => (rank.get(a.creator.did) ?? 1e9) - (rank.get(b.creator.did) ?? 1e9))
  }
  const nameOf = (did: string) => {
    const l = labelers()?.find((v) => v.creator.did === did)
    return l?.creator.displayName || accountLabel(did, l?.creator.handle)
  }
  const commit = () => {
    clearTimeout(timer)
    timer = undefined
    const next = moving()
    if (!next) return
    void setLabelerOrder(next)
      .catch(() => showError('Couldn’t save the new order.'))
      .finally(() => {
        if (moving() === next) setMoving(undefined)
      })
  }
  onCleanup(() => {
    if (timer) commit()
  })
  const moveTo = (did: string, to: number) => {
    const cur = order().filter((d) => shown().some((l) => l.creator.did === d))
    const from = cur.indexOf(did)
    if (from < 0 || to < 0 || to >= cur.length || to === from) return false
    cur.splice(from, 1)
    cur.splice(to, 0, did)
    /* Ones the list doesn't show (unavailable) keep their places after. */
    setMoving([...cur, ...order().filter((d) => !cur.includes(d))])
    return true
  }
  const place = (did: string) => shown().findIndex((l) => l.creator.did === did)
  const gripKeys = (e: KeyboardEvent, did: string) => {
    const i = place(did)
    const last = shown().length - 1
    const to = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? last : undefined
    if (to === undefined) return
    e.preventDefault()
    if (!moveTo(did, to)) return
    setSaid(`Moved ${nameOf(did)} to place ${to + 1} of ${last + 1}.`)
    clearTimeout(timer)
    timer = setTimeout(commit, 800)
    /* The grip keeps focus as its row moves. */
    queueMicrotask(() => list?.querySelector<HTMLElement>(`.labeler-grip[data-did="${did}"]`)?.focus())
  }
  /* The Move up / Move down buttons: a single press, no dragging (WCAG 2.5.7). Each press is written at once. */
  const step = (did: string, by: -1 | 1) => {
    const i = place(did)
    const to = i + by
    if (!moveTo(did, to)) return
    setSaid(`Moved ${nameOf(did)} to place ${to + 1} of ${shown().length}.`)
    commit()
    /* The button keeps focus as its row moves; at the end of the list, its other button. */
    const op = by < 0 ? 'up' : 'down'
    const other = by < 0 ? 'down' : 'up'
    queueMicrotask(() => {
      const row = list?.querySelector<HTMLElement>(`.labeler-item[data-did="${did}"]`)
      const at = place(did)
      const end = by < 0 ? at === 0 : at === shown().length - 1
      row?.querySelector<HTMLElement>(`[data-op="${end ? other : op}"]`)?.focus()
    })
  }
  const gripDown = (e: PointerEvent, did: string) => {
    if (e.button !== 0) return
    e.preventDefault()
    /* On the window: moving the row moves the grip in the page, which drops a pointer capture. */
    const id = e.pointerId
    setDragging(did)
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.labeler-item')
      const to = over ? place(over.dataset.did!) : -1
      if (to >= 0) moveTo(did, to)
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setDragging(undefined)
      setSaid(`${nameOf(did)} is at place ${place(did) + 1} of ${shown().length}.`)
      commit()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  return (
    <>
      <Show when={!labelers.loading && unavailable().length > 0}>
        <div class="setting-tip setting-tip-row">
          <span>Some moderation services in your list are no longer available.</span>
          <button type="button" class="btn" onClick={() => setConfirmCleanup(true)}>
            Remove
          </button>
        </div>
      </Show>
      {/* Removing them asks first (Cancel first, so it has focus). */}
      <Dialog
        open={confirmCleanup()}
        onClose={() => setConfirmCleanup(false)}
        title="Remove unavailable services?"
        description={`${unavailable().length === 1 ? 'The moderation service that is' : `The ${unavailable().length} moderation services that are`} no longer available will leave your list.`}
      >
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={() => setConfirmCleanup(false)}>
            Cancel
          </button>
          <button
            type="button"
            class="btn danger"
            onClick={() => {
              setConfirmCleanup(false)
              /* The notice and its button go: to the first labeler instead. */
              focusAfter(() => list?.querySelector<HTMLElement>('.labeler-item a, .labeler-item button'))
              cleanup()
            }}
          >
            Remove
          </button>
        </div>
      </Dialog>
      <Show when={!labelers.error} fallback={<p class="muted">We were unable to load your configured labelers at this time.</p>}>
        <Show when={!labelers.loading} fallback={<p class="muted" role="status">Loading…</p>}>
          <Show when={shown().length > 1}>
            <p class="muted setting-desc" id="labelers-order-hint">
              Posts show labels in this order. Move a labeler with its ↑ and ↓ buttons, or drag the dots (on the dots, the arrow keys move it too).
            </p>
          </Show>
          <span class="sr" role="status">
            {said()}
          </span>
          <ul class="labelers" ref={list} aria-describedby={shown().length > 1 ? 'labelers-order-hint' : undefined}>
            <For each={shown()}>
              {(l, i) => (
                <li class="labeler-item" data-did={l.creator.did} classList={{dragging: dragging() === l.creator.did}}>
                  <Show when={shown().length > 1}>
                    <button
                      type="button"
                      class="labeler-grip"
                      data-did={l.creator.did}
                      aria-label={`Reorder ${nameOf(l.creator.did)}, place ${i() + 1} of ${shown().length}`}
                      aria-describedby="labelers-order-hint"
                      title="Drag to reorder"
                      onPointerDown={(e) => gripDown(e, l.creator.did)}
                      onKeyDown={(e) => gripKeys(e, l.creator.did)}
                    >
                      <GripDotsIcon />
                    </button>
                  </Show>
                  <A href={profilePath(l.creator.handle || l.creator.did)} class="labeler">
                    <Avatar profile={l.creator} size={40} />
                    <span class="labeler-text">
                      <b>{l.creator.displayName || l.creator.handle}</b>
                      <span class="muted">{l.creator.description || `@${l.creator.handle}`}</span>
                      <Show when={isNonConfigurableModerationAuthority(l.creator.did)}>
                        <span class="muted">Required in your region</span>
                      </Show>
                    </span>
                  </A>
                  <Show when={shown().length > 1}>
                    <span class="labeler-moves">
                      <button
                        type="button"
                        class="btn"
                        data-op="up"
                        aria-disabled={i() === 0 ? 'true' : undefined}
                        aria-label={`Move ${nameOf(l.creator.did)} up`}
                        onClick={() => i() > 0 && step(l.creator.did, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        class="btn"
                        data-op="down"
                        aria-disabled={i() === shown().length - 1 ? 'true' : undefined}
                        aria-label={`Move ${nameOf(l.creator.did)} down`}
                        onClick={() => i() < shown().length - 1 && step(l.creator.did, 1)}
                      >
                        ↓
                      </button>
                    </span>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
    </>
  )
}

export function ModerationSettings() {
  return (
    <SettingsPage title="Moderation">
      <PrefsStatus loading={!accountPrefs()} error={accountPrefsError()} />
      <Group title="Moderation tools">
        <LinkRows label="Moderation tools" rows={MODERATION_TOOLS} />
      </Group>
      {/* Aster: only for members of the moderation team set on Cairn-Mod, named by its settings. The same switch as the thread menu's. */}
      <Show when={asterLabels()}>
        {(labels) => (
          <Group title="Reveal">
            <Toggle
              id="aster"
              label={`Full: ${labels().setting}`}
              description="Threads, profiles and quotes show in full, as though there were no blocks. Posts shown this way are read-only. It stays on until you turn it off. Turning it on turns Buttons off."
              checked={asterSwitch()}
              onChange={(v) => setAster(v)}
            />
            <Toggle
              id="aster-buttons"
              label={`Buttons: ${labels().action}, one post at a time`}
              description="Blocked posts stay as placeholders, so you can see where a block is, and each has its own button to show that post, read-only. It stays on until you turn it off. Turning it on turns Full off."
              checked={asterButtonsSwitch()}
              onChange={(v) => setAsterButtons(v)}
            />
          </Group>
        )}
      </Show>
      {/* Reveal (Cairn-Mod): only for holders of the moderation service's reveal role. Two ways to use it, one at a time: Full or Buttons. */}
      <Show when={canReveal()}>
        <Group title={modWords().action}>
          <Toggle
            id="reveal-mode"
            label="Full: ignore blocks while moderating"
            description="Threads, blocked profiles and quotes show as though there were no blocks, read-only, so you can moderate without going around a block another way. Only you see this, and it stays on until you turn it off. Turning it on turns Buttons off."
            checked={revealModeSwitch()}
            onChange={(v) => setRevealMode(v)}
          />
          <Toggle
            id="reveal-buttons"
            label="Buttons: reveal blocked posts one at a time"
            description="Blocked posts stay as placeholders, so you can see where a block is, and each has its own Reveal button to show that post, read-only. Only you see this, and it stays on until you turn it off. Turning it on turns Full off."
            checked={revealButtonsSwitch()}
            onChange={(v) => setRevealButtons(v)}
          />
        </Group>
      </Show>
      <Show when={accountPrefs()}>
        <ContentFilters />
        <Group title="Advanced">
          <BskyModerationSwitch />
          <Labelers />
        </Group>
      </Show>
    </SettingsPage>
  )
}

export function VerificationSettings() {
  const hide = () => !!accountPrefs()?.verificationPrefs?.hideBadges
  const setHide = (hideBadges: boolean) =>
    void changeAccountPrefs(
      (p) => ({...p, verificationPrefs: {...p.verificationPrefs, hideBadges}}),
      (pds) => pds.call(setVerificationPrefs, {...(accountPrefs()?.verificationPrefs ?? {}), hideBadges} as never),
    ).catch(() => {})
  return (
    <SettingsPage title="Verification settings" back={{href: '/moderation', label: 'Moderation'}}>
      <p class="setting-tip">Verifications on Bluesky work differently than on other platforms.</p>
      <PrefsStatus loading={!accountPrefs()} error={accountPrefsError()} />
      <Show when={accountPrefs()}>
        <Group title="Badges">
          <Toggle id="hide-badges" label="Hide verification badges" checked={hide()} onChange={setHide} />
        </Group>
      </Show>
    </SettingsPage>
  )
}
