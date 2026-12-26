import {setFeedViewPrefs, setInterestsPref, setThreadViewPrefs} from '@bsky/sdk'
import {For, Show} from 'solid-js'

import {embedPlayerSources, exemptExternalEmbedSources, externalEmbedLabels} from '#/lib/strings/embed-player'

import {Choice, Group, LinkRows, PrefsStatus, SettingsPage, Toggle} from '../../components/settings'
import {accountPrefs, accountPrefsError, changeAccountPrefs} from '../../state/account-prefs'
import {normalizeSort} from '../../lib/settings-edits'
import {refreshHomeFeeds} from '../../state/home'
import {popOutOnScrollNow, setPopOutOnScrollNow, setSettings, settings} from '../../state/settings'
import {phone} from '../../lib/phone'

/*
 * Content and media, with its sub-pages. Thread, Following
 * and interests preferences are the account's (every client); autoplay and
 * external media are this client's own.
 */
const CONTENT_BACK = {href: '/settings/content-and-media', label: 'Content and media'}

export function ContentAndMediaSettings() {
  return (
    <SettingsPage title="Content and media">
      <LinkRows
        label="Content and media"
        rows={[
          {href: '/settings/saved-feeds', label: 'Manage saved feeds'},
          {href: '/settings/threads', label: 'Thread preferences'},
          {href: '/settings/following-feed', label: 'Following feed preferences'},
          {href: '/settings/external-embeds', label: 'External media'},
          {href: '/settings/interests', label: 'Your interests'},
        ]}
      />
      <Group title="Playback">
        <Toggle
          id="autoplay"
          label="Autoplay videos and GIFs"
          checked={!settings.disableAutoplay}
          onChange={(v) => setSettings('disableAutoplay', !v)}
        />
        <Toggle
          id="pop-out-on-scroll"
          label="Pop out videos when scrolled away"
          description={`A video you're watching (you pressed play or turned the sound on) keeps playing in a floating player when you scroll past it, and goes back when you scroll back. Off, it stops.${phone() ? ' This is the setting for phone-sized screens.' : ''}`}
          checked={popOutOnScrollNow()}
          onChange={setPopOutOnScrollNow}
        />
      </Group>
      <Group title="Spoilers">
        <Toggle
          id="other-app-spoilers"
          label="Cover ||spoilers|| from other apps"
          description="Text between double bars, like ||this||, in a post written in another app is hidden behind a cover you press to reveal. Only clear pairs are covered, so ordinary uses of || and code are left alone."
          checked={settings.otherAppSpoilers}
          onChange={(v) => setSettings('otherAppSpoilers', v)}
        />
      </Group>
      <Group title="Trending">
        <Toggle id="trending" label="Enable trending topics" checked={!settings.trendingDisabled} onChange={(v) => setSettings('trendingDisabled', !v)} />
      </Group>
    </SettingsPage>
  )
}

/* ---------- Threads ---------- */

export function ThreadPreferences() {
  const prefs = () => accountPrefs()?.threadViewPrefs
  const save = (patch: {sort?: string; lab_treeViewEnabled?: boolean}) =>
    void changeAccountPrefs(
      (p) => ({...p, threadViewPrefs: {...p.threadViewPrefs, ...patch}}),
      (pds) => pds.call(setThreadViewPrefs, patch),
    ).catch(() => {})
  return (
    <SettingsPage title="Thread preferences" back={CONTENT_BACK}>
      <PrefsStatus loading={!accountPrefs()} error={accountPrefsError()} />
      <Show when={prefs()}>
        {(t) => (
          <>
            <Group title="Sort replies">
              <Choice
                legend="Sort replies to the same post by"
                name="thread-sort"
                stacked
                value={normalizeSort(t().sort)}
                options={[
                  {value: 'top', label: 'Top replies first'},
                  {value: 'oldest', label: 'Oldest replies first'},
                  {value: 'newest', label: 'Newest replies first'},
                ]}
                onChange={(sort) => save({sort})}
              />
            </Group>
            <Group title="Tree view">
              <Toggle
                id="tree-view"
                label="Show post replies in a threaded tree view"
                checked={!!t().lab_treeViewEnabled}
                onChange={(v) => save({lab_treeViewEnabled: v})}
              />
            </Group>
          </>
        )}
      </Show>
    </SettingsPage>
  )
}

/* ---------- Following feed ---------- */

type FeedPatch = {hideReplies?: boolean; hideReposts?: boolean; hideQuotePosts?: boolean; lab_mergeFeedEnabled?: boolean}

export function FollowingFeedPreferences() {
  const home = () => accountPrefs()?.feedViewPrefs.home
  const save = (patch: FeedPatch) =>
    void changeAccountPrefs(
      (p) => {
        const current = p.feedViewPrefs.home ?? {hideReplies: false, hideRepliesByUnfollowed: true, hideRepliesByLikeCount: 0, hideReposts: false, hideQuotePosts: false}
        return {...p, feedViewPrefs: {...p.feedViewPrefs, home: {...current, ...patch}}}
      },
      (pds) => pds.call(setFeedViewPrefs, {feed: 'home', ...patch}),
    )
      .then(refreshHomeFeeds)
      .catch(() => {})
  return (
    <SettingsPage title="Following feed preferences" back={CONTENT_BACK}>
      <p class="setting-tip">These settings only apply to the Following feed.</p>
      <PrefsStatus loading={!accountPrefs()} error={accountPrefsError()} />
      <Show when={accountPrefs()}>
        <Group title="Show in Following">
          <Toggle id="show-replies" label="Show replies" checked={!home()?.hideReplies} onChange={(v) => save({hideReplies: !v})} />
          <Toggle id="show-reposts" label="Show reposts" checked={!home()?.hideReposts} onChange={(v) => save({hideReposts: !v})} />
          <Toggle id="show-quotes" label="Show quote posts" checked={!home()?.hideQuotePosts} onChange={(v) => save({hideQuotePosts: !v})} />
        </Group>
        <Group title="Experimental">
          <Toggle
            id="merge-feed"
            label="Show samples of your saved feeds in your Following feed"
            checked={!!home()?.lab_mergeFeedEnabled}
            onChange={(v) => save({lab_mergeFeedEnabled: v})}
            description="Saved to your account. This client doesn't mix in samples yet."
          />
        </Group>
      </Show>
    </SettingsPage>
  )
}

/* ---------- External media ---------- */

export function ExternalMediaPreferences() {
  const sources = embedPlayerSources.filter((s) => !exemptExternalEmbedSources.has(s))
  return (
    <SettingsPage title="External media" back={CONTENT_BACK}>
      <p class="setting-tip">
        External media may allow websites to collect information about you and your device. No information is sent or requested until you press the “play” button.
      </p>
      <Group title="Enable media players for">
        <For each={sources}>
          {(source) => (
            <Toggle
              id={`embed-${source}`}
              label={externalEmbedLabels[source]}
              checked={settings.externalEmbeds[source] !== 'hide'}
              onChange={(v) => setSettings('externalEmbeds', source, v ? 'show' : 'hide')}
            />
          )}
        </For>
      </Group>
    </SettingsPage>
  )
}

/* ---------- Interests ---------- */

/** The interests and their English names, alphabetized. */
export const INTERESTS: Array<[string, string]> = [
  ['animals', 'Animals'],
  ['art', 'Art'],
  ['books', 'Books'],
  ['comedy', 'Comedy'],
  ['comics', 'Comics'],
  ['culture', 'Culture'],
  ['dev', 'Software Dev'],
  ['education', 'Education'],
  ['finance', 'Finance'],
  ['food', 'Food'],
  ['gaming', 'Video Games'],
  ['journalism', 'Journalism'],
  ['movies', 'Movies'],
  ['music', 'Music'],
  ['nature', 'Nature'],
  ['news', 'News'],
  ['pets', 'Pets'],
  ['photography', 'Photography'],
  ['politics', 'Politics'],
  ['science', 'Science'],
  ['sports', 'Sports'],
  ['tech', 'Tech'],
  ['tv', 'TV'],
  ['writers', 'Writers'],
]

export function InterestsSettings() {
  const tags = () => accountPrefs()?.interests.tags ?? []
  const toggle = (tag: string, on: boolean) => {
    const next = on ? [...new Set([...tags(), tag])] : tags().filter((t) => t !== tag)
    void changeAccountPrefs(
      (p) => ({...p, interests: {...p.interests, tags: next}}),
      (pds) => pds.call(setInterestsPref, {tags: next}),
    ).catch(() => {})
  }
  return (
    <SettingsPage title="Your interests" back={CONTENT_BACK}>
      <p class="setting-tip">Your selected interests help us serve you content you care about.</p>
      <PrefsStatus loading={!accountPrefs()} error={accountPrefsError()} />
      <Show when={accountPrefs()}>
        <Show when={tags().length === 0}>
          <p class="muted setting-desc">We recommend selecting at least two interests.</p>
        </Show>
        <fieldset class="chip-grid">
          <legend class="sr">Select your interests from the options below</legend>
          <For each={INTERESTS}>
            {([tag, name]) => (
              <label class="chip-opt">
                <input type="checkbox" checked={tags().includes(tag)} onChange={(e) => toggle(tag, e.currentTarget.checked)} />
                <span>{name}</span>
              </label>
            )}
          </For>
        </fieldset>
      </Show>
    </SettingsPage>
  )
}
