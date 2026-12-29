import {A, useParams, useSearchParams} from '@solidjs/router'
import {BlockingListText} from '../components/BlockingListText'
import {RevealProfileButton} from '../components/RevealPanel'
import {asterLabels, ignoringBlocks, modWords, revealMode} from '../state/reveal-mode'
import {canReveal} from '../state/moderate'
import {revealProfile} from '../horizon/reveal-reads'
import {createEffect, createMemo, createResource, createSignal, createUniqueId, For, on, Show, untrack} from 'solid-js'

import {loadSharedSongs} from '../horizon/shared-songs'
import {Avatar} from '../components/Avatar'
import {MediaGrid} from '../components/MediaGrid'
import {FeedList} from '../components/FeedList'
import {EditProfile} from '../components/EditProfile'
import {openLightbox} from '../components/Lightbox'
import {ProfileCollection} from '../components/ProfileCollection'
import {ProfileIdentity, useIdentity} from '../components/ProfileIdentity'
import {FrontPage} from '../components/PluralityEditor'
import {memberImageUrl} from '../components/PostIdentity'
import {formatFronterNames} from '#/horizon/identity/format'
import {sanitizeDisplayName} from '#/lib/strings/display-names'
import {blockWalled, blocksYou, moderateProfileView, muteNote, youBlock} from '../lib/moderation'
import {dragScroll, wheelScroll} from '../lib/drag-scroll'
import {FollowButton} from '../components/FollowButton'
import {LabelPill} from '../components/LabelPill'
import {ProfileLinkList, ProfileLinks} from '../components/ProfileLinks'
import {NameBadges} from '../components/NameBadges'
import {ProfileActions} from '../components/ProfileActions'
import {ProfileMenu} from '../components/ProfileMenu'
import {RichText} from '../components/RichText'
import {PrivateAccountTag} from '../components/PrivateAccountRequest'
import {shownJoinedDate, JoinedPill, DeactivatedPill, shownDeactivated} from '../components/JoinedPill'
import type {ProfileTab} from '../horizon/feeds'
import type {ProfileDetailed} from '../types'
import {altForImage} from '#/horizon/profile-alt/parse'
import {fetchProfileAlt} from '#/horizon/profile-alt/query'
import {displayName, profilePath} from '../lib/paths'
import {count} from '../lib/time'
import {useApp} from '../state/api-context'
import {usePullAlso, usePullRefresher} from '../state/scroll-root'
import {followerCount} from '../state/follows'
import {profileFeed, revealKryphocronFeed, revealProfileFeed} from '../state/home'
import {setScreenTitle} from '../state/titles'
import {focusAfter} from '../lib/focus'
import {didSeenFor} from '../state/post-fresh'
import {goneFor, goneText} from '../lib/account-gone'
import {lastHandle} from '../state/missing-profiles'
import {requestSystemAccountsFocus, SYSTEM_ACCOUNTS_EDIT} from '../state/system-accounts-store'
import {umbraeReadable} from '../horizon/umbrae'
import {getCurrentClients} from '#/horizon/routing/current-clients'
import {getServedHiddenLists, type ServedHiddenList} from '#/horizon/umbrae/list-subscriptions'
import {ProfileSharedLists} from './Community'
import {FollowsYouPrivately, HiddenFaceSwitch, HiddenFaceWebsite, UmbraePinnedPost, useHiddenFace} from '../components/UmbraeProfile'
import {ExceptedListsNote} from '../components/ExceptedLists'
import {hiddenListAtView, hiddenListsVersion} from '../state/umbrae-lists'
import {umbraeBlocks} from '../state/umbrae-blocks'
import {isDirectBlocks} from '#/horizon/umbrae/lists'
import {LiveStatus} from '../components/UmbraeStatus'
import {VouchLine} from '../components/UmbraeVouch'
import {LabelerLabelSettings} from '../components/LabelerLabelSettings'
import {UmbraePackRows, useUmbraePacks} from './UmbraePack'

/** Tabs that aren't feeds: the account's feeds, starter packs and lists. */
type CollectionTab = 'feeds' | 'starterpacks' | 'lists'
type Tab = ProfileTab | CollectionTab
const isCollection = (t: Tab): t is CollectionTab => t === 'feeds' || t === 'starterpacks' || t === 'lists'

const TAB_LABEL: Record<Tab, string> = {
  posts: 'Posts',
  replies: 'Replies',
  media: 'Images',
  videos: 'Videos',
  likes: 'Likes',
  feeds: 'Feeds',
  starterpacks: 'Starter Packs',
  lists: 'Lists',
  kryphocron: 'Kryphocron',
  hidden: 'Umbrae',
}

/*
 * A profile with its tabs. Likes shows only on the viewer's own
 * profile (only those can be read). Kryphocron shows to a member on every
 * profile, since whether the owner is a member isn't knowable.
 * The tabs are an ARIA tablist: arrow keys move between them.
 */
/** `actor`: the account to show, when it's in a column rather than at the address. */
export function Profile(props: {actor?: string}) {
  const params = useParams<{actor: string}>()
  const {api, bridge} = useApp()
  const actor = () => props.actor ?? decodeURIComponent(params.actor)
  /* A handle that won't resolve (changed, or its check failing) is read again by the DID last seen with it. */
  const readProfile = async (a: string) => {
    try {
      return await api.profile(a)
    } catch (e) {
      const did = a.startsWith('did:') ? undefined : didSeenFor(a.replace(/^@/, ''))
      /* Ask why at once, before the screen does, so the reason is ready when it shows. */
      if (!did) {
        void goneFor(e, a)
        throw e
      }
      return api.profile(did).catch((e2: unknown) => {
        void goneFor(e2, a)
        throw e2
      })
    }
  }
  const [profile, {mutate, refetch: readAfresh}] = createResource(actor, readProfile)
  /* A profile that can't be read: why (taken down, suspended, deactivated, deleted, no such handle), and its handle. */
  const [gone] = createResource(
    () => (profile.error ? {e: profile.error as unknown, a: actor().replace(/^@/, '')} : undefined),
    async ({e, a}) => {
      /* An address by DID: its last handle is looked up alongside, not after. */
      const named = a.startsWith('did:') ? lastHandle(a).catch(() => undefined) : Promise.resolve(a)
      const [g, handle] = await Promise.all([goneFor(e, a), named])
      if (!g) return undefined
      return {text: goneText(g, handle), handle, kind: g.kind, did: g.did}
    },
  )
  /*
   * Read again quietly: the profile stays on screen and the new copy takes
   * its place when it comes. A refetch would take the profile off the page
   * meanwhile, and an open dialog in it (Add to lists) with it, which then
   * came back open but no longer modal, drawn under the profile's picture.
   */
  const refetch = async () => {
    const a = actor()
    try {
      const next = await readProfile(a)
      if (actor() === a) mutate(next)
    } catch {
      /* Keep what's shown; the next read tries again. */
    }
  }
  /* Pulled down: the header is read again with whatever's under it; a feed does its own part, and the other tabs' lists start afresh. */
  const [round, setRound] = createSignal(0)
  usePullRefresher({run: () => void setRound((n) => n + 1), busy: () => false})
  /* One that couldn't be read starts over: there's nothing on screen to keep. */
  usePullAlso(() => (profile.error ? readAfresh() : refetch()))
  /* Editing in place: which part it opens on. */
  const [editing, setEditingNow] = createSignal<false | 'profile' | 'plurality' | 'front' | 'umbrae'>(false)
  /* Ids unique to this profile (a deck can show several). */
  const uid = createUniqueId()
  const nameId = `${uid}-name`
  const panelId = `${uid}-panel`
  const tabId = (t: Tab) => `${uid}-tab-${t}`
  let section: HTMLElement | undefined
  /* What opened the editor or the front page, to hand focus back to when it closes (WCAG 2.4.3). */
  let opener: Element | null = null
  const setEditing = (next: false | 'profile' | 'plurality' | 'front' | 'umbrae') => {
    if (next && !editing()) opener = document.activeElement
    if (!next && editing()) {
      const back = opener
      opener = null
      focusAfter([() => (back && section?.contains(back) && !back.closest('dialog:not([open])') ? back : null), () => section?.querySelector('.identity-badge, .front-indicator-btn, .front-trigger'), () => document.getElementById(nameId)])
    }
    setEditingNow(next)
  }
  /*
   * Reveal (Cairn-Mod): a blocked profile read as a signed-out reader sees it
   * stands in for the profile, so it shows in full (header, every tab), read
   * through the reveal reads, until Hide or another profile.
   */
  const [revealed, setRevealed] = createSignal<ProfileDetailed>()
  /* Which Reveal showed it: the strip uses that one's words. */
  const [revealedBy, setRevealedBy] = createSignal<'moderation' | 'aster'>('moderation')
  createEffect(on(actor, () => setRevealed(undefined), {defer: true}))
  const revealWith = (by: 'moderation' | 'aster') => (rp: Record<string, unknown>) => {
    setHiddenHere(false)
    setRevealedBy(by)
    setRevealed(rp as unknown as ProfileDetailed)
  }
  const stripWords = () => (revealedBy() === 'aster' ? asterLabels() : undefined) ?? modWords()
  /* The profile as the AppView gave it (its menu acts on this one). */
  const real = () => (profile.error ? undefined : profile())
  const loaded = () => revealed() ?? real()
  /* With Reveal (moderation) switched on, a blocked profile opens revealed (Hide still folds it back for this visit), unless you blocked it yourself. */
  const [hiddenHere, setHiddenHere] = createSignal(false)
  createEffect(on(actor, () => setHiddenHere(false), {defer: true}))
  /* Switched off: the profile folds back to its block note at once. */
  createEffect(on(ignoringBlocks, (v) => !v && setRevealed(undefined), {defer: true}))
  /*
   * A block you made yourself (from a profile, publicly or in Umbrae), not
   * through a list: it never opens revealed by itself. It stays obscured, and
   * Reveal is there to press.
   */
  const blockedByYou = (r: ProfileDetailed) => {
    if (umbraeBlocks(r.did)) return true
    const v = r.viewer as {blocking?: string; blockingByList?: {uri?: string}} | undefined
    if (!v?.blocking) return false
    const list = v.blockingByList?.uri
    if (!list) return true
    const hidden = hiddenListAtView(list)
    return !!hidden && isDirectBlocks(hidden)
  }
  /* Blocked here and now: a profile already revealed folds back to its block note. */
  createEffect(
    on(
      () => {
        const r = real()
        return !!r && blockedByYou(r)
      },
      (now, was) => now && was === false && setRevealed(undefined),
    ),
  )
  /* Unblocked (either way): nothing to reveal any more, so the profile shows as it is. */
  createEffect(
    on(
      () => {
        const r = real()
        return !!r && blockWalled(r)
      },
      (now, was) => !now && was === true && setRevealed(undefined),
    ),
  )
  createEffect(() => {
    const r = real()
    if (!r || !ignoringBlocks() || revealed() || hiddenHere() || !blockWalled(r) || blockedByYou(r)) return
    const did = r.did
    void revealProfile(bridge.clients.pdsClient, did).then(
      (rp) => real()?.did === did && !hiddenHere() && revealWith(revealMode() ? 'moderation' : 'aster')({...rp, viewer: undefined}),
      () => {},
    )
  })
  /* A deactivated account, with the moderation switch on: opened through the moderation read, which still has it. */
  createEffect(() => {
    const g = gone()
    if (g?.kind !== 'deactivated' || !revealMode() || revealed()) return
    const a = actor()
    void revealProfile(bridge.clients.pdsClient, g.did ?? a.replace(/^@/, '')).then(
      (rp) => actor() === a && revealMode() && revealWith('moderation')({...rp, viewer: undefined}),
      () => {},
    )
  })
  /* Umbrae starter packs by this account that you may see (v0.10.6). */
  const umbraePacks = useUmbraePacks(() => loaded()?.did)
  /*
   * Umbrae mute and block lists are applied to the profile as it's read, and
   * may load after it did (a profile open at start): read it again when they
   * change, so their mutes and blocks show on it.
   */
  createEffect(on(hiddenListsVersion, () => void refetch(), {defer: true}))
  /* Umbrae: the followers-only face, for an approved follower and the account itself. */
  const face = useHiddenFace(loaded)
  /*
   * The account's plural identity, read once for the whole header: with one
   * or more members fronting (all known), the name shows theirs; with one,
   * its picture and banner too (where it has them).
   */
  const {identity, refetch: refetchIdentity} = useIdentity(() => loaded()?.did)
  const headerFronters = () => {
    const id = identity.error ? undefined : identity()
    const p = loaded()
    if (!id?.fronting.length || !p || moderateProfileView(p).blurName) return undefined
    return id.fronting
  }
  const shownName = (p: ProfileDetailed) => {
    const f = headerFronters()
    return f ? formatFronterNames(f.map((x) => sanitizeDisplayName(x.member.displayName))) : displayName(p)
  }
  const fronterImage = (p: ProfileDetailed, slot: 'avatar' | 'banner') => {
    const f = headerFronters()
    const blob = f?.length === 1 ? f[0]!.member[slot] : undefined
    return blob ? memberImageUrl(p.did, blob, slot) : undefined
  }
  const own = () => !!loaded() && loaded()!.did === bridge.clients.did
  /* `?edit=system-accounts` (the composer's "Manage system accounts…"): your own profile opens on the Plurality tab. */
  const [search] = useSearchParams<{edit?: string}>()
  createEffect(
    on(own, (isOwn) => {
      if (isOwn && search.edit === SYSTEM_ACCOUNTS_EDIT) {
        requestSystemAccountsFocus()
        setEditing('plurality')
      }
    }),
  )
  /* The descriptions the account gave its picture and banner (Edit profile), for the lightbox. */
  /*
   * Read from the account's own repo, in the same queue as every other
   * identity read on the page, so on a busy page it can time out: tried a
   * few times, and again when the picture is opened.
   */
  const readAlts = async (did: string) => {
    for (let i = 0; ; i++) {
      try {
        return await fetchProfileAlt(did, bridge.clients.queryClient as never)
      } catch (e) {
        if (i >= 2) throw e
        await new Promise((r) => setTimeout(r, 1500 * (i + 1)))
      }
    }
  }
  const [imageAlts, {refetch: refetchAlts}] = createResource(() => loaded()?.did, readAlts)
  const altText = (slot: 'avatar' | 'banner', src: string) => (imageAlts.error ? undefined : altForImage(imageAlts()?.record, slot, src))?.trim()
  const altOf = (p: ProfileDetailed, slot: 'avatar' | 'banner', src: string) => altText(slot, src) || `${displayName(p)}’s ${slot === 'avatar' ? 'profile picture' : 'banner'}`
  /* Opening a picture: its description if it's known; if the read failed, one more try (briefly) first. */
  const openImage = async (p: ProfileDetailed, slot: 'avatar' | 'banner', src: string) => {
    if (imageAlts.error || imageAlts.loading) {
      await Promise.race([readAlts(p.did).then(() => refetchAlts(), () => undefined), new Promise((r) => setTimeout(r, 1200))])
    }
    openLightbox([{src, alt: altOf(p, slot, src), kind: slot}])
  }
  const [tab, setTab] = createSignal<Tab>('posts')
  /* The tab shown: the chosen one while it's still offered, else Posts (so one tab always takes focus). */
  const selected = () => (tabs().includes(tab()) ? tab() : 'posts')

  /* Umbrae lists this account shared with audiences you're in (v0.7.0): they bring the Lists tab too. */
  const [sharedLists, setSharedLists] = createSignal<ServedHiddenList[]>([])
  createEffect(
    on(
      () => (umbraeReadable() ? loaded()?.did : undefined),
      (did) => {
        setSharedLists([])
        const c = getCurrentClients()
        if (!did || !c || did === c.did) return
        void getServedHiddenLists(c.pdsClient, {actor: did}).then(
          (l) => loaded()?.did === did && setSharedLists(l),
          () => {},
        )
      },
    ),
  )

  /*
   * The Kryphocron and Umbrae tabs show only once their read-ahead finds a
   * post you can see (always on your own profile), so an account with none
   * has neither. Once shown, a tab stays for that profile, so a refresh that
   * empties it for a moment never pulls it out from under you.
   */
  const [hasOwnPosts, setHasOwnPosts] = createSignal<{did?: string; kryphocron?: boolean; hidden?: boolean}>({})
  const extraTab = (t: 'kryphocron' | 'hidden') => {
    const p = loaded()
    if (!p) return false
    /* Revealed: Kryphocron through the reveal read, once it finds a post (Umbrae has no reveal read). */
    if (revealed()) return t === 'kryphocron' && !!bridge.source() && revealKryphocronFeed(bridge, p.did).items().length > 0
    if (t === 'kryphocron' ? !bridge.source() : !umbraeReadable()) return false
    if (p.did === bridge.clients.did) return true
    const seen = hasOwnPosts()
    return seen.did === p.did && !!seen[t]
  }
  createEffect(() => {
    const p = loaded()
    if (!p) return
    for (const t of ['kryphocron', 'hidden'] as const) {
      if (t === 'kryphocron' ? !bridge.source() : !umbraeReadable()) continue
      if (profileFeed(api, bridge, p.did, t).items().length) {
        untrack(() => setHasOwnPosts((s) => (s.did === p.did ? {...s, [t]: true} : {did: p.did, [t]: true})))
      }
    }
  })

  /* the shared order, with Kryphocron after Posts; Feeds, Starter Packs and Lists only when the account has some. */
  const tabs = createMemo<Tab[]>(() => {
    const p = loaded()
    /* Kryphocron sits between Posts and Replies. */
    const out: Tab[] = ['posts']
    if (extraTab('kryphocron')) out.push('kryphocron')
    if (extraTab('hidden')) out.push('hidden')
    out.push('replies', 'media', 'videos')
    if (p && p.did === bridge.clients.did) out.push('likes')
    const a = (p?.associated ?? {}) as {feedgens?: number; starterPacks?: number; lists?: number}
    /* A revealed profile's counts don't come with it: all three are offered, empty when there's none. */
    if (a.feedgens || revealed()) out.push('feeds')
    if (a.starterPacks || umbraePacks()?.length || revealed()) out.push('starterpacks')
    if (a.lists || sharedLists().length || revealed()) out.push('lists')
    return out
  })

  /* A new profile starts on Posts. */
  createEffect(() => {
    actor()
    setTab('posts')
  })

  createEffect(() => {
    const p = loaded()
    if (p && !editing()) setScreenTitle(`@${p.handle}`)
  })

  /*
   * The Kryphocron tab is read ahead as soon as the profile is in, so it's
   * there at once when opened (as Notifications reads its other view ahead).
   * The same cached feed the tab shows, so it's read once.
   */
  /* Their shared songs go into your Zenith Amp as their list (where prism shares songs). */
  createEffect(() => {
    const p = loaded()
    if (p) untrack(() => void loadSharedSongs(bridge, {did: p.did, handle: p.handle, displayName: p.displayName}))
  })

  createEffect(() => {
    const p = loaded()
    /* Read ahead whenever each is on: what it finds decides whether its tab shows. */
    if (p && bridge.source()) untrack(() => (revealed() ? revealKryphocronFeed(bridge, p.did) : profileFeed(api, bridge, p.did, 'kryphocron')).start())
    /* Umbrae's too, the same way (once Umbrae is on). */
    if (p && umbraeReadable()) untrack(() => profileFeed(api, bridge, p.did, 'hidden').start())
  })

  const feed = createMemo(() => {
    const p = loaded()
    const t = selected()
    if (p && revealed() && !isCollection(t)) {
      if (t === 'kryphocron') return revealKryphocronFeed(bridge, p.did)
      return t === 'likes' || t === 'hidden' ? undefined : revealProfileFeed(bridge.clients.pdsClient, p.did, t)
    }
    return p && !isCollection(t) ? profileFeed(api, bridge, p.did, t) : undefined
  })

  let tabRefs: HTMLButtonElement[] = []
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const list = tabs()
    let next = -1
    if (e.key === 'ArrowRight') next = (i + 1) % list.length
    else if (e.key === 'ArrowLeft') next = (i - 1 + list.length) % list.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = list.length - 1
    if (next < 0) return
    e.preventDefault()
    setTab(list[next]!)
    tabRefs[next]?.focus()
  }

  return (
    <>
    {/* Editing takes the profile's own place (its column, or the page); the profile stays underneath, as it was. */}
    {/* Choosing who's fronting also takes the profile's place, on its own. */}
    <Show when={editing() === 'front'}>
      <FrontPage
        onDone={(saved) => {
          setEditing(false)
          if (saved) void refetchIdentity()
        }}
      />
    </Show>
    <Show when={editing() && editing() !== 'front' && loaded()}>
      {(p) => (
        <EditProfile
          profile={p()}
          start={editing() || 'profile'}
          guardRoute={!props.actor}
          onClose={() => {
            setEditing(false)
            /* The Plurality tab saves as it goes: the header reads it again. */
            void refetchIdentity()
          }}
          onSaved={() => {
            void refetch()
            void refetchIdentity()
            void refetchAlts()
          }}
        />
      )}
    </Show>
    <section ref={section} aria-labelledby={nameId} hidden={!!editing()}>
      <Show when={profile.error && !revealed()}>
        <Show
          when={gone()}
          fallback={
            /* Loading until the servers have said why, so "Couldn't load" never flashes before the reason. */
            <Show when={gone.state === 'ready' || gone.state === 'errored'} fallback={<p class="muted pad" role="status">Loading…</p>}>
              <div class="notice" role="alert">
                <span>Couldn’t load this profile.</span>
              </div>
            </Show>
          }
        >
          {(g) => (
            <div class="profile-gone">
              <Show when={g().handle}>
                <h2 id={nameId} class="profile-gone-handle">
                  @{g().handle}
                </h2>
              </Show>
              <p class="notice" role="alert">
                {g().text}
              </p>
            </div>
          )}
        </Show>
      </Show>
      <Show when={face.shown()}>
        {(p) => (
          <header class="profile-head">
            <Show when={!blockWalled(p())}>
              <HiddenFaceSwitch state={face} own={own()} />
            </Show>
            {/* Across a block, or labelled to cover its pictures: the banner blurred, not openable. */}
            <Show when={(blockWalled(p()) || moderateProfileView(p()).blurAvatar) && p().banner}>
              {(b) => (
                <div class="banner-btn banner-walled" aria-hidden="true">
                  <img class="banner" src={b()} alt="" />
                </div>
              )}
            </Show>
            <Show when={!blockWalled(p()) && !moderateProfileView(p()).blurAvatar && (fronterImage(p(), 'banner') ?? p().banner)}>
              {(b) => (
                <button
                  type="button"
                  class="banner-btn"
                  onClick={() => void openImage(p(), 'banner', b())}
                >
                  <img class="banner" src={b()} alt="" />
                  <span class="sr">Open {displayName(p())}’s banner</span>
                </button>
              )}
            </Show>
            {/* Under a banner the picture sits inside it, so the name starts right below; the buttons share the name's row and wrap under it when the column is narrow. */}
            <div class="profile-bar">
              <div class="profile-avatar">
                <Show when={!blockWalled(p()) && (fronterImage(p(), 'avatar') ?? p().avatar)} fallback={<Avatar profile={p()} size={72} noCard />}>
                  {(src) => (
                    <button
                      type="button"
                      class="avatar-btn"
                      onClick={() => void openImage(p(), 'avatar', src())}
                    >
                      <Avatar profile={p()} size={72} noCard image={fronterImage(p(), 'avatar')} />
                      <span class="sr">Open {displayName(p())}’s profile picture</span>
                    </button>
                  )}
                </Show>
              </div>
              <div class="profile-id">
                <div class="profile-names">
                  {/* Across a block: the handle and pronouns only. */}
                  <Show when={blockWalled(p())}>
                    <h1 id={nameId}>
                      <bdi>@{p().handle}</bdi>
                    </h1>
                    <ProfileIdentity did={p().did} blueskyPronouns={p().pronouns} pronounsOnly />
                  </Show>
                  <Show when={!blockWalled(p())}>
                  <h1 id={nameId}>
                    <bdi>{shownName(p())}</bdi>
                    <Show when={headerFronters()}>
                      <span class="sr"> of {displayName(p())}</span>
                    </Show>
                    <NameBadges profile={p()} interactive />
                  </h1>
                  <p class="handle">@{p().handle}</p>
                  {/* Pronouns (and a plural system's badge) under the handle, lined up with it; then "Follows you", as on hover cards. */}
                  <ProfileIdentity
                    did={p().did}
                    blueskyPronouns={p().pronouns}
                    pronouns={face.pronouns()}
                    identity={identity}
                    onChangeFront={own() ? () => setEditing('front') : undefined}
                    onEditPlurality={own() ? () => setEditing('plurality') : undefined}
                  />
                  <Show when={p().viewer?.followedBy}>
                    <span class="pill profile-follows">Follows you</span>
                  </Show>
                  <FollowsYouPrivately did={p().did} blocked={false} />
                  <ExceptedListsNote did={p().did} name={displayName(p())} />
                  </Show>

                </div>
              </div>
              <div class="profile-actions">
                <ProfileMenu profile={real() ?? p()} onChanged={() => void refetch()} />
                <Show when={p().did !== bridge.clients.did && !blockWalled(p()) && !revealed()}>
                  <ProfileActions profile={p()} />
                </Show>
                <Show when={p().did === bridge.clients.did}>
                  <button type="button" class="btn follow-btn" onClick={() => setEditing('profile')}>
                    Edit profile
                  </button>
                </Show>
                <Show when={p().did !== bridge.clients.did && !blockWalled(p()) && !revealed()}>
                  <FollowButton profile={p()} />
                  <PrivateAccountTag did={p().did} />
                </Show>
              </div>
            </div>
            {/* Each direction of a block on its own line, so a block both ways shows both. */}
            <Show when={blockWalled(p())}>
              <p class="profile-block-note">
                <Show when={youBlock(p())}>
                  <span>You blocked this account.</span>
                </Show>
                <Show when={blocksYou(p())}>
                  {/* Which block list, when it's one they subscribe to that you're on. */}
                  <span>
                    <BlockingListText did={p().did} fallback="This account is blocking you." what="profile" />
                  </span>
                </Show>
              </p>
            </Show>
            {/* A blocked profile: each Reveal this account holds can show it in full, read-only (again after Obscure, too). */}
            <Show when={blockWalled(p())}>
              <div class="reveal-profile-actions">
                <Show when={canReveal()}>
                  <RevealProfileButton actor={p().did} label={modWords().action} onReveal={revealWith('moderation')} />
                </Show>
                <Show when={asterLabels()}>{(w) => <RevealProfileButton actor={p().did} label={w().action} onReveal={revealWith('aster')} />}</Show>
              </div>
            </Show>
            <Show when={revealed()}>
              <p class="reveal-note reveal-profile-note">
                {stripWords().marker}. Read-only.{' '}
                <button type="button" class="linklike" onClick={() => (setHiddenHere(true), setRevealed(undefined))}>
                  {stripWords().undo}
                </button>
              </p>
            </Show>
            {/* A mute, said where a block would be (a block says more, so it shows instead). */}
            <Show when={!blockWalled(p()) && muteNote(p())}>
              {(note) => <p class="profile-block-note">{note()}</p>}
            </Show>
            <Show when={!blockWalled(p())}>
            <ul class="profile-stats">
              <li>
                <A href={`${profilePath(p().handle)}/followers${revealed() ? '?revealed' : ''}`}>
                  <b>{count(followerCount(p()))}</b> followers
                </A>
              </li>
              <li>
                <A href={`${profilePath(p().handle)}/follows${revealed() ? '?revealed' : ''}`}>
                  <b>{count(p().followsCount)}</b> following
                </A>
              </li>
              <li>
                <b>{count(p().postsCount)}</b> posts
              </li>
            </ul>
            <Show when={p().description}>{(d) => <RichText text={d()} class="profile-bio" />}</Show>
            <HiddenFaceWebsite state={face} />
            {/* Umbrae live status: on the Umbrae face, while it's current. */}
            <Show when={face.face() === 'hidden' && face.hidden()?.status}>{(s) => <LiveStatus status={s()} />}</Show>
            {/* Umbrae vouches you may see; the public profile's handle and name are what they vouch for. */}
            <Show when={!blockWalled(p()) && loaded()}>{(pub) => <VouchLine profile={pub()} />}</Show>
            <Show when={face.links()} fallback={<ProfileLinks profile={p()} />}>
              {(links) => <ProfileLinkList links={links()} did={p().did} />}
            </Show>
            </Show>
            {/* Labels on the account, lined up at the bottom: press one to see what it means and who gave it. */}
            {/* A deactivated account, as moderation reads mark it: said even across a block. */}
            <Show when={shownDeactivated(p())}>
              <ul class="label-notes profile-labels" aria-label="Account status">
                <DeactivatedPill view={p()} />
              </ul>
            </Show>
            {/* Across a block, no labels either (nor the joined date). */}
            <Show when={!blockWalled(p()) && moderateProfileView(p()).labels}>
              {(labels) => (
                <Show when={labels().length || shownJoinedDate(p().createdAt)}>
                  <ul class="label-notes profile-labels" aria-label="Labels on this account">
                    {/* When they joined, from Bluesky. */}
                    <JoinedPill createdAt={p().createdAt} />
                    <For each={labels()}>{(l) => <LabelPill {...l} subject={p().did} />}</For>
                  </ul>
                </Show>
              )}
            </Show>
          </header>
        )}
      </Show>
      {/* A labeler's own labels, each set to hide, warn or show. */}
      <Show when={loaded()?.associated?.labeler && loaded()}>
        {(l) => <LabelerLabelSettings did={l().did} name={displayName(l())} />}
      </Show>
      <Show when={loaded() && !blockWalled(loaded())}>
        {/* Wider than its column, the tab bar scrolls sideways: dragged with the mouse or by the wheel (a focused tab scrolls into view by itself). */}
        <div
          class="profile-tabs"
          role="tablist"
          aria-label="Profile sections"
          onPointerDown={(e) => dragScroll(e, e.currentTarget)}
          onWheel={(e) => wheelScroll(e, e.currentTarget)}
        >
          <For each={tabs()}>
            {(t, i) => (
              <button
                ref={(el) => (tabRefs[i()] = el)}
                type="button"
                role="tab"
                id={tabId(t)}
                class="feed-tab"
                classList={{active: selected() === t}}
                aria-selected={selected() === t}
                aria-controls={panelId}
                tabIndex={selected() === t ? 0 : -1}
                onClick={() => setTab(t)}
                onKeyDown={(e) => onTabKey(e, i())}
              >
                {TAB_LABEL[t]}
              </button>
            )}
          </For>
        </div>
        <div id={panelId} role="tabpanel" aria-labelledby={tabId(selected())}>
          <Show when={isCollection(selected()) && loaded()}>
            {(p) => (
              <>
                <Show when={revealed() || ((selected() !== 'lists' || ((p().associated ?? {}) as {lists?: number}).lists) && (selected() !== 'starterpacks' || ((p().associated ?? {}) as {starterPacks?: number}).starterPacks))}>
                  {/* One per tab: switching between Feeds, Starter Packs and Lists starts the list afresh. */}
                  <Show when={`${selected()}:${round()}`} keyed>
                    {(_) => <ProfileCollection kind={untrack(selected) as CollectionTab} did={p().did} signedOut={!!revealed()} />}
                  </Show>
                </Show>
                <Show when={selected() === 'starterpacks'}>
                  <UmbraePackRows packs={umbraePacks()} />
                </Show>
                <Show when={selected() === 'lists'}>
                  <ProfileSharedLists lists={sharedLists()} name={displayName(p())} />
                </Show>
              </>
            )}
          </Show>
          <Show when={feed() && (selected() === 'media' || selected() === 'videos') && feed()} keyed>
            {(f) => (
              <MediaGrid
                feed={f}
                kind={selected() === 'videos' ? 'videos' : 'images'}
                label={`${TAB_LABEL[selected()]} by ${loaded() ? displayName(loaded()!) : actor()}`}
                empty={selected() === 'videos' ? 'No videos yet.' : 'No images yet.'}
              />
            )}
          </Show>
          <Show when={selected() === 'posts' && face.face() === 'hidden' && face.hidden()?.pinnedPost}>{(pin) => <UmbraePinnedPost pin={pin()} />}</Show>
          <Show when={feed() && selected() !== 'media' && selected() !== 'videos' && feed()} keyed>
            {(f) => (
              <FeedList
                feed={f}
                label={`${TAB_LABEL[selected()]} by ${loaded() ? displayName(loaded()!) : actor()}`}
                empty={selected() === 'kryphocron' ? 'No kryphocron posts you can see.' : selected() === 'hidden' ? 'No Umbrae posts you can see.' : 'Nothing here yet.'}
              />
            )}
          </Show>
        </div>
      </Show>
    </section>
    </>
  )
}
