import {Show} from 'solid-js'

import {UMBRAE_BUILD} from '#/horizon/umbrae/switch'

import {Choice, Group, LinkRows, SettingsPage, Toggle} from '../../components/settings'
import {umbraePrism} from '../../horizon/umbrae'
import {phone} from '../../lib/phone'
import {inApp} from '../../lib/app-links'
import {ampOffered} from '../../state/amp'
import {type ColumnOpening, setSettings, settings} from '../../state/settings'

/*
 * Settings › Zenith: how Zenith itself behaves. Columns: what opens in a new
 * column and what stays in the column it came from (each on is how Zenith
 * always worked). They follow the account to its other devices. View counts
 * on your own posts, Umbrae and AppViews live here too.
 */
const set = (key: keyof ColumnOpening) => (v: boolean) => setSettings('columns', key, v)

export function ZenithSettings() {
  return (
    <SettingsPage title="Zenith" back={{href: '/settings', label: 'Settings'}}>
      {/* Not on a phone: everything opens in place there, so these do nothing (they still follow the account to wider screens). */}
      <Show when={!phone()}>
      <Group
        title="Columns"
        description="What opens in a new column. Turned off, it opens in the column you’re in, and Back returns. These follow your account to your other devices."
      >
        <Toggle
          id="columns-replies"
          label="Open your replies in a new column"
          description="Off: once sent, the reply’s column closes and you’re taken to your reply in the thread."
          checked={settings.columns.replies}
          onChange={set('replies')}
        />
        <Toggle
          id="columns-notifications"
          label="Open notifications in a new column"
          description="Off: what a notification opens stays in Notifications."
          checked={settings.columns.notifications}
          onChange={set('notifications')}
        />
        <Toggle
          id="columns-feed-posts"
          label="Open posts from feeds in a new column"
          description="Following, your feeds and lists. Off: a post opens in the feed’s column."
          checked={settings.columns.feedPosts}
          onChange={set('feedPosts')}
        />
        <Toggle
          id="columns-trending"
          label="Open posts from trending in a new column"
          description="Off: a post opens in the trending topic’s column."
          checked={settings.columns.trending}
          onChange={set('trending')}
        />
        <Toggle
          id="columns-chats"
          label="Open chats in a new column"
          description="Off: a chat opens in the Chats column."
          checked={settings.columns.chats}
          onChange={set('chats')}
        />
      </Group>
      </Show>
      <Group title="Posts">
        <Toggle
          id="view-counts"
          label="Show view counts on your posts"
          description="Roughly how often your own post was seen, beside its date when you open it. Only you see it, and only from 100 views."
          checked={settings.viewCounts}
          onChange={(v) => setSettings('viewCounts', v)}
        />
        <Toggle
          id="joined-label"
          label="Show when accounts joined"
          description="The “Joined Apr ’23” label on profiles and posts, from the date Bluesky gives for the account. Turn it off if you use a labeler for this instead."
          checked={settings.joinedLabel !== false}
          onChange={(v) => setSettings('joinedLabel', v)}
        />
      </Group>
      {/* Only where the host offers it: in a plain browser, a link opens as the browser opens links. */}
      <Show when={inApp()}>
        <Group title="Links">
          <Choice
            legend="Open links to other sites"
            name="open-links"
            value={settings.openLinksIn ?? 'app'}
            options={[
              {value: 'app', label: 'In Zenith Social'},
              {value: 'browser', label: 'In your browser'},
            ]}
            onChange={(v) => setSettings('openLinksIn', v as 'app' | 'browser')}
          />
        </Group>
      </Show>
      <Show when={ampOffered()}>
        <Group title="Music player">
          <Toggle
            id="player-on"
            label="Show the music player"
            description="Off: it’s hidden everywhere and nothing plays. Your playlists stay saved to your account."
            checked={settings.playerOn}
            onChange={(v) => setSettings('playerOn', v)}
          />
          <Show when={settings.playerOn}>
            <Toggle
              id="player-mini"
              label="Collapsed"
              description="Only its main buttons, in less room. Its own button does the same."
              checked={settings.playerMini}
              onChange={(v) => setSettings('playerMini', v)}
            />
          </Show>
        </Group>
      </Show>
      <Group title="Services">
        <LinkRows
          label="Zenith Social’s services"
          rows={[
            /* Umbrae: where the build carries it and prism serves it to the account. */
            ...(UMBRAE_BUILD && umbraePrism() ? [{href: '/settings/hidden-posts', label: 'Umbrae', detail: 'Groups, and posts only their members see, on Atproto Spaces'}] : []),
            {href: '/settings/appviews', label: 'AppViews', detail: 'Where posts, feeds and profiles come from'},
          ]}
        />
      </Group>
    </SettingsPage>
  )
}
