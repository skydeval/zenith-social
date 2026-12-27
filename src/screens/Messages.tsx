import {recovered} from '../state/missing-profiles'
import {A, useNavigate, useParams, useSearchParams} from '@solidjs/router'
import {settled} from '../lib/resource'
import {createEffect, createMemo, createResource, createSignal, createUniqueId, For, on, onCleanup, onMount, Show} from 'solid-js'

import {Avatar} from '../components/Avatar'
import {Dialog} from '../components/Dialog'
import {EmojiPopover} from '../components/EmojiPicker'
import {Embed} from '../components/Embed'
import {Menu} from '../components/Menu'
import {RichText} from '../components/RichText'
import {
  acceptConvo,
  type Convo,
  addMembers,
  convoTitle,
  convoWith,
  createGroup,
  editGroup,
  getMembers,
  isGroup,
  removeMembers,
  deleteForMe,
  getConvo,
  getMessages,
  leaveConvo,
  listConvos,
  listGroupConvos,
  markRead,
  type Message,
  muteConvo,
  react,
  refreshChatUnread,
  sendMessage,
} from '../horizon/chat'
import {app} from '../lexicons'
import {systemText, type SystemData} from '../lib/chat-system'
import {displayName, profilePath} from '../lib/paths'
import {ago, fullDate, now} from '../lib/time'
import {useApp} from '../state/api-context'
import {usePullRefresher} from '../state/scroll-root'
import {showError, showMessage} from '../state/interactions'
import type {EmbedView, PostView, ProfileBasic} from '../types'
import {setScreenTitle} from '../state/titles'
import {announceDeck} from '../state/deck'
import {focusAfter, neighbourOf} from '../lib/focus'
import {scrollBehavior} from '../lib/motion'
import {signIn} from '../auth'

/*
 * Chat: your conversations and requests, a
 * new chat with anyone who takes messages from you, and a conversation with
 * its messages kept current, reactions, delete for me, accept a request,
 * mute and leave. Group chats: make one, its name and members, and the
 * lines it shows when someone joins, leaves or renames it.
 */
const QUICK_REACTIONS = ['👍', '😂', '❤️', '👀', '😭']

/*
 * A fresh copy of a list, with every item that hasn't changed kept as the
 * very same object, so checking for new messages redraws only what's new
 * (an open menu, a playing video or a half-read embed stays as it was).
 */
function keepSame<T extends {id: string}>(prev: T[] | undefined, next: T[]): T[] {
  const old = new Map((prev ?? []).map((x) => [x.id, x]))
  const out = next.map((x) => {
    const was = old.get(x.id)
    return was && JSON.stringify(was) === JSON.stringify(x) ? was : x
  })
  return prev && prev.length === out.length && out.every((x, i) => x === prev[i]) ? prev : out
}

/* Messages from one person close together are drawn as one run of bubbles. */
const RUN_GAP = 5 * 60_000
const dayOf = (iso: string) => new Date(iso).toDateString()
function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(Date.now() - 86_400_000)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', ...(d.getFullYear() === today.getFullYear() ? {} : {year: 'numeric'})})
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})

function lastText(c: Convo) {
  const m = c.lastMessage as Message | undefined
  if (m?.$type === 'chat.bsky.convo.defs#systemMessageView') return 'The group changed'
  if (!m || m.$type === 'chat.bsky.convo.defs#deletedMessageView') return m ? 'Message deleted' : 'No messages yet'
  return m.text || (m.embed ? 'Shared a post' : '')
}

/*
 * `inColumn`: shown as a column of the deck, which has its own title.
 * `open`: how a chat opens there (in the column itself) rather than at an address.
 */
export function Messages(props: {inColumn?: boolean; open?: (convoId: string) => void}) {
  const {bridge} = useApp()
  const navigate = useNavigate()
  const go = (id: string) => (props.open ? props.open(id) : navigate(`/messages/${encodeURIComponent(id)}`))
  const me = bridge.clients.did
  const [tab, setTab] = createSignal<'accepted' | 'request'>('accepted')
  /*
   * Kept current quietly: a check for new chats changes only the rows that
   * changed, with no "Loading…" in between (only the first load shows one).
   */
  const [convos, setConvos] = createSignal<Convo[]>()
  const [listError, setListError] = createSignal(false)
  const refetch = async () => {
    if (!bridge.chatAllowed) return
    const t = tab()
    try {
      const r = await listConvos(bridge, t)
      if (t !== tab()) return
      setConvos((prev) => keepSame(prev, r.convos))
      setListError(false)
    } catch {
      if (t !== tab()) return
      setListError(true)
      setConvos((prev) => prev ?? [])
    }
  }
  usePullRefresher({run: refetch, busy: () => false})
  createEffect(
    on(tab, () => {
      setConvos(undefined)
      void refetch()
    }),
  )
  const [newChat, setNewChat] = createSignal(false)
  /* New group chat: its name and the people picked so far. */
  const [groupMode, setGroupMode] = createSignal(false)
  const [groupName, setGroupName] = createSignal('')
  const [picked, setPicked] = createSignal<ProfileBasic[]>([])
  const [creating, setCreating] = createSignal(false)
  const makeGroup = async () => {
    if (!groupName().trim() || !picked().length || creating()) return
    setCreating(true)
    try {
      const c = await createGroup(bridge, groupName().trim(), picked().map((p) => p.did))
      setNewChat(false)
      go(c.id)
    } catch (e) {
      showError(`Couldn’t make the group: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setCreating(false)
    }
  }
  const [q, setQ] = createSignal('')
  const [results] = createResource(
    () => q().trim() || undefined,
    async (term) =>
      ((await bridge.clients.appviewClient.call(app.bsky.actor.searchActorsTypeahead, {q: term, limit: 8} as never)) as unknown as {actors: ProfileBasic[]}).actors.filter(
        (a) => a.did !== me,
      ),
  )
  /*
   * Group chats found by their name: people search only finds people. The
   * group chats are fetched once, on the first letter typed in New chat, and
   * matched here as the search changes. Left out while making a group.
   */
  const [groupsWanted, setGroupsWanted] = createSignal(false)
  createEffect(() => newChat() && !groupMode() && q().trim() && setGroupsWanted(true))
  createEffect(on(newChat, (open) => !open && setGroupsWanted(false), {defer: true}))
  const [groups] = createResource(groupsWanted, () => listGroupConvos(bridge).catch(() => [] as Convo[]))
  const foundGroups = () => {
    const term = q().trim().toLocaleLowerCase()
    if (!term || groupMode() || groups.loading) return []
    return (groups() ?? []).filter((c) => (c.kind?.name ?? '').toLocaleLowerCase().includes(term))
  }
  onMount(() => {
    setScreenTitle('Chats')
  })
  /* New messages come into the list every 15 s while it's in view, and at once on coming back to it. */
  const timer = setInterval(() => document.visibilityState === 'visible' && void refetch(), 15_000)
  const onBack = () => document.visibilityState === 'visible' && void refetch()
  document.addEventListener('visibilitychange', onBack)
  window.addEventListener('focus', onBack)
  onCleanup(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onBack)
    window.removeEventListener('focus', onBack)
  })
  const start = async (p: ProfileBasic) => {
    try {
      const c = await convoWith(bridge, p.did)
      setNewChat(false)
      go(c.id)
    } catch (e) {
      showError(e instanceof Error && /not allowed|disabled/i.test(e.message) ? `${displayName(p)} isn’t taking messages from you.` : `Couldn’t start a chat: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const list = () => convos() ?? []
  return (
    <section aria-labelledby="chats-title">
      <div class="screen-head">
        <h1 id="chats-title" classList={{sr: !!props.inColumn}}>
          Chats
        </h1>
        <span class="profile-actions">
          <A href="/messages/settings" class="btn">
            Settings
          </A>
          <button type="button" class="btn primary" onClick={() => setNewChat(true)}>
            New chat
          </button>
        </span>
      </div>
      {/* Two buttons that show one list or the other (pressed: the one shown). */}
      <div class="feed-tabs" role="group" aria-label="Show">
        <button type="button" class="feed-tab" classList={{active: tab() === 'accepted'}} aria-pressed={tab() === 'accepted'} onClick={() => setTab('accepted')}>
          Chats
        </button>
        <button type="button" class="feed-tab" classList={{active: tab() === 'request'}} aria-pressed={tab() === 'request'} onClick={() => setTab('request')}>
          Requests
        </button>
      </div>
      <Show when={!bridge.chatAllowed || convos()} fallback={<p class="muted pad">Loading…</p>}>
        <Show when={!bridge.chatAllowed}>
          {/* Signed in before Zenith asked for chat's permission: one more sign-in grants it. */}
          <div class="notice chat-reauth" role="status">
            <span>Chats need one more permission from your account. Sign in again to allow them; you’ll come straight back.</span>
            <button type="button" class="btn primary" onClick={() => void signIn(bridge.clients.handle).catch((e) => showError(e instanceof Error ? e.message : String(e)))}>
              Sign in again
            </button>
          </div>
        </Show>
        <Show when={bridge.chatAllowed && list().length} fallback={<Show when={bridge.chatAllowed}><p class="muted pad">{listError() ? 'Chat isn’t available right now.' : tab() === 'request' ? 'No chat requests.' : 'Nothing here yet. Start a chat!'}</p></Show>}>
          <ul class="people" aria-label={tab() === 'request' ? 'Chat requests' : 'Conversations'}>
            <For each={list()}>
              {(c) => {
                const other = () => {
                  const o = c.members.find((m) => m.did !== me) ?? c.members[0]
                  return o && recovered(o)
                }
                const last = () => c.lastMessage as Message | undefined
                const mineLast = () => last()?.sender?.did === me && !/#(deleted|system)MessageView$/.test(last()?.$type ?? '')
                return (
                  <li class="person convo-row" classList={{unread: c.unreadCount > 0}}>
                    <A href={`/messages/${encodeURIComponent(c.id)}`} class="person-link">
                      <Show when={other()}>{(o) => <Avatar profile={o()} size={48} />}</Show>
                      <span class="person-names">
                        <span class="convo-top">
                          <b class="convo-name">{convoTitle(c, me)}</b>
                          <Show when={c.muted}>
                            <span class="muted convo-muted">muted</span>
                          </Show>
                          <Show when={last()?.sentAt}>
                            {(at) => (
                              <time class="convo-when" datetime={at()} title={fullDate(at())}>
                                {ago(at(), now())}
                              </time>
                            )}
                          </Show>
                        </span>
                        <span class="convo-last">
                          <Show when={mineLast()}>
                            <span class="muted">You: </span>
                          </Show>
                          {lastText(c)}
                        </span>
                      </span>
                      <Show when={c.unreadCount > 0}>
                        <span class="convo-unread">
                          {c.unreadCount > 99 ? '99+' : c.unreadCount}
                          <span class="sr"> unread</span>
                        </span>
                      </Show>
                    </A>
                  </li>
                )
              }}
            </For>
          </ul>
        </Show>
      </Show>
      <Dialog open={newChat()} onClose={() => setNewChat(false)} title={groupMode() ? 'New group chat' : 'New chat'}>
        <label class="check">
          <input type="checkbox" checked={groupMode()} onChange={(e) => setGroupMode(e.currentTarget.checked)} />
          <span>Make a group chat</span>
        </label>
        <Show when={groupMode()}>
          <label for="group-name" class="field-label">
            Group name
          </label>
          <input id="group-name" class="input" maxLength={50} value={groupName()} onInput={(e) => setGroupName(e.currentTarget.value)} />
          <Show when={picked().length}>
            <ul class="member-list" aria-label="People in the group">
              <For each={picked()}>
                {(p) => (
                  <li class="member">
                    <Avatar profile={p} size={24} />
                    <span class="member-name">{displayName(p)}</span>
                    <button
                      type="button"
                      class="btn"
                      onClick={(e) => {
                        focusAfter([neighbourOf(e.currentTarget.closest('li'), 'button'), '#chat-search'])
                        setPicked((all) => all.filter((x) => x.did !== p.did))
                      }}
                    >
                      Remove<span class="sr"> {displayName(p)}</span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
        <label for="chat-search" class="field-label">
          {groupMode() ? 'Search for someone' : 'Search for someone or a group chat'}
        </label>
        <input id="chat-search" class="input" type="search" autocomplete="off" value={q()} onInput={(e) => setQ(e.currentTarget.value)} />
        <Show when={foundGroups().length}>
          <h3 class="field-label" id="found-groups">Group chats</h3>
          <ul class="member-list" aria-labelledby="found-groups" aria-live="polite">
            <For each={foundGroups()}>
              {(c) => {
                const face = () => {
                  const f = c.members.find((m) => m.did !== me) ?? c.members[0]
                  return f && recovered(f)
                }
                return (
                  <li class="member">
                    <Show when={face()}>{(f) => <Avatar profile={f()} size={28} />}</Show>
                    <span class="member-name">
                      {convoTitle(c, me)} <span class="muted">{c.members.length} members</span>
                    </span>
                    <button
                      type="button"
                      class="btn"
                      onClick={() => {
                        setNewChat(false)
                        go(c.id)
                      }}
                    >
                      Open<span class="sr"> {convoTitle(c, me)}</span>
                    </button>
                  </li>
                )
              }}
            </For>
          </ul>
          <h3 class="field-label">People</h3>
        </Show>
        <ul class="member-list" aria-live="polite">
          <For each={settled(results)}>
            {(p) => (
              <li class="member">
                <Avatar profile={p} size={28} />
                <span class="member-name">
                  {displayName(p)} <span class="muted">@{p.handle}</span>
                </span>
                <Show
                  when={groupMode()}
                  fallback={
                    <button type="button" class="btn" onClick={() => void start(p)}>
                      Chat<span class="sr"> with {displayName(p)}</span>
                    </button>
                  }
                >
                  <button
                    type="button"
                    class="btn"
                    aria-disabled={picked().some((x) => x.did === p.did)}
                    onClick={() => !picked().some((x) => x.did === p.did) && setPicked((all) => [...all, p])}
                  >
                    {picked().some((x) => x.did === p.did) ? 'Added' : 'Add'}
                    <span class="sr"> {displayName(p)}</span>
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
        <Show when={groupMode()}>
          <div class="dialog-actions">
            <button type="button" class="btn primary" disabled={!groupName().trim() || !picked().length || creating()} onClick={() => void makeGroup()}>
              {creating() ? 'Making…' : 'Make group'}
            </button>
          </div>
        </Show>
      </Dialog>
    </section>
  )
}

/** A group chat's name and members: rename, add, remove. */
function GroupDialog(props: {convoId: string; name: string; onClose: () => void; onRenamed: (name: string) => void}) {
  const {bridge} = useApp()
  const me = bridge.clients.did
  const [name, setName] = createSignal(props.name)
  const [members, {refetch}] = createResource(() => getMembers(bridge, props.convoId))
  const [q, setQ] = createSignal('')
  const [results] = createResource(
    () => q().trim() || undefined,
    async (term) =>
      ((await bridge.clients.appviewClient.call(app.bsky.actor.searchActorsTypeahead, {q: term, limit: 8} as never)) as unknown as {actors: ProfileBasic[]}).actors.filter(
        (a) => a.did !== me && !(members() ?? []).some((m) => m.did === a.did),
      ),
  )
  const fail = (what: string) => (e: unknown) => showError(`Couldn’t ${what}: ${e instanceof Error ? e.message : String(e)}`)
  return (
    <Dialog open onClose={props.onClose} title="Group chat">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const n = name().trim()
          if (!n || n === props.name) return
          void editGroup(bridge, props.convoId, n).then(() => props.onRenamed(n), fail('rename the group'))
        }}
      >
        <label for="group-rename" class="field-label">
          Group name
        </label>
        <span class="row-actions">
          <input id="group-rename" class="input" maxLength={50} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
          <button type="submit" class="btn" disabled={!name().trim() || name().trim() === props.name}>
            Rename
          </button>
        </span>
      </form>
      <h3 class="field-label">Members</h3>
      <Show when={!members.loading} fallback={<p class="muted">Loading…</p>}>
        <ul class="member-list group-members" aria-label="Members">
          <For each={members.error ? [] : (members() ?? [])}>
            {(m) => (
              <li class="member">
                <Avatar profile={recovered(m)} size={24} />
                <span class="member-name">
                  {displayName(recovered(m))} <span class="muted">@{recovered(m).handle}</span>
                </span>
                <Show when={m.did !== me}>
                  <button
                    type="button"
                    class="btn"
                    onClick={(e) => {
                      /* Focus goes to the row now in its place (or the one before), else the search for people to add. */
                      const row = e.currentTarget.closest('li')
                      const at = row ? [...(row.parentElement?.children ?? [])].indexOf(row) : 0
                      void removeMembers(bridge, props.convoId, [m.did]).then(async () => {
                        await refetch()
                        focusAfter([
                          () => {
                            const rows = [...document.querySelectorAll<HTMLElement>('.group-members > li')]
                            return rows[Math.min(at, rows.length - 1)]?.querySelector('button')
                          },
                          '#group-add',
                        ])
                      }, fail('remove them'))
                    }}
                  >
                    Remove<span class="sr"> {displayName(m)}</span>
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <label for="group-add" class="field-label">
        Add people
      </label>
      <input id="group-add" class="input" type="search" autocomplete="off" value={q()} onInput={(e) => setQ(e.currentTarget.value)} />
      <ul class="member-list" aria-live="polite">
        <For each={settled(results)}>
          {(p) => (
            <li class="member">
              <Avatar profile={p} size={24} />
              <span class="member-name">{displayName(p)}</span>
              <button type="button" class="btn" onClick={() =>
                  void addMembers(bridge, props.convoId, [p.did]).then(() => {
                    /* The results clear, so focus goes back to the search box. */
                    focusAfter('#group-add')
                    setQ('')
                    void refetch()
                  }, fail('add them'))
                }
              >
                Add<span class="sr"> {displayName(p)}</span>
              </button>
            </li>
          )}
        </For>
      </ul>
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={props.onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}

/**
 * `convoId`: the chat to show, when it's in a column; `onLeave`: where leaving
 * takes you there. Each chat is its own: going from one straight to another
 * starts afresh, so nothing of the last (its messages, what was being
 * written) is ever shown or sent in the next.
 */
export function Conversation(props: {convoId?: string; onLeave?: () => void}) {
  const params = useParams<{convoId: string}>()
  return (
    <Show when={props.convoId ?? (params.convoId && decodeURIComponent(params.convoId))} keyed>
      {(id) => <OneConversation convoId={id} inColumn={!!props.convoId} onLeave={props.onLeave} />}
    </Show>
  )
}

function OneConversation(props: {convoId: string; inColumn: boolean; onLeave?: () => void}) {
  const {bridge} = useApp()
  const navigate = useNavigate()
  const leave = () => (props.onLeave ? props.onLeave() : navigate('/messages'))
  const me = bridge.clients.did
  const convoId = () => props.convoId
  const [convoRead, {refetch: refetchConvo, mutate: setConvo}] = createResource(convoId, (id) => getConvo(bridge, id))
  /* Read through this: a resource that failed throws when read, which would take the whole column down (a gone account's chat). */
  const convo = () => (convoRead.error ? undefined : convoRead())
  const [messages, setMessages] = createSignal<Message[]>([])
  const [older, setOlder] = createSignal<string>()
  const [loadError, setLoadError] = createSignal<string>()
  const [text, setText] = createSignal('')
  const [sending, setSending] = createSignal(false)
  const sendHint = createUniqueId()
  let list: HTMLOListElement | undefined
  /* A post shared from its Share menu (Send via chat), attached until sent or removed. */
  /* In a column the address belongs to the page, so a shared post only comes with an address-opened chat. */
  const [search, setSearch] = props.inColumn ? [{embed: undefined as string | undefined}, (_: {embed?: string}) => {}] as const : useSearchParams<{embed?: string}>()
  const [shared] = createResource(
    () => search.embed,
    async (uri) => {
      const r = (await bridge.clients.appviewClient.call(app.bsky.feed.getPosts, {uris: [uri as never]})) as unknown as {posts: PostView[]}
      return r.posts[0] ?? null
    },
  )
  /* Only while the link still names it: a resource keeps its last value once its source goes. */
  const sharedPost = () => (!search.embed || shared.error ? undefined : (shared() ?? undefined))
  const sharedView = (p: PostView) =>
    ({
      $type: 'app.bsky.embed.record#view',
      record: {$type: 'app.bsky.embed.record#viewRecord', uri: p.uri, cid: p.cid, author: p.author, value: p.record, indexedAt: p.indexedAt, embeds: p.embed ? [p.embed] : []},
    }) as unknown as EmbedView

  const merge = (incoming: Message[]) => {
    const byId = new Map(messages().map((m) => [m.id, m]))
    for (const m of incoming) byId.set(m.id, m)
    setMessages((prev) => keepSame(prev, [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt))))
  }
  /*
   * The column (or page) the chat scrolls in. The message box is sticky at
   * its bottom, over the end of the list, so "the end" means scrolled all
   * the way down, not the last message's own edge (scrolling that into view
   * left it under the box).
   */
  const scroller = (): HTMLElement => {
    for (let el = list?.parentElement; el && el !== document.body; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el
    }
    return (document.scrollingElement as HTMLElement) ?? document.documentElement
  }
  /* Within a message or so of the end. */
  const nearEnd = () => {
    const el = scroller()
    return el.scrollHeight - el.scrollTop - el.clientHeight < 120
  }
  const toEnd = (smooth = false) =>
    requestAnimationFrame(() => {
      const el = scroller()
      el.scrollTo({top: el.scrollHeight, behavior: smooth ? scrollBehavior() : 'auto'})
    })
  /*
   * Read only while you're looking: an open chat in a window you've left (another
   * window or app in front) leaves new messages unread, so the badge counts them,
   * and marks them read when you come back.
   */
  let unreadUpTo: string | undefined
  const looking = () => document.visibilityState === 'visible' && document.hasFocus()
  const readUpTo = (id: string) => {
    unreadUpTo = id
    if (!looking()) return
    unreadUpTo = undefined
    void markRead(bridge, convoId(), id).then(() => refreshChatUnread(bridge))
  }
  onMount(() => {
    const onBack = () => unreadUpTo && readUpTo(unreadUpTo)
    window.addEventListener('focus', onBack)
    document.addEventListener('visibilitychange', onBack)
    onCleanup(() => {
      window.removeEventListener('focus', onBack)
      document.removeEventListener('visibilitychange', onBack)
    })
  })
  const loadLatest = async (first = false) => {
    try {
      const r = await getMessages(bridge, convoId())
      /* Reading at the end: a new message scrolls into view. Reading further up: you stay where you are. */
      const atEnd = pinned || nearEnd()
      const before = messages().length
      const known = new Set(messages().map((m) => m.id))
      merge(r.messages)
      if (!first && atEnd && messages().length > before) toEnd(true)
      /* New messages from others are read out; the history on opening, and your own, are not. */
      if (!first) {
        const incoming = r.messages
          .filter((m) => !known.has(m.id) && !/#(deleted|system)MessageView$/.test(m.$type ?? '') && m.sender?.did !== me)
          .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
        if (incoming.length) announceDeck(incoming.map((m) => `${nameOf(m.sender.did)}: ${m.text || (m.embed ? 'shared a post' : '')}`).join('. '))
      }
      if (first) setOlder(r.cursor)
      setLoadError(undefined)
      const newest = r.messages[0]
      if (newest) readUpTo(newest.id)
      if (first) toEnd()
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e))
    }
  }
  const loadOlder = async () => {
    const c = older()
    if (!c) return
    const r = await getMessages(bridge, convoId(), c)
    merge(r.messages)
    setOlder(r.cursor)
  }
  onMount(() => void loadLatest(true))
  /* In place, so what's being written stays. The chat itself is swapped in when it comes: a refetch would take it off the page meanwhile. */
  usePullRefresher({
    run: () =>
      Promise.all([
        loadLatest(),
        convoRead.error ? refetchConvo() : getConvo(bridge, convoId()).then((c) => void setConvo(c), () => undefined),
      ]),
    busy: () => false,
  })
  /*
   * Pinned to the end while you read there: when the list grows (a message
   * arrives, a picture or post preview finishes loading), it stays at the
   * end. Scrolling up unpins it; scrolling back down pins it again.
   */
  let pinned = true
  onMount(() => {
    const el = scroller()
    const onScroll = () => (pinned = nearEnd())
    el.addEventListener('scroll', onScroll, {passive: true})
    const ro = new ResizeObserver(() => pinned && toEnd())
    if (list) ro.observe(list)
    onCleanup(() => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
    })
  })
  /* Kept current while open. */
  const poll = setInterval(() => document.visibilityState === 'visible' && void loadLatest(), 4_000)
  onCleanup(() => clearInterval(poll))

  const title = () => (convo() ? convoTitle(convo()!, me) : 'Chat')
  const other = createMemo(() => {
    const o = convo()?.members.find((m) => m.did !== me)
    return o && recovered(o)
  })
  const isRequest = () => convo()?.status === 'request'

  const send = async (e: Event) => {
    e.preventDefault()
    const body = text().trim()
    const post = sharedPost()
    if ((!body && !post) || sending()) return
    setSending(true)
    try {
      const sent = await sendMessage(bridge, convoId(), body, post ? {$type: 'app.bsky.embed.record', record: {uri: post.uri, cid: post.cid}} : undefined)
      setText('')
      if (post) setSearch({embed: undefined})
      merge([sent])
      /* Your own message always shows, wherever you were reading. */
      toEnd()
    } catch (err) {
      showError(`Couldn’t send: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setSending(false)
    }
  }
  const toggleReaction = async (m: Message, value: string) => {
    const mine = !!m.reactions?.some((r) => r.value === value && r.sender.did === me)
    const next = mine
      ? (m.reactions ?? []).filter((r) => !(r.value === value && r.sender.did === me))
      : [...(m.reactions ?? []), {value, sender: {did: me}, createdAt: new Date().toISOString()}]
    merge([{...m, reactions: next}])
    try {
      await react(bridge, convoId(), m.id, value, !mine)
    } catch (err) {
      merge([m])
      showError(`Couldn’t react: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  const grouped = (m: Message) => {
    const out = new Map<string, {count: number; mine: boolean}>()
    for (const r of m.reactions ?? []) {
      const g = out.get(r.value) ?? {count: 0, mine: false}
      g.count++
      if (r.sender.did === me) g.mine = true
      out.set(r.value, g)
    }
    return [...out.entries()]
  }
  const sender = (did: string) => {
    const s = convo()?.members.find((m) => m.did === did)
    return s && recovered(s)
  }
  const nameOf = (did: string) => (did === me ? 'You' : sender(did) ? displayName(sender(did)!) : 'Someone')
  const [groupOpen, setGroupOpen] = createSignal(false)
  /* The full emoji picker, open for reacting to one message. */
  const [picking, setPicking] = createSignal<{m: Message; anchor: HTMLElement}>()

  return (
    <section class="conversation" aria-labelledby="convo-title">
      <div class="screen-head">
        <span class="member convo-head">
          <Show when={other()}>{(o) => <Avatar profile={o()} size={40} />}</Show>
          <span class="convo-head-names">
            <h1 id="convo-title">
              <Show when={other()} fallback={title()}>
                {(o) => <A href={profilePath(o().handle)}>{title()}</A>}
              </Show>
            </h1>
            <Show when={convo() && !isGroup(convo()!) && other()}>{(o) => <span class="muted convo-handle">@{o().handle}</span>}</Show>
            <Show when={convo() && isGroup(convo()!)}>
              <span class="muted convo-handle">{convo()!.members.length} people</span>
            </Show>
          </span>
        </span>
        <Show when={convo()}>
          {(c) => (
            <Menu
              label="Conversation options"
              floating
              items={[
                {label: 'Group members and name', hidden: !isGroup(c()), onSelect: () => setGroupOpen(true)},
                {
                  label: c().muted ? 'Unmute conversation' : 'Mute conversation',
                  onSelect: () =>
                    void muteConvo(bridge, c().id, !c().muted).then(
                      () => setConvo({...c(), muted: !c().muted}),
                      () => showError('Couldn’t change the mute.'),
                    ),
                },
                {
                  label: 'Leave conversation',
                  danger: true,
                  onSelect: () => {
                    if (!confirm('Leave this conversation? Your messages will be deleted for you, but not for the other participant.')) return
                    void leaveConvo(bridge, c().id).then(
                      () => leave(),
                      () => showError('Couldn’t leave the conversation.'),
                    )
                  },
                },
              ]}
            />
          )}
        </Show>
      </div>
      <Show when={older()}>
        <div class="feed-end">
          <button type="button" class="btn" onClick={() => void loadOlder()}>
            Load older messages
          </button>
        </div>
      </Show>
      <Show when={convoRead.error}>
        <div class="notice" role="alert">
          <span>This chat couldn’t be opened. The account may be gone.</span>
          <button type="button" class="btn" onClick={() => void refetchConvo()}>
            Try again
          </button>
        </div>
      </Show>
      <Show when={loadError() && !convoRead.error}>
        <p class="setting-error" role="alert">
          Couldn’t load messages: {loadError()}
        </p>
      </Show>
      {/* Not a live region: new messages from others are read out one by one as they arrive (loadLatest). */}
      <ol ref={list} class="messages" aria-label={`Messages with ${title()}`}>
        <For each={messages()}>
          {(m, i) => {
            const prev = () => messages()[i() - 1]
            const next = () => messages()[i() + 1]
            const newDay = () => !prev() || dayOf(prev()!.sentAt) !== dayOf(m.sentAt)
            const isSystem = (x?: Message) => x?.$type === 'chat.bsky.convo.defs#systemMessageView'
            const joins = (a?: Message, b?: Message) =>
              !!a && !!b && !isSystem(a) && !isSystem(b) && a.sender?.did === b.sender?.did && dayOf(a.sentAt) === dayOf(b.sentAt) && Date.parse(b.sentAt) - Date.parse(a.sentAt) < RUN_GAP
            const first = () => !joins(prev(), m)
            const lastOfRun = () => !joins(m, next())
            const mine = () => m.sender?.did === me
            const deleted = m.$type === 'chat.bsky.convo.defs#deletedMessageView'
            const inGroup = () => (convo()?.members.length ?? 0) > 2
            return (
              <>
                <Show when={newDay()}>
                  {/* A separator, not a list item, so the message count isn't inflated; its name is the day. */}
                  <li class="day-sep" role="separator" aria-label={dayLabel(m.sentAt)}>
                    <span>{dayLabel(m.sentAt)}</span>
                  </li>
                </Show>
                <Show
                  when={!isSystem(m)}
                  fallback={
                    <li class="message system">
                      <p class="muted">{systemText((m as unknown as {data: SystemData}).data, nameOf)}</p>
                    </li>
                  }
                >
                  <li class="message" classList={{mine: mine(), first: first(), last: lastOfRun()}}>
                    {/* Their picture beside the last bubble of a run, as in most chat apps. */}
                    <Show when={!mine()}>
                      <span class="message-face" aria-hidden="true">
                        <Show when={lastOfRun() && sender(m.sender.did)}>{(p) => <Avatar profile={p()} size={28} />}</Show>
                      </span>
                    </Show>
                    <div class="message-body">
                      <Show when={!mine() && inGroup() && first()}>
                        <span class="message-sender">{sender(m.sender.did) ? displayName(sender(m.sender.did)!) : 'Someone'}</span>
                      </Show>
                      {/* Who sent it, for screen readers on every message, unless the name is shown above it. */}
                      <Show when={!(!mine() && inGroup() && first())}>
                        <span class="sr">{nameOf(m.sender.did)}: </span>
                      </Show>
                      <div class="bubble-row">
                        <div class="bubble" classList={{deleted}} title={fullDate(m.sentAt)}>
                          <Show when={!deleted} fallback={<p class="message-text">Message deleted</p>}>
                            <Show when={m.text}>
                              <RichText text={m.text} facets={m.facets} class="message-text" />
                            </Show>
                            <Show when={m.embed}>{(e) => <Embed embed={e() as unknown as EmbedView} blurMedia={false} />}</Show>
                          </Show>
                        </div>
                        <Show when={!deleted}>
                          {/* Shown on hover or focus (always on touch screens). */}
                          <span class="message-actions">
                            <Menu
                              label={mine() ? 'React to your message' : `React to ${nameOf(m.sender.did)}’s message`}
                              class="message-menu react-menu"
                              button={<span aria-hidden="true">☺</span>}
                              items={[
                                ...QUICK_REACTIONS.map((v) => ({label: v, onSelect: () => void toggleReaction(m, v)})),
                                /* Any emoji at all, from the full picker (the same one as the composer's). */
                                {
                                  label: '＋',
                                  ariaLabel: 'More emoji',
                                  onSelect: () => {
                                    const anchor = document.activeElement as HTMLElement | null
                                    if (anchor) setPicking({m, anchor})
                                  },
                                },
                              ]}
                            />
                            <Menu
                              label={mine() ? 'Options for your message' : `Options for ${nameOf(m.sender.did)}’s message`}
                              class="message-menu"
                              items={[
                                {label: 'Copy message text', hidden: !m.text, onSelect: () => void navigator.clipboard?.writeText(m.text).then(() => showMessage('Copied to clipboard'))},
                                {
                                  label: 'Delete for me',
                                  danger: true,
                                  onSelect: () =>
                                    void deleteForMe(bridge, convoId(), m.id).then(
                                      () => setMessages((all) => all.filter((x) => x.id !== m.id)),
                                      () => showError('Couldn’t delete the message.'),
                                    ),
                                },
                              ]}
                            />
                          </span>
                        </Show>
                      </div>
                      <Show when={!deleted && grouped(m).length}>
                        <div class="reactions">
                          <For each={grouped(m)}>
                            {([value, g]) => (
                              <button type="button" class="reaction" aria-pressed={g.mine} onClick={() => void toggleReaction(m, value)}>
                                {value} {g.count > 1 ? g.count : ''}
                                <span class="sr">
                                  {g.count === 1 ? '' : ` from ${g.count}`}
                                  {g.mine ? ', remove your reaction' : ', add this reaction'}
                                </span>
                              </button>
                            )}
                          </For>
                        </div>
                      </Show>
                      <Show
                        when={lastOfRun()}
                        fallback={
                          /* The time of every message, for screen readers; on screen it shows under the last of a run. */
                          <span class="sr">
                            <time datetime={m.sentAt}>{clock(m.sentAt)}</time>
                          </span>
                        }
                      >
                        <time class="message-meta" datetime={m.sentAt} title={fullDate(m.sentAt)}>
                          {clock(m.sentAt)}
                        </time>
                      </Show>
                    </div>
                  </li>
                </Show>
              </>
            )
          }}
        </For>
      </ol>
      <Show when={picking()} keyed>
        {(p) => (
          <EmojiPopover
            anchor={p.anchor}
            label="React with any emoji"
            onPick={(v) => void toggleReaction(messages().find((x) => x.id === p.m.id) ?? p.m, v)}
            onClose={() => setPicking(undefined)}
          />
        )}
      </Show>
      <Show when={groupOpen() && convo()}>
        {(c) => (
          <GroupDialog
            convoId={c().id}
            name={c().kind?.name ?? ''}
            onClose={() => setGroupOpen(false)}
            onRenamed={(name) => {
              setConvo({...c(), kind: {...(c().kind ?? {$type: 'chat.bsky.convo.defs#groupConvo'}), name}})
              showMessage('Group renamed')
            }}
          />
        )}
      </Show>
      <Show
        when={!isRequest() && !convoRead.error}
        fallback={
          <Show when={isRequest()}>
          <div class="chat-request pad">
            <p>This is a chat request. Accept it to reply.</p>
            <div class="form-actions">
              <button
                type="button"
                class="btn primary"
                onClick={() =>
                  void acceptConvo(bridge, convoId()).then(
                    () => void refetchConvo(),
                    () => showError('Couldn’t accept the request.'),
                  )
                }
              >
                Accept
              </button>
              <button type="button" class="btn" onClick={() => void leaveConvo(bridge, convoId()).then(leave)}>
                Reject
              </button>
            </div>
          </div>
          </Show>
        }
      >
        <Show when={sharedPost()}>
          {(p) => (
            <div class="message-shared" role="group" aria-label="Post to send">
              <Embed embed={sharedView(p())} blurMedia={false} />
              <button type="button" class="btn" onClick={() => setSearch({embed: undefined})}>
                Remove post
              </button>
            </div>
          )}
        </Show>
        <form class="message-form" onSubmit={send}>
          <label for="message-text" class="sr">
            Write a message
          </label>
          <span id={sendHint} class="sr">
            Enter sends. Shift+Enter starts a new line.
          </span>
          <textarea
            id="message-text"
            aria-describedby={sendHint}
            rows={1}
            ref={(el) => {
              /* Grows with what's written, up to a few lines, then scrolls. */
              createEffect(() => {
                text()
                el.style.height = 'auto'
                el.style.height = `${Math.min(el.scrollHeight, 160)}px`
                el.classList.toggle('full', el.scrollHeight > 160)
              })
            }}
            maxLength={10000}
            placeholder="Write a message"
            value={text()}
            onInput={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              /* Enter sends and Shift+Enter starts a new line. */
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <button type="submit" class="message-send" aria-label="Send" title="Send (Enter)" disabled={(!text().trim() && !sharedPost()) || sending()}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z" fill="currentColor" />
            </svg>
          </button>
        </form>
      </Show>
    </section>
  )
}
