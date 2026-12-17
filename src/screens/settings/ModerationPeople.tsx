import {type AtUriString, type DidString} from '@atproto/syntax'
import {addMutedWord, blockActor, muteActor, removeMutedWord, unblockActor, unmuteActor, updateMutedWord} from '@bsky/sdk'
import {sanitizeMutedWordValue} from '@bsky/sdk/utils'
import {createSignal, For, Show} from 'solid-js'

import {forgetBlock} from '#/horizon/blocks/state'
import {withAccountMuteNoted} from '#/horizon/mutes/track'

import {PeopleList} from '../../components/PeopleList'
import {Choice, Group, PrefsStatus, SettingsPage, Toggle} from '../../components/settings'
import {app} from '../../lexicons'
import {displayName} from '../../lib/paths'
import {focusAfter, neighbourOf} from '../../lib/focus'
import {type Duration, expiryFor} from '../../lib/settings-edits'
import {accountPrefs, accountPrefsError, changeAccountPrefs, loadAccountPrefs} from '../../state/account-prefs'
import {useApp} from '../../state/api-context'
import {showError} from '../../state/interactions'
import type {ProfileDetailed} from '../../types'
import {noteFiltersChanged} from '../../lib/app-push'

/*
 * Muted words and tags, muted accounts and blocked accounts.
 * Mutes go through the shared mute tracker so the device's mute copy changes at
 * once; an unblock tells Horizon's block state.
 */
const BACK = {href: '/moderation', label: 'Moderation'}

type MutedWord = {id?: string; value: string; targets: string[]; actorTarget?: string; expiresAt?: string}

function describeExpiry(w: MutedWord): string | undefined {
  if (!w.expiresAt) return undefined
  const ms = new Date(w.expiresAt).getTime() - Date.now()
  if (ms <= 0) return 'Expired'
  const hours = Math.round(ms / 3_600_000)
  if (hours < 48) return `Expires in ${hours} ${hours === 1 ? 'hour' : 'hours'}`
  return `Expires in ${Math.round(hours / 24)} days`
}

export function MutedWordsSettings() {
  const {bridge} = useApp()
  const [field, setField] = createSignal('')
  const [tagsOnly, setTagsOnly] = createSignal<'content' | 'tags'>('content')
  const [duration, setDuration] = createSignal<Duration>('forever')
  const [excludeFollowing, setExcludeFollowing] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const words = () => [...((accountPrefs()?.moderationPrefs.mutedWords ?? []) as MutedWord[])].reverse()

  /* Read back after each change, so new words get their ids from the server. */
  const settle = () => void loadAccountPrefs(bridge.clients.pdsClient).catch(() => {})

  const add = (e: Event) => {
    e.preventDefault()
    const value = sanitizeMutedWordValue(field())
    if (!value) {
      setField('')
      setError('Please enter a valid word, tag, or phrase to mute')
      return
    }
    setError(undefined)
    const word = {
      value: field(),
      targets: tagsOnly() === 'tags' ? ['tag'] : ['tag', 'content'],
      actorTarget: excludeFollowing() ? 'exclude-following' : 'all',
      expiresAt: expiryFor(duration()),
    }
    setField('')
    void changeAccountPrefs(
      (p) => ({
        ...p,
        moderationPrefs: {...p.moderationPrefs, mutedWords: [...p.moderationPrefs.mutedWords, {...word, value} as never]},
      }),
      (pds) => pds.call(addMutedWord, word as never),
    )
      .then(settle)
      .then(noteFiltersChanged)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
  }

  const remove = (w: MutedWord, row: Element | null) => {
    if (!confirm(`This will delete "${w.value}" from your muted words. You can always add it back later.`)) return
    /* The next word's Remove (or the one before), else the word field. */
    focusAfter([neighbourOf(row, '.muted-word-remove'), '#muted-word'])
    void changeAccountPrefs(
      (p) => ({...p, moderationPrefs: {...p.moderationPrefs, mutedWords: p.moderationPrefs.mutedWords.filter((m) => m !== (w as never) && (m.id ?? m.value) !== (w.id ?? w.value))}}),
      (pds) => pds.call(removeMutedWord, w as never),
    ).then(noteFiltersChanged, () => {})
  }

  const renew = (w: MutedWord, d: Duration) => {
    const next = {...w, expiresAt: expiryFor(d)}
    void changeAccountPrefs(
      (p) => ({...p, moderationPrefs: {...p.moderationPrefs, mutedWords: p.moderationPrefs.mutedWords.map((m) => ((m.id ?? m.value) === (w.id ?? w.value) ? (next as never) : m))}}),
      (pds) => pds.call(updateMutedWord, next as never),
    ).then(noteFiltersChanged, () => {})
  }

  return (
    <SettingsPage title="Muted words and tags" back={BACK}>
      <Group
        title="Add muted words and tags"
        description="Posts can be muted based on their text, their tags, or both. We recommend avoiding common words that appear in many posts, since it can result in no posts being shown."
      >
        <form class="muted-word-form" onSubmit={add}>
          <label for="muted-word" class="field-label">
            Enter a word or tag
          </label>
          <input
            id="muted-word"
            class="input"
            value={field()}
            onInput={(e) => setField(e.currentTarget.value)}
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            aria-invalid={!!error()}
            aria-describedby={error() ? 'muted-word-error' : undefined}
          />
          <Show when={error()}>
            <p id="muted-word-error" class="setting-error-inline" role="alert">
              {error()}
            </p>
          </Show>
          <Choice
            legend="Duration"
            name="mute-duration"
            value={duration()}
            options={[
              {value: 'forever', label: 'Forever'},
              {value: '24_hours', label: '24 hours'},
              {value: '7_days', label: '7 days'},
              {value: '30_days', label: '30 days'},
            ]}
            onChange={setDuration}
          />
          <Choice
            legend="Mute in"
            name="mute-in"
            value={tagsOnly()}
            options={[
              {value: 'content', label: 'Text & tags'},
              {value: 'tags', label: 'Tags only'},
            ]}
            onChange={setTagsOnly}
          />
          <Toggle id="mute-exclude-following" label="Exclude users you follow" checked={excludeFollowing()} onChange={setExcludeFollowing} />
          <button type="submit" class="btn primary">
            Add
          </button>
        </form>
      </Group>
      <Group title="Your muted words">
        <PrefsStatus loading={!accountPrefs()} error={accountPrefsError()} />
        <Show when={accountPrefs()}>
          <Show when={words().length} fallback={<p class="muted">You haven't muted any words or tags yet</p>}>
            <ul class="muted-words">
              <For each={words()}>
                {(w) => {
                  const expiry = () => describeExpiry(w)
                  const [renewTo, setRenewTo] = createSignal<Duration | ''>('')
                  const renewId = `renew-${w.id ?? w.value}`
                  return (
                    <li class="muted-word" data-word={w.id ?? w.value}>
                      <span class="muted-word-text">
                        <b>{w.value}</b>
                        <span class="muted"> in {w.targets.includes('content') ? 'text & tags' : 'tags'}</span>
                        <Show when={expiry() || w.actorTarget === 'exclude-following'}>
                          <span class="muted-word-meta">
                            {[expiry(), w.actorTarget === 'exclude-following' ? 'Excludes users you follow' : undefined].filter(Boolean).join(' · ')}
                          </span>
                        </Show>
                      </span>
                      <Show when={expiry() === 'Expired'}>
                        <label class="sr" for={renewId}>
                          Renew mute word {w.value}
                        </label>
                        {/* Choosing only picks; Renew applies it, so arrow keys over the list change nothing. */}
                        <select id={renewId} class="select" value={renewTo()} onChange={(e) => setRenewTo(e.currentTarget.value as Duration | '')}>
                          <option value="">Renew…</option>
                          <option value="24_hours">24 hours</option>
                          <option value="7_days">7 days</option>
                          <option value="30_days">30 days</option>
                          <option value="forever">Forever</option>
                        </select>
                        <button
                          type="button"
                          class="btn"
                          aria-disabled={renewTo() ? undefined : 'true'}
                          onClick={(e) => {
                            const v = renewTo()
                            if (!v) return
                            /* The renewed word's row is redrawn without these controls: focus its Remove. */
                            const list = e.currentTarget.closest('ul')
                            const key = w.id ?? w.value
                            focusAfter([
                              () => [...(list?.querySelectorAll<HTMLElement>('li.muted-word') ?? [])].find((li) => li.dataset.word === key)?.querySelector('.muted-word-remove'),
                              '#muted-word',
                            ])
                            renew(w, v)
                          }}
                        >
                          Renew<span class="sr"> mute word {w.value}</span>
                        </button>
                      </Show>
                      <button
                        type="button"
                        class="btn muted-word-remove"
                        onClick={(e) => remove(w, e.currentTarget.closest('li'))}
                        aria-label={`Remove mute word ${w.value} from your list`}
                      >
                        Remove
                      </button>
                    </li>
                  )
                }}
              </For>
            </ul>
          </Show>
        </Show>
      </Group>
    </SettingsPage>
  )
}

/* ---------- Muted and blocked accounts ---------- */

export function MutedAccounts() {
  const {bridge} = useApp()
  const c = bridge.clients
  const [unmuted, setUnmuted] = createSignal(new Set<string>(), {equals: false})
  const [busy, setBusy] = createSignal(new Set<string>(), {equals: false})
  const toggle = async (p: ProfileDetailed) => {
    if (busy().has(p.did)) return
    const mute = unmuted().has(p.did)
    setBusy((s) => (s.add(p.did), s))
    try {
      await withAccountMuteNoted(p.did as DidString, mute, () =>
        c.appviewClient.call(mute ? muteActor : unmuteActor, {actor: p.did as DidString}),
      )
      setUnmuted((s) => (mute ? s.delete(p.did) : s.add(p.did), s))
    } catch {
      /* Left as it was; the button still shows the real state. Say so. */
      showError(`Couldn’t ${mute ? 'mute' : 'unmute'} ${displayName(p)}. Try again.`)
    } finally {
      setBusy((s) => (s.delete(p.did), s))
    }
  }
  return (
    <SettingsPage title="Muted accounts" back={BACK}>
      <p class="setting-tip">
        Muted accounts have their posts removed from your feed and from your notifications. Mutes are completely private.
      </p>
      <PeopleList
        label="Muted accounts"
        empty="You have not muted any accounts yet. To mute an account, go to their profile and select “Mute account” from the menu on their account."
        load={async (cursor) => {
          const res = await c.appviewClient.call(app.bsky.graph.getMutes, {limit: 50, cursor} as never)
          return {items: (res as unknown as {mutes: ProfileDetailed[]}).mutes, cursor: (res as {cursor?: string}).cursor}
        }}
        action={(p) => (
          <button type="button" class="btn" aria-disabled={busy().has(p.did) ? 'true' : undefined} onClick={() => void toggle(p)}>
            {unmuted().has(p.did) ? 'Mute' : 'Unmute'}
            <span class="sr"> {displayName(p)}</span>
          </button>
        )}
      />
    </SettingsPage>
  )
}

export function BlockedAccounts() {
  const {bridge} = useApp()
  const c = bridge.clients
  /* did → the block record, or null once unblocked here. */
  const [blocks, setBlocks] = createSignal(new Map<string, string | null>(), {equals: false})
  const [busy, setBusy] = createSignal(new Set<string>(), {equals: false})
  const blockUri = (p: ProfileDetailed) => (blocks().has(p.did) ? blocks().get(p.did) : p.viewer?.blocking) ?? null
  const toggle = async (p: ProfileDetailed) => {
    if (busy().has(p.did)) return
    const current = blockUri(p)
    setBusy((s) => (s.add(p.did), s))
    try {
      if (current) {
        /* prism's cached copy of this block no longer applies. */
        forgetBlock(c.did, p.did)
        await c.pdsClient.call(unblockActor, current as AtUriString)
        setBlocks((m) => (m.set(p.did, null), m))
      } else {
        const res = (await c.pdsClient.call(blockActor, {did: p.did as DidString})) as {uri?: string} | undefined
        setBlocks((m) => (m.set(p.did, res?.uri ?? 'pending'), m))
      }
      noteFiltersChanged()
    } catch {
      /* Left as it was. Say so. */
      showError(`Couldn’t ${current ? 'unblock' : 'block'} ${displayName(p)}. Try again.`)
    } finally {
      setBusy((s) => (s.delete(p.did), s))
    }
  }
  return (
    <SettingsPage title="Blocked accounts" back={BACK}>
      <p class="setting-tip">
        Blocked accounts cannot reply in your threads, mention you, or otherwise interact with you. You will not see their content and they will be prevented from seeing yours.
      </p>
      <PeopleList
        label="Blocked accounts"
        empty="You have not blocked any accounts yet. To block an account, go to their profile and select “Block account” from the menu on their account."
        load={async (cursor) => {
          const res = await c.appviewClient.call(app.bsky.graph.getBlocks, {limit: 50, cursor} as never)
          return {items: (res as unknown as {blocks: ProfileDetailed[]}).blocks, cursor: (res as {cursor?: string}).cursor}
        }}
        action={(p) => (
          <button type="button" class="btn" aria-disabled={busy().has(p.did) ? 'true' : undefined} onClick={() => void toggle(p)}>
            {blockUri(p) ? 'Unblock' : 'Block'}
            <span class="sr"> {displayName(p)}</span>
          </button>
        )}
      />
    </SettingsPage>
  )
}
