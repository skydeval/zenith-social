import {createResource, createSignal, createUniqueId, For, Match, onCleanup, Show, Switch} from 'solid-js'

import {
  getPrivateNotificationPreferences,
  putPrivateNotificationPreference,
} from '#/horizon/private/notifications/preferences'
import {servesFeature, subscribePrismFeatures} from '#/horizon/routing/features'
import {getUmbraeNotificationPrefs, putUmbraeNotificationPrefs, type UmbraeNewPosts} from '#/horizon/umbrae/notification-prefs'

import {Choice, Group, LinkRows, SettingsPage, Toggle} from '../../components/settings'
import {umbraeAvailable} from '../../horizon/umbrae'
import {app, chat} from '../../lexicons'
import {useApp} from '../../state/api-context'
import {keptSignal} from '../../state/scroll-root'

/*
 * Notification settings: for each kind, in-app and push, and
 * for most, whose activity counts. App kinds live on the AppView, chat kinds
 * on the chat service. Members get a Kryphocron tab for kryphocron activity,
 * read and written through prism while prism serves it.
 *
 * Every kind is on this one page rather than one page each, so the layout
 * can be rearranged freely. Push needs this client's own web push, which
 * isn't built yet, so the push switches save the account's choice for the
 * apps that do push.
 */
export type Pref = {list?: boolean; push: boolean; include?: 'all' | 'follows'}

type Kind = {name: string; title: string; subtitle: string; sync?: string[]; inAppFixed?: boolean; chat?: boolean}

const KINDS: Kind[] = [
  {name: 'like', title: 'Likes', subtitle: 'Get notifications when people like your posts.'},
  {name: 'follow', title: 'New followers', subtitle: 'Get notifications when people follow you.'},
  {name: 'reply', title: 'Replies', subtitle: 'Get notifications when people reply to your posts.'},
  {name: 'mention', title: 'Mentions', subtitle: 'Get notifications when people mention you.'},
  {name: 'quote', title: 'Quotes', subtitle: 'Get notifications when people quote your posts.'},
  {name: 'repost', title: 'Reposts', subtitle: 'Get notifications when people repost your posts.'},
  {name: 'subscribedPost', title: 'Activity from others', subtitle: 'Get notifications about posts and replies from accounts you choose.'},
  {name: 'likeViaRepost', title: 'Likes of your reposts', subtitle: 'Get notifications when people like your reposts.'},
  {name: 'repostViaRepost', title: 'Reposts of your reposts', subtitle: 'Get notifications when people repost your reposts.'},
  {name: 'chat', title: 'New messages', subtitle: 'Get notifications when people send you messages.', inAppFixed: true, chat: true},
  {name: 'chatRequest', title: 'New message requests', subtitle: 'Get notifications when people send you message requests.', inAppFixed: true, chat: true},
  {
    name: 'starterpackJoined',
    title: 'Everything else',
    subtitle: 'Get notifications for other types of activity, including for when people join via your starter packs.',
    sync: ['verified', 'unverified'],
    inAppFixed: true,
  },
]

const KRYPHOCRON_KINDS: Array<{name: 'like' | 'reply' | 'mention' | 'quote' | 'repost' | 'subscribedPost'; title: string; subtitle: string}> = [
  {name: 'like', title: 'Likes', subtitle: 'When people like your kryphocron posts.'},
  {name: 'reply', title: 'Replies', subtitle: 'When people reply to your kryphocron posts.'},
  {name: 'mention', title: 'Mentions', subtitle: 'When people mention you in kryphocron posts.'},
  {name: 'quote', title: 'Quotes', subtitle: 'When people quote your kryphocron posts.'},
  {name: 'repost', title: 'Reposts', subtitle: 'When people repost your kryphocron posts.'},
  {name: 'subscribedPost', title: 'Activity from others', subtitle: 'New kryphocron posts from accounts whose bell you turned on.'},
]

export function PrefControls(props: {id: string; pref: Pref; onChange: (p: Pref) => void; inAppFixed?: boolean}) {
  return (
    <>
      <Toggle id={`${props.id}-push`} label="Push notifications" checked={props.pref.push} onChange={(push) => props.onChange({...props.pref, push})} />
      <Show when={!props.inAppFixed && props.pref.list !== undefined}>
        <Toggle id={`${props.id}-list`} label="In-app notifications" checked={!!props.pref.list} onChange={(list) => props.onChange({...props.pref, list})} />
      </Show>
      <Show when={props.pref.include}>
        <Choice
          legend="From"
          name={`${props.id}-include`}
          value={props.pref.include}
          options={[
            {value: 'all', label: 'Everyone'},
            {value: 'follows', label: 'People I follow'},
          ]}
          onChange={(include) => props.onChange({...props.pref, include})}
        />
      </Show>
    </>
  )
}

function PublicSettings() {
  const {bridge} = useApp()
  const c = bridge.clients
  const [local, setLocal] = createSignal<Record<string, Pref>>({})
  const [error, setError] = createSignal<string>()
  const [appPrefs, {refetch: refetchApp}] = createResource(
    async () => ((await c.appviewClient.call(app.bsky.notification.getPreferences)) as unknown as {preferences: Record<string, Pref>}).preferences,
  )
  const [chatPrefs, {refetch: refetchChat}] = createResource(
    async () => ((await bridge.chatClient.call(chat.bsky.notification.getPreferences)) as unknown as {preferences: Record<string, Pref>}).preferences,
  )
  const prefOf = (k: Kind): Pref | undefined => {
    if (local()[k.name]) return local()[k.name]
    const src = k.chat ? (chatPrefs.error ? undefined : chatPrefs()) : appPrefs.error ? undefined : appPrefs()
    return src?.[k.name]
  }
  const save = (k: Kind, next: Pref) => {
    const update: Record<string, Pref> = {[k.name]: next}
    for (const other of k.sync ?? []) update[other] = next
    setLocal((l) => ({...l, ...update}))
    setError(undefined)
    const write = k.chat
      ? bridge.chatClient.call(chat.bsky.notification.putPreferences, update as never)
      : c.appviewClient.call(app.bsky.notification.putPreferencesV2, update as never)
    void write.catch(() => {
      setLocal((l) => {
        const out = {...l}
        for (const key of Object.keys(update)) delete out[key]
        return out
      })
      setError('Could not update notification settings')
      void (k.chat ? refetchChat() : refetchApp())
    })
  }
  return (
    <>
      <Show when={error()}>
        <p class="setting-error" role="alert">
          {error()}
        </p>
      </Show>
      <Show when={appPrefs.error}>
        <p class="setting-error" role="alert">
          Failed to load notification settings.
        </p>
      </Show>
      <For each={KINDS}>
        {(k) => (
          <Group title={k.title} description={k.subtitle}>
            <Show
              when={prefOf(k)}
              fallback={<p class="muted">{(k.chat ? chatPrefs.error : appPrefs.error) ? 'Failed to load notification settings.' : 'Loading…'}</p>}
            >
              {(p) => (
                /* A fieldset named for the kind, so each "Push notifications" says which (as Chat's do). */
                <fieldset class="settings-fieldset">
                  <legend class="sr">{k.title}</legend>
                  <PrefControls id={`notif-${k.name}`} pref={p()} inAppFixed={k.inAppFixed} onChange={(n) => save(k, n)} />
                </fieldset>
              )}
            </Show>
          </Group>
        )}
      </For>
    </>
  )
}

/** prism's feature list as a signal, so the page follows it when it arrives or changes. */
function usePrismFeatures() {
  const [tick, setTick] = createSignal(0)
  onCleanup(subscribePrismFeatures(() => setTick((t) => t + 1)))
  return (feature: string, did: string) => (tick(), servesFeature(feature, did))
}

function KryphocronSettings() {
  const {bridge} = useApp()
  const serves = usePrismFeatures()
  const served = () => !!bridge.source() && serves('private.notificationPreferences', bridge.clients.did)
  const subscriptions = () => serves('private.activitySubscriptions', bridge.clients.did)
  const [prefs, {mutate}] = createResource(
    () => (served() ? bridge.source() : undefined),
    (source) => getPrivateNotificationPreferences(source.prism),
  )
  const [error, setError] = createSignal<string>()
  const save = (name: (typeof KRYPHOCRON_KINDS)[number]['name'], next: Pref) => {
    const before = prefs()
    if (before) mutate({...before, [name]: next} as never)
    setError(undefined)
    void putPrivateNotificationPreference(bridge.source()!.prism, {reason: name, preference: next} as never).then(
      (after) => mutate(after),
      () => {
        if (before) mutate(before)
        setError('Could not update notification settings')
      },
    )
  }
  return (
    <Show
      when={served()}
      fallback={<p class="setting-tip">Kryphocron notification settings aren’t available right now. Nothing changes until they are.</p>}
    >
      <Show when={error()}>
        <p class="setting-error" role="alert">
          {error()}
        </p>
      </Show>
      <Show when={!prefs.error} fallback={<p class="setting-error">Failed to load kryphocron notification settings.</p>}>
        <For each={KRYPHOCRON_KINDS.filter((k) => k.name !== 'subscribedPost' || subscriptions())}>
          {(k) => (
            <Group title={k.title} description={k.subtitle}>
              <Show when={prefs()?.[k.name]} fallback={<p class="muted">Loading…</p>}>
                {(p) => (
                  <fieldset class="settings-fieldset">
                    <legend class="sr">Kryphocron {k.title.toLowerCase()}</legend>
                    <PrefControls id={`kryph-${k.name}`} pref={p() as Pref} onChange={(n) => save(k.name, n)} />
                  </fieldset>
                )}
              </Show>
            </Group>
          )}
        </For>
      </Show>
    </Show>
  )
}

const NEW_POSTS_OPTIONS: Array<{value: UmbraeNewPosts; label: string}> = [
  {value: 'off', label: 'Off'},
  {value: 'groups', label: 'Groups I’m in'},
  {value: 'all', label: 'Groups and communities I’m in'},
]

/**
 * Umbrae: whether new posts in your groups and communities notify you, kept
 * in your own only-me group. Here and in Settings › Umbrae.
 */
export function UmbraeSettings() {
  const {bridge} = useApp()
  const [prefs, {mutate}] = createResource(
    () => bridge.clients.pdsClient,
    (pds) => getUmbraeNotificationPrefs(pds),
  )
  const [error, setError] = createSignal<string>()
  /* Unique: this can be open in more than one column. */
  const id = createUniqueId()
  const save = (newPosts: UmbraeNewPosts) => {
    const before = prefs()
    /* Shown at once; put back if your server doesn't take it. */
    mutate({newPosts})
    setError(undefined)
    void putUmbraeNotificationPrefs(bridge.clients.pdsClient, {newPosts}).catch(() => {
      if (before) mutate(before)
      setError('Could not update notification settings')
    })
  }
  return (
    <>
      <Show when={error()}>
        <p class="setting-error" role="alert">
          {error()}
        </p>
      </Show>
      <Group
        title="New posts"
        titleId={`umbrae-new-posts-${id}`}
        description="When someone posts in a group you’re in, followers-only posts from accounts that approved you included, or in a community you’ve joined. Replies don’t notify you, and posts from before you turn this on don’t either."
      >
        <Show
          when={!prefs.error}
          fallback={<p class="setting-error">Couldn’t read your Umbrae notification settings from your server.</p>}
        >
          <Show when={prefs()} fallback={<p class="muted">Loading…</p>}>
            {(p) => <Choice legend="New posts" labelledBy={`umbrae-new-posts-${id}`} name={`umbrae-new-posts-${id}`} stacked value={p().newPosts} options={NEW_POSTS_OPTIONS} onChange={save} />}
          </Show>
        </Show>
      </Group>
    </>
  )
}

type NotifTab = 'public' | 'kryphocron' | 'umbrae'

export function NotificationSettings() {
  const {bridge} = useApp()
  const [tab, setTab] = keptSignal<NotifTab>('notif-settings-tab', 'public')
  const tabs = () =>
    [
      {value: 'public' as const, label: 'Public'},
      ...(bridge.source() ? [{value: 'kryphocron' as const, label: 'Kryphocron'}] : []),
      ...(umbraeAvailable() ? [{value: 'umbrae' as const, label: 'Umbrae'}] : []),
    ]
  /* A tab that goes away (signed out of prism, Umbrae off) falls back to Public. */
  const shown = (): NotifTab => (tabs().some((t) => t.value === tab()) ? tab() : 'public')
  return (
    <SettingsPage title="Notifications">
      <p class="setting-tip">Push notifications in this client are on the way. Your push choices here are saved to your account and used by the apps that send them.</p>
      <LinkRows
        label="Activity from others"
        rows={[{href: '/settings/notifications/activity', label: 'Activity from others', detail: 'Accounts whose posts and replies notify you'}]}
      />
      <Show when={tabs().length > 1}>
        <div class="settings-group">
          <Choice legend="Settings for" name="notif-tab" value={shown()} options={tabs()} onChange={setTab} />
        </div>
      </Show>
      <Switch fallback={<PublicSettings />}>
        <Match when={shown() === 'kryphocron'}>
          <KryphocronSettings />
        </Match>
        <Match when={shown() === 'umbrae'}>
          <UmbraeSettings />
        </Match>
      </Switch>
    </SettingsPage>
  )
}
