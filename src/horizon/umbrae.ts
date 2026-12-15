import {type Client} from '@atproto/lex'
import {createRoot, createSignal} from 'solid-js'

import {subscribePrismFeatures} from '#/horizon/routing/features'
import {subscribeMembership} from '#/horizon/routing/membership'
import {Delegator, type PutDelegationsOutput, startDelegations} from '#/horizon/umbrae/delegations'
import {loadExemptions} from '#/horizon/umbrae/exemptions'
import {getFollowersGroup} from '#/horizon/umbrae/followers'
import {communitySpace, followersSpace} from '#/horizon/umbrae/rules/space'
import {getProfileSpace} from '#/horizon/umbrae/own-profile'
import {prismServesUmbrae, setUmbraeReadWithoutGrant, umbraeAccountsGranted, umbraeGranted} from '#/horizon/umbrae/gate'
import {connectHandoff, handToPrism} from '#/horizon/umbrae/handoff'
import {loadHiddenLists} from '#/horizon/umbrae/lists'
import {listOwnGroups} from '#/horizon/umbrae/groups'
import {getMyCommunities} from '#/horizon/umbrae/communities'
import {applySubscribedHiddenLists} from '#/horizon/umbrae/list-subscriptions'
import {getCurrentClients} from '#/horizon/routing/current-clients'
import {SpaceRef} from '#/horizon/umbrae/rules/uri'
import {loadHiddenBookmarks} from '#/horizon/umbrae/bookmarks'
import {loadHiddenFollows} from '#/horizon/umbrae/follows'
import {UMBRAE_METHODS, umbraeCall} from '#/horizon/umbrae/prism'
import {getDelegationToken} from '#/horizon/umbrae/protocol'
import {blocksSpace, onlyMeSpace} from '#/horizon/umbrae/rules/space'
import {getHiddenBlocks, loadHiddenBlocks} from '#/horizon/umbrae/hidden-blocks'
import {UMBRAE_BUILD} from '#/horizon/umbrae/switch'
import {onHiddenTimelineLanded, prewarmHiddenTimeline, resetHiddenTimeline} from '#/horizon/umbrae/timeline'

/*
 * Umbrae (hidden posts in groups) for Zenith: the shared code's
 * `UmbraeHost` and `useUmbraeGate`, as signals and a start function.
 *
 * Umbrae shows, and its background work runs, only when all of these hold
 *:
 * - this is an Umbrae build;
 * - prism lists `umbrae.read` for the account, and the account is one of
 *   prism's members (prism lists the feature to everyone, but answers a
 *   non-member's Umbrae calls with `NotEnrolled`);
 * - the session was granted Umbrae's permissions (read from the stored
 *   token, never from what was asked for).
 *
 * While they hold: the account's groups are handed to prism (delegations),
 * its exemptions, hidden lists and followers group are loaded, and
 * Following's hidden posts are kept warm.
 */
const gate = createRoot(() => {
  const [prism, setPrism] = createSignal(false)
  /* undefined while the grant is being read. */
  const [granted, setGranted] = createSignal<boolean>()
  const [accounts, setAccounts] = createSignal<boolean>()
  return {prism, setPrism, granted, setGranted, accounts, setAccounts}
})

/** Whether prism serves Umbrae for the account. */
export const umbraePrism = gate.prism
/** Whether the session carries Umbrae's permissions; undefined while being read. */
export const umbraeGrantedNow = gate.granted
/** Whether it carries v0.4.2's too (private accounts, hidden profile, follows, gates). */
export const umbraeAccountsNow = gate.accounts
/**
 * Umbrae can be written for this account: the build, prism and the grant
 * (which needs the account's server to support spaces).
 */
export const umbraeAvailable = () => UMBRAE_BUILD && gate.prism() && gate.granted() === true
/**
 * Umbrae can be read: the build and prism, nothing from the account's own
 * server (reads go straight to prism with a token any server issues). So a
 * reader whose server doesn't support spaces yet still reads the groups
 * they're in.
 */
export const umbraeReadable = () => UMBRAE_BUILD && gate.prism()
/** Why Umbrae can't be written here, when it can be read: said where writing is offered. */
export const UMBRAE_READ_ONLY_TEXT = 'Your account’s server doesn’t support Umbrae yet, so you can read Umbrae posts but not post, reply, like or repost them.'

/** How soon, and how often, a grant read that found nothing is tried again (a session still restoring). */
const GRANT_RETRY_MS = 3100
const GRANT_RETRIES = 5

/*
 * Keyed by the session's PDS client, not the DID: a new sign-in replaces the
 * client, and a delegator must never call through a disposed session.
 */
const delegators = new WeakMap<Client, Delegator>()

/** The session's delegator, made on first use. */
export function delegatorFor(pdsClient: Client): Delegator {
  let delegator = delegators.get(pdsClient)
  if (!delegator) {
    delegator = new Delegator({
      putDelegations: (delegations) =>
        umbraeCall<PutDelegationsOutput>(pdsClient, UMBRAE_METHODS.putDelegations, {method: 'POST', body: {delegations}}),
      getDelegationToken: (space) => getDelegationToken(pdsClient, space),
      now: Date.now,
    })
    delegators.set(pdsClient, delegator)
  }
  return delegator
}

/* A group made anywhere is handed to prism at once. */
if (UMBRAE_BUILD) {
  connectHandoff((pdsClient, space) => {
    const delegator = delegatorFor(pdsClient)
    delegator.needs(space)
    void delegator.run()
  })
}

/* The page's visibility: delegation cycles run only while it's shown. */
const foreground = {
  isForeground: () => document.visibilityState === 'visible',
  subscribe: (listener: () => void) => {
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  },
}

/** The spaces besides Only me where your lists can live: your groups, and your communities once they're served. */
export async function listSpacesForLists(pdsClient: Client, did: string): Promise<SpaceRef[]> {
  const groups = await listOwnGroups(pdsClient, did).catch(() => [])
  const communities = await getMyCommunities(pdsClient).catch(() => [])
  const followers = followersSpace(did)
  return [
    ...(followers.ok && !groups.some((g) => g.space.toString() === followers.value.toString()) ? [followers.value] : []),
    ...groups.map((g) => g.space),
    /* v0.8.0: your own space for each community. */
    ...communities.flatMap((c) => {
      const r = communitySpace(did, c.community)
      return r.ok ? [r.value] : []
    }),
  ]
}

/**
 * Start Umbrae for the signed-in account. `onLanded` is called when hidden
 * posts arrive after Following's first page (a cold start), so Following
 * reads its top again. Returns the stop.
 */
export function startUmbrae({did, pdsClient, onLanded}: {did: string; pdsClient: Client; onLanded: () => void}): () => void {
  if (!UMBRAE_BUILD) return () => {}
  /* the shared reads go ahead without the grant here (writes still need it). */
  setUmbraeReadWithoutGrant(true)
  let live = true
  const stops: Array<() => void> = []
  resetHiddenTimeline()

  /* prism's switch, read again whenever its feature list or the account's membership changes. */
  const readPrism = () => {
    const was = gate.prism()
    /* A member, or anyone prism serves Umbrae to now (its open access): prismServesUmbrae decides. */
    gate.setPrism(prismServesUmbrae(did))
    /* Following's hidden posts warm before its first page, as soon as prism serves them. */
    if (gate.prism() && !was) {
      prewarmHiddenTimeline()
      if (gate.granted()) begin()
    }
  }
  readPrism()
  stops.push(subscribePrismFeatures(readPrism), subscribeMembership(readPrism))

  /* The grant, read from the stored token, again a few times if the session wasn't restored yet. */
  let timer: ReturnType<typeof setTimeout> | undefined
  let started = false
  const readGrant = (retries: number) => {
    void Promise.all([umbraeGranted(did, pdsClient), umbraeAccountsGranted(did, pdsClient)]).then(([core, more]) => {
      if (!live) return
      gate.setGranted(core)
      gate.setAccounts(more)
      if (core) begin()
      else if (retries > 0) timer = setTimeout(() => readGrant(retries - 1), GRANT_RETRY_MS)
    })
  }
  readGrant(GRANT_RETRIES)

  /* The background work, once the grant is found and prism serves Umbrae to a member. */
  function begin() {
    if (started || !live || !gate.prism()) return
    started = true
    prewarmHiddenTimeline()
    stops.push(startDelegations(delegatorFor(pdsClient), foreground))
    /* Your Umbrae bookmarks and follows (Following reads the follows' public posts in). */
    void loadHiddenBookmarks(pdsClient, did)
    void loadHiddenFollows(pdsClient, did)
    /* Poll votes made in public before this account had spaces, moved into its only-me space. */
    void import('./polls').then((m) => m.movePublicVotes(pdsClient as never, did)).catch(() => {})
    /* A Private account's own likes and reposts, which only its space has. */
    void import('./private-reading').then((m) => m.loadOwnInside()).catch(() => {})
    /* Hidden blocks: applied in your own views, and the block space kept in sync with prism, which enforces them (v0.10.4). */
    void loadHiddenBlocks(pdsClient, did).then(
      () => {
        /* A notice a closed tab didn't get to show is shown now. */
        void import('../state/umbrae-blocks').then((m) => {
          m.umbraeBlocksChanged()
          void m.tellBlockNotices()
        })
        if (!live || getHiddenBlocks(did).length === 0) return
        const blocks = blocksSpace(did)
        if (blocks.ok) handToPrism(pdsClient, blocks.value.toString())
      },
      () => {},
    )
    void loadExemptions(pdsClient, did).then(() => import('../state/umbrae-exemptions').then((m) => m.exemptionsChanged()))
    /* Only me holds the account's lists, exemptions and bookmarks; prism enforces hidden block lists from it, so it's delegated too. */
    /* Lists live in Only me, and (v0.7.0) in your groups and communities too: read them all. */
    void listSpacesForLists(pdsClient, did)
      .then((spaces) => loadHiddenLists(pdsClient, did, spaces))
      .then(() => {
      /* Lists screens read them through a signal. */
      void import('../state/umbrae-lists').then((m) => m.hiddenListsChanged())
      const onlyMe = onlyMeSpace(did)
      if (!onlyMe.ok || !live) return
      const delegator = delegatorFor(pdsClient)
      delegator.needs(onlyMe.value.toString())
      void delegator.run()
      })
    /* Lists you subscribe to: their mutes and blocks apply as your own lists' do. Nothing until it's served. */
    void applySubscribedHiddenLists(pdsClient, did, getCurrentClients()?.appviewClient)
      .catch(() => undefined)
      .then(() => import('../state/umbrae-lists').then((m) => m.hiddenListsChanged()))
    /* A private account's followers group, kept in sync like a group. */
    /* A Private account move this device left part way carries on (v0.8.1). */
    void import('../state/private-account').then((m) => m.resumePendingMove()).catch(() => {})
    void import('../state/private-account').then((m) => m.migrateApprovalsIfDue()).catch(() => {})
    void getFollowersGroup(pdsClient, did).then(
      (space) => {
        if (space && live) handToPrism(pdsClient, space.toString())
      },
      () => {},
    )
    /* The profile space (v0.7.3): prism reads the one profile on your delegation, to show it to the audiences it lists. */
    void getProfileSpace(pdsClient, did).then(
      (space) => {
        if (space && live) handToPrism(pdsClient, space.toString())
      },
      () => {},
    )
  }

  /* Back to the page: Following's hidden posts warm again. */
  const onVisible = () => {
    if (document.visibilityState === 'visible' && gate.prism()) prewarmHiddenTimeline()
  }
  document.addEventListener('visibilitychange', onVisible)
  stops.push(() => document.removeEventListener('visibilitychange', onVisible))
  stops.push(onHiddenTimelineLanded(onLanded))

  return () => {
    live = false
    clearTimeout(timer)
    stops.forEach((s) => s())
    gate.setPrism(false)
    gate.setGranted(undefined)
    gate.setAccounts(undefined)
  }
}
