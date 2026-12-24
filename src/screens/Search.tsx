import {A, useSearchParams} from '@solidjs/router'
import {focusAfter, neighbourOf} from '../lib/focus'
import {announceDeck} from '../state/deck'
import {createStore} from 'solid-js/store'
import {createEffect, createMemo, createResource, createSignal, createUniqueId, For, on, onCleanup, onMount, Show} from 'solid-js'

import {Avatar} from '../components/Avatar'
import {FeedList} from '../components/FeedList'
import {PeopleList} from '../components/PeopleList'
import {searchKryphocron, searchPeople, searchPosts} from '../horizon/extras'
import {app} from '../lexicons'
import {editSaved} from '../lib/settings-edits'
import type {SavedFeed} from '../types'
import {accountPrefs} from '../state/account-prefs'
import {useApp} from '../state/api-context'
import {usePullRefresher} from '../state/scroll-root'
import {showError} from '../state/interactions'
import {addSavedFeed, feedPath, writeSavedFeeds} from '../state/saved-feeds'
import type {ProfileBasic, ProfileDetailed} from '../types'
import {suggestActors} from '../lib/handle-query'
import {blockWalled, relationTag} from '../lib/moderation'
import {parsePostRef} from '../lib/post-ref'
import {placeOfPostRef} from '../state/post-ref-lookup'
import {accountLabel} from '../state/handles'
import {displayName, postPath, postUri, profilePath} from '../lib/paths'
import {createFeed} from '../state/feed'
import {setScreenTitle} from '../state/titles'

type Tab = 'top' | 'latest' | 'people' | 'feeds' | 'kryphocron'
const LABEL: Record<Tab, string> = {top: 'Top', latest: 'Latest', people: 'People', feeds: 'Feeds', kryphocron: 'Kryphocron'}

type FeedView = {uri: string; displayName: string; avatar?: string; description?: string; likeCount?: number; creator: {handle: string}}

/*
 * Feeds as listed in Search and Explore: open one, or pin it to your feeds (one you'd saved without pinning gets pinned in place).
 * `hidePinned`: leave out the ones already pinned, where they're listed
 * just above.
 */
export function FeedResults(props: {load: () => Promise<FeedView[]>; label: string; empty: string; hidePinned?: boolean; announce?: boolean}) {
  const [feeds] = createResource(props.load)
  /* Search results: how many came, said once they're in (WCAG 4.1.3). */
  createEffect(
    on(
      () => feeds.loading,
      (loading, was) => {
        if (!props.announce || loading || !was) return
        const n = feeds.error ? -1 : (feeds() ?? []).length
        announceDeck(n < 0 ? 'Couldn’t load feeds.' : n ? `${n} ${n === 1 ? 'feed' : 'feeds'} found` : props.empty)
      },
    ),
  )
  const saved = () => (accountPrefs()?.savedFeeds ?? []) as SavedFeed[]
  const [justSaved, setJustSaved] = createSignal(new Set<string>(), {equals: false})
  const isPinned = (uri: string) => justSaved().has(uri) || saved().some((s) => s.value === uri && s.pinned)
  const shown = () => (props.hidePinned ? (feeds() ?? []).filter((f) => !isPinned(f.uri)) : (feeds() ?? []))
  const save = (f: FeedView) => {
    /* Saved already, just not pinned: pin that one. */
    const had = saved().find((s) => s.value === f.uri)
    if (had) {
      setJustSaved((s) => (s.add(f.uri), s))
      return void writeSavedFeeds(editSaved(saved(), had.id, 'pin')).catch(() => showError('Couldn’t pin this feed.'))
    }
    setJustSaved((s) => (s.add(f.uri), s))
    void addSavedFeed('feed', f.uri, true).catch(() => showError('Couldn’t pin this feed.'))
  }
  return (
    <Show when={!feeds.loading} fallback={<p class="muted pad">Loading…</p>}>
      <Show when={!feeds.error && shown().length} fallback={<p class="muted pad">{feeds.error ? 'Couldn’t load feeds.' : props.empty}</p>}>
        <ul class="people" aria-label={props.label}>
          <For each={shown()}>
            {(f) => (
              <li class="person">
                <A href={feedPath('feed', f.uri)} class="person-link">
                  <Avatar profile={{did: f.uri, handle: f.displayName, avatar: f.avatar}} size={40} />
                  <span class="person-names">
                    <b>{f.displayName}</b>
                    <span class="handle">
                      Feed by @{f.creator.handle}
                      {f.likeCount ? ` · Liked by ${f.likeCount}` : ''}
                    </span>
                    <Show when={f.description}>{(d) => <span class="person-bio">{d()}</span>}</Show>
                  </span>
                </A>
                <Show when={!isPinned(f.uri)} fallback={<span class="muted pill">Pinned</span>}>
                  <button
                    type="button"
                    class="btn follow-btn"
                    onClick={(e) => {
                      /* The button becomes the Pinned tag (or the row goes): focus moves to the feed's link, else the next row's. */
                      const row = e.currentTarget.closest('li')
                      const link = row?.querySelector('.person-link')
                      const near = neighbourOf(row, '.person-link')
                      save(f)
                      announceDeck(`Pinned ${f.displayName}`)
                      focusAfter([link, near])
                    }}
                  >
                    Pin<span class="sr"> {f.displayName}</span>
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Show>
  )
}

/* The query and tab kept by the column itself, shaped like the address's. */
function ownParams() {
  const [own, setOwn] = createStore<{q?: string; tab?: Tab}>({})
  return [own, (next: {q?: string; tab?: Tab}) => setOwn(next)] as const
}

/*
 * Search: posts (Top, Latest), people, and for a member kryphocron posts
 * through the shared kryphocron search. The query lives in the URL (?q=).
 */
/** `inColumn`: shown as a column of the deck: the query stays in the column, not the address. */
export function Search(props: {inColumn?: boolean}) {
  const {bridge} = useApp()
  const [params, setParams] = props.inColumn ? ownParams() : useSearchParams<{q?: string; tab?: Tab}>()
  const inputId = createUniqueId()
  const listId = createUniqueId()
  const [draft, setDraft] = createSignal(params.q ?? '')
  /*
   * The live dropdown, as you type: matching accounts, with an exact
   * handle (or DID) looked up directly and put first. Arrow keys move
   * through it, Enter opens the one picked (or searches, with none picked),
   * Escape closes it.
   */
  const [typed, setTyped] = createSignal('')
  let debounce = 0
  const onType = (v: string) => {
    setDraft(v)
    setActive(-1)
    setOpen(true)
    clearTimeout(debounce)
    debounce = window.setTimeout(() => setTyped(v.trim()), 150)
  }
  onCleanup(() => clearTimeout(debounce))
  const [suggestions] = createResource(typed, (term) =>
    suggestActors<ProfileBasic>((n, p) => av.call(n as never, p as never) as Promise<unknown>, {getProfile: app.bsky.actor.getProfile, typeahead: app.bsky.actor.searchActorsTypeahead}, term),
  )
  const shown = () => (suggestions.error ? [] : (suggestions.latest ?? []))
  const [open, setOpen] = createSignal(false)
  const [active, setActive] = createSignal(-1)
  const listShown = () => open() && !!draft().trim() && shown().length > 0
  const optionId = (i: number) => `${listId}-${i}`
  let listEl: HTMLUListElement | undefined
  const pick = (i: number) => {
    /* Click it while it's still in the page (so the column or the router opens it), then close. */
    listEl?.querySelectorAll<HTMLAnchorElement>('a.typeahead-option')[i]?.click()
    setOpen(false)
  }
  const onKey = (e: KeyboardEvent) => {
    const n = shown().length
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % n)
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i <= 0 ? n - 1 : i - 1))
    } else if (e.key === 'Escape' && listShown()) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      setActive(-1)
    } else if (e.key === 'Enter' && listShown() && active() >= 0) {
      e.preventDefault()
      pick(active())
    }
  }
  /* A post named by its author and record key (handle/rkey, an at:// address or a post link): offered as a link, and Enter opens it. */
  const av = bridge.clients.appviewClient
  const typedPost = createMemo(() => parsePostRef(draft()), undefined, {equals: (a, b) => a?.actor === b?.actor && a?.rkey === b?.rkey})
  let postLink: HTMLAnchorElement | undefined
  const [postAt] = createResource(typedPost, (r) => placeOfPostRef(bridge, r))
  /* Enter pressed while it's still being looked up: opened once it's found. */
  const [openWhenFound, setOpenWhenFound] = createSignal(false)
  createEffect(() => {
    const at = postAt.latest
    if (!openWhenFound() || postAt.loading || !at) return
    setOpenWhenFound(false)
    if ('href' in at) queueMicrotask(() => postLink?.click())
  })
  const q = () => (params.q ?? '').trim()
  const tabs = (): Tab[] => (bridge.source() ? ['top', 'latest', 'people', 'feeds', 'kryphocron'] : ['top', 'latest', 'people', 'feeds'])
  const tab = (): Tab => (params.tab && tabs().includes(params.tab) ? params.tab : 'top')

  onMount(() => {
    setScreenTitle('Search')
  })

  const feed = createMemo(() => {
    const query = q()
    const t = tab()
    if (!query || t === 'people' || t === 'feeds') return undefined
    return createFeed((cursor) =>
      t === 'kryphocron' ? searchKryphocron(bridge, query, cursor) : searchPosts(bridge, query, t === 'top' ? 'top' : 'latest', cursor),
    )
  })

  /* Pulled down: what's under the search box is read again (posts do it themselves), never what's typed in it. */
  const [round, setRound] = createSignal({n: 0})
  usePullRefresher({run: () => setRound((r) => ({n: r.n + 1})), busy: () => false})
  /* Under the column's own title heading. */
  const titleId = createUniqueId()
  return (
    <section aria-labelledby={props.inColumn ? undefined : titleId} aria-label={props.inColumn ? 'Search' : undefined}>
      <Show when={!props.inColumn}>
        <div class="screen-head">
          <h3 id={titleId}>Search</h3>
        </div>
      </Show>
      <form
        role="search"
        class="search-form"
        onSubmit={(e) => {
          e.preventDefault()
          setOpen(false)
          if (typedPost()) {
            if (postLink && !postAt.loading) postLink.click()
            else setOpenWhenFound(true)
            return
          }
          setParams({q: draft().trim() || undefined})
        }}
      >
        <label for={inputId} class="sr">
          Search posts and people
        </label>
        <div class="typeahead">
          <input
            id={inputId}
            type="search"
            placeholder="Search posts and people"
            value={draft()}
            onInput={(e) => onType(e.currentTarget.value)}
            onKeyDown={onKey}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            autocomplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listShown()}
            aria-controls={listId}
            aria-activedescendant={listShown() && active() >= 0 ? optionId(active()) : undefined}
          />
          <Show when={listShown()}>
            <ul ref={listEl} id={listId} role="listbox" aria-label="Accounts" class="typeahead-list">
              <For each={shown()}>
                {(p, i) => (
                  <li role="presentation">
                    <A
                      href={profilePath(p.handle)}
                      id={optionId(i())}
                      role="option"
                      aria-selected={active() === i()}
                      class="typeahead-option"
                      classList={{active: active() === i(), walled: !!relationTag(p)}}
                      tabIndex={-1}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(i())}
                      /*
                       * Closed just after the click, which the column may catch first. On a
                       * touch screen the click comes after the pointer's up, so it closes on
                       * the click itself: closing earlier lets the tap land on what's under
                       * the list.
                       */
                      onPointerUp={(e) => e.pointerType === 'mouse' && setTimeout(() => setOpen(false), 0)}
                      onClick={() => setTimeout(() => setOpen(false), 0)}
                    >
                      <Avatar profile={p} size={32} noCard />
                      <span class="typeahead-names">
                        {/* Across a block, the handle only, as in a People list. */}
                        <Show when={!blockWalled(p)} fallback={<b>@{p.handle}</b>}>
                          <b>{displayName(p)}</b>
                          <span class="handle">@{p.handle}</span>
                        </Show>
                      </span>
                      <Show when={relationTag(p)}>{(tag) => <span class="pill typeahead-tag">{tag()}</span>}</Show>
                    </A>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
        <button type="submit" class="btn primary">
          {typedPost() ? 'Open' : 'Search'}
        </button>
        <Show when={typedPost()}>
          {(r) => (
            <Show
              when={!postAt.loading && postAt.latest && 'href' in postAt.latest ? (postAt.latest as {href: string}) : undefined}
              fallback={
                <p class="search-post-ref muted" role="status">
                  {postAt.loading ? 'Looking up the post…' : ((postAt.latest as {missing?: string} | undefined)?.missing ?? 'That post couldn’t be looked up.')}
                </p>
              }
            >
              {(at) => (
                <A ref={postLink} class="search-post-ref" href={at().href}>
                  Go to post {r().rkey} by {r().actor.startsWith('did:') ? accountLabel(r().actor) : `@${r().actor}`}
                </A>
              )}
            </Show>
          )}
        </Show>
      </form>
      <Show when={q()}>
        <nav class="feed-tabs" aria-label="Result kinds">
          <For each={tabs()}>
            {(t) => (
              <button
                type="button"
                class="feed-tab"
                classList={{active: tab() === t}}
                aria-pressed={tab() === t}
                onClick={() => setParams({tab: t === 'top' ? undefined : t})}
              >
                {LABEL[t]}
              </button>
            )}
          </For>
        </nav>
        <Show when={tab() === 'feeds'}>
          <Show when={q() ? {query: q(), round: round()} : undefined} keyed>
            {({query}) => (
              <FeedResults
                announce
                label={`Feeds matching ${query}`}
                empty="No feeds found."
                load={async () =>
                  ((await av.call(app.bsky.unspecced.getPopularFeedGenerators, {query, limit: 30} as never)) as unknown as {feeds: FeedView[]}).feeds
                }
              />
            )}
          </Show>
        </Show>
        <Show
          when={tab() !== 'people'}
          fallback={
            <Show when={q() ? {query: q(), round: round()} : undefined} keyed>
              {({query}) => <PeopleList label={`People matching ${query}`} load={(c) => searchPeople(bridge, query, c)} empty="No one found." />}
            </Show>
          }
        >
          <Show when={feed()} keyed>
            {(f) => <FeedList feed={f} announce label={`${LABEL[tab()]} results for ${q()}`} empty="No posts found." />}
          </Show>
        </Show>
      </Show>
      <Show when={!q() && round()} keyed>
        <h3 class="explore-head">Suggested accounts</h3>
        <PeopleList
          label="Suggested accounts"
          empty="No suggestions right now."
          load={async (cursor) => {
            const r = (await av.call(app.bsky.actor.getSuggestions, {limit: 10, cursor} as never)) as unknown as {actors: ProfileDetailed[]; cursor?: string}
            return {items: r.actors, cursor: undefined}
          }}
        />
        <h3 class="explore-head">Discover new feeds</h3>
        <FeedResults
          label="Suggested feeds"
          empty="No suggestions right now."
          load={async () => ((await av.call(app.bsky.feed.getSuggestedFeeds, {limit: 10} as never)) as unknown as {feeds: FeedView[]}).feeds}
        />
      </Show>
    </section>
  )
}
