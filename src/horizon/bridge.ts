import {type Client} from '@atproto/lex'
import {QueryClient} from '@tanstack/query-core'
import {createEffect, createRoot, createSignal, on, type Accessor} from 'solid-js'

import {FollowingFeedAPI} from '#/features/followingV2/home/api/following'
import {type FeedAPI} from '#/features/followingV2/home/api/types'
import {withPrivateTimeline} from '#/horizon/private/feed/timeline-merge'
import {withPrivateAccounts} from './private-reading'
import {type PrivateFeedSource} from '#/horizon/private/membership'
import {
  clearCurrentClients,
  type CurrentClients,
  publishCurrentClients,
} from '#/horizon/routing/current-clients'
import {servesFeature, subscribePrismFeatures} from '#/horizon/routing/features'
import {isPrivateMember, startMembershipProbe, subscribeMembership} from '#/horizon/routing/membership'
import {getPrismClient} from '#/horizon/routing/prism'
import {PRIVATE_READING} from '#/horizon/switches'
import {createLexClient} from '#/lib/lexClient'
import {BLUESKY_PROXY_HEADER, CHAT_PROXY_SERVICE, PUBLIC_BSKY_SERVICE} from '#/lib/constants'
import {setFollowCheck, withBlockState} from '#/horizon/blocks/state'
import {followsListed} from '#/horizon/umbrae/lists'
import {withMemberLabels} from '#/horizon/member-labelers/labels'
import {withRefractMore} from '#/horizon/refract/more'
import {withRefractReads} from '#/horizon/refract/reads'
import {withRefractTimeline} from '#/horizon/refract/timeline'
import {getPublicAppviewService} from '#/horizon/routing/public-appview'
import {withLabelExemptions} from '#/horizon/umbrae/exemptions'
import {withHiddenTimeline} from '#/horizon/umbrae/timeline'

import {CHAT_SCOPE, type OAuthSession} from '../auth'
import {showMessage} from '../state/interactions'
import {loadPosting} from './posting'
import {startGuestModeration, startModeration} from './moderation'
import {countryKnown} from './country'
import {startSettingsSync} from './settings-sync'
import {startMusicSync} from './music-sync'
import {setBootStage} from '../lib/boot-stage'
import {startUmbrae, umbraeReadable} from './umbrae'

/*
 * The bridge between Zenith and the shared modules in core/.
 * It builds the account's lex clients from the OAuth session, publishes them
 * where the shared code looks for them (current-clients), starts prism's
 * membership probe and moderation, and exposes the kryphocron feed source as
 * a signal.
 */

export type Bridge = {
  clients: CurrentClients
  chatClient: Client
  /** Whether chat is allowed for this sign-in (it needs its own permission). */
  chatAllowed: boolean
  /** The permissions this sign-in was granted, when the server says (one made before a permission was asked for lacks it). */
  grantedScope?: string
  /** The kryphocron source, once the account is a member and prism serves it. */
  source: Accessor<PrivateFeedSource | undefined>
  /** The Following feed, kryphocron posts merged in when there is a source. */
  followingApi: () => FeedAPI
  dispose: () => void
}

export async function startBridge(session: OAuthSession): Promise<Bridge> {
  const did = session.did
  const agent = {
    did: did as `did:${string}:${string}`,
    fetchHandler: (path: string, init: RequestInit) => session.fetchHandler(path, init),
  }
  const pdsClient: Client = createLexClient(agent, {appLabelers: null})
  /*
   * a member's labelers' labels are added
   * to AppView answers, then the member's label exemptions (Umbrae) taken
   * off, and prism's block state added; reads go to the public AppView the
   * account chose.
   */
  /* Innermost, accounts prism serves and Bluesky doesn't are put back (reads.ts, more.ts), so all of that applies to them too. */
  const appviewAgent = withBlockState(withLabelExemptions(withMemberLabels(withRefractMore(withRefractReads(agent)))))
  /* prism's block check doesn't lift a list block across a follow: block state does, knowing follows made here and Umbrae ones. */
  setFollowCheck((viewer, other) => followsListed(viewer, other))
  const appviewService = getPublicAppviewService(BLUESKY_PROXY_HEADER.get())
  const appviewClient: Client = createLexClient(appviewAgent, {service: appviewService})
  const prismClient = getPrismClient(pdsClient)
  /* Chat calls are proxied to the chat service. */
  const chatClient: Client = createLexClient(agent, {service: CHAT_PROXY_SERVICE})

  let pdsUrl: string | undefined
  let handle: string = did
  /* Whether this sign-in allows chat: one made before Zenith asked for it doesn't. */
  let chatAllowed = true
  let grantedScope: string | undefined
  try {
    setBootStage('reading the sign-in token')
    const info = (await session.getTokenInfo()) as {aud: string; scope?: string}
    pdsUrl = info.aud
    if (typeof info.scope === 'string') {
      grantedScope = info.scope
      chatAllowed = info.scope.split(' ').includes(CHAT_SCOPE)
    }
  } catch {
    /* Not fatal: shared code falls back to resolving the PDS. */
  }
  try {
    setBootStage('reading your session')
    const res = await session.fetchHandler(`/xrpc/com.atproto.server.getSession`)
    if (res.ok) handle = ((await res.json()) as {handle?: string}).handle ?? did
  } catch {
    /* Handle stays the DID. */
  }

  const clients: CurrentClients = {
    did,
    handle,
    pdsUrl,
    pdsClient,
    prismClient,
    appviewClient,
    chatClient,
    queryClient: new QueryClient(),
  }
  publishCurrentClients(clients)

  const read = (): PrivateFeedSource | undefined =>
    PRIVATE_READING && isPrivateMember(did) && servesFeature('private', did)
      ? {did, prism: prismClient, appview: appviewClient}
      : undefined
  const [source, setSource] = createSignal(read(), {
    equals: (a, b) => !!a === !!b,
  })
  const update = () => setSource(read())
  const unsubMembership = subscribeMembership(update)
  const unsubFeatures = subscribePrismFeatures(update)
  const stopProbe = startMembershipProbe(did, prismClient)
  /* Settings that follow the account between devices: kept in its own space where it can have one, and by prism for a member. */
  const stopSettingsSync = startSettingsSync(did, pdsClient, prismClient)
  /* Your lists between your devices: kept in the account's own space where it can have one, and by prism where it's on. */
  const stopMusicSync = startMusicSync(did, pdsClient, prismClient)

  let bridgeRef: Bridge | undefined
  /* Umbrae (hidden posts in groups), where the build, prism and the session's grant allow. */
  const stopUmbrae = startUmbrae({
    did,
    pdsClient,
    onLanded: () => void import('../state/home').then((m) => m.refreshHomeFeeds()),
  })
  /* Read ahead once Umbrae is on: the account's groups, and its unread count (for the bell's dot). */
  void import('../state/umbrae-groups')
  const stopUmbraeUnread = createRoot((dispose) => {
    createEffect(on(umbraeReadable, (on) => on && void import('../state/unread').then((m) => m.refreshUnread(bridgeRef!)), {defer: true}))
    return dispose
  })

  /* Labeler headers go on before the first read; options fill in as they load. */
  /* Only your own country's legal labelers (all of them while it's unknown). */
  setBootStage('finding your country')
  await countryKnown()
  setBootStage('loading moderation')
  const stopModeration = await startModeration({did, handle, pdsClient, appviewClient})
  setBootStage('starting the rest')
  /*
   * Kryphocron composes waiting in the outbox are picked up.
   * The posting path loads after first paint, off the critical path.
   */
  let stopOutbox = () => {}
  let disposed = false
  setTimeout(() => {
    void loadPosting().then((m) => {
      if (!disposed) stopOutbox = m.startOutbox(did, showMessage)
    })
  }, 1500)
  /* System accounts (other accounts of your system you post and act as), also after first paint. */
  let stopSystemAccounts = () => {}
  setTimeout(() => {
    void import('./system-accounts').then((m) => {
      if (!disposed) stopSystemAccounts = m.runSystemAccounts({did, pdsUrl, pdsClient})
    })
  }, 1000)

  const bridge: Bridge = {
    clients,
    chatClient,
    chatAllowed,
    grantedScope,
    source,
    /* kryphocron posts merged in, and the reader's hidden posts outside them. */
    followingApi: () => withPrivateAccounts('following', withHiddenTimeline('following', withRefractTimeline('following', withPrivateTimeline('following', source(), new FollowingFeedAPI({client: appviewClient}))))),
    dispose() {
      disposed = true
      stopUmbrae()
      stopUmbraeUnread()
      stopOutbox()
      stopSystemAccounts()
      stopModeration()
      stopProbe()
      stopSettingsSync()
      stopMusicSync()
      unsubMembership()
      unsubFeatures()
      clearCurrentClients(clients)
    },
  }
  bridgeRef = bridge
  return bridge
}

/**
 * Signed out: every client reads from the public AppView, with no account.
 * Nothing account-only starts (membership, outbox, member labelers); the
 * moderation uses the stricter signed-out defaults.
 */
export async function startGuestBridge(): Promise<Bridge> {
  const publicClient: Client = createLexClient({service: PUBLIC_BSKY_SERVICE})
  const clients: CurrentClients = {
    did: '',
    handle: '',
    pdsUrl: undefined,
    pdsClient: publicClient,
    prismClient: publicClient,
    appviewClient: publicClient,
    chatClient: publicClient,
    queryClient: new QueryClient(),
  }
  publishCurrentClients(clients)
  await countryKnown()
  const stopModeration = await startGuestModeration(publicClient)
  /* The player's lists, kept by this browser while there's no account. */
  const stopMusicSync = startMusicSync('', publicClient, publicClient)
  return {
    clients,
    chatClient: publicClient,
    chatAllowed: false,
    source: () => undefined,
    followingApi: () => new FollowingFeedAPI({client: publicClient}),
    dispose() {
      stopModeration()
      stopMusicSync()
      clearCurrentClients(clients)
    },
  }
}
