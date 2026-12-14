/*
 * the shared Umbrae modules (hidden posts in groups), as the app's
 * client imports them in place. Checked by the shared typecheck; these
 * declare only what Zenith uses.
 */

declare module '#/horizon/umbrae/switch' {
  export const UMBRAE_BUILD: boolean
}

declare module '#/horizon/umbrae/scopes' {
  export const UMBRAE_SCOPES: readonly string[]
  export function withUmbraeScopes(base: string): string
  export function hasUmbraeScopes(granted: string | undefined): boolean
  export function hasUmbraeAccountScopes(granted: string | undefined): boolean
  export function hasUmbraePrivateScopes(granted: string | undefined): boolean
  /** Whether the optional v0.10.6 set was granted: status, blocks, starter packs, feed generators, verification, opt-outs, list subscriptions. */
  export function hasUmbraeParityScopes(granted: string | undefined): boolean
}

declare module '#/horizon/umbrae/sign-in' {
  export function signInScope(identifier: string): Promise<string>
}

declare module '#/horizon/umbrae/gate' {
  import type {Client} from '@atproto/lex'
  export function umbraeGranted(did: string, pdsClient: Client): Promise<boolean>
  export function umbraeAccountsGranted(did: string, pdsClient: Client): Promise<boolean>
  export function prismServesUmbrae(did: string | undefined): boolean
  export function setUmbraeReadWithoutGrant(on: boolean): void
  export function umbraeReadable(did: string, pdsClient: Client): Promise<boolean>
  export function umbraePrivateGranted(did: string, pdsClient: import('@atproto/lex').Client): Promise<boolean>
}

declare module '#/horizon/umbrae/delegations' {
  export type PutDelegationsOutput = {results: {space: string; status: string}[]; wanted: string[]; callAgainBy: string}
  export type DelegationEnv = {
    putDelegations(delegations: {space: string; token: string}[]): Promise<PutDelegationsOutput>
    getDelegationToken(space: string): Promise<string>
    now(): number
  }
  export class Delegator {
    constructor(env: DelegationEnv)
    needs(space: string): void
    run(): Promise<number>
  }
  export type ForegroundEnv = {isForeground(): boolean; subscribe(listener: () => void): () => void}
  export function startDelegations(delegator: Delegator, foreground: ForegroundEnv): () => void
}

declare module '#/horizon/umbrae/handoff' {
  import type {Client} from '@atproto/lex'
  export function connectHandoff(next: ((pdsClient: Client, space: string) => void) | undefined): void
  export function handToPrism(pdsClient: Client, space: string): void
}

declare module '#/horizon/umbrae/prism' {
  import type {Client} from '@atproto/lex'
  export const UMBRAE_METHODS: Record<string, string> & {putDelegations: string}
  export class UmbraeCallError extends Error {
    readonly status: number
    readonly error: string | undefined
    get notEnabled(): boolean
  }
  export type CallInit = {method: 'GET'; params?: Record<string, string>} | {method: 'POST'; body: unknown}
  export function umbraeCall<T>(pdsClient: Client, lxm: string, init: CallInit): Promise<T>
}

declare module '#/horizon/umbrae/protocol' {
  import type {Client} from '@atproto/lex'
  export function getDelegationToken(pds: Client, space: string): Promise<string>
  export type SpaceRecordRef = {space: string; repo: string; collection: string; rkey: string}
  export function deleteSpaceRecord(pds: Client, ref: SpaceRecordRef): Promise<unknown>
  export function getSpaceRecord(pds: Client, ref: SpaceRecordRef): Promise<{value?: Record<string, unknown>}>
  export function listSpaceRecords(pds: Client, params: {space: string; repo: string; collection: string; limit: number; cursor?: string}): Promise<{records: {uri: string; cid?: string; value?: unknown}[]; cursor?: string}>
  export function putSpaceRecord(pds: Client, ref: SpaceRecordRef & {record: unknown}): Promise<{cid?: string; uri?: string} | undefined>
}

declare module '#/horizon/umbrae/rules/lexicons' {
  export const PROFILE: 'tools.umbrae.profile'
  export const SELF_RKEY: 'self'
}

declare module '#/horizon/umbrae/rules/uri' {
  export type UriError =
    | 'NotSpaceUri'
    | 'LegacyForm'
    | 'BadShape'
    | 'QueryOrFragment'
    | 'InvalidAuthority'
    | 'InvalidSpaceType'
    | 'InvalidSkey'
    | 'InvalidAuthor'
    | 'InvalidCollection'
    | 'InvalidRkey'
  export type Result<T, E> = {ok: true; value: T} | {ok: false; error: E}
  export class SpaceRef {
    readonly authority: string
    readonly spaceType: string
    readonly skey: string
    static parse(input: string): Result<SpaceRef, UriError>
    toString(): string
  }
  export class SpaceRecordUri {
    readonly space: SpaceRef
    readonly author: string
    readonly collection: string
    readonly rkey: string
    static parse(input: string): Result<SpaceRecordUri, UriError>
    toString(): string
  }
  export function isSpaceUri(input: string): boolean
  export function containsSpaceUri(text: string): boolean
  export function upgradeLegacy(input: string): string | undefined
}

declare module '#/horizon/umbrae/rules/space' {
  import type {Result, SpaceRef, UriError} from '#/horizon/umbrae/rules/uri'
  export function onlyMeSpace(author: string): Result<SpaceRef, UriError>
  export function isFollowersSpace(space: SpaceRef): boolean
  export function followersSpace(author: string): Result<SpaceRef, UriError>
  /** Your own space for a community (v0.8.0). */
  export function communitySpace(author: string, community: {app: string; key: string}): Result<SpaceRef, UriError>
  /** Whether a space has a community space's shape (a `c-` key). */
  export function isCommunitySpace(space: SpaceRef): boolean
  /** Your hidden blocks' space (skey `blocks`, v0.10.4). */
  export function blocksSpace(author: string): Result<SpaceRef, UriError>
  export function isBlocksSpace(space: SpaceRef): boolean
}

declare module '#/horizon/umbrae/hidden-blocks' {
  import type {Client} from '@atproto/lex'
  import type {CommunityRef} from '#/horizon/umbrae/rules/community-key'
  export class HiddenBlockWriteError extends Error {}
  /** The DIDs you block in Umbrae. */
  export function getHiddenBlocks(did: string | undefined): string[]
  export function hiddenBlocksLoaded(did: string | undefined): boolean
  /** Which of `accounts` you block in Umbrae: warn before adding them back to a group. */
  export function hiddenlyBlocked(did: string | undefined, accounts: string[]): string[]
  export function resetHiddenBlocks(): void
  export function loadHiddenBlocks(pds: Client, did: string): Promise<void>
  /** Communities your block list went to for the first time, to tell you about once. */
  export function takeHiddenBlockNotices(did: string): CommunityRef[]
  export function hiddenBlock(pds: Client, subject: string): Promise<{newlyShared: CommunityRef[]; failed: CommunityRef[]; removedFrom: string[]}>
  export function hiddenUnblock(pds: Client, subject: string): Promise<{newlyShared: CommunityRef[]; failed: CommunityRef[]}>
  export function shareHiddenBlocksWith(pds: Client, did: string, community: CommunityRef): Promise<{newlyShared: boolean}>
}

declare module '#/horizon/umbrae/exemptions' {
  import type {Client} from '@atproto/lex'
  export type ExemptionKind = {kind: 'label'; labeler: string; val: string} | {kind: 'labeler'; labeler: string} | {kind: 'list'; list: unknown}
  export type KeptExemption = {uri: string; exemption: {subject: string; kind: ExemptionKind; createdAt: string}}
  export type NewExemption = {kind: 'label'; labeler: string; val: string} | {kind: 'labeler'; labeler: string} | {kind: 'list'; list: string}
  export function loadExemptions(pds: Client, did: string): Promise<void>
  export function withLabelExemptions<A>(agent: A): A
  export function getExemptions(did: string | undefined): KeptExemption[]
  export function addExemption(pds: Client, did: string, subject: string, kind: NewExemption): Promise<void>
  export function removeExemption(pds: Client, did: string, uri: string): Promise<void>
  export function subjectAccountOf(uri: string): string | undefined
  export function isLabelExempt(items: KeptExemption[], subject: string, labeler: string, val: string): boolean
  export function stripExempted(body: unknown, items: KeptExemption[], mutes?: Map<string, unknown>, blocks?: Map<string, unknown>, followsQuietly?: (did: string) => boolean, quietFollows?: boolean): boolean
}

declare module '#/horizon/umbrae/rules/social' {
  export type BlobRef = {cid: string; mimeType: string; size: number}
}

declare module '#/horizon/umbrae/rules/list' {
  import type {BlobRef} from '#/horizon/umbrae/rules/social'
  /** `mod` and `curate` for new lists; `block` and `mute` are legacy mod lists; `reference` backs a starter pack. */
  export type Purpose = 'mod' | 'curate' | 'block' | 'mute' | 'reference'
  export type ListAction = 'mute' | 'block'
  export type List = {purpose: Purpose; name: string; description?: string; avatar?: BlobRef; createdAt: string}
  export function isModPurpose(purpose: Purpose): boolean
  export function legacyDefault(purpose: Purpose): ListAction | undefined
}

declare module '#/horizon/umbrae/lists' {
  import type {Client} from '@atproto/lex'
  import type {List, ListAction} from '#/horizon/umbrae/rules/list'
  import type {BlobRef} from '#/horizon/umbrae/rules/social'
  export type HiddenList = {uri: string; space?: string; rkey: string; list: List; items: {subject: string; uri: string}[]}
  export function loadHiddenLists(pds: Client, did: string, spaces?: import('#/horizon/umbrae/rules/uri').SpaceRef[]): Promise<void>
  export function getHiddenLists(did: string | undefined): HiddenList[]
  export function createHiddenList(
    pds: Client,
    did: string,
    input: ({purpose: 'mod'; action: ListAction} | {purpose: 'curate'; action?: undefined}) & {
      name: string
      description?: string
      avatar?: BlobRef
      space?: import('#/horizon/umbrae/rules/uri').SpaceRef
    },
  ): Promise<HiddenList>
  export function updateHiddenList(pds: Client, did: string, target: HiddenList, opts: {name: string; description?: string; avatar?: BlobRef | null}): Promise<void>
  /** Stands in for a list's CID where only its address counts. */
  export const HIDDEN_LIST_VIEW_CID: string
  /** How the account applies the list: through its own subscription, or a legacy list's default. */
  export function hiddenListAction(did: string | undefined, list: HiddenList): ListAction | undefined
  export function deleteHiddenList(pds: Client, did: string, target: HiddenList): Promise<void>
  export function addToHiddenList(pds: Client, did: string, target: HiddenList, subject: string): Promise<void>
  export function removeFromHiddenList(pds: Client, did: string, target: HiddenList, subject: string): Promise<void>
  export function hiddenListViewUri(list: HiddenList): string
  export function isHiddenListViewUri(uri: string): boolean
  /** What a view or a write says about whether you follow `subject`: a list never blocks or mutes someone you follow. */
  export function noteFollowing(subject: string, following: boolean): void
  export function followsListed(did: string | undefined, subject: string): boolean
  export function hiddenMutes(did: string | undefined, opts?: {listed?: boolean}): Map<string, HiddenList>
  export function hiddenBlocks(did: string | undefined, opts?: {listed?: boolean}): Map<string, HiddenList>
  export function isDirectBlocks(list: HiddenList): boolean
  export function resetFollowSeen(): void
  export function setHiddenBlockSubjects(did: string, subjects: string[]): void
  export function setPublicSubscribedLists(did: string, lists: {list: HiddenList; action: ListAction}[]): void
}

declare module '#/horizon/umbrae/followers' {
  import type {Client} from '@atproto/lex'
  import type {Member} from '#/horizon/umbrae/groups'
  import type {SpaceRef} from '#/horizon/umbrae/rules/uri'
  export function getFollowersGroup(pdsClient: Client, did: string): Promise<SpaceRef | undefined>
  export function ensureFollowersGroup(pdsClient: Client, did: string): Promise<SpaceRef>
  export function listFollowers(pdsClient: Client, did: string): Promise<Member[]>
  export function followsMePrivately(did: string | undefined, me: string | undefined, followers: string[] | undefined, blocked?: boolean): boolean
  export function approveFollowers(pdsClient: Client, did: string, followers: string[]): Promise<void>
  export function removeFollowers(pdsClient: Client, did: string, followers: string[]): Promise<void>
}

declare module '#/horizon/umbrae/follow-requests' {
  import type {Client} from '@atproto/lex'
  export type IncomingRequest = {requester: string; createdAt: string}
  export function requestToFollow(pdsClient: Client, subject: string): Promise<void>
  export function cancelFollowRequest(pdsClient: Client, subject: string): Promise<void>
  export function isFollowRequested(pdsClient: Client, subject: string): Promise<boolean>
  export function listIncomingRequests(pdsClient: Client, cursor?: string): Promise<{items: IncomingRequest[]; cursor?: string}>
  export function answerFollowRequest(pdsClient: Client, did: string, requester: string, approved: boolean): Promise<void>
}

declare module '#/horizon/umbrae/profile' {
  import type {Client} from '@atproto/lex'
  export type HiddenProfile = {
    did: string
    handle?: string
    displayName?: string
    description?: string
    pronouns?: string
    website?: string
    avatar?: string
    banner?: string
    /* Umbrae v0.6.0 */
    pronounSets?: {forms: string[]}[]
    pronounDisplayMode?: string
    links?: {url: string; title?: string; icon?: string}[]
    avatarAlt?: string
    bannerAlt?: string
    /* Umbrae v0.10.6: a live status, current now (readHiddenStatus). */
    status?: HiddenStatus
    /* Umbrae v0.10.3: a pinned post, only when the viewer may see it; self-label values. */
    pinnedPost?: {uri: string; cid: string}
    labels?: string[]
    updatedAt?: string
  }
  /** A live status: its link (https only) and how long it shows. */
  export type HiddenStatus = {status: string; external?: {uri: string; title: string; description: string; thumb?: string}; durationMinutes?: number; createdAt: string}
  export const STATUS_DEFAULT_MINUTES: number
  export function readHiddenStatus(v: unknown, now?: Date): HiddenStatus | undefined
  export type Face = 'hidden' | 'public'
  export type ProfileLike = {did: string; displayName?: string; description?: string; avatar?: string; banner?: string}
  export function faceProfile<P extends ProfileLike>(profile: P, hidden: HiddenProfile | null, face: Face, images: {avatar?: string; banner?: string}): P
  export type HiddenProfileInput = {
    displayName?: string
    description?: string
    pronouns?: string
    website?: string
    avatar?: unknown
    banner?: unknown
    /* Umbrae v0.6.0 */
    pronounSets?: {forms: string[]}[]
    pronounDisplayMode?: string
    links?: {url: string; title?: string; icon?: unknown}[]
    avatarAlt?: string
    bannerAlt?: string
  }
  export function getHiddenProfiles(pdsClient: Client, actors: string[]): Promise<Map<string, HiddenProfile>>
  export function getHiddenProfileImage(pdsClient: Client, actor: string, cid: string): Promise<string>
  export function readOwnHiddenProfile(pdsClient: Client, did: string): Promise<Record<string, unknown> | undefined>
  export function saveHiddenProfile(pdsClient: Client, did: string, input: HiddenProfileInput): Promise<void>
}

declare module '#/horizon/umbrae/rules/validate' {
  export class Invalid extends Error {
    readonly rule: string
  }
}

declare module '#/horizon/umbrae/timeline' {
  import type {FeedAPI} from '#/features/followingV2/home/api/types'
  export function withHiddenTimeline(feedDesc: string, api: FeedAPI): FeedAPI
  export function prewarmHiddenTimeline(): void
  export function resetHiddenTimeline(): void
  export function onHiddenTimelineLanded(listener: () => void): () => void
}

declare module '#/horizon/umbrae/post-uri' {
  export function isHiddenPostUri(uri: string | undefined): boolean
  export function hiddenPostParts(uri: string | undefined): {author: string; rkey: string} | undefined
  export function isHiddenDisplay(uri: string | undefined): boolean
  export function isHiddenPostPath(path: string): boolean
}

declare module '#/horizon/umbrae/facts' {
  import type {PostView} from '../src/types'
  export function findShownHiddenPost(name: string, rkey: string): PostView | undefined
  export function shownHiddenPostByUri(uri: string): PostView | undefined
  export function rememberShownHiddenPost(view: PostView): void
  /** What the shared code recorded about an Umbrae post when it was read: its space among them. */
  export function getHiddenPostFacts(uri: string): {space?: string; cid?: string; authorDid?: string} | undefined
}

declare module '#/horizon/umbrae/thread' {
  import type {Client} from '@atproto/lex'
  import type {PrivateThreadResult} from '#/horizon/private/thread/fetch'
  export function fetchHiddenThreadV2(
    clients: {pdsClient: Client; appviewClient: Client},
    anchor: string,
    opts: {sort?: string},
  ): Promise<PrivateThreadResult>
}

declare module '#/horizon/umbrae/branches' {
  export const HIDDEN_BRANCHES_DEADLINE_MS: number
  export function withHiddenBranches<R extends {thread: unknown[]}>(
    anchor: string | undefined,
    result: R,
    opts?: {deadlineMs?: number; onLate?: (merged: R) => void},
  ): Promise<R>
}
declare module '#/horizon/umbrae/post-link' {
  import type {Client} from '@atproto/lex'
  /** The hidden post `rkey` by `author` (a DID), from whichever of the reader's groups holds it. */
  export function findHiddenPostByLink(pdsClient: Client, author: string, rkey: string): Promise<{uri: string} | undefined>
}

declare module '#/horizon/umbrae/groups' {
  import type {Client} from '@atproto/lex'
  import type {SpaceRef} from '#/horizon/umbrae/rules/uri'
  export type GroupSummary = {space: SpaceRef; name: string | undefined; description: string | undefined}
  export type Member = {did: string; read: boolean; write: boolean}
  export class UmbraeMisconfiguredError extends Error {}
  export function listOwnGroups(pdsClient: Client, did: string): Promise<GroupSummary[]>
  export function createGroup(pdsClient: Client, did: string, opts: {name: string; description?: string; members: string[]}): Promise<SpaceRef>
  export function renameGroup(pdsClient: Client, space: SpaceRef, opts: {name: string; description?: string}): Promise<void>
  export function listMembers(pdsClient: Client, space: SpaceRef): Promise<Member[]>
  export function addMembers(pdsClient: Client, space: SpaceRef, dids: string[]): Promise<void>
  export function removeMembers(pdsClient: Client, space: SpaceRef, dids: string[]): Promise<void>
  export function deleteGroup(pdsClient: Client, space: SpaceRef): Promise<void>
  export function ensureOnlyMe(pdsClient: Client, did: string): Promise<SpaceRef>
}

declare module '#/horizon/umbrae/author-feed' {
  import type {FeedAPI} from '#/features/followingV2/home/api/types'
  export function hiddenTabDescriptor(did: string): string
  export function hiddenTabDid(feedDesc: string): string | undefined
  export function withHiddenAuthorFeed(feedDesc: string, api: FeedAPI): FeedAPI
}

declare module '#/horizon/umbrae/notifications-page' {
  export function fetchHiddenNotificationsPage(opts: {cursor: string | undefined; viewerDid: string | undefined; requestedAt: number}): Promise<unknown>
  export function toStockNotification(item: unknown, profile: unknown): {reason: string; uri: string; record: {$type: string; text?: string}} | undefined
}

declare module '#/horizon/umbrae/read' {
  import type {Client} from '@atproto/lex'
  /** A `communityInvite` notification item, or undefined when it isn't one or is malformed. */
  export function readCommunityInvite(each: unknown):
    | {
        author?: {did: string; handle: string}
        indexedAt: string
        isRead: boolean
        community: {app: string; key: string; name?: string}
        invitation: {role?: 'reader' | 'writer'; state: 'pending' | 'joined' | 'declined' | 'withdrawn'; updatedAt?: string}
      }
    | undefined
  export function getHiddenUnreadCount(pdsClient: Client): Promise<number>
  export function updateHiddenSeen(pdsClient: Client, seenAt: string): Promise<void>
  export type HiddenFeedPage = {feed: unknown[]; items: unknown[]; cursor?: string}
  export function getHiddenFeed(pdsClient: Client, opts: {space?: string; community?: {app: string; key: string}; cursor?: string; limit?: number; communities?: boolean}): Promise<HiddenFeedPage>
  /** The community a post view says it's in (v0.8.0). */
  export function postCommunity(view: unknown): {app: string; key: string} | undefined
  export function postFeeds(view: unknown): {uri: string; name: string}[]
}

declare module '#/horizon/umbrae/notification-prefs' {
  import type {Client} from '@atproto/lex'
  export type UmbraeNewPosts = 'off' | 'groups' | 'all'
  export type UmbraeNotificationPrefs = {newPosts: UmbraeNewPosts}
  export function readNotificationPrefs(value: unknown): UmbraeNotificationPrefs
  export function getUmbraeNotificationPrefs(pds: Client): Promise<UmbraeNotificationPrefs>
  export function putUmbraeNotificationPrefs(pds: Client, prefs: UmbraeNotificationPrefs): Promise<void>
}

declare module '#/horizon/umbrae/writes' {
  import type {Client} from '@atproto/lex'
  export class HiddenComposeError extends Error {}
  export function likeHidden(pdsClient: Client, subject: {uri: string; cid: string}): Promise<string>
  export function unlikeHidden(pdsClient: Client, likeUri: string): Promise<void>
  export function repostHidden(pdsClient: Client, subject: {uri: string; cid: string}): Promise<string>
  export function unrepostHidden(pdsClient: Client, repostUri: string): Promise<void>
  export function deleteHidden(pdsClient: Client, uri: string): Promise<void>
}

declare module '#/horizon/umbrae/compose' {
  export const ONLY_ME: 'only-me'
  export const FOLLOWERS: 'followers'
  export type HiddenCompose = {hidden: boolean; group: string | undefined}
  export function getHiddenCompose(): HiddenCompose
  export function isHiddenCompose(): boolean
  export function setHidden(hidden: boolean): void
  export function chooseHiddenGroup(group: string): void
  export type FeedRef = {uri: string; cid: string}
  export function chooseHiddenFeeds(feeds: FeedRef[]): void
  export function resetHiddenCompose(): void
}

declare module '#/horizon/umbrae/support' {
  export function pdsSupportsUmbrae(pdsUrl: string, opts?: {fetchImpl?: typeof fetch; now?: number}): Promise<boolean>
  export function docHasSpacesKey(doc: unknown): boolean
  export function accountHasSpacesKey(did: string, opts?: {fetchImpl?: typeof fetch}): Promise<boolean>
}

declare module '#/horizon/umbrae/report' {
  export type HiddenPostRef = {$type: 'tools.cairn.moderation.defs#hiddenPostRef'; uri: string; cid?: string}
  export function isHiddenReportSubject(nsid: string | undefined): boolean
  export function hiddenReportRef(uri: string | undefined, cid?: string): HiddenPostRef | undefined
  export function canReceiveHiddenReport(input: {did: string; isMemberLabeler: boolean; primaryLabeler: string | undefined}): boolean
  export function namesHiddenPost(text: string | undefined): boolean
  export function hiddenRepostOf(uri: string | undefined): {uri: string; reposter: string} | undefined
}

declare module '#/horizon/cairn/primary-labeler' {
  export function cairnPrimaryLabeler(): string | undefined
  /** The operator's moderation service address, when the build has one. */
  export function cairnUrl(raw?: string): string | undefined
  /** Ask the service which labeler is primary; a change notifies subscribers. */
  export function checkCairnPrimaryLabeler(): Promise<{kind: 'primary'; did: string} | {kind: 'none'} | {kind: 'unknown'}>
  export function subscribeCairnPrimaryLabeler(listener: () => void): () => void
}

declare module '#/horizon/umbrae/bookmarks' {
  import type {Client} from '@atproto/lex'
  export type HiddenBookmark = {uri: string; createdAt: string; subject: {uri: string; cid: string}; post: unknown}
  export function listHiddenBookmarks(pds: Client, opts?: {cursor?: string; limit?: number}): Promise<{bookmarks: HiddenBookmark[]; cursor?: string}>
  export function bookmarkHidden(pds: Client, subject: {uri: string; cid: string}): Promise<string>
  export function unbookmarkHidden(pds: Client, postUri: string): Promise<void>
  export function loadHiddenBookmarks(pds: Client, did: string): Promise<void>
  export function isHiddenBookmarked(did: string | undefined, postUri: string): boolean | undefined
  export function subscribeHiddenBookmarks(listener: () => void): () => void
}

declare module '#/horizon/umbrae/follows' {
  import type {Client} from '@atproto/lex'
  export function followHidden(pds: Client, subject: string): Promise<string>
  export function unfollowHidden(pds: Client, subject: string): Promise<void>
  export function loadHiddenFollows(pds: Client, did: string): Promise<void>
  export function isFollowingHidden(did: string | undefined, subject: string): boolean | undefined
  export function hiddenFollowSubjects(did: string | undefined): string[]
  export function subscribeHiddenFollows(listener: () => void): () => void
}

declare module '#/horizon/umbrae/gates' {
  import type {Client} from '@atproto/lex'
  type Setting = {type: string; list?: string}
  type ReplyRule = {kind: 'mention'} | {kind: 'following'} | {kind: 'follower'} | {kind: 'list'; list: string}
  export type ShownReplyRule = 'mention' | 'following' | 'follower' | 'list'
  export function readOwnHiddenGates(
    pds: Client,
    postUri: string,
  ): Promise<{threadgate?: {allow: ReplyRule[] | undefined; hiddenReplies: unknown[]}; postgate?: {disableQuotes: boolean; detachedEmbeddingUris: unknown[]}}>
  export function replySettings(allow: ReplyRule[] | undefined, ownerDid: string): Setting[]
  export function setHiddenThreadgate(pds: Client, postUri: string, settings: Setting[], hiddenReplies?: string[]): Promise<void>
  export function setHiddenPostgate(pds: Client, postUri: string, opts: {disableQuotes: boolean; detachedEmbeddingUris?: string[]}): Promise<void>
  export function shownReplyRules(view: {threadgate?: unknown}): ShownReplyRule[] | undefined
}

declare module '#/horizon/umbrae/adapt' {
  import type {Client} from '@atproto/lex'
  export function toStockPostViews(pdsClient: Client, appview: Client, views: unknown[], withQuotes?: boolean): Promise<unknown[]>
  /** Posts by address, Umbrae ones from prism and public ones from the AppView; ones you can't see left out. */
  export function fetchPostViews(pdsClient: Client, appview: Client, uris: string[]): Promise<Map<string, unknown>>
}

declare module '#/horizon/umbrae/profile-scopes' {
  import type {Client} from '@atproto/lex'
  import type {HiddenProfileInput} from '#/horizon/umbrae/profile'
  export function servingManagingApp(): Promise<string | undefined>
  export type ProfileScope = {kind: 'followers'} | {kind: 'group'; space: string} | {kind: 'community'; community: {app: string; key: string}} | {kind: 'everyone'}
  export class ProfileScopeError extends Error {}
  export function profileScopeKey(scope: ProfileScope): string
  /** The space a scope's copy lives in. Throws ProfileScopeError for one that can't have a profile. */
  export function profileScopeSpace(did: string, scope: ProfileScope): {toString(): string}
  export type ProfileCopy = {scope: ProfileScope; record: Record<string, unknown>}
  export function readOwnProfileScopes(pds: Client, did: string, opts?: Record<string, never>): Promise<ProfileCopy[]>
  export function saveHiddenProfileScopes(
    pds: Client,
    did: string,
    input: HiddenProfileInput,
    scopes: {on: ProfileScope[]; off?: ProfileScope[]},
    opts?: {now?: () => string; managingApp?: string},
  ): Promise<void>
}

declare module '#/horizon/umbrae/communities' {
  import type {Client} from '@atproto/lex'
  import type {SpaceRef} from '#/horizon/umbrae/rules/uri'
  import type {CommunityRef} from '#/horizon/umbrae/rules/community-key'
  export type {CommunityRef}
  export type JoinMode = 'open' | 'request' | 'invite'
  export type MembershipState = 'none' | 'requested' | 'invited' | 'member' | 'removed'
  export type CommunityRole = 'reader' | 'writer'
  export type CommunityDetail = {
    community: CommunityRef
    name: string
    description?: string
    joinMode: JoinMode
    listed: boolean
    labeler?: string
    appClientId: string
    viewer: {state: MembershipState; role?: CommunityRole; moderator: boolean}
  }
  export type CommunityMembership = {community: CommunityRef; name: string; role: CommunityRole; moderator: boolean}
  export type CommunityMember = {did: string; handle?: string; role?: CommunityRole; moderator: boolean; state: Exclude<MembershipState, 'none'>; since: string}
  export type CommunityErrorName = 'CommunityNotFound' | 'NotAllowed' | 'NotAdmitted' | 'JoinClosed' | 'Removed' | 'NoRequest' | 'SpaceNotFound' | 'ProfileNotFound' | 'InvitationNotPending'
  export class CommunityError extends Error {
    readonly reason: CommunityErrorName | 'BadRef' | 'Unknown'
    readonly status?: number
  }
  export function rememberCommunity(ref: CommunityRef): void
  export function listMyCommunities(pds: Client, opts?: {app?: string}): Promise<CommunityMembership[]>
  export function getMyCommunities(pds: Client, opts?: {apps?: string[]}): Promise<CommunityMembership[]>
  export function communityForSpace(pds: Client, space: SpaceRef, opts?: {apps?: string[]}): Promise<CommunityRef | undefined>
  export function getCommunity(pds: Client, ref: CommunityRef): Promise<CommunityDetail>
  export function joinCommunity(pds: Client, ref: CommunityRef): Promise<'member' | 'requested'>
  export function leaveCommunity(pds: Client, ref: CommunityRef): Promise<void>
  export function listCommunityMembers(
    pds: Client,
    ref: CommunityRef,
    opts?: {state?: Exclude<MembershipState, 'none'>; limit?: number; cursor?: string},
  ): Promise<{members: CommunityMember[]; cursor?: string}>
  export function decideCommunityRequest(pds: Client, ref: CommunityRef, did: string, accept: boolean): Promise<'member' | 'none'>
  export function inviteToCommunity(pds: Client, ref: CommunityRef, did: string, opts?: {role?: CommunityRole; nameInviter?: boolean}): Promise<'invited' | 'member'>
  export function removeFromCommunity(pds: Client, ref: CommunityRef, did: string): Promise<void>
  /** Withdraw a pending invitation, as if never sent (moderators only). */
  export function cancelCommunityInvitation(pds: Client, ref: CommunityRef, did: string): Promise<void>
  export function ensureOwnCommunitySpace(pds: Client, did: string, ref: CommunityRef): Promise<SpaceRef>
}

declare module '#/horizon/umbrae/rules/community-key' {
  export type CommunityRef = {app: string; key: string}
  export function communityRef(app: string, key: string): CommunityRef
  export function readCommunityRef(v: unknown): CommunityRef
  export function sameCommunity(a: CommunityRef, b: CommunityRef): boolean
  export function communitySkey(community: CommunityRef): string
  export function isCommunityKey(s: string): boolean
  export function isServiceRef(s: string): boolean
}

declare module '#/horizon/umbrae/feeds' {
  import type {Client} from '@atproto/lex'
  import type {HiddenFeedPage} from '#/horizon/umbrae/read'
  export type CommunityFeedInput = {name: string; description?: string; avatar?: unknown; authors: string[]}
  export type CommunityFeed = {uri: string; cid: string | undefined; feed: {name: string; description: string | undefined; avatar: unknown; authors: string[]; createdAt: string}}
  export class CommunityFeedError extends Error {}
  export function createCommunityFeed(pds: Client, community: import('#/horizon/umbrae/rules/community-key').CommunityRef, input: CommunityFeedInput): Promise<CommunityFeed>
  export function listOwnCommunityFeeds(pds: Client, community: import('#/horizon/umbrae/rules/community-key').CommunityRef): Promise<CommunityFeed[]>
  export function updateCommunityFeed(pds: Client, feedUri: string, input: CommunityFeedInput, createdAt: string): Promise<CommunityFeed>
  export function deleteCommunityFeed(pds: Client, feedUri: string): Promise<void>
  export function readOwnCommunityFeed(pds: Client, feedUri: string): Promise<CommunityFeed | undefined>
  export type CommunityFeedView = {
    uri: string
    cid: string
    space: string
    creator: string
    name: string
    description?: string
    avatar?: string
    authorCount: number
    viewer: {author: boolean}
    indexedAt: string
    community?: {app: string; key: string}
  }
  export function listCommunityFeeds(pds: Client, opts?: {community?: {app: string; key: string}; asAuthor?: boolean; limit?: number; cursor?: string}): Promise<{feeds: CommunityFeedView[]; cursor?: string}>
  export function getCommunityFeed(pds: Client, feedUri: string): Promise<{feed: CommunityFeedView; authors: string[]} | undefined>
  export function getCommunityFeedPosts(pds: Client, feedUri: string, opts?: {limit?: number; cursor?: string}): Promise<HiddenFeedPage>
}

declare module '#/horizon/umbrae/list-subscriptions' {
  import type {Client} from '@atproto/lex'
  export type HiddenListSubscription = {uri: string; list: {uri: string; cid: string}; action?: import('#/horizon/umbrae/rules/list').ListAction; createdAt: string}
  export class HiddenListSubscriptionError extends Error {}
  export function subscribeHiddenListSubscriptions(listener: () => void): () => void
  export function getHiddenListSubscriptions(did: string | undefined): HiddenListSubscription[]
  export function isSubscribedToHiddenList(did: string | undefined, listUri: string): boolean | undefined
  export function loadHiddenListSubscriptions(pds: Client, did: string): Promise<void>
  /** Your one subscription to a list; called again with another action, it edits it; with none, it keeps the current one. */
  export function subscribeToHiddenList(pds: Client, list: {uri: string; cid: string}, opts?: {action?: import('#/horizon/umbrae/rules/list').ListAction}): Promise<HiddenListSubscription>
  export function unsubscribeFromHiddenList(pds: Client, listUri: string): Promise<void>
  export type ServedHiddenList = {
    uri: string
    cid?: string
    space: string
    audience?: string
    creator: string
    purpose: import('#/horizon/umbrae/rules/list').Purpose
    name: string
    description?: string
    /** Its picture, fetched from the serving app with the list's address (`getServedListAvatar`). */
    avatar?: import('#/horizon/umbrae/rules/social').BlobRef
    /** The community it's shared with, when it lives in a community space. */
    community?: import('#/horizon/umbrae/rules/community-key').CommunityRef
    itemCount?: number
    indexedAt?: string
  }
  export function getServedHiddenLists(pds: Client, opts?: {space?: string; actor?: string; community?: string}): Promise<ServedHiddenList[]>
  export function getServedHiddenList(
    pds: Client,
    listUri: string,
    opts?: {limit?: number; cursor?: string},
  ): Promise<{list: ServedHiddenList; items: {subject: string; uri: string}[]; cursor?: string} | undefined>
  export function applySubscribedHiddenLists(pds: Client, did: string, appview?: Client): Promise<unknown>
  export function isPublicList(uri: string): boolean
}

declare module '#/horizon/umbrae/list-avatar' {
  import type {Client} from '@atproto/lex'
  /** A list's picture as an object URL, fetched through the list's own space; undefined without one. */
  export function getHiddenListAvatar(pds: Client, list: {uri: string; list: {avatar?: {cid: string}}}): Promise<string | undefined>
  export class HiddenListAvatarError extends Error {}
  /** A served list's picture through the serving app (community lists included); undefined without one. */
  export function getServedListAvatar(pds: Client, view: {uri: string; avatar?: {cid: string}}): Promise<string> | undefined
}

declare module '#/horizon/umbrae/own-profile' {
  import type {Client} from '@atproto/lex'
  import type {HiddenProfileInput} from '#/horizon/umbrae/profile'
  import type {ProfileScope} from '#/horizon/umbrae/profile-scopes'
  export type Audience = ProfileScope
  export function audienceKey(audience: Audience): string
  export type OwnProfile = {record: Record<string, unknown>; audiences: Audience[]; fromCopies: boolean; droppedAudiences: Audience[]}
  export function readOwnProfile(pds: Client, did: string, opts?: Record<string, never>): Promise<OwnProfile | undefined>
  export function saveOwnProfile(pds: Client, did: string, input: HiddenProfileInput, audiences: Audience[], opts?: {now?: () => string}): Promise<{noLongerShown: Audience[]; unregistered?: {app: string; key: string}[]}>
  export function listLegacyCopies(pds: Client, did: string, opts?: Record<string, never>): Promise<Audience[]>
  export function deleteLegacyCopies(pds: Client, did: string, opts?: {attempts?: number}): Promise<{left: Audience[]}>
  export function deleteOwnProfile(pds: Client, did: string, opts?: Record<string, never>): Promise<{left: Audience[]}>
  export function getOwnProfileImage(pds: Client, did: string, cid: string): Promise<string>
  /** Your profile space when it's sound; undefined when there's none. */
  export function getProfileSpace(pds: Client, did: string): Promise<{toString(): string} | undefined>
  /** Your Umbrae live status (v0.10.6), in your profile space; undefined without one. */
  export function readOwnStatus(pds: Client, did: string): Promise<unknown>
  export function setOwnStatus(pds: Client, did: string, status?: {durationMinutes?: number; link?: {uri: string; title?: string; description?: string}}): Promise<{unregistered: unknown[]}>
  export function clearOwnStatus(pds: Client, did: string): Promise<{unregistered: unknown[]}>
  /** Pin (or with null unpin) a post on your Umbrae profile; set (or with null clear) its self-labels. Left out, each stays. */
  export function updateOwnProfileExtras(pds: Client, did: string, extras: {pinnedPost?: {uri: string; cid: string} | null; labels?: string[] | null}): Promise<{unregistered: unknown[]}>
}

declare module '#/horizon/umbrae/audience-records' {
  import type {Client} from '@atproto/lex'
  import type {SpaceRef} from '#/horizon/umbrae/rules/uri'
  type BlobRef = {cid: string; mimeType: string; size: number}
  export class AudienceRecordError extends Error {}
  export type AudienceRecordView = {
    uri: string
    cid: string
    space: string
    /** group, followers, community or everyone. */
    audience: string
    creator: {did: string; handle: string}
    indexedAt: string
    community?: {app: string; key: string}
  }
  export type VerificationView = AudienceRecordView & {subject: string; handle: string; displayName: string; createdAt: string}
  export type FeedGeneratorView = AudienceRecordView & {service: string; displayName: string; description?: string; avatar?: BlobRef; contentMode?: string; labels: string[]; createdAt: string}
  export type StarterPackView = AudienceRecordView & {name: string; description?: string; list?: string; feeds: string[]; createdAt: string}
  export type ListOptOutView = {uri: string; cid: string; space: string; list: string; createdAt: string}
  type Scope = {space?: string; community?: string}
  export function listHiddenVerifications(pds: Client, opts?: Scope & {subject?: string}): Promise<VerificationView[]>
  export function verificationHolds(v: VerificationView, trusted: (verifier: string) => boolean, subject: {handle?: string; displayName?: string}): boolean
  export function listHiddenFeedGenerators(pds: Client, scope?: Scope): Promise<FeedGeneratorView[]>
  export function listHiddenStarterPacks(pds: Client, scope?: Scope): Promise<StarterPackView[]>
  export function getHiddenStarterPack(pds: Client, pack: string): Promise<(StarterPackView & {accounts: string[]}) | undefined>
  export function listOwnListOptOuts(pds: Client): Promise<ListOptOutView[]>
  export function getHiddenFeedSkeleton(pds: Client, generator: {uri: string; service: string}, opts?: {limit?: number; cursor?: string}): Promise<{posts: string[]; cursor?: string} | undefined>
  export function createHiddenVerification(pds: Client, space: SpaceRef, subject: {did: string; handle: string; displayName: string}): Promise<{uri: string; cid?: string}>
  export function createHiddenFeedGenerator(pds: Client, space: SpaceRef, input: {service: string; displayName: string; description?: string; avatar?: BlobRef}): Promise<{uri: string; cid?: string}>
  export function createHiddenStarterPack(pds: Client, space: SpaceRef, input: {name: string; description?: string; list: string; feeds?: {uri: string; cid: string}[]}): Promise<{uri: string; cid?: string}>
  export function optOutOfHiddenList(pds: Client, list: {uri: string; cid: string}, space?: SpaceRef): Promise<{uri: string; cid?: string}>
  export function deleteAudienceRecord(pds: Client, uri: string): Promise<void>
}

declare module '#/horizon/umbrae/actor-profile' {
  import type {Client} from '@atproto/lex'
  /** Hidden blocks between you and each of `actors`, from the serving app (Umbrae 0.10.8), 25 per call. */
  export function getHiddenRelationships(pds: Client, actors: string[], opts?: {app?: string}): Promise<Map<string, {blockedBy: boolean; blocking: boolean}>>
}

declare module '#/horizon/umbrae/private-account' {
  import type {Client} from '@atproto/lex'
  export type PrivateRule = {kind: 'approvedFollowers'} | {kind: 'following'} | {kind: 'mutuals'} | {kind: 'list'; list: string}
  export type MoveProgress = {direction: 'private' | 'public'; collection: string; moved: number; refused: string[]; native?: boolean}
  export type MoveOpts = {onProgress?: (p: MoveProgress) => void; signal?: AbortSignal}
  export type PrivateStub = {displayName?: string; avatar?: unknown; description?: string}
  export type MoveResult = {moved: number; refused: string[]; native: boolean}
  export function turnPrivate(pds: Client, did: string, opts: {servingApp: string; rules?: PrivateRule[]; stub?: PrivateStub | 'keep'} & MoveOpts): Promise<MoveResult>
  export function turnPublic(pds: Client, did: string, opts?: MoveOpts): Promise<MoveResult>
  export type PrivateStatus = {state: 'public'} | {state: 'private'; servingApp: string} | {state: 'moving'; servingApp: string; direction: 'private' | 'public'}
  export function pendingPrivateMove(did: string): 'private' | 'public' | undefined
  export function resumePrivateMove(pds: Client, did: string, move?: MoveOpts): Promise<MoveResult | undefined>
  export function privateMoveLeft(pds: Client, did: string, direction: 'private' | 'public'): Promise<{left: number; more: boolean}>
  export function getPrivateStatus(pds: Client, did: string): Promise<PrivateStatus>
  export function savePrivateRules(pds: Client, did: string, allow: PrivateRule[]): Promise<void>
  export function readOwnPrivateRules(pds: Client, did: string): Promise<Record<string, unknown> | undefined>
  export type PrivateAccess = 'owner' | 'allowed' | 'requested' | 'blocked' | 'none'
  export function getPrivateAccess(pds: Client, actor: string, opts?: {app?: string}): Promise<PrivateAccess>
  export function requestFollow(pds: Client, actor: string, opts?: {app?: string}): Promise<'requested' | 'allowed'>
  export function withdrawRequest(pds: Client, actor: string, opts?: {app?: string}): Promise<void>
  /** With `following`: true only for an approved follow (Umbrae 0.10.7). */
  export function getPrivateAccessState(pds: Client, actor: string, opts?: {app?: string}): Promise<{state: PrivateAccess; following: boolean}>
  export function requestFollowState(pds: Client, actor: string, opts?: {app?: string}): Promise<{state: 'requested' | 'allowed'; following: boolean}>
  /** Unfollow a Private account that approved you; `publicFollow` (your own follow record) and any hidden follow go too. */
  export function unfollowPrivate(pds: Client, actor: string, opts?: {app?: string; publicFollow?: string}): Promise<{state: PrivateAccess; following: boolean}>
  export type FollowRequest = {did: string; handle?: string; createdAt?: string}
  export function listFollowRequests(pds: Client, did: string, opts?: {cursor?: string; limit?: number; app?: string}): Promise<{requests: FollowRequest[]; cursor?: string}>
  export function approveFollowRequests(pds: Client, did: string, dids: string[]): Promise<void>
  export const PRISM_READS_APPROVALS: boolean
  export type ApprovedFollower = {did: string; uris: string[]; createdAt?: string}
  export function listApprovedFollowers(pds: Client, did: string): Promise<ApprovedFollower[]>
  export function removeApprovedFollower(pds: Client, did: string, subject: string): Promise<void>
  export function migrateToApprovals(pds: Client, did: string): Promise<{ran: boolean; copied: number}>
  export type PrivateDeclaration = {servingApp: string; createdAt: string}
  export function getPrivateDeclaration(did: string): Promise<PrivateDeclaration | undefined>
  export class PrivateAccountError extends Error {
    readonly reason: 'NoServingApp' | 'WrongPolicy' | 'NotPrivate' | 'BlockedByActor' | 'BlockedActor' | 'NotAllowed' | 'Unknown'
  }  /** A record as a Private account's app serves it: raw, hydrated by the client. */
  export type PrivateRecordView = {uri: string; cid: string; author: string; value: Record<string, unknown>}
  export function listPrivateRecords(pds: Client, actor: string, collection: string, opts?: {cursor?: string; app?: string}): Promise<{records: PrivateRecordView[]; cursor?: string}>
  export function getPrivateRecords(pds: Client, owner: string, uris: string[], opts?: {app?: string}): Promise<PrivateRecordView[]>
  export function listPrivateInteractions(pds: Client, owner: string, subject: string, opts?: {collection?: string; cursor?: string; app?: string}): Promise<{records: PrivateRecordView[]; cursor?: string; blocked: unknown[]}>
  export function getPrivateBlob(pds: Client, actor: string, cid: string, opts?: {app?: string}): Promise<{bytes: ArrayBuffer; type: string}>
  export function getPrivateTimeline(pds: Client, app: string, opts?: {cursor?: string; limit?: number}): Promise<{items: {record: PrivateRecordView; sortAt: string}[]; cursor?: string}>
  export type PrivateNotificationItem = {uri?: string; cid?: string; author: string; reason: string; reasonSubject?: string; value?: Record<string, unknown>; isRead: boolean; indexedAt: string}
  export function listPrivateNotifications(pds: Client, app: string, opts?: {cursor?: string; limit?: number}): Promise<{notifications: PrivateNotificationItem[]; cursor?: string; seenAt?: string}>
  export function getPrivateUnreadCount(pds: Client, app: string): Promise<number>
  export function updatePrivateSeen(pds: Client, app: string, seenAt: string): Promise<void>
  export type PrivateNotificationView = {reason: string; author: string; record?: PrivateRecordView; indexedAt: string}
  export function listOwnPrivateNotifications(pds: Client, opts?: {cursor?: string; app?: string}): Promise<{notifications: PrivateNotificationView[]; cursor?: string}>
}

declare module '#/horizon/umbrae/rules/private' {
  export function readPrivateRules(owner: string, record?: unknown): import('#/horizon/umbrae/private-account').PrivateRule[]
  /** The public alias of the owner's own record in their Private space; undefined for anything else. */
  export function publicUri(spaceUri: string): string | undefined
}

declare module '#/horizon/umbrae/private-writes' {
  import type {Client} from '@atproto/lex'
  export function isOwnPrivate(pds: Client, did: string): Promise<boolean>
  export function setOwnPrivate(did: string, yes: boolean): void
  export function interactPrivately(pds: Client, kind: 'like' | 'repost', subject: {uri: string; cid: string}): Promise<string | undefined>
  export function isPrivateSpaceRecord(uri: string | undefined): boolean
  export function deletePrivateSpaceRecord(pds: Client, uri: string): Promise<void>
}
