import {ownGroups} from '../state/umbrae-groups'
import {mergeModLists} from '../lib/mod-lists'
import {myCommunities} from '../state/umbrae-communities'
import {type AtUriString, type DidString} from '@atproto/syntax'
import {blockActorList, muteActorList, unblockActorList, unmuteActorList} from '@bsky/sdk'
import {A, useNavigate, useParams} from '@solidjs/router'
import {settled} from '../lib/resource'
import {createMemo, createResource, createSignal, createUniqueId, For, onCleanup, onMount, Show} from 'solid-js'

import {uploadBlob} from '#/lib/api/upload-blob'

import {forgetBlockList} from '#/horizon/blocks/state'
import {followersSpace} from '#/horizon/umbrae/rules/space'
import {withListMuteNoted} from '#/horizon/mutes/track'

import {Avatar} from '../components/Avatar'
import {Dialog} from '../components/Dialog'
import {FrameControls} from '../components/EditProfile'
import {compressImage} from '../../shims/gallery'
import {AVATAR, drawFrame, type Frame, loadImage} from '../lib/crop'
import {focusAfter} from '../lib/focus'
import {FeedList} from '../components/FeedList'
import {PeopleList} from '../components/PeopleList'
import {ListIcon} from '../components/Icons'
import {OptionCards} from '../components/OptionCards'
import {app, com} from '../lexicons'
import {displayName, profilePath} from '../lib/paths'
import {accountPrefs} from '../state/account-prefs'
import {useApp} from '../state/api-context'
import {keptSignal} from '../state/scroll-root'
import {listFeed} from '../state/home'
import {showError, showMessage} from '../state/interactions'
import {addSavedFeed, feedPath, listUri} from '../state/saved-feeds'
import type {ProfileBasic, ProfileDetailed} from '../types'
import {setScreenTitle} from '../state/titles'
import {umbraeAvailable} from '../horizon/umbrae'
import {hiddenListPath, makeHiddenList} from '../state/umbrae-lists'
import {HiddenListRows} from './HiddenList'
import {noteFiltersChanged} from '../lib/app-push'

/*
 * Lists: your user lists and moderation lists, making new ones, and a list's own
 * page with its posts and people. The owner edits, deletes, adds and
 * removes people; anyone can save a user list as a feed, and mute or block
 * through a moderation list (Horizon's mute and block bookkeeping included).
 */
const CURATE = 'app.bsky.graph.defs#curatelist'
const MOD = 'app.bsky.graph.defs#modlist'

type ListView = {
  uri: string
  cid: string
  name: string
  purpose: string
  description?: string
  avatar?: string
  listItemCount?: number
  creator: ProfileBasic
  viewer?: {muted?: boolean; blocked?: string}
}

function ListRow(props: {list: ListView; byOther?: boolean}) {
  return (
    <li class="person">
      <A href={feedPath('list', props.list.uri)} class="person-link">
        <Avatar profile={{did: props.list.uri, handle: props.list.name, avatar: props.list.avatar}} size={40} />
        <span class="person-names">
          <b>{props.list.name}</b>
          <span class="handle">
            {props.list.purpose === MOD ? 'Moderation list' : 'User list'} · {props.list.listItemCount ?? 0} {props.list.listItemCount === 1 ? 'person' : 'people'}
          </span>
          <Show when={props.byOther}>
            <span class="handle">
              by @{props.list.creator.handle}
              {props.list.viewer?.blocked ? ' · Blocking' : props.list.viewer?.muted ? ' · Muting' : ''}
            </span>
          </Show>
          <Show when={props.list.description}>{(d) => <span class="person-bio">{d()}</span>}</Show>
        </span>
      </A>
    </li>
  )
}

/** Every page of a list call. */
async function allLists(get: (cursor?: string) => Promise<{lists: ListView[]; cursor?: string}>): Promise<ListView[]> {
  const out: ListView[] = []
  let cursor: string | undefined
  for (let i = 0; i < 10; i++) {
    const r = await get(cursor)
    out.push(...r.lists)
    cursor = r.cursor
    if (!cursor) break
  }
  return out
}


/** Also used by the composer's New reply list. */
export function ListEditor(props: {
  list?: ListView
  purpose: string
  lockPurpose?: boolean
  onClose: () => void
  onSaved: (uri: string) => void
  /** Offer an Umbrae list too (only you see it), opened at this path once made. */
  onSavedHidden?: (path: string) => void
}) {
  const {bridge} = useApp()
  const c = bridge.clients
  const [name, setName] = createSignal(props.list?.name ?? '')
  const [description, setDescription] = createSignal(props.list?.description ?? '')
  const [purpose, setPurpose] = createSignal(props.list?.purpose ?? props.purpose)
  /* Umbrae: public, or only you (in your Only me group). An Umbrae moderation list mutes or blocks by its own kind. */
  /* 'public', 'umbrae' (Only me), or a group's or community's space to share it with (v0.7.0). */
  const [where, setWhere] = createSignal<string>('public')
  const followersToShare = () => {
    const f = c.did ? followersSpace(c.did) : undefined
    return f?.ok ? f.value.toString() : undefined
  }
  const groupsToShare = () => (ownGroups() ?? []).map((g) => ({value: g.space.toString(), label: g.name?.trim() || 'Unnamed group'}))
  const communitiesToShare = () => (myCommunities() ?? []).filter((c) => c.role === 'writer').map((c) => ({value: c.space, label: `Everyone in ${c.name}`}))
  /* A shared Umbrae user list can be for starter packs (a reference list, v0.10.6): people on it can ask to be left out of its packs. */
  const [forPacks, setForPacks] = createSignal(false)
  const offerHidden = () => !props.list && !!props.onSavedHidden && umbraeAvailable()
  /* Every list can have a picture: public lists, and Umbrae lists since Umbrae 0.10. */
  const pictured = () => true
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  /* The name field is the one a missing name points at (WCAG 3.3.1). */
  const [nameMissing, setNameMissing] = createSignal(false)
  const fid = createUniqueId()
  let nameInput: HTMLInputElement | undefined

  /* The list's picture: undefined keeps it, null removes it, or a new image framed here. */
  const [picked, setPicked] = createSignal<{img: HTMLImageElement; frame: Frame} | null>()
  const urls: string[] = []
  onCleanup(() => urls.forEach((u) => URL.revokeObjectURL(u)))
  let fileInput: HTMLInputElement | undefined
  let changeBtn: HTMLButtonElement | undefined
  const preview = () => {
    const p = picked()
    if (p === null) return undefined
    return p ? drawFrame(p.img, {aspect: AVATAR.aspect, width: 240}, p.frame).path : props.list?.avatar
  }
  const pickImage = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image.')
      return
    }
    setError(undefined)
    const src = URL.createObjectURL(file)
    urls.push(src)
    try {
      setPicked({img: await loadImage(src), frame: {zoom: 1, x: 0.5, y: 0.5}})
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  /* The new picture, framed and compressed to the 1 MB both kinds of list allow: undefined keeps it, null removes it. */
  const preparedPicture = async (): Promise<{path: string; mime: string} | null | undefined> => {
    const p = picked()
    if (p === undefined || p === null) return p
    const framed = drawFrame(p.img, AVATAR, p.frame)
    const out = await compressImage(
      {alt: '', source: {id: 'list-avatar', path: framed.path, width: framed.width, height: framed.height, mime: 'image/png'}},
      {maxDimension: AVATAR.width, maxSize: 1_000_000},
    )
    return {path: out.path, mime: out.mime}
  }
  /* A public list record's `avatar`: a new blob, gone, or as it was. */
  const avatarField = async (): Promise<{set: unknown} | {remove: true} | undefined> => {
    const pic = await preparedPicture()
    if (pic === undefined) return undefined
    if (pic === null) return {remove: true}
    return {set: (await uploadBlob(c.pdsClient, pic.path, pic.mime)).blob}
  }

  const save = async (e: Event) => {
    e.preventDefault()
    if (busy()) return
    if (!name().trim()) {
      setNameMissing(true)
      setError('Please give your list a name.')
      nameInput?.focus()
      return
    }
    setNameMissing(false)
    setBusy(true)
    setError(undefined)
    try {
      if (offerHidden() && where() !== 'public') {
        /* Umbrae: the picture goes up with the list. */
        const picture = (await preparedPicture()) ?? undefined
        const common = {name: name().trim(), description: description().trim() || undefined, space: where() === 'umbrae' ? undefined : where(), picture}
        /* A moderation list is just that: whether it mutes or blocks is each subscriber's choice, yours too, on its page. */
        const made = await makeHiddenList(purpose() === MOD ? {...common, purpose: 'mod'} : {...common, purpose: forPacks() && where() !== 'umbrae' ? 'reference' : 'curate'})
        props.onSavedHidden!(hiddenListPath(made))
      } else if (props.list) {
        const avatar = await avatarField()
        const rkey = props.list.uri.split('/').pop()!
        const got = (await c.pdsClient.call(com.atproto.repo.getRecord, {repo: c.did as never, collection: 'app.bsky.graph.list' as never, rkey})) as unknown as {
          value: Record<string, unknown>
        }
        const record: Record<string, unknown> = {...got.value, name: name().trim(), description: description().trim() || undefined, descriptionFacets: undefined}
        if (avatar && 'set' in avatar) record.avatar = avatar.set
        else if (avatar) delete record.avatar
        await c.pdsClient.call(com.atproto.repo.putRecord, {repo: c.did as never, collection: 'app.bsky.graph.list' as never, rkey, record: record as never})
        props.onSaved(props.list.uri)
      } else {
        const avatar = await avatarField()
        const res = (await c.pdsClient.call(com.atproto.repo.createRecord, {
          repo: c.did as never,
          collection: 'app.bsky.graph.list' as never,
          record: {
            $type: 'app.bsky.graph.list',
            purpose: purpose(),
            name: name().trim(),
            description: description().trim() || undefined,
            ...(avatar && 'set' in avatar ? {avatar: avatar.set} : {}),
            createdAt: new Date().toISOString(),
          } as never,
        })) as unknown as {uri: string}
        props.onSaved(res.uri)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={props.onClose} title={props.list ? 'Edit list details' : purpose() === MOD ? 'Create moderation list' : 'Create user list'}>
      <form class="dialog-form list-editor" onSubmit={save}>
        <Show when={!props.list && !props.lockPurpose}>
          <OptionCards
            legend="List type"
            name="list-purpose"
            value={purpose()}
            options={[
              {value: CURATE, label: 'User list', detail: 'People to follow along with as a feed'},
              {value: MOD, label: 'Moderation list', detail: 'Mute or block everyone on it at once'},
            ]}
            onChange={setPurpose}
          />
        </Show>
        <Show when={offerHidden()}>
          <div class="form-field">
            <label for={`${fid}-where`} class="form-label">
              Who can see it
            </label>
            <span class="form-select-wrap">
              <select id={`${fid}-where`} class="form-select" value={where()} onChange={(e) => setWhere(e.currentTarget.value)}>
                <option value="public">Everyone (a public list)</option>
                <option value="umbrae">Only you (Umbrae)</option>
                <Show when={followersToShare()}>{(f) => <option value={f()}>Your Umbrae followers</option>}</Show>
                <Show when={groupsToShare().length}>
                  <optgroup label="Your Umbrae groups">
                    <For each={groupsToShare()}>{(g) => <option value={g.value}>{g.label}</option>}</For>
                  </optgroup>
                </Show>
                <Show when={communitiesToShare().length}>
                  <optgroup label="Umbrae communities">
                    <For each={communitiesToShare()}>{(c) => <option value={c.value}>{c.label}</option>}</For>
                  </optgroup>
                </Show>
              </select>
            </span>
          </div>
          <Show when={where() !== 'public' && where() !== 'umbrae' && purpose() !== MOD}>
            <label class="check-row">
              <input type="checkbox" checked={forPacks()} onChange={(e) => setForPacks(e.currentTarget.checked)} />
              For starter packs: people on it can ask to be left out of them
            </label>
          </Show>
        </Show>
        {/* The picture on the left with its buttons under it; the name and description beside it. Hidden lists have no picture. */}
        <div class="list-edit-main" classList={{'no-pic': !pictured()}}>
        <Show when={pictured()}>
        <div class="list-pic" role="group" aria-label="List picture">
          <span class="list-pic-preview" classList={{empty: !preview()}}>
            <Show
              when={preview()}
              fallback={
                <span class="list-pic-empty" aria-hidden="true">
                  <ListIcon />
                </span>
              }
            >
              {(src) => <img src={src()} alt="" />}
            </Show>
          </span>
          <input
            ref={fileInput}
            class="sr"
            type="file"
            accept="image/*"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              void pickImage(e.currentTarget.files?.[0] ?? undefined)
              e.currentTarget.value = ''
            }}
          />
          <span class="list-pic-btns">
            <button ref={changeBtn} type="button" class="list-pic-btn" onClick={() => fileInput?.click()}>
              {preview() ? 'Change picture' : 'Add picture'}
            </button>
            <Show when={preview()}>
              <button
                type="button"
                class="list-pic-btn"
                onClick={() => {
                  setPicked(null)
                  focusAfter(() => changeBtn)
                }}
              >
                Remove
              </button>
            </Show>
            <Show when={picked() !== undefined}>
              <button
                type="button"
                class="list-pic-btn"
                onClick={() => {
                  setPicked(undefined)
                  focusAfter(() => changeBtn)
                }}
              >
                Undo
              </button>
            </Show>
          </span>
        </div>
        </Show>
        <div class="list-edit-fields">
        <div class="form-field">
        <div class="form-field-head">
          <label for={`${fid}-name`} class="form-label">
            List name
          </label>
          <span class="form-count" aria-hidden="true">
            {name().length}/64
          </span>
        </div>
        <input
          ref={nameInput}
          id={`${fid}-name`}
          class="input"
          maxLength={64}
          value={name()}
          aria-invalid={nameMissing()}
          aria-describedby={nameMissing() && error() ? `${fid}-error` : undefined}
          onInput={(e) => {
            setName(e.currentTarget.value)
            if (nameMissing() && e.currentTarget.value.trim()) {
              setNameMissing(false)
              setError(undefined)
            }
          }}
        />
        </div>
        <div class="form-field">
        <div class="form-field-head">
          <label for={`${fid}-description`} class="form-label">
            Description
          </label>
          <span class="form-count" aria-hidden="true">
            {description().length}/300
          </span>
        </div>
        <textarea id={`${fid}-description`} class="input" rows={4} maxLength={300} placeholder="What's this list for?" value={description()} onInput={(e) => setDescription(e.currentTarget.value)} />
        </div>
        </div>
        </div>
        <Show when={pictured() && picked()}>{(p) => <FrameControls slot="avatar" label="list picture" frame={p().frame} onFrame={(frame) => setPicked({...p(), frame})} />}</Show>
        <Show when={error()}>
          <p id={`${fid}-error`} class="setting-error-inline" role="alert">
            {error()}
          </p>
        </Show>
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button type="submit" class="btn primary" aria-disabled={busy()} aria-busy={busy()}>
            {busy() ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** Your lists: user lists, or moderation lists only. */
export function MyLists(props: {kind: 'all' | 'mod'}) {
  const {bridge} = useApp()
  const navigate = useNavigate()
  const [creating, setCreating] = createSignal(false)
  /* Moderation lists: yours, and everyone else's you subscribe to (a subscription that fails to load leaves yours shown). */
  const [lists, {refetch}] = createResource(async () => {
    const av = bridge.clients.appviewClient
    type Page = {lists: ListView[]; cursor?: string}
    const own = allLists((cursor) => av.call(app.bsky.graph.getLists, {actor: bridge.clients.did as never, limit: 100, cursor} as never) as unknown as Promise<Page>)
    if (props.kind !== 'mod') return own
    const sub = (nsid: typeof app.bsky.graph.getListMutes | typeof app.bsky.graph.getListBlocks) =>
      allLists((cursor) => av.call(nsid as never, {limit: 100, cursor} as never) as unknown as Promise<Page>).catch(() => [] as ListView[])
    const [mine, blocks, mutes] = await Promise.all([own, sub(app.bsky.graph.getListBlocks), sub(app.bsky.graph.getListMutes)])
    return mergeModLists(mine, blocks, mutes)
  })
  const shown = () => (lists.error ? [] : (lists() ?? []).filter((l) => (props.kind === 'mod' ? l.purpose === MOD : l.purpose === CURATE)))
  const title = () => (props.kind === 'mod' ? 'Moderation lists' : 'Lists')
  const titleId = createUniqueId()
  onMount(() => {
    setScreenTitle(title())
  })
  return (
    <section aria-labelledby={titleId}>
      <div class="screen-head">
        <h1 id={titleId}>{title()}</h1>
        <button type="button" class="btn primary" aria-label={props.kind === 'mod' ? 'New moderation list' : 'New list'} aria-haspopup="dialog" onClick={() => setCreating(true)}>
          New
        </button>
      </div>
      <p class="muted pad">
        {props.kind === 'mod'
          ? 'Public, shareable lists of users to mute or block in bulk.'
          : 'Public, shareable lists which can be used to drive feeds.'}
      </p>
      <Show when={!lists.loading} fallback={<p class="muted pad">Loading…</p>}>
        <Show when={shown().length} fallback={<p class="muted pad">{lists.error ? 'Couldn’t load your lists.' : 'You have no lists.'}</p>}>
          <ul class="people" aria-label={title()}>
            <For each={shown()}>{(l) => <ListRow list={l} byOther={l.creator.did !== bridge.clients.did} />}</For>
          </ul>
        </Show>
      </Show>
      <HiddenListRows purposes={props.kind === 'mod' ? ['mod', 'mute', 'block'] : ['curate', 'reference']} label={props.kind === 'mod' ? 'Umbrae moderation lists' : 'Umbrae user lists'} />
      <Show when={creating()}>
        <ListEditor
          purpose={props.kind === 'mod' ? MOD : CURATE}
          onClose={() => setCreating(false)}
          onSaved={(uri) => {
            setCreating(false)
            void refetch()
            navigate(feedPath('list', uri))
          }}
          onSavedHidden={(path) => {
            setCreating(false)
            navigate(path)
          }}
        />
      </Show>
    </section>
  )
}

/** A list's page: its posts (user lists) and people, and what you can do with it. */
export function ListScreen() {
  const params = useParams<{did: string; rkey: string}>()
  const {api, bridge} = useApp()
  const navigate = useNavigate()
  const c = bridge.clients
  const uri = () => listUri(decodeURIComponent(params.did), decodeURIComponent(params.rkey))
  /*
   * A list just made isn't on the AppView for a moment: asked again a few
   * times before giving up, and your own list, still missing, is shown from
   * your server's copy meanwhile (its people come once the AppView has it).
   */
  const [list, {refetch}] = createResource(uri, async (u) => {
    let last: unknown
    for (const wait of [0, 1000, 2000, 3000, 4000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait))
      try {
        const r = (await c.appviewClient.call(app.bsky.graph.getList, {list: u as never, limit: 1} as never)) as unknown as {list: ListView}
        return r.list
      } catch (e) {
        last = e
      }
    }
    const [, , did, , rkey] = u.split('/')
    if (did === c.did && rkey) {
      const got = (await c.pdsClient.call(com.atproto.repo.getRecord, {repo: did as never, collection: 'app.bsky.graph.list' as never, rkey})) as unknown as {
        cid?: string
        value: {name?: string; purpose?: string; description?: string}
      }
      return {
        uri: u,
        cid: got.cid ?? '',
        name: got.value.name ?? 'List',
        purpose: got.value.purpose ?? CURATE,
        description: got.value.description,
        creator: {did, handle: c.handle},
        listItemCount: 0,
      } as ListView
    }
    throw last
  })
  const l = () => (list.error ? undefined : list())
  const owner = () => l()?.creator.did === c.did
  const [tab, setTab] = keptSignal<'posts' | 'people'>('list-tab', 'posts')
  const uid = createUniqueId()
  const titleId = `${uid}-title`
  const panelId = `${uid}-panel`
  const tabId = (t: 'posts' | 'people') => `${uid}-tab-${t}`
  const LIST_TABS = ['posts', 'people'] as const
  const tabRefs: HTMLButtonElement[] = []
  /* The tablist pattern: arrow keys, Home and End move between the tabs. */
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const n = LIST_TABS.length
    const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (next < 0) return
    e.preventDefault()
    setTab(LIST_TABS[next]!)
    tabRefs[next]?.focus()
  }
  const effectiveTab = () => (l()?.purpose === MOD ? 'people' : tab())
  const feed = createMemo(() => listFeed(api, bridge, uri()))
  const [editing, setEditing] = createSignal(false)
  const [confirmDelete, setConfirmDelete] = createSignal(false)
  const [adding, setAdding] = createSignal(false)
  const [viewer, setViewer] = createSignal<ListView['viewer']>()
  const v = () => viewer() ?? l()?.viewer ?? {}
  const [peopleKey, setPeopleKey] = createSignal(0)
  const [removed, setRemoved] = createSignal(new Set<string>(), {equals: false})
  /* listitem record by member DID, for removing people. */
  const items = new Map<string, string>()

  const saved = () => (accountPrefs()?.savedFeeds ?? []).some((s) => s.value === uri())
  const save = () =>
    void addSavedFeed('list', uri(), true).then(
      () => showMessage('Saved to your feeds'),
      () => showError('Couldn’t save this list.'),
    )

  const mute = async (on: boolean) => {
    setViewer({...v(), muted: on})
    try {
      await withListMuteNoted(uri(), on, c.appviewClient, () => c.appviewClient.call(on ? muteActorList : unmuteActorList, {list: uri() as AtUriString}))
      showMessage(on ? 'List muted' : 'List unmuted')
    } catch (e) {
      setViewer({...v(), muted: !on})
      showError(`There was an issue! ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const block = async (on: boolean) => {
    const before = v()
    setViewer({...before, blocked: on ? 'pending' : undefined})
    try {
      if (on) await c.pdsClient.call(blockActorList, {list: uri() as AtUriString})
      else {
        /* prism's cached copy of this list's blocks no longer applies. */
        forgetBlockList(c.did, uri())
        await c.pdsClient.call(unblockActorList, {list: uri() as AtUriString})
      }
      noteFiltersChanged()
      showMessage(on ? 'List blocked' : 'List unblocked')
    } catch (e) {
      setViewer(before)
      showError(`There was an issue! ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const remove = async () => {
    setConfirmDelete(false)
    try {
      /* Deletes the list and every listitem record that names it, in one applyWrites. */
      const writes: unknown[] = []
      let cursor: string | undefined
      for (let i = 0; i < 100; i++) {
        const r = (await c.pdsClient.call(com.atproto.repo.listRecords, {repo: c.did as never, collection: 'app.bsky.graph.listitem' as never, limit: 100, cursor} as never)) as unknown as {
          records: Array<{uri: string; value: {list?: string}}>
          cursor?: string
        }
        for (const rec of r.records) if (rec.value.list === uri()) writes.push({$type: 'com.atproto.repo.applyWrites#delete', collection: 'app.bsky.graph.listitem', rkey: rec.uri.split('/').pop()})
        cursor = r.cursor
        if (!cursor) break
      }
      writes.push({$type: 'com.atproto.repo.applyWrites#delete', collection: 'app.bsky.graph.list', rkey: uri().split('/').pop()})
      for (let i = 0; i < writes.length; i += 200) {
        await c.pdsClient.call(com.atproto.repo.applyWrites, {repo: c.did as never, writes: writes.slice(i, i + 200) as never})
      }
      showMessage('List deleted')
      navigate(l()?.purpose === MOD ? '/moderation/modlists' : '/lists')
    } catch (e) {
      showError(`Couldn’t delete the list: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const removePerson = async (p: ProfileDetailed) => {
    const item = items.get(p.did)
    if (!item || removed().has(p.did)) return
    try {
      await c.pdsClient.call(com.atproto.repo.deleteRecord, {repo: c.did as DidString, collection: 'app.bsky.graph.listitem' as never, rkey: item.split('/').pop()!})
      setRemoved((s) => (s.add(p.did), s))
    } catch (e) {
      showError(`Couldn’t remove: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <section aria-labelledby={titleId}>
      <Show when={list.error}>
        <div class="notice" role="alert">
          <span>Couldn't load this list.</span>
          <button type="button" class="btn" onClick={() => void refetch()}>
            Try again
          </button>
        </div>
      </Show>
      <Show when={l()}>
        {(lv) => (
          <>
            <header class="list-head">
              <Avatar profile={{did: lv().uri, handle: lv().name, avatar: lv().avatar}} size={64} />
              <div>
                <h1 id={titleId}>{lv().name}</h1>
                <p class="muted">
                  {lv().purpose === MOD ? 'Moderation list' : 'User list'} by <A href={profilePath(lv().creator.handle)}>{owner() ? 'you' : displayName(lv().creator)}</A>
                </p>
                <Show when={lv().description}>
                  <p class="profile-bio">{lv().description}</p>
                </Show>
              </div>
              <div class="profile-actions">
                <Show when={lv().purpose === CURATE && !saved()}>
                  <button type="button" class="btn primary" onClick={save}>
                    Save as a feed
                  </button>
                </Show>
                <Show when={lv().purpose === MOD}>
                  <button type="button" class="btn" onClick={() => void mute(!v().muted)}>
                    {v().muted ? 'Unmute list' : 'Mute list'}
                  </button>
                  <button type="button" class="btn danger" onClick={() => void block(!v().blocked)}>
                    {v().blocked ? 'Unblock list' : 'Block list'}
                  </button>
                </Show>
                <Show when={owner()}>
                  <button type="button" class="btn" onClick={() => setEditing(true)}>
                    Edit
                  </button>
                  <button type="button" class="btn danger" onClick={() => setConfirmDelete(true)}>
                    Delete
                  </button>
                </Show>
              </div>
            </header>
            <Show when={lv().purpose === CURATE}>
              <div class="feed-tabs" role="tablist" aria-label="List sections">
                <For each={LIST_TABS}>
                  {(t, i) => (
                    <button
                      ref={(el) => (tabRefs[i()] = el)}
                      type="button"
                      role="tab"
                      id={tabId(t)}
                      class="feed-tab"
                      classList={{active: effectiveTab() === t}}
                      aria-selected={effectiveTab() === t}
                      aria-controls={panelId}
                      tabIndex={effectiveTab() === t ? 0 : -1}
                      onClick={() => setTab(t)}
                      onKeyDown={(e) => onTabKey(e, i())}
                    >
                      {t === 'posts' ? 'Posts' : 'People'}
                    </button>
                  )}
                </For>
              </div>
            </Show>
            {/* A tab panel only where there are tabs (a moderation list shows its people alone). */}
            <div id={panelId} role={lv().purpose === CURATE ? 'tabpanel' : undefined} aria-labelledby={lv().purpose === CURATE ? tabId(effectiveTab()) : undefined}>
            <Show when={effectiveTab() === 'posts'}>
              <Show when={feed()} keyed>
                {(f) => <FeedList feed={f} label={`Posts from ${lv().name}`} empty="This feed is empty. You may need to add people to this list." />}
              </Show>
            </Show>
            <Show when={effectiveTab() === 'people'}>
              <Show when={owner()}>
                <div class="pad">
                  <button type="button" class="btn" onClick={() => setAdding(true)}>
                    Add people
                  </button>
                </div>
              </Show>
              <Show when={peopleKey() + 1} keyed>
                {(_key) => (
                  <PeopleList
                    label={`People in ${lv().name}`}
                    empty="This list is empty."
                    load={async (cursor) => {
                      const r = (await c.appviewClient.call(app.bsky.graph.getList, {list: uri() as never, limit: 50, cursor} as never)) as unknown as {
                        items: Array<{uri: string; subject: ProfileDetailed}>
                        cursor?: string
                      }
                      for (const it of r.items) items.set(it.subject.did, it.uri)
                      return {items: r.items.map((it) => it.subject), cursor: r.cursor}
                    }}
                    action={
                      owner()
                        ? (p) => (
                            <button type="button" class="btn" aria-disabled={removed().has(p.did)} onClick={() => void removePerson(p)}>
                              {removed().has(p.did) ? 'Removed' : 'Remove'}
                              <span class="sr"> {displayName(p)}</span>
                            </button>
                          )
                        : undefined
                    }
                  />
                )}
              </Show>
            </Show>
            </div>
            <Show when={editing()}>
              <ListEditor
                list={lv()}
                purpose={lv().purpose}
                onClose={() => setEditing(false)}
                onSaved={() => {
                  setEditing(false)
                  void refetch()
                }}
              />
            </Show>
            <Dialog open={confirmDelete()} onClose={() => setConfirmDelete(false)} title="Delete this list?" description="If you delete this list, you won't be able to recover it.">
              <div class="dialog-actions">
                <button type="button" class="btn" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </button>
                <button type="button" class="btn danger" onClick={() => void remove()}>
                  Delete
                </button>
              </div>
            </Dialog>
            <Show when={adding()}>
              <AddPeople
                list={lv()}
                onClose={() => {
                  setAdding(false)
                  setPeopleKey((k) => k + 1)
                }}
              />
            </Show>
          </>
        )}
      </Show>
    </section>
  )
}

function AddPeople(props: {list: ListView; onClose: () => void}) {
  const {bridge} = useApp()
  const c = bridge.clients
  const [q, setQ] = createSignal('')
  const [added, setAdded] = createSignal(new Set<string>(), {equals: false})
  const [results] = createResource(
    () => q().trim() || undefined,
    async (term) =>
      ((await c.appviewClient.call(app.bsky.actor.searchActorsTypeahead, {q: term, limit: 8} as never)) as unknown as {actors: ProfileBasic[]}).actors,
  )
  const add = async (p: ProfileBasic) => {
    if (added().has(p.did)) return
    try {
      await c.pdsClient.call(com.atproto.repo.createRecord, {
        repo: c.did as never,
        collection: 'app.bsky.graph.listitem' as never,
        record: {$type: 'app.bsky.graph.listitem', subject: p.did, list: props.list.uri, createdAt: new Date().toISOString()} as never,
      })
      setAdded((s) => (s.add(p.did), s))
      setSaid(`Added ${displayName(p)}.`)
    } catch (e) {
      const why = `Couldn’t add: ${e instanceof Error ? e.message : String(e)}`
      showError(why)
      /* The page's messages are behind the modal: said here too. */
      setSaid(why)
    }
  }
  /* What the search found, said in one line rather than the whole list being re-read (WCAG 4.1.3). */
  const [said, setSaid] = createSignal('')
  const found = () => {
    if (!q().trim() || results.loading) return ''
    if (results.error) return 'Couldn’t search right now.'
    const n = settled(results).length
    return n ? `${n} ${n === 1 ? 'person' : 'people'} found` : 'No one found'
  }
  return (
    <Dialog open onClose={props.onClose} title={`Add people to ${props.list.name}`}>
      <label for="add-people" class="field-label">
        Search for people
      </label>
      <input
        id="add-people"
        class="input"
        type="search"
        autocomplete="off"
        value={q()}
        onInput={(e) => {
          setSaid('')
          setQ(e.currentTarget.value)
        }}
      />
      <div class="sr" role="status" aria-live="polite">
        {said() || found()}
      </div>
      {/* The results it has, never waiting for new ones (lib/resource.ts says why). */}
      <ul class="member-list">
        <For each={settled(results)}>
          {(p) => (
            <li class="member">
              <Avatar profile={p} size={28} />
              <span class="member-name">
                {displayName(p)} <span class="muted">@{p.handle}</span>
              </span>
              <button type="button" class="btn" aria-disabled={added().has(p.did)} onClick={() => void add(p)}>
                {added().has(p.did) ? 'Added' : 'Add'}
                <span class="sr"> {displayName(p)}</span>
              </button>
            </li>
          )}
        </For>
      </ul>
      <div class="dialog-actions">
        <button type="button" class="btn primary" onClick={props.onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
