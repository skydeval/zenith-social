import {A, useParams} from '@solidjs/router'
import {createEffect, createMemo, createResource, createSignal, createUniqueId, For, Show} from 'solid-js'

import {toShareUrl} from '#/lib/strings/url-helpers'
import {bulkWriteFollows} from '#/screens/Onboarding/util'

import {FeedList} from '../components/FeedList'
import {Menu, type MenuItem} from '../components/Menu'
import {PeopleList} from '../components/PeopleList'
import {ReportDialog} from '../components/ReportDialog'
import {RichText} from '../components/RichText'
import {app} from '../lexicons'
import {displayName, profilePath, starterPackPath, readableLink} from '../lib/paths'
import {useApp} from '../state/api-context'
import {keptSignal} from '../state/scroll-root'
import {markFollowed} from '../state/follows'
import {listFeed} from '../state/home'
import {showError, showMessage} from '../state/interactions'
import type {ProfileDetailed} from '../types'
import {FeedResults} from './Search'
import {setScreenTitle} from '../state/titles'

/*
 * A starter pack: its name, creator and description, Follow all (everyone
 * on its list you don't follow yet, not yourself, not anyone blocked or
 * muted, written as one bulk follow with the pack as `via`), and its People, Feeds and Posts tabs. Its menu
 * copies the link and reports it.
 */
type Tab = 'people' | 'feeds' | 'posts'

type StarterPackView = {
  uri: string
  cid: string
  creator: ProfileDetailed
  record: {name?: string; description?: string; descriptionFacets?: unknown[]}
  list?: {uri: string; listItemCount?: number}
  feeds?: Array<{uri: string; displayName: string; avatar?: string; description?: string; creator: {handle: string}; likeCount?: number}>
  joinedAllTimeCount?: number
}

type ListItem = {subject: ProfileDetailed}

async function allMembers(call: (m: unknown, input: unknown) => Promise<unknown>, list: string): Promise<ListItem[]> {
  const out: ListItem[] = []
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    const r = (await call(app.bsky.graph.getList, {list, limit: 100, cursor})) as {items: ListItem[]; cursor?: string}
    out.push(...r.items)
    if (!r.cursor || seen.has(r.cursor)) break
    seen.add(r.cursor)
    cursor = r.cursor
  } while (cursor)
  return out
}

export function StarterPack() {
  const params = useParams<{name: string; rkey: string}>()
  const {api, bridge} = useApp()
  const c = bridge.clients
  const av = (m: unknown, input: unknown) => c.appviewClient.call(m as never, input as never) as Promise<unknown>
  const [pack] = createResource(
    () => `${params.name}/${params.rkey}`,
    async () => {
      const name = decodeURIComponent(params.name)
      const did = name.startsWith('did:') ? name : ((await api.profile(name)) as ProfileDetailed).did
      const r = (await av(app.bsky.graph.getStarterPack, {starterPack: `at://${did}/app.bsky.graph.starterpack/${decodeURIComponent(params.rkey)}`})) as {
        starterPack: StarterPackView
      }
      return r.starterPack
    },
  )
  const [tab, setTab] = keptSignal<Tab | undefined>('pack-tab', undefined)
  const [following, setFollowing] = createSignal(false)
  const [reporting, setReporting] = createSignal(false)
  const p = () => (pack.error ? undefined : pack())
  createEffect(() => {
    const sp = p()
    if (sp) setScreenTitle((sp.record as {name?: string}).name ?? 'Starter Pack')
  })
  const tabs = () => {
    const sp = p()
    if (!sp) return []
    const out: Array<{key: Tab; label: string}> = []
    if (sp.list) out.push({key: 'people', label: 'People'})
    if (sp.feeds?.length) out.push({key: 'feeds', label: 'Feeds'})
    if (sp.list) out.push({key: 'posts', label: 'Posts'})
    return out
  }
  /* The chosen tab while the pack offers it, else its first. */
  const current = () => {
    const t = tab()
    return t && tabs().some((x) => x.key === t) ? t : tabs()[0]?.key
  }
  const uid = createUniqueId()
  const titleId = `${uid}-title`
  const panelId = `${uid}-panel`
  const tabId = (t: Tab) => `${uid}-tab-${t}`
  const tabRefs: HTMLButtonElement[] = []
  /* The tablist pattern: arrow keys, Home and End move between the tabs. */
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const list = tabs()
    const n = list.length
    const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (next < 0 || !n) return
    e.preventDefault()
    setTab(list[next]!.key)
    tabRefs[next]?.focus()
  }
  const isOwn = () => p()?.creator.did === c.did
  const posts = createMemo(() => {
    const list = p()?.list?.uri
    return list ? listFeed(api, bridge, list) : undefined
  })

  const followAll = async () => {
    const sp = p()
    if (!sp?.list || following()) return
    setFollowing(true)
    try {
      const items = await allMembers(av, sp.list.uri)
      const dids = items
        .map((i) => i.subject)
        .filter((s) => s.did !== c.did && !s.viewer?.blocking && !s.viewer?.blockedBy && !s.viewer?.muted && !s.viewer?.following)
        .map((s) => s.did)
      const uris = await bulkWriteFollows(c.pdsClient, c.appviewClient, dids, {uri: sp.uri, cid: sp.cid})
      for (const [did, uri] of uris) markFollowed(did, uri)
      showMessage('All accounts have been followed!')
    } catch {
      showError('An error occurred while trying to follow all')
    } finally {
      setFollowing(false)
    }
  }

  const menu = (): MenuItem[] => [
    {
      label: 'Copy link',
      onSelect: () => {
        const sp = p()
        if (sp) void navigator.clipboard?.writeText(readableLink(toShareUrl(starterPackPath(sp.uri)))).then(() => showMessage('Copied to clipboard'))
      },
    },
    {label: 'Report Starter Pack', hidden: isOwn(), danger: true, onSelect: () => setReporting(true)},
  ]

  return (
    <section aria-labelledby={titleId}>
      <Show when={!pack.loading} fallback={<p class="muted pad">Loading…</p>}>
        <Show when={p()} fallback={<p class="muted pad">That Starter Pack could not be found.</p>}>
          {(sp) => (
            <>
              <div class="screen-head sp-head">
                <div>
                  <h1 id={titleId}>{sp().record.name ?? 'Starter Pack'}</h1>
                  <p class="muted">
                    Starter pack by{' '}
                    <A href={profilePath(sp().creator.handle)}>{isOwn() ? 'you' : displayName(sp().creator)}</A>
                  </p>
                </div>
                <div class="row-actions">
                  <Show when={!isOwn() && sp().list}>
                    <button type="button" class="btn primary" aria-disabled={following()} aria-busy={following()} onClick={() => void followAll()}>
                      {following() ? 'Following…' : 'Follow all'}
                    </button>
                  </Show>
                  <Menu label="Open Starter Pack menu" floating items={menu()} class="post-menu" />
                </div>
              </div>
              <Show when={sp().record.description || (sp().joinedAllTimeCount ?? 0) >= 25}>
                <div class="pad">
                  <Show when={sp().record.description}>
                    <RichText text={sp().record.description!} facets={sp().record.descriptionFacets as never} />
                  </Show>
                  <Show when={(sp().joinedAllTimeCount ?? 0) >= 25}>
                    <p class="muted">{sp().joinedAllTimeCount} people have joined Bluesky via this Starter Pack!</p>
                  </Show>
                </div>
              </Show>
              <Show when={tabs().length}>
                <div class="feed-tabs" role="tablist" aria-label="Starter pack">
                  <For each={tabs()}>
                    {(t, i) => (
                      <button
                        ref={(el) => (tabRefs[i()] = el)}
                        type="button"
                        role="tab"
                        id={tabId(t.key)}
                        class="feed-tab"
                        classList={{active: current() === t.key}}
                        aria-selected={current() === t.key}
                        aria-controls={panelId}
                        tabIndex={current() === t.key ? 0 : -1}
                        onClick={() => setTab(t.key)}
                        onKeyDown={(e) => onTabKey(e, i())}
                      >
                        {t.label}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <div id={panelId} role={current() ? 'tabpanel' : undefined} aria-labelledby={current() ? tabId(current()!) : undefined}>
                <Show when={current() === 'people' && sp().list}>
                  {(list) => (
                    <PeopleList
                      label="People in this starter pack"
                      load={async (cursor) => {
                        const r = (await av(app.bsky.graph.getList, {list: list().uri, limit: 50, cursor})) as {items: ListItem[]; cursor?: string}
                        return {items: r.items.map((i) => i.subject), cursor: r.cursor}
                      }}
                    />
                  )}
                </Show>
                <Show when={current() === 'feeds'}>
                  <FeedResults load={async () => (sp().feeds ?? []) as never} label="Feeds in this starter pack" empty="No feeds in this starter pack." />
                </Show>
                <Show when={current() === 'posts' && posts()} keyed>
                  {(f) => <FeedList feed={f} label="Posts from people in this starter pack" empty="No posts here yet." />}
                </Show>
              </div>
              <Show when={reporting()}>
                <ReportDialog
                  subject={{type: 'starterPack', uri: sp().uri, cid: sp().cid, nsid: 'app.bsky.graph.starterpack'}}
                  label="Report Starter Pack"
                  open
                  onClose={() => setReporting(false)}
                />
              </Show>
            </>
          )}
        </Show>
      </Show>
    </section>
  )
}
