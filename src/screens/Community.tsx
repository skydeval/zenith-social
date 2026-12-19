import {A, useNavigate, useParams, useSearchParams} from '@solidjs/router'
import {accountLabel} from '../state/handles'
import {createEffect, createMemo, createSignal, createUniqueId, For, on, onMount, Show} from 'solid-js'

import {getCurrentClients} from '#/horizon/routing/current-clients'
import {
  type CommunityDetail,
  type CommunityMember,
  decideCommunityRequest,
  inviteToCommunity,
  listCommunityMembers,
  cancelCommunityInvitation,
  removeFromCommunity,
} from '#/horizon/umbrae/communities'
import {type CommunityRef, communityRef} from '#/horizon/umbrae/rules/community-key'
import {communitySpace} from '#/horizon/umbrae/rules/space'
import {servingManagingApp} from '#/horizon/umbrae/profile-scopes'
import {type CommunityFeedView, createCommunityFeed, deleteCommunityFeed, getCommunityFeed, listCommunityFeeds, updateCommunityFeed} from '#/horizon/umbrae/feeds'

import {returnHereAfterSignIn, signUp} from '../auth'
import {Avatar} from '../components/Avatar'
import {copyText} from '../components/MediaControls'
import {isGuest, setSignInOpen} from '../state/guest'
import {Dialog} from '../components/Dialog'
import {FeedList} from '../components/FeedList'
import {communityFeedPosts, communityPosts} from '../horizon/extras'
import {umbraeReadable} from '../horizon/umbrae'
import {app} from '../lexicons'
import {focusAfter, neighbourOf} from '../lib/focus'
import {displayName, profilePath} from '../lib/paths'
import {useApp} from '../state/api-context'
import {keptSignal} from '../state/scroll-root'
import {createFeed} from '../state/feed'
import {showError, showMessage} from '../state/interactions'
import {setScreenTitle} from '../state/titles'
import {communityErrorText, join, leave, myCommunities, readCommunity, refreshAuthorFeeds} from '../state/umbrae-communities'
import type {ProfileBasic} from '../types'
import {ListEditor as PeopleEditor} from './settings/Audiences'
import {ListPeople} from './HiddenList'
import {getServedHiddenList, getServedHiddenLists, type ServedHiddenList} from '#/horizon/umbrae/list-subscriptions'
import {getServedListAvatar} from '#/horizon/umbrae/list-avatar'
import {ListIcon} from '../components/Icons'
import {HIDDEN_PURPOSE_LABEL, isModPurpose, type ListAction, setSubscribed, subscribedTo, subscriptionAction} from '../state/umbrae-lists'
import {type Purpose} from '#/horizon/umbrae/rules/list'

/*
 * Umbrae communities (v0.8.0): a community is a membership its app keeps,
 * named {app, key}, never an account. You write in your own space for it;
 * everything is read through its app. Here: the communities you're in, one
 * community (join, leave, invitations; its posts, feeds and lists; for
 * moderators, its members), and one community feed. Addresses carry the key,
 * and the app as `?app=`.
 */
const appQuery = (ref: CommunityRef) => `?app=${encodeURIComponent(ref.app)}`
export const communityPath = (ref: CommunityRef) => `/community/${encodeURIComponent(ref.key)}${appQuery(ref)}`
export const communityFeedPath = (ref: CommunityRef, feedUri: string) => `/community/${encodeURIComponent(ref.key)}/feed/${encodeURIComponent(feedUri)}${appQuery(ref)}`

/* The community an address names: its key, and its app (the serving app when the address has none). */
function useCommunityRef() {
  const params = useParams<{key: string}>()
  const [search] = useSearchParams<{app?: string}>()
  const [fallbackApp, setFallbackApp] = createSignal<string>()
  void servingManagingApp().then(
    (a) => setFallbackApp(a ?? ''),
    () => setFallbackApp(''),
  )
  /* The same community stays the same object, so the screen doesn't reload when the fallback address arrives. */
  return createMemo(
    (): CommunityRef | undefined => {
      const app = search.app || fallbackApp()
      if (!app) return undefined
      try {
        return communityRef(app, decodeURIComponent(params.key))
      } catch {
        return undefined
      }
    },
    undefined,
    {equals: (a, b) => a?.app === b?.app && a?.key === b?.key},
  )
}

/* Your own space for a community: where you write, and the space key every member's posts there share. */
const ownSpace = (ref: CommunityRef) => {
  const did = getCurrentClients()?.did
  const s = did ? communitySpace(did, ref) : undefined
  return s?.ok ? s.value.toString() : ''
}

const JOIN_MODE: Record<CommunityDetail['joinMode'], string> = {
  open: 'Anyone can join',
  request: 'Join by request',
  invite: 'Invitation only',
}

/** A handle or DID as a DID, through the AppView. */
async function didOf(appview: ReturnType<typeof useApp>['bridge']['clients']['appviewClient'], actor: string): Promise<{did: string; profile?: ProfileBasic}> {
  const a = actor.trim().replace(/^@/, '')
  try {
    const p = (await appview.call(app.bsky.actor.getProfile, {actor: a as never})) as unknown as ProfileBasic
    return {did: p.did, profile: p}
  } catch {
    if (a.startsWith('did:')) return {did: a}
    throw new Error(`Couldn’t find @${a}.`)
  }
}

/* ---- Your communities ---- */

export function CommunitiesScreen() {
  const navigate = useNavigate()
  const id = createUniqueId()
  const [draft, setDraft] = createSignal('')
  onMount(() => setScreenTitle('Communities'))
  return (
    <section aria-labelledby={`${id}-title`}>
      <div class="screen-head">
        <h3 id={`${id}-title`}>Communities</h3>
      </div>
      <p class="muted pad">Umbrae communities: their posts stay off the public network, open to their members.</p>
      <form
        role="search"
        class="search-form"
        onSubmit={(e) => {
          e.preventDefault()
          const v = draft().trim().toLowerCase()
          if (v) navigate(`/community/${encodeURIComponent(v)}`)
        }}
      >
        <label for={`${id}-open`} class="sr">
          A community’s key
        </label>
        <input id={`${id}-open`} type="search" placeholder="A community’s key, like founders" value={draft()} onInput={(e) => setDraft(e.currentTarget.value)} autocomplete="off" />
        <button type="submit" class="btn primary">
          Open
        </button>
      </form>
      <h4 class="pad list-section-title">Yours</h4>
      <Show when={myCommunities()} fallback={<p class="muted pad">Loading…</p>}>
        {(list) => (
          <Show when={list().length} fallback={<p class="muted pad">You’re not in any communities yet.</p>}>
            <ul class="people" aria-label="Your communities">
              <For each={list()}>
                {(c) => (
                  <li class="person">
                    <A href={communityPath(c.community)} class="person-link">
                      <span class="person-names">
                        <b>{c.name}</b>
                        <span class="handle">
                          {c.role === 'writer' ? 'Writer' : 'Reader'}
                          {c.moderator ? ' · moderator' : ''}
                        </span>
                      </span>
                    </A>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        )}
      </Show>
    </section>
  )
}

/* ---- One community ---- */

/**
 * A community link opened signed out. Nothing about the community can be
 * read without signing in, so this says what it is and offers sign-in and
 * sign-up, both coming back here afterwards.
 */
function CommunityLanding() {
  const params = useParams<{key: string}>()
  const [search] = useSearchParams<{app?: string}>()
  const id = createUniqueId()
  /* This community's own page, to come back to once signed in. */
  const here = () => `/community/${encodeURIComponent(key())}${search.app ? `?app=${encodeURIComponent(search.app)}` : ''}`
  const key = () => {
    try {
      return decodeURIComponent(params.key)
    } catch {
      return params.key
    }
  }
  onMount(() => setScreenTitle('Umbrae community'))
  return (
    <section aria-labelledby={`${id}-title`} class="community-landing">
      <header class="list-head">
        <div>
          <h1 id={`${id}-title`}>An Umbrae community</h1>
          <p class="muted">
            <span class="kryph-badge hidden-badge">Umbrae community</span> {key()}
          </p>
          <p class="profile-bio">Its posts are seen only by the people in it. Sign in to Zenith Social with your Bluesky account to see it and join.</p>
          <div class="profile-actions">
            <button
              type="button"
              class="btn primary"
              onClick={() => {
                returnHereAfterSignIn(here())
                setSignInOpen(true)
              }}
            >
              Sign in to join
            </button>
            <button
              type="button"
              class="btn"
              onClick={() => {
                returnHereAfterSignIn(here())
                void signUp()
              }}
            >
              Create account
            </button>
          </div>
        </div>
      </header>
    </section>
  )
}

type Tab = 'posts' | 'feeds' | 'lists' | 'members'

export function CommunityScreen() {
  /* Signed out (a shared link): prism won't say anything about a community without a sign-in, so the page asks for one. */
  if (isGuest()) return <CommunityLanding />
  const ref = useCommunityRef()
  const {bridge} = useApp()
  const id = createUniqueId()
  const [search] = useSearchParams<{app?: string}>()
  /* This page's address for sharing: its app named only when the page was opened with one (the usual app needs none). */
  const shareLink = (c: CommunityRef) => `${location.origin}/community/${encodeURIComponent(c.key)}${search.app ? `?app=${encodeURIComponent(c.app)}` : ''}`
  const [detail, setDetail] = createSignal<CommunityDetail>()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [tab, setTab] = keptSignal<Tab>('community-tab', 'posts')
  const [confirmLeave, setConfirmLeave] = createSignal(false)

  const load = async () => {
    setError(undefined)
    try {
      const r = ref()
      if (!r) return
      setDetail(await readCommunity(r))
    } catch (e) {
      setError(communityErrorText(e))
    }
  }
  createEffect(
    on(ref, () => {
      setDetail(undefined)
      setTab('posts')
      void load()
    }),
  )
  createEffect(() => {
    const d = detail()
    if (d) setScreenTitle(d.name)
  })

  const member = () => detail()?.viewer.state === 'member'
  const moderator = () => member() && !!detail()?.viewer.moderator
  const tabs = (): Tab[] => (member() ? ['posts', 'feeds', 'lists', ...(moderator() ? (['members'] as const) : [])] : [])

  const act = async (what: () => Promise<unknown>, done: string) => {
    if (busy()) return
    setBusy(true)
    try {
      await what()
      showMessage(done)
      await load()
      focusAfter(`#${id}-actions button`)
    } catch (e) {
      showError(communityErrorText(e))
    } finally {
      setBusy(false)
    }
  }
  const did = () => detail()!.community

  /* Read through the community's app, across its members' spaces. */
  const posts = createMemo(() => {
    const d = detail()
    return d && member() ? createFeed((cursor) => communityPosts(bridge, d.community, cursor)) : undefined
  })

  return (
    <section aria-labelledby={`${id}-title`}>
      <Show when={!umbraeReadable()}>
        <p class="muted pad">Communities need Umbrae, which isn’t on for this account.</p>
      </Show>
      <Show when={error()}>
        <div class="notice" role="alert">
          <span>{error()}</span>
          <button type="button" class="btn" onClick={() => void load()}>
            Try again
          </button>
        </div>
      </Show>
      <Show when={!detail() && !error()}>
        <p class="muted pad">Loading…</p>
      </Show>
      <Show when={detail()}>
        {(d) => (
          <>
            <header class="list-head">
              <div>
                <h1 id={`${id}-title`}>{d().name}</h1>
                <p class="muted">
                  <span class="kryph-badge hidden-badge">Umbrae community</span> {JOIN_MODE[d().joinMode]}
                  {member() ? (d().viewer.role === 'writer' ? ' · you can post here' : ' · you can read here') : ''}
                  {moderator() ? ' · you moderate it' : ''}
                </p>
                <Show when={d().description}>
                  <p class="profile-bio">{d().description}</p>
                </Show>
                <div id={`${id}-actions`} class="profile-actions">
                  {/*
                   * Someone not in it: open joins, by request asks, and invite-only
                   * asks its moderators for an invitation. An invite-only community
                   * shows to strangers only when it's listed (prism hides the rest).
                   */}
                  <Show when={d().viewer.state === 'none'}>
                    <button
                      type="button"
                      class="btn primary"
                      aria-busy={busy()}
                      onClick={() => void act(() => join(did()), d().joinMode === 'open' ? 'You joined' : d().joinMode === 'invite' ? 'Invitation requested' : 'Request sent')}
                    >
                      {d().joinMode === 'open' ? 'Join' : d().joinMode === 'invite' ? 'Request an invite' : 'Ask to join'}
                    </button>
                  </Show>
                  <Show when={d().viewer.state === 'requested'}>
                    <span class="muted">{d().joinMode === 'invite' ? 'You asked for an invitation.' : 'You asked to join.'}</span>
                    <button type="button" class="btn" aria-busy={busy()} onClick={() => void act(() => leave(did()), 'Request withdrawn')}>
                      Withdraw request
                    </button>
                  </Show>
                  <Show when={d().viewer.state === 'invited'}>
                    <span class="muted">You’re invited.</span>
                    <button type="button" class="btn primary" aria-busy={busy()} onClick={() => void act(() => join(did()), 'You joined')}>
                      Accept
                    </button>
                    <button type="button" class="btn" aria-busy={busy()} onClick={() => void act(() => leave(did()), 'Invitation declined')}>
                      Decline
                    </button>
                  </Show>
                  <Show when={member()}>
                    <button type="button" class="btn" onClick={() => setConfirmLeave(true)}>
                      Leave
                    </button>
                  </Show>
                  <Show when={d().viewer.state === 'removed'}>
                    <p class="muted">You were removed from this community. Your posts are still in your own account.</p>
                  </Show>
                  {/* A link to share: it opens this page, with Join for whoever may (and sign-in first for someone signed out). */}
                  <button type="button" class="btn" onClick={() => copyText(shareLink(d().community))}>
                    Copy link
                  </button>
                </div>
              </div>
            </header>
            <Show when={tabs().length}>
              <nav class="feed-tabs" aria-label="Community sections">
                <For each={tabs()}>
                  {(t) => (
                    <button type="button" class="feed-tab" classList={{active: tab() === t}} aria-pressed={tab() === t} onClick={() => setTab(t)}>
                      {t === 'posts' ? 'Posts' : t === 'feeds' ? 'Feeds' : t === 'lists' ? 'Lists' : 'Members'}
                    </button>
                  )}
                </For>
              </nav>
            </Show>
            <Show when={member() && tab() === 'posts' && posts()} keyed>
              {(f) => <FeedList feed={f} label={`Posts in ${d().name}`} empty="No posts here yet." />}
            </Show>
            <Show when={member() && tab() === 'feeds'}>
              <CommunityFeeds community={d()} />
            </Show>
            <Show when={member() && tab() === 'lists'}>
              <SharedLists space={ownSpace(d().community)} label={`Lists shared with ${d().name}`} />
            </Show>
            <Show when={moderator() && tab() === 'members'}>
              <CommunityMembers community={d()} />
            </Show>
            <Dialog open={confirmLeave()} onClose={() => setConfirmLeave(false)} title={`Leave ${d().name}?`} description="Your posts there leave the community too. They stay in your own account.">
              <div class="dialog-actions">
                <button type="button" class="btn" onClick={() => setConfirmLeave(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  class="btn danger"
                  onClick={() => {
                    setConfirmLeave(false)
                    void act(() => leave(did()), 'You left')
                  }}
                >
                  Leave
                </button>
              </div>
            </Dialog>
          </>
        )}
      </Show>
    </section>
  )
}

/* ---- Feeds ---- */

function CommunityFeeds(props: {community: CommunityDetail}) {
  const id = createUniqueId()
  const [feeds, setFeeds] = createSignal<CommunityFeedView[]>()
  const [making, setMaking] = createSignal(false)
  const read = async () => {
    const c = getCurrentClients()
    if (!c) return
    try {
      setFeeds((await listCommunityFeeds(c.pdsClient, {community: props.community.community, limit: 100})).feeds)
    } catch {
      setFeeds([])
    }
  }
  void read()
  /* Read again, keeping a just-made feed until prism lists it. */
  const readKeeping = async (uri: string, shown: CommunityFeedView) => {
    await read()
    setFeeds((list) => (list?.some((f) => f.uri === uri) ? list : [shown, ...(list ?? [])]))
  }
  return (
    <div>
      {/* Only the community's writers make feeds; readers read them. */}
      <Show when={props.community.viewer.role === 'writer'}>
        <div class="pad">
          <button
            id={`${id}-new`}
            type="button"
            class="btn"
            aria-expanded={making()}
            onClick={() => {
              setMaking(!making())
              if (making()) focusAfter('#audience-name')
            }}
          >
            New feed
          </button>
        </div>
      </Show>
      <Show when={making()}>
        <div class="inline-editor pad" role="group" aria-label="New feed">
          <p class="muted setting-desc">A feed has no algorithm: the people you add can send their posts in this community to it, and everyone in the community can read it.</p>
          <PeopleEditor
            noun="feed"
            max={5000}
            entry={{name: '', members: [getCurrentClients()?.did ?? ''].filter(Boolean)}}
            onCancel={() => {
              setMaking(false)
              focusAfter(`#${id}-new`)
            }}
            onSave={async (name, members) => {
              const c = getCurrentClients()
              if (!c) throw new Error('Signed out.')
              if (!name.trim()) throw new Error('Please give your feed a name.')
              const made = await createCommunityFeed(c.pdsClient, props.community.community, {name: name.trim(), authors: members})
              setMaking(false)
              showMessage('Feed made')
              /* Shown at once: prism has it a few seconds later, when the list is read again. */
              const shown: CommunityFeedView = {
                uri: made.uri,
                cid: made.cid ?? '',
                space: '',
                creator: c.did,
                name: made.feed.name,
                ...(made.feed.description ? {description: made.feed.description} : {}),
                authorCount: made.feed.authors.length,
                viewer: {author: made.feed.authors.includes(c.did)},
                indexedAt: made.feed.createdAt,
              }
              setFeeds((list) => [shown, ...(list ?? []).filter((f) => f.uri !== made.uri)])
              void refreshAuthorFeeds()
              setTimeout(() => void readKeeping(made.uri, shown), 4000)
              focusAfter(`#${id}-new`)
            }}
          />
        </div>
      </Show>
      <Show when={feeds()} fallback={<p class="muted pad">Loading…</p>}>
        {(list) => (
          <Show when={list().length} fallback={<p class="muted pad">No feeds yet.</p>}>
            <ul class="people" aria-label={`Feeds in ${props.community.name}`}>
              <For each={list()}>
                {(f) => (
                  <li class="person">
                    <A href={communityFeedPath(props.community.community, f.uri)} class="person-link">
                      <span class="person-names">
                        <b>{f.name}</b>
                        <span class="handle">
                          {f.authorCount} {f.authorCount === 1 ? 'author' : 'authors'}
                          {f.viewer.author ? ' · you can post to it' : ''}
                        </span>
                        <Show when={f.description}>{(d) => <span class="person-bio">{d()}</span>}</Show>
                      </span>
                    </A>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        )}
      </Show>
    </div>
  )
}

/** One community feed: its posts; its maker can edit who may post to it, or delete it. */
export function CommunityFeedScreen() {
  const params = useParams<{key: string; feed: string}>()
  const ref = useCommunityRef()
  const navigate = useNavigate()
  const {bridge} = useApp()
  const id = createUniqueId()
  const uri = () => decodeURIComponent(params.feed)
  const [view, setView] = createSignal<{feed: CommunityFeedView; authors: string[]} | null>()
  const [editing, setEditing] = createSignal(false)
  const [confirmDelete, setConfirmDelete] = createSignal(false)
  const read = async () => {
    const c = getCurrentClients()
    if (!c) return
    try {
      setView((await getCommunityFeed(c.pdsClient, uri())) ?? null)
    } catch {
      setView(null)
    }
  }
  createEffect(on(uri, () => void read()))
  createEffect(() => {
    const v = view()
    if (v) setScreenTitle(v.feed.name)
  })
  const mine = () => view()?.feed.creator === getCurrentClients()?.did
  const posts = createMemo(() => {
    const u = uri()
    return createFeed((cursor) => communityFeedPosts(bridge, u, cursor))
  })
  return (
    <section aria-labelledby={`${id}-title`}>
      <Show when={view() !== undefined} fallback={<p class="muted pad">Loading…</p>}>
        <Show when={view()} fallback={<p class="muted pad">This feed was deleted or isn’t one you can see.</p>}>
          {(v) => (
            <>
              <header class="list-head">
                <div>
                  <h1 id={`${id}-title`}>{v().feed.name}</h1>
                  <p class="muted">
                    <span class="kryph-badge hidden-badge">Umbrae feed</span> {v().feed.authorCount} {v().feed.authorCount === 1 ? 'author' : 'authors'}
                  </p>
                  <Show when={v().feed.description}>
                    <p class="profile-bio">{v().feed.description}</p>
                  </Show>
                </div>
                <Show when={mine()}>
                  <div class="profile-actions">
                    <button
                      id={`${id}-edit`}
                      type="button"
                      class="btn"
                      aria-expanded={editing()}
                      onClick={() => {
                        setEditing(!editing())
                        focusAfter(editing() ? '#audience-name' : `#${id}-edit`)
                      }}
                    >
                      Edit
                    </button>
                    <button type="button" class="btn danger" onClick={() => setConfirmDelete(true)}>
                      Delete
                    </button>
                  </div>
                </Show>
              </header>
              <Show when={editing()}>
                <div class="inline-editor pad" role="group" aria-label={`Edit ${v().feed.name}`}>
                  <PeopleEditor
                    noun="feed"
                    max={5000}
                    entry={{name: v().feed.name, members: v().authors}}
                    onCancel={() => {
                      setEditing(false)
                      focusAfter(`#${id}-edit`)
                    }}
                    onSave={async (name, members) => {
                      const c = getCurrentClients()
                      if (!c) throw new Error('Signed out.')
                      if (!name.trim()) throw new Error('Please give your feed a name.')
                      await updateCommunityFeed(c.pdsClient, uri(), {name: name.trim(), description: v().feed.description, authors: members}, v().feed.indexedAt)
                      setEditing(false)
                      void refreshAuthorFeeds()
                      await read()
                      focusAfter(`#${id}-edit`)
                    }}
                  />
                </div>
              </Show>
              <FeedList feed={posts()} label={`Posts in ${v().feed.name}`} empty="No posts sent here yet." />
              <Dialog open={confirmDelete()} onClose={() => setConfirmDelete(false)} title="Delete this feed?" description="Posts sent to it stay in the community.">
                <div class="dialog-actions">
                  <button type="button" class="btn" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    class="btn danger"
                    onClick={async () => {
                      setConfirmDelete(false)
                      const c = getCurrentClients()
                      if (!c) return
                      try {
                        await deleteCommunityFeed(c.pdsClient, uri())
                        void refreshAuthorFeeds()
                        showMessage('Feed deleted')
                        const r = ref()
                        if (r) navigate(communityPath(r))
                      } catch (e) {
                        showError(`Couldn’t delete the feed: ${e instanceof Error ? e.message : String(e)}`)
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </Dialog>
            </>
          )}
        </Show>
      </Show>
    </section>
  )
}

/* ---- Members (moderators) ---- */

type MemberView = 'member' | 'requested' | 'invited'
const MEMBER_VIEW_LABEL: Record<MemberView, string> = {member: 'Members', requested: 'Requests', invited: 'Invited'}

function CommunityMembers(props: {community: CommunityDetail}) {
  const {bridge} = useApp()
  const id = createUniqueId()
  const [view, setView] = createSignal<MemberView>('member')
  const [members, setMembers] = createSignal<CommunityMember[]>()
  const [names, setNames] = createSignal(new Map<string, ProfileBasic>(), {equals: false})
  const [invite, setInvite] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [removing, setRemoving] = createSignal<CommunityMember>()
  /* Invited as a writer (posts) or a reader (reads only). */
  const [inviteRole, setInviteRole] = createSignal<'writer' | 'reader'>('writer')
  /* Whether the invitation names you: off unless you choose it. */
  const [nameMe, setNameMe] = createSignal(false)

  const read = async () => {
    const c = getCurrentClients()
    if (!c) return
    setMembers(undefined)
    try {
      const r = await listCommunityMembers(c.pdsClient, props.community.community, {state: view(), limit: 100})
      setMembers(r.members)
      const missing = r.members.map((m) => m.did).filter((d) => !names().has(d))
      for (let i = 0; i < missing.length; i += 25) {
        void bridge.clients.appviewClient.call(app.bsky.actor.getProfiles, {actors: missing.slice(i, i + 25) as never}).then(
          (res) => setNames((m) => ((res as unknown as {profiles: ProfileBasic[]}).profiles.forEach((p) => m.set(p.did, p)), m)),
          () => {},
        )
      }
    } catch (e) {
      setMembers([])
      showError(communityErrorText(e))
    }
  }
  createEffect(on(view, () => void read()))

  const run = async (what: () => Promise<unknown>, done: string) => {
    if (busy()) return
    setBusy(true)
    try {
      await what()
      showMessage(done)
      await read()
    } catch (e) {
      showError(communityErrorText(e))
    } finally {
      setBusy(false)
    }
  }
  const pds = () => getCurrentClients()!.pdsClient

  return (
    <div>
      <form
        class="search-form"
        onSubmit={(e) => {
          e.preventDefault()
          const handle = invite().trim()
          if (!handle) return
          void run(async () => {
            const {did} = await didOf(bridge.clients.appviewClient, handle)
            await inviteToCommunity(pds(), props.community.community, did, {role: inviteRole(), nameInviter: nameMe()})
            setInvite('')
          }, 'Invitation sent')
        }}
      >
        <label for={`${id}-invite`} class="sr">
          Invite someone by handle
        </label>
        <input id={`${id}-invite`} type="text" placeholder="Invite by handle" value={invite()} onInput={(e) => setInvite(e.currentTarget.value)} autocomplete="off" />
        <label for={`${id}-role`} class="sr">
          Invite as
        </label>
        <select id={`${id}-role`} value={inviteRole()} onChange={(e) => setInviteRole(e.currentTarget.value as 'writer' | 'reader')}>
          <option value="writer">Writer: reads and posts</option>
          <option value="reader">Reader: reads only</option>
        </select>
        <label class="check-row">
          <input type="checkbox" checked={nameMe()} onChange={(ev) => setNameMe(ev.currentTarget.checked)} />
          Show my name on the invitation
        </label>
        <button type="submit" class="btn primary" aria-busy={busy()}>
          Invite
        </button>
      </form>
      <nav class="feed-tabs" aria-label="Which people">
        <For each={['member', 'requested', 'invited'] as MemberView[]}>
          {(v) => (
            <button type="button" class="feed-tab" classList={{active: view() === v}} aria-pressed={view() === v} onClick={() => setView(v)}>
              {MEMBER_VIEW_LABEL[v]}
            </button>
          )}
        </For>
      </nav>
      <Show when={members()} fallback={<p class="muted pad">Loading…</p>}>
        {(list) => (
          <Show when={list().length} fallback={<p class="muted pad">{view() === 'requested' ? 'No requests.' : view() === 'invited' ? 'No one invited.' : 'No members yet.'}</p>}>
            <ul class="people" aria-label={MEMBER_VIEW_LABEL[view()]}>
              <For each={list()}>
                {(m) => {
                  const p = () => names().get(m.did)
                  const name = () => (p() ? displayName(p()!) : accountLabel(m.did, m.handle))
                  return (
                    <li class="person">
                      <A href={profilePath(p()?.handle ?? m.handle ?? m.did)} class="person-link">
                        <Avatar profile={p() ?? {did: m.did, handle: m.handle ?? m.did}} size={40} noCard />
                        <span class="person-names">
                          <b>{name()}</b>
                          <span class="handle">
                            {accountLabel(m.did, p()?.handle ?? m.handle)}
                            {m.role === 'reader' ? ' · reader' : m.role === 'writer' ? ' · writer' : ''}
                            {m.moderator ? ' · moderator' : ''}
                          </span>
                        </span>
                      </A>
                      <Show when={view() === 'requested'}>
                        <button type="button" class="btn primary" aria-busy={busy()} onClick={() => void run(() => decideCommunityRequest(pds(), props.community.community, m.did, true), `${name()} joined`)}>
                          Approve<span class="sr"> {name()}</span>
                        </button>
                        <button type="button" class="btn" aria-busy={busy()} onClick={() => void run(() => decideCommunityRequest(pds(), props.community.community, m.did, false), 'Request declined')}>
                          Decline<span class="sr"> {name()}</span>
                        </button>
                      </Show>
                      <Show when={view() === 'member' && m.did !== getCurrentClients()?.did}>
                        <button type="button" class="btn danger" onClick={() => setRemoving(m)}>
                          Remove<span class="sr"> {name()}</span>
                        </button>
                      </Show>
                      {/* Undo an invitation sent by mistake: they're left as if never invited, not removed. */}
                      <Show when={view() === 'invited'}>
                        <button
                          type="button"
                          class="btn"
                          aria-busy={busy()}
                          onClick={(e) => {
                            const next = neighbourOf(e.currentTarget.closest('li'), 'button')
                            void run(() => cancelCommunityInvitation(pds(), props.community.community, m.did), 'Invitation withdrawn').then(() =>
                              focusAfter([next, `#${id}-invite`]),
                            )
                          }}
                        >
                          Withdraw invitation<span class="sr"> to {name()}</span>
                        </button>
                      </Show>
                    </li>
                  )
                }}
              </For>
            </ul>
          </Show>
        )}
      </Show>
      <Dialog
        open={!!removing()}
        onClose={() => setRemoving(undefined)}
        title={`Remove ${removing() ? (names().get(removing()!.did) ? displayName(names().get(removing()!.did)!) : (removing()!.handle ?? 'them')) : 'them'}?`}
        description="They can’t post here any more, and their posts leave the community. They keep them in their own account."
      >
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={() => setRemoving(undefined)}>
            Cancel
          </button>
          <button
            type="button"
            class="btn danger"
            onClick={() => {
              const m = removing()
              setRemoving(undefined)
              if (m) void run(() => removeFromCommunity(pds(), props.community.community, m.did), 'Removed')
            }}
          >
            Remove
          </button>
        </div>
      </Dialog>
    </div>
  )
}

/* ---- Lists shared with a community (or any audience) ---- */

export const sharedListPath = (uri: string) => `/lists/umbrae-shared/${encodeURIComponent(uri)}`

/*
 * A shared list's Subscribe controls. A moderation list asks first whether
 * it mutes or blocks for you (a subscription without one applies nothing,
 * Umbrae 0.10), and once subscribed shows which, with a switch. A user list
 * subscribes as it is.
 */
function SubscribeButton(props: {list: {uri: string; cid?: string; name: string; creator: string; purpose?: Purpose}}) {
  const [busy, setBusy] = createSignal(false)
  const on = () => subscribedTo(props.list.uri)
  const mod = () => !!props.list.purpose && isModPurpose(props.list.purpose)
  const action = () => subscriptionAction(props.list.uri)
  const run = async (subscribe: boolean, how?: ListAction) => {
    if (busy()) return
    setBusy(true)
    try {
      await setSubscribed(props.list, subscribe, how)
      showMessage(
        !subscribe
          ? `Unsubscribed from ${props.list.name}`
          : how === 'block'
            ? `${props.list.name} now blocks the people on it, for you`
            : how === 'mute'
              ? `${props.list.name} now mutes the people on it, for you`
              : `Subscribed to ${props.list.name}`,
      )
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Show when={props.list.creator !== getCurrentClients()?.did && on() !== undefined}>
      <Show
        when={mod()}
        fallback={
          <button type="button" class="btn" classList={{primary: !on()}} aria-pressed={!!on()} aria-busy={busy()} onClick={() => void run(!on())}>
            {on() ? 'Subscribed' : 'Subscribe'}
            <span class="sr"> to {props.list.name}</span>
          </button>
        }
      >
        <span class="sub-actions" role="group" aria-label={`Use ${props.list.name}`}>
          <Show
            when={on()}
            fallback={
              <>
                <button type="button" class="btn primary" aria-busy={busy()} onClick={() => void run(true, 'mute')}>
                  Subscribe to mute<span class="sr"> the people on {props.list.name}</span>
                </button>
                <button type="button" class="btn" aria-busy={busy()} onClick={() => void run(true, 'block')}>
                  Subscribe to block<span class="sr"> the people on {props.list.name}</span>
                </button>
              </>
            }
          >
            <span class="pill">{action() === 'block' ? 'Blocking with it' : action() === 'mute' ? 'Muting with it' : 'Not applied yet'}</span>
            <button type="button" class="btn" aria-busy={busy()} onClick={() => void run(true, action() === 'block' ? 'mute' : 'block')}>
              {action() === 'block' ? 'Mute instead' : 'Block instead'}
              <span class="sr"> with {props.list.name}</span>
            </button>
            <button type="button" class="btn" aria-busy={busy()} onClick={() => void run(false)}>
              Unsubscribe<span class="sr"> from {props.list.name}</span>
            </button>
          </Show>
        </span>
      </Show>
    </Show>
  )
}

function SharedLists(props: {space: string; label: string}) {
  const [lists, setLists] = createSignal<ServedHiddenList[]>()
  const c = getCurrentClients()
  if (c)
    void getServedHiddenLists(c.pdsClient, {space: props.space}).then(
      (l) => setLists(l),
      () => setLists([]),
    )
  return (
    <Show when={lists()} fallback={<p class="muted pad">Loading…</p>}>
      {(list) => (
        <Show when={list().length} fallback={<p class="muted pad">No lists shared here yet. Make one in Lists and choose this community under “Who can see it”.</p>}>
          <ul class="people" aria-label={props.label}>
            <For each={list()}>
              {(l) => (
                <li class="person">
                  <A href={sharedListPath(l.uri)} class="person-link">
                    <ServedListPicture list={l} size={40} />
                    <span class="person-names">
                      <b>{l.name}</b>
                      <span class="handle">
                        {HIDDEN_PURPOSE_LABEL[l.purpose]}
                        {l.itemCount !== undefined ? ` · ${l.itemCount} ${l.itemCount === 1 ? 'person' : 'people'}` : ''}
                      </span>
                      <Show when={l.description}>{(d) => <span class="person-bio">{d()}</span>}</Show>
                    </span>
                  </A>
                  <SubscribeButton list={l} />
                </li>
              )}
            </For>
          </ul>
        </Show>
      )}
    </Show>
  )
}

/* A shared list's picture, fetched from the serving app with the list's address (community lists too), or a list mark. */
function ServedListPicture(props: {list: ServedHiddenList; size: number}) {
  const [src, setSrc] = createSignal<string>()
  createEffect(
    on(
      () => props.list.avatar?.cid,
      () => {
        setSrc(undefined)
        const c = getCurrentClients()
        const got = c ? getServedListAvatar(c.pdsClient, props.list) : undefined
        void got?.then(setSrc, () => setSrc(undefined))
      },
    ),
  )
  return (
    <span class="list-pic-preview" classList={{empty: !src()}} style={{width: `${props.size}px`, height: `${props.size}px`, 'border-radius': `${Math.round(props.size / 6)}px`}}>
      <Show
        when={src()}
        fallback={
          <span class="list-pic-empty" aria-hidden="true">
            <ListIcon />
          </span>
        }
      >
        {(s) => <img src={s()} alt="" />}
      </Show>
    </span>
  )
}

/** A list someone shared with an audience you're in: its people, and Subscribe. */
export function SharedListScreen() {
  const params = useParams<{uri: string}>()
  const id = createUniqueId()
  const uri = () => decodeURIComponent(params.uri)
  const [got, setGot] = createSignal<{list: ServedHiddenList; items: {subject: string}[]} | null>()
  createEffect(
    on(uri, (u) => {
      setGot(undefined)
      const c = getCurrentClients()
      if (!c) return
      void getServedHiddenList(c.pdsClient, u, {limit: 100}).then(
        (r) => setGot(r ?? null),
        () => setGot(null),
      )
    }),
  )
  createEffect(() => {
    const g = got()
    if (g) setScreenTitle(g.list.name)
  })
  return (
    <section aria-labelledby={`${id}-title`}>
      <Show when={got() !== undefined} fallback={<p class="muted pad">Loading…</p>}>
        <Show when={got()} fallback={<p class="muted pad">This list was deleted or isn’t shared with you.</p>}>
          {(g) => (
            <>
              <header class="list-head">
                <ServedListPicture list={g().list} size={88} />
                <div>
                  <h1 id={`${id}-title`}>{g().list.name}</h1>
                  <p class="muted">
                    <span class="kryph-badge hidden-badge">Umbrae</span> {HIDDEN_PURPOSE_LABEL[g().list.purpose]} · shared with you
                  </p>
                  <Show when={g().list.description}>
                    <p class="profile-bio">{g().list.description}</p>
                  </Show>
                </div>
                <div class="profile-actions">
                  <SubscribeButton list={g().list} />
                </div>
              </header>
              <ListPeople dids={g().items.map((i) => i.subject)} label={`People on ${g().list.name}`} />
            </>
          )}
        </Show>
      </Show>
    </section>
  )
}

/** Lists `did` shared with audiences you're in, for their profile's Lists tab. */
export function ProfileSharedLists(props: {lists: ServedHiddenList[]; name: string}) {
  return (
    <Show when={props.lists.length}>
      <h3 class="pad list-section-title">Umbrae lists</h3>
      <p class="muted pad">Shared with groups or communities you’re in. They’re off the public network.</p>
      <ul class="people" aria-label={`Umbrae lists by ${props.name}`}>
        <For each={props.lists}>
          {(l) => (
            <li class="person">
              <A href={sharedListPath(l.uri)} class="person-link">
                <ServedListPicture list={l} size={40} />
                <span class="person-names">
                  <b>{l.name}</b>
                  <span class="handle">
                    {HIDDEN_PURPOSE_LABEL[l.purpose]}
                    {l.itemCount !== undefined ? ` · ${l.itemCount} ${l.itemCount === 1 ? 'person' : 'people'}` : ''}
                  </span>
                  <Show when={l.description}>{(d) => <span class="person-bio">{d()}</span>}</Show>
                </span>
              </A>
              <SubscribeButton list={l} />
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
}
