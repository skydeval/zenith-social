/*
 * The shared modules in core/ that the app uses, declared for the app's
 * typecheck. At build time Vite resolves these to the files in core/ (see
 * vite.config.ts). Keep each declaration matched to its source.
 */

declare module '#/lib/lexClient' {
  import type {Agent, AgentOptions, Client, ClientOptions} from '@atproto/lex'
  export function createLexClient(agent: Agent | AgentOptions, options?: ClientOptions): Client
}

declare module '#/features/followingV2/home/api/types' {
  export interface FeedAPIResponse {
    cursor?: string
    startCursor?: string
    feed: unknown[]
  }
  export interface FeedAPI {
    peekLatest(opts?: unknown): Promise<unknown>
    fetch(args: {cursor: string | undefined; since?: string; limit: number; signal?: AbortSignal}): Promise<FeedAPIResponse>
  }
}

declare module '#/features/followingV2/home/api/following' {
  import type {Client} from '@atproto/lex'
  import type {FeedAPI} from '#/features/followingV2/home/api/types'
  export class FollowingFeedAPI implements FeedAPI {
    constructor(args: {client: Client})
    peekLatest(): Promise<unknown>
    fetch(args: {cursor: string | undefined; since?: string; limit: number}): Promise<import('#/features/followingV2/home/api/types').FeedAPIResponse>
  }
}

declare module '#/horizon/poll-field' {
  export const POLL_KEY: 'app.nearhorizon.poll'
  export function setComposePoll(value: unknown, index?: number): void
  export function withComposePoll<T extends object>(record: T, index: number): T
}

declare module '#/horizon/link-cards/fetch' {
  /** The account's PDS, from its DID document. */
  export function resolvePds(did: string, fetchImpl: typeof fetch): Promise<string | undefined>
}

declare module '#/horizon/link-cards/imdb' {
  export type ImdbCard = {title: string; description: string; image?: string}
  export function imdbIdOf(url: string): string | undefined
  export function imdbCardOf(id: string, answer: unknown): ImdbCard | undefined
  export function fetchImdbCard(id: string, fetcher?: typeof fetch): Promise<ImdbCard | undefined>
}

declare module '#/horizon/umbrae/pds' {
  import type {Client} from '@atproto/lex'
  export class UmbraePdsError extends Error {
    readonly status: number
    readonly error: string | undefined
  }
  export function pdsQuery<T>(pdsClient: Client, nsid: string, params: Record<string, string | string[]>, opts?: {proxy?: string}): Promise<T>
  export function pdsProcedure<T>(pdsClient: Client, nsid: string, body: unknown, opts?: {proxy?: string}): Promise<T>
}

declare module '#/horizon/private/adapt/feed-view' {
  import type {Client} from '@atproto/lex'
  export function toFeedViewPosts(inputs: {view: unknown}[], clients: {prism: Client; appview: Client}): Promise<unknown[]>
}

declare module '#/horizon/private/membership' {
  import type {Client} from '@atproto/lex'
  export type PrivateFeedSource = {did: string; prism: Client; appview: Client}
}

declare module '#/horizon/private/feed/timeline-merge' {
  import type {FeedAPI} from '#/features/followingV2/home/api/types'
  import type {PrivateFeedSource} from '#/horizon/private/membership'
  export function withPrivateTimeline(feedDesc: string, source: PrivateFeedSource | undefined, api: FeedAPI): FeedAPI
}

declare module '#/horizon/routing/current-clients' {
  import type {Client} from '@atproto/lex'
  export type CurrentClients = {
    did: string
    handle: string
    pdsUrl: string | undefined
    pdsClient: Client
    prismClient: Client
    appviewClient: Client
    chatClient?: Client
    /** A @tanstack/query-core QueryClient. */
    queryClient?: unknown
  }
  export function publishCurrentClients(next: CurrentClients): void
  export function clearCurrentClients(published?: CurrentClients): void
  export function getCurrentClients(): CurrentClients | undefined
  export function subscribeCurrentClients(listener: () => void): () => void
  export function getCurrentPdsClient(): Client | undefined
  export function getCurrentDid(): string | undefined
}

declare module '#/horizon/routing/features' {
  export function servesFeature(feature: string, did?: string): boolean
  export function servesFeatureForWrite(feature: string, did?: string): boolean
  export function subscribePrismFeatures(listener: () => void): () => void
}

declare module '#/horizon/routing/membership' {
  import type {Client} from '@atproto/lex'
  export function getMembership(did: string | undefined): 'unknown' | 'indexing' | 'member' | 'not-member'
  export function isPrivateMember(did: string | undefined): did is string
  export function subscribeMembership(listener: () => void): () => void
  export function isMembershipConfirmed(did: string | undefined): boolean
  export function getUmbraePermission(did: string | undefined): boolean | undefined
  export function startMembershipProbe(did: string, prismClient: Client): () => void
}

declare module '#/horizon/routing/prism' {
  import type {Client} from '@atproto/lex'
  export function getPrismClient(pdsClient: Client): Client
  export const PRISM_URL: string
  export const PRISM_SERVICE: string
}

declare module '#/horizon/switches' {
  export const PRIVATE_READING: boolean
  export const PRIVATE_POSTING: boolean
  export const BACKDROPS: boolean
  export const SYSTEM_ACCOUNTS: boolean
  export const ACT_AS_CONTROLS: boolean
  export const POSTING_AS: boolean
}

declare module '#/horizon/appearance/model' {
  export type CustomMode = 'solid' | 'twoTone' | 'stripes'
  export type CustomConfig = {mode: CustomMode; a: string; b: string; pattern?: 'dots' | 'grid' | 'lines'; stripes?: string[]}
  export type Appearance = {
    backdrop: string
    custom: CustomConfig
    presets: unknown[]
    colorMode?: 'system' | 'light' | 'dark'
    darkTheme?: 'dim' | 'dark'
    font?: 'system' | 'theme'
    fontSize?: 'smaller' | 'default' | 'larger'
  }
  export const DEFAULT_APPEARANCE: Appearance
  export const DEFAULT_CUSTOM: CustomConfig
  export const PATTERN_NAMES: readonly ('dots' | 'grid' | 'lines')[]
  export const PRESET_SLOT_COUNT: number
  export const STRIPES_MAX: number
  export const STRIPES_MIN: number
}

declare module '#/horizon/backdrops/softness' {
  export type SoftnessValues = {dim: number; dark: number}
  export const DEFAULT_SOFTNESS: SoftnessValues
  export function softnessAmount(values: SoftnessValues, theme: 'light' | 'dim' | 'dark'): number
}

declare module '#/horizon/private/defaults/record' {
  export type PrivateDefaults = {startAs: 'public' | 'private'; audience?: unknown}
  export const DEFAULT_PRIVATE_DEFAULTS: PrivateDefaults
}

declare module '#/horizon/appearance/prism' {
  import type {Client} from '@atproto/lex'
  import type {Appearance} from '#/horizon/appearance/model'
  export type AnswerBody = {store?: string; appearance?: unknown; rev?: string; retainedUntil?: string}
  export type PrismAppearanceAnswer =
    | {row: false; retained?: unknown}
    | {row: true; store: 'private' | 'public' | 'device'; rev: string; value: {appearance: Appearance; raw: Record<string, unknown>} | null}
  export function appearanceMode(did: string): {mode: 'member' | 'non-member' | 'unresolved'; removed: boolean}
  export function getPrismAppearance(prism: Client, did: string): Promise<AnswerBody>
  export function readPrismAnswer(body: AnswerBody): PrismAppearanceAnswer | undefined
}

declare module '#/horizon/appearance/repo' {
  import type {Client} from '@atproto/lex'
  import type {Appearance} from '#/horizon/appearance/model'
  export function readAppearanceRecord(
    client: Client,
    did: string,
  ): Promise<{kind: 'record'; appearance: Appearance; raw: Record<string, unknown>; cid: string} | {kind: 'none'} | undefined>
}

declare module '#/horizon/backdrops/registry' {
  import type {Appearance, CustomConfig} from '#/horizon/appearance/model'
  export type BackdropDef = {
    id: string
    name: unknown
    collection: string
    stripes?: string[]
    layers?: unknown[]
    [k: string]: unknown
  }
  export const BACKDROP_DEFS: readonly BackdropDef[]
  export const BACKDROP_NONE: string
  export const BACKDROP_CUSTOM: string
  export const BACKDROP_SKIES_AUTO: string
  export const BACKDROP_SEASON_AUTO: string
  export function customDef(config: CustomConfig): BackdropDef
  export function resolveBackdrop(
    appearance: Appearance,
    hour?: number,
    season?: {month: number; southern: boolean},
  ): BackdropDef | null
}

declare module '#/horizon/backdrops/swatch' {
  export function swatchDef(def: never, theme: 'light' | 'dim' | 'dark'): unknown
}

declare module '#/horizon/appearance/settings/picker' {
  import type {BackdropDef} from '#/horizon/backdrops/registry'
  export const PICKER_SECTIONS: ReadonlyArray<{collection: string; defs: BackdropDef[]}>
}

declare module '#/horizon/appearance/settings/editor' {
  import type {CustomConfig} from '#/horizon/appearance/model'
  export type Channel = 'r' | 'g' | 'b'
  export type ColorDraft = {rgb: {r: number; g: number; b: number}; hexDraft: string}
  export type EditorState = {mode: CustomConfig['mode']; a: ColorDraft; b: ColorDraft; pattern?: 'dots' | 'grid' | 'lines'; stripes?: ColorDraft[]}
  export function initEditor(config: CustomConfig): EditorState
  export function setMode(state: EditorState, mode: CustomConfig['mode']): EditorState
  export function canAddStripe(state: EditorState): boolean
  export function canRemoveStripe(state: EditorState): boolean
  export function addStripe(state: EditorState): EditorState
  export function removeStripe(state: EditorState, index: number): EditorState
  export function moveStripe(state: EditorState, index: number, by: number): EditorState
  export function setStripe(state: EditorState, index: number, draft: ColorDraft): EditorState
  export function onSlider(draft: ColorDraft, channel: Channel, value: number): ColorDraft
  export function onHexChange(draft: ColorDraft, text: string): ColorDraft
  export function onHexBlur(draft: ColorDraft): ColorDraft
  export function isDraftValid(draft: ColorDraft): boolean
  export function isEditorValid(state: EditorState): boolean
  export function editorConfig(state: EditorState): CustomConfig
  export function sameConfig(x: CustomConfig, y: CustomConfig): boolean
}

declare module '#/horizon/backdrops/compile' {
  import type {BackdropDef} from '#/horizon/backdrops/registry'
  export type Frame = {width: number; height: number}
  /** Opaque to the app's code; passed straight to the painter. */
  export type Compiled = {readonly __compiled: unique symbol}
  export function compileBackdrop(def: BackdropDef, theme: 'light' | 'dim' | 'dark', frame: Frame): Compiled | null
}

declare module '#/horizon/backdrops/css' {
  import type {Compiled, Frame} from '#/horizon/backdrops/compile'
  export type WebBackgroundStyle = {
    backgroundImage: string
    backgroundSize: string
    backgroundPosition: string
    backgroundRepeat: string
    backgroundColor: string
  }
  export function cssLayers(compiled: Compiled, frame: Frame): WebBackgroundStyle
}

declare module '#/horizon/private/thread/fetch' {
  export type PrivateThreadResult = {
    /** getPostThreadV2 items: {uri, depth, value}. */
    thread: unknown[]
    hasOtherReplies: boolean
  }
  export function fetchPrivateThreadV2(
    anchor: string,
    opts: {below: number; branchingFactor?: number; sort?: string},
  ): Promise<PrivateThreadResult>
}

declare module '#/logger' {
  type Log = (message: unknown, meta?: Record<string, unknown>) => void
  export const logger: {debug: Log; info: Log; warn: Log; error: Log}
}

declare module '#/horizon/private/encoder/encode' {
  export type PreparePrivatePost = (did: string, nsid: string, rkey: string, content_json: string, now_secs: number) => string
  export function encodeWith(prepare: PreparePrivatePost, input: never): Promise<never>
}

declare module '#/horizon/private/encoder/types' {
  export type Encoder = {encode(input: never): Promise<never>}
  export class PrivateEncodeFailedError extends Error {
    constructor(failureClass: string)
  }
  export function encodeFailureClassOf(error: unknown): string
}

declare module '#/horizon/member-labelers/api' {
  import type {Client} from '@atproto/lex'
  export function fetchMemberLabelers(pdsClient: Client): Promise<never[]>
  export function fetchMemberLabels(pdsClient: Client, subjects: string[]): Promise<never>
  export function fetchMemberLabelerImage(pdsClient: Client, labeler: string, cid: string): Promise<{bytes: ArrayBuffer; type: string}>
}

declare module '#/horizon/member-labelers/labels' {
  import type {Client} from '@atproto/lex'
  export function connectMemberLabels(
    next: {hasLabelers: (did: string | undefined) => boolean; fetchLabels: (pdsClient: Client, subjects: string[]) => Promise<never>} | undefined,
  ): void
  export function dropMemberLabels(viewer?: string): void
}

declare module '#/horizon/member-labelers/store' {
  import type {Client} from '@atproto/lex'
  import type {InterpretedLabelValueDefinition} from '@bsky/sdk/moderation'
  export type MemberLabeler = {id: string; name: string; defs: InterpretedLabelValueDefinition[]; view: unknown}
  export type MemberLabelersSnapshot = {account: string | undefined; labelers: readonly MemberLabeler[]}
  export function getMemberLabelersSnapshot(): MemberLabelersSnapshot
  export function getMemberLabelers(): readonly MemberLabeler[]
  export function hasMemberLabelers(did: string | undefined): boolean
  export function loadMemberLabelers(did: string | undefined): void
  export function clearMemberLabelers(did: string): void
  export function refreshMemberLabelers(
    did: string,
    pdsClient: Client,
    fetchers: {
      fetchLabelers(pdsClient: Client): Promise<never[]>
      fetchImage(pdsClient: Client, labeler: string, cid: string): Promise<{bytes: ArrayBuffer; type: string}>
    },
  ): Promise<void>
  export function subscribeMemberLabelers(listener: () => void): () => void
}

declare module '#/horizon/member-labelers/moderation' {
  import type {ModerationOpts} from '@bsky/sdk/moderation'
  import type {MemberLabelersSnapshot} from '#/horizon/member-labelers/store'
  export function withMemberLabelers(opts: ModerationOpts, did: string | undefined, snapshot: MemberLabelersSnapshot): ModerationOpts
}

declare module '#/state/queries/preferences/const' {
  import type {LabelPreference} from '@bsky/sdk/moderation'
  export const DEFAULT_LOGGED_OUT_LABEL_PREFERENCES: Record<string, LabelPreference>
  /** The preferences for a signed-out visitor (UsePreferencesQueryResponse). */
  export const DEFAULT_LOGGED_OUT_PREFERENCES: Record<string, unknown>
}

declare module '#/state/session/moderation' {
  import type {Client} from '@atproto/lex'
  export function saveLabelers(did: string, value: string[]): void
  export function applyLabelersToClient(client: Client, subscribedDids: string[]): void
  export function configureModerationForAccount(bundle: {appviewClient: Client; chatClient: Client}, account: never): void
}

declare module '#/lib/constants' {
  import type {Service} from '@atproto/lex'
  export const BLUESKY_PROXY_HEADER: {get(): Service}
  export const CHAT_PROXY_SERVICE: Service
  export const PUBLIC_BSKY_SERVICE: string
  export const PROD_FEEDS: string[]
  export const STAGING_FEEDS: string[]
}

declare module '#/lib/api/index' {
  import type {Client} from '@atproto/lex'
  export type PostOpts = {
    thread: never
    replyTo?: string
    onStateChange?: (state: string) => void
    langs?: string[]
    /** Umbrae: return the addresses of what was written (Zenith opens them); without it, none. */
    returnUris?: boolean
    appviewClient: Client
    chatClient: Client
    pdsClient: Client
  }
  export function post(queryClient: never, opts: PostOpts): Promise<{uris: string[]}>
}

declare module '#/lib/strings/url-helpers' {
  export function toShareUrl(url: string): string
  export function linkRequiresWarning(uri: string, label: string): boolean
  export function isPossiblyAUrl(str: string): boolean
  export function postUriToRelativePath(uri: string): string | undefined
  export function toBskyAppUrl(path: string): string
}

declare module '#/horizon/private/api/audiences' {
  import type {Client} from '@atproto/lex'
  export type AudienceEntry = {uri: string; rkey: string; mode: string; name?: string; members: string[]; cid?: string; createdAt?: string}
  type Clients = {did: string; pdsClient: Client; prismClient: Client}
  export function loadAudiences(clients: Clients): Promise<AudienceEntry[]>
  export const MAX_MEMBERS: number
  export function orderAudiences(entries: readonly AudienceEntry[]): {standing: AudienceEntry[]; lists: AudienceEntry[]}
  export function audienceEditAvailable(repoRoute: 'locus' | 'stock', onPrism?: boolean): boolean
  export function isEditableAudience(entry: AudienceEntry): boolean
  export function audienceLabel(entry: AudienceEntry, owner: {isSelf: true} | {isSelf: false; handle: string}): string
  export function createListAudience(queryClient: never, clients: Clients, input: {name: string; members: readonly string[]}): Promise<string>
  export function updateListAudience(queryClient: never, clients: Clients, input: {entry: AudienceEntry; name: string; members: readonly string[]}): Promise<void>
  export function deleteAudience(queryClient: never, clients: Clients, uri: string): Promise<void>
  export function readAudienceRecordAt(client: Client, uri: string): Promise<AudienceEntry | undefined>
  export function labelsFromServedAudience(served: {mode?: string; name?: string} | undefined): boolean
  export function postAudienceLabel(source: {
    audienceUri: string | undefined
    currentDid: string | undefined
    ownAudiences: readonly AudienceEntry[] | undefined
    record: AudienceEntry | undefined
    served?: {uri: string; mode?: string; name?: string}
    ownerHandle: string | undefined
    recordsHeld?: 'repo' | 'prism'
  }): string | undefined
}

declare module '#/horizon/private/store' {
  export type ServedAudience = {uri: string; mode?: string; name?: string}
  export type PrivatePostFacts = {audienceUri?: string; isPending: boolean; servedAudience?: ServedAudience; [k: string]: unknown}
  export function getPrivatePostFacts(uri: string): PrivatePostFacts | undefined
  export function subscribePrivateStores(listener: () => void): () => void
  export type PendingPhase = 'sending' | 'failed' | 'written'
  export type PendingPost = {uri: string; cid: string; did: string; phase?: PendingPhase; outboxId?: string; [k: string]: unknown}
  export function getPendingPost(uri: string, did?: string): PendingPost | undefined
  export function pendingPhase(entry: PendingPost): PendingPhase
}

declare module '#/state/queries/pds-detection' {
  export function resolvePdsForIdentifier(identifier: string): Promise<{pdsUrl: string | null} | null>
}

declare module '#/horizon/routing/write-route' {
  export function getWriteRoute(did: string | undefined): {repoRoute: 'locus' | 'stock'; [k: string]: unknown}
  export function subscribeWriteRoutes(listener: () => void): () => void
}

declare module '#/horizon/private/composer/state' {
  export type ComposeAudience =
    | {kind: 'mode'; mode: 'everyone' | 'followers' | 'following' | 'nobody'}
    | {kind: 'list'; uri: string}
    | {kind: 'parent'; uri?: string}
    | {kind: 'unpicked'; why?: string}
  export type ComposeVisibility = {visibility: 'public' | 'private'; audience: ComposeAudience; locked: boolean}
  export function getComposeVisibility(): ComposeVisibility
  export function chooseComposeVisibility(change: Partial<Pick<ComposeVisibility, 'visibility' | 'audience'>>): void
  export function startComposeVisibility(initial: ComposeVisibility): void
  export function applyLateComposeDefaults(replyToUri: string | undefined, defaults: unknown, quoteUri?: string): void
  export function initialComposeVisibility(replyToUri: string | undefined, defaults?: unknown, quoteUri?: string): ComposeVisibility
  export function setComposeReplyRef(ref: {uri: string; cid: string; text: string; author: never; embed?: never} | undefined): void
}

declare module '#/horizon/private/defaults/query' {
  import type {Client} from '@atproto/lex'
  export function readDeviceDefaults(did: string): unknown
  export function fetchPostingDefaults(client: Client, did: string): Promise<unknown>
}

declare module '#/horizon/notifications/grouped-fallback' {
  import type {Client} from '@atproto/lex'
  export function fetchFallbackPage(args: {
    client: Client
    feed: 'all' | 'people-i-follow' | 'conversations' | 'followers' | 'activity'
    cursor: string | undefined
    viewerDid: string | undefined
    requestedAt: number
    listCursor: string | undefined
    before?: number
    reasons?: string[]
  }): Promise<unknown>
  export function fetchMergedPage(args: {
    client: Client
    viewerDid: string | undefined
    requestedAt: number
    cursor: string | undefined
    streams?: string[][]
  }): Promise<unknown>
  export function readMerged(
    client: Client,
    cursor: string | undefined,
    streams?: string[][],
  ): Promise<{
    notifications: Array<{uri: string; reason: string; indexedAt: string}>
    cursor: string | undefined
    seenAt: string | undefined
  }>
}

declare module '#/horizon/private/notifications/page' {
  import type {PrivateFeedSource} from '#/horizon/private/membership'
  export function fetchPrivateNotificationsPage(args: {
    source: PrivateFeedSource
    tab: 'all' | 'replies' | 'activity'
    cursor: string | undefined
    viewerDid: string | undefined
    requestedAt: number
  }): Promise<unknown>
}

declare module '#/horizon/private/notifications/unread' {
  import type {Client} from '@atproto/lex'
  export function countPrivateOnlyUnread(prism: Client, opts?: {activity?: boolean}): Promise<Array<{author: string}>>
  export function markPrivateNotificationsSeen(
    queryClient: never,
    args: {prism: Client; did: string; requestedAt: number},
  ): Promise<boolean>
}

declare module '#/horizon/private/api/bookmarks' {
  import type {Client} from '@atproto/lex'
  import type {PrivateFeedSource} from '#/horizon/private/membership'
  export function createPrivateBookmark(prism: Client, args: {uri: string; cid: string}): Promise<void>
  export function deletePrivateBookmark(prism: Client, args: {uri: string}): Promise<void>
  export function fetchPrivateBookmarksPage(
    source: PrivateFeedSource,
    cursor: string | undefined,
  ): Promise<{bookmarks: Array<{item: unknown}>; cursor?: string}>
}

declare module '#/horizon/private/search/fetch' {
  import type {PrivateFeedSource} from '#/horizon/private/membership'
  export function fetchPrivateSearchLoad(source: PrivateFeedSource, q: string, cursor: string | undefined): Promise<{posts: unknown[]; cursor?: string}>
}

declare module '#/horizon/private/outbox' {
  import type {ComposeAudience} from '#/horizon/private/composer/state'
  export type OutboxRecordPost = {text: string; facets?: unknown[]; labels: string[]; media: {images: number; video: boolean}; [k: string]: unknown}
  export type OutboxRecord = {
    id: string
    did: string
    state: string
    failure?: string
    present?: string[]
    deleting?: unknown
    pressedAt: number
    posts: OutboxRecordPost[]
    visibility: 'public' | 'private'
    audience: ComposeAudience
    locked: boolean
    replyToUri?: string
    [k: string]: unknown
  }
  export type OutboxView = {record: OutboxRecord; holdsCapture: boolean; runningHere: boolean; runningElsewhere: boolean}
  export type OutboxSeen = Pick<OutboxRecord, 'id' | 'did' | 'state' | 'failure' | 'present' | 'deleting'>
  export type StoredReplyRef = {uri: string; cid: string; text: string; author: {did: string; handle: string; [k: string]: unknown}; langs?: string[]; embed?: unknown}
  export function outboxNextUse(did: string): Promise<void>
  export function subscribeOutboxNotices(listener: (notice: {text: string; type?: string}) => void): () => void
  export function subscribeOutbox(listener: () => void): () => void
  export function getOutboxVersion(): number
  export function heldLockNames(): Promise<ReadonlySet<string>>
  export function watchOutboxRecords(did: string): void
  export function listUnsent(did: string, held: ReadonlySet<string>): OutboxView[]
  export function outboxViewForUri(did: string, uri: string, held: ReadonlySet<string>): OutboxView | undefined
  export function retryOutboxEntry(seen: OutboxSeen): Promise<void>
  export function checkOutboxEntry(seen: OutboxSeen): Promise<void>
  export function beginOutboxEdit(seen: OutboxSeen): Promise<{replyTo: StoredReplyRef | undefined} | undefined>
  export function deletePostedOutboxEntry(seen: OutboxSeen): Promise<void>
  export function discardOutboxEntry(seen: OutboxSeen): Promise<void>
  export function removeOutboxEntryFromDevice(seen: OutboxSeen): Promise<void>
  export function takeStagedOutboxEdit(): string | undefined
  export function clearComposerEdit(): void
  export function stageOutboxEdit(id: string): void
  export function editRestoreFor(id: string): {record: OutboxRecord; posts: unknown[]; urls: string[]; withMedia: boolean} | undefined
}

declare module '#/horizon/private/outbox/actions' {
  import type {OutboxView} from '#/horizon/private/outbox'
  export type OutboxEntryActions = {
    label: string
    detail?: string
    note?: string
    retry?: {finish: boolean; disabled: boolean}
    edit: boolean
    discard: boolean
    deletePosted: boolean
    checkNow: boolean
    remove: boolean
  }
  export function outboxEntryActions(view: OutboxView, routes: unknown, opts: {inUnsent: boolean}): OutboxEntryActions
}

declare module '#/horizon/private/outbox/record' {
  import type {OutboxRecord} from '#/horizon/private/outbox'
  export function recordHasMedia(record: OutboxRecord, postIndexes?: readonly number[]): boolean
  export function recordHasMediaFlags(record: OutboxRecord): boolean
}

declare module '#/horizon/private/outbox/texts' {
  export function mediaDroppedText(flagged: boolean): string
  export function sendingText(): string
  export function undecidedText(): string
}

declare module '#/horizon/private/composer/blockers' {
  export function privateRouteNote(routes: unknown): string | undefined
}

declare module '#/state/queries/postgate/util' {
  export function createPostgateRecord(input: {post: string; embeddingRules?: unknown[]; detachedEmbeddingUris?: string[]}): unknown
  export function mergePostgateRecords(prev: never, next: {detachedEmbeddingUris?: string[]; embeddingRules?: unknown[]}): unknown
  export function getMaybeDetachedQuoteEmbed(input: {viewerDid: string; post: never}): unknown
}

declare module '#/state/queries/resolve-link' {
  import type {Client} from '@atproto/lex'
  /** A link as the composer's card reads it: what the core post() makes of the same link. */
  export type ResolvedLink =
    | {type: 'external'; uri: string; title: string; description: string; thumb?: {source: {path: string}}}
    | {type: 'record'; kind: 'post' | 'feed' | 'list' | 'starter-pack'; record: {uri: string; cid: string}; view: unknown}
    | {type: 'chat-invite'; uri: string; code: string; view?: unknown}
  export function fetchResolveLinkQuery(queryClient: never, clients: {appviewClient: Client; chatClient: Client}, url: string): Promise<ResolvedLink>
}

declare module '#/state/queries/threadgate/util' {
  export function threadgateRecordToAllowUISetting(record: unknown): unknown
  export function createThreadgateRecord(input: unknown): unknown
  export function threadgateAllowUISettingToAllowRecordValue(input: unknown): unknown
  export function mergeThreadgateRecords(prev: never, next: {hiddenReplies?: string[]; allow?: unknown[]}): unknown
}

declare module '#/horizon/blocks/state' {
  import type {Agent} from '@atproto/lex'
  export function withBlockState(agent: Agent): Agent
  export function forgetBlock(viewer: string, other: string): void
  export function forgetBlockList(viewer: string, list: string): void
  export function connectBlockState(next: {serves(did: string): boolean; fetchStates(pdsClient: unknown, others: string[]): Promise<unknown[]>} | undefined): void
  export function blockAnswer(viewer: string, pdsClient: unknown, response: Response): Promise<Response>
  export function resetBlockStates(): void
  /** Whether the reader follows `other`, publicly or through Umbrae: a list never blocks across a follow. */
  export function setFollowCheck(check: ((viewer: string, other: string) => boolean) | undefined): void
}

declare module '#/horizon/member-labelers/labels' {
  import type {Agent} from '@atproto/lex'
  export function withMemberLabels(agent: Agent): Agent
}

declare module '#/horizon/routing/public-appview' {
  import type {Service} from '@atproto/lex'
  export function getPublicAppviewService(fallback: Service): Service
  export function readPublicAppviewChoice(): {did: string; url: string} | undefined
  export function writePublicAppviewChoice(choice: {did: string; url: string} | undefined): void
}

declare module '#/horizon/private/feed/legacy' {
  import type {FeedAPI} from '#/features/followingV2/home/api/types'
  import type {PrivateFeedSource} from '#/horizon/private/membership'
  export function horizonFeedApi(feedDesc: string, source: PrivateFeedSource | undefined, api: FeedAPI): FeedAPI
}

declare module '#/horizon/private/feed/keys' {
  export function privateTabDescriptor(did: string): string
  export function withPrivateKey(feedDesc: string, key: unknown[]): unknown[]
}

declare module '#/horizon/private/api/reply-block' {
  import type {Client} from '@atproto/lex'
  export type BlockVerdict = 'clear' | 'blocked' | 'unknown'
  export function readAppviewRelationships(
    appviewClient: Client,
    did: string,
    others: readonly string[],
  ): Promise<Map<string, BlockVerdict>>
  export function combineVerdicts(verdicts: BlockVerdict[]): BlockVerdict
}

declare module '#/horizon/private/uri' {
  export const PP_COLLECTION: string
  export function isPrivatePostUri(uri: string | undefined): boolean
  export function privatePostPath(handleOrDid: string, rkey: string): string
  export function privateShareUrl(path: string): string
  export function isPrivateRead(uri: string | undefined): boolean
  export function hidesBlueskyShare(uri: string | undefined): boolean
}

declare module '#/locale/languages' {
  export interface Language {
    code3: string
    code2: string
    name: string
  }
  export const LANGUAGES: Language[]
  export const LANGUAGES_MAP_CODE2: Record<string, Language>
  export const APP_LANGUAGES: Array<{code2: string; name: string}>
}

declare module '#/locale/helpers' {
  export function isPostInLanguage(post: never, targetLangs: string[]): boolean
  export function getTranslatorLink(text: string, targetLangCode: string, sourceLanguage?: string): string
}

declare module '#/lib/strings/embed-player' {
  export type EmbedPlayerParams = {type: string; playerUri: string; isGif?: boolean; source: string; metaUri?: string; hideDetails?: boolean; dimensions?: {height: number; width: number}}
  export function parseEmbedPlayerFromUrl(url: string): EmbedPlayerParams | undefined
  export function getPlayerAspect(input: {type: string; hasThumb: boolean; width: number}): {aspectRatio?: number; height?: number}
  export const embedPlayerSources: readonly string[]
  export const externalEmbedLabels: Record<string, string>
  export const exemptExternalEmbedSources: Set<string>
}

declare module '#/horizon/bsky-moderation/lock' {
  export type BskyModerationLock = 'underAge' | 'noAge' | 'ageCheck' | null
  export function bskyModerationLock(input: {age: number | undefined; declaredAdult: boolean; ageCheckLocks: boolean}): BskyModerationLock
}

declare module '#/horizon/bsky-moderation/apply' {
  export const BSKY_MODERATION_DID: string
  export function bskyModerationApplied(): boolean
  export function applyBskyModeration(on: boolean): boolean
  export function refreshCountryLabelers(countryCode: string | undefined): boolean
}

declare module '#/state/session/additional-moderation-authorities' {
  export function isNonConfigurableModerationAuthority(did: string): boolean
  /** Set the app's own labelers (the operator's primary is always added). */
  export function configureGlobalAppLabelers(dids: string[]): void
}

declare module '#/horizon/mutes/track' {
  import type {Client} from '@atproto/lex'
  export function withAccountMuteNoted<T>(did: string, muted: boolean, write: () => Promise<T>): Promise<T>
  export function withListMuteNoted<T>(uri: string, muted: boolean, appview: Client, write: () => Promise<T>): Promise<T>
}

declare module '#/horizon/private/notifications/preferences' {
  import type {Client} from '@atproto/lex'
  export type PrivateNotificationPreference = {include: 'all' | 'follows'; list: boolean; push: boolean}
  export type PrivateNotificationPreferences = Record<'like' | 'reply' | 'mention' | 'quote' | 'repost', PrivateNotificationPreference> & {
    subscribedPost: {list: boolean; push: boolean}
  }
  export function getPrivateNotificationPreferences(prism: Client): Promise<PrivateNotificationPreferences>
  export function putPrivateNotificationPreference(prism: Client, write: unknown): Promise<PrivateNotificationPreferences>
}

declare module '#/horizon/routing/appview-validation' {
  export function validatePublicAppview(
    input: string,
  ): Promise<{ok: true; choice: {did: string; url: string}} | {ok: false; reason: 'empty' | 'invalid' | 'prism' | 'pds' | 'not-found'}>
}

declare module '#/horizon/support/content' {
  export const POLICIES_UPDATED: string
  export const CONTACT_EMAIL: string
  export type Part = string | {text: string; to: string}
  export type Section = {heading?: string; paragraphs: Part[][]}
  export const PRIVACY_SECTIONS: Section[]
  export const TERMS_SECTIONS: Section[]
}

declare module '#/horizon/identity/edit/pronoun-rows' {
  export type PronounRow = {key: string; text: string; original?: string[]; from?: number}
  export type PronounSetInput = {forms: string[]; from?: number}
  export type PronounLimits = {sets: number; forms: number; graphemes: number; bytes: number}
  export const ACCOUNT_PRONOUN_LIMITS: PronounLimits
  export const MEMBER_PRONOUN_LIMITS: PronounLimits
  export function setsValid(sets: readonly PronounSetInput[], limits: PronounLimits): boolean
  export const PRONOUN_PRESETS: readonly string[]
  export function rowsFromSets(sets: readonly (readonly string[])[]): PronounRow[]
  export function newRow(text?: string): PronounRow
  export function editRow(row: PronounRow, text: string): PronounRow
  export function setsFromRows(rows: readonly PronounRow[]): PronounSetInput[]
  export function sameSets(a: readonly unknown[], b: readonly unknown[]): boolean
  export function rowProblem(row: PronounRow, limits: PronounLimits): {kind: 'formTooLong'; form: string} | {kind: 'tooManyForms'} | null
  export function rowsValid(rows: readonly PronounRow[], limits: PronounLimits): boolean
  export function moveRow(rows: readonly PronounRow[], index: number, delta: -1 | 1): PronounRow[]
}

declare module '#/horizon/identity/parse' {
  export type DisplayMode = 'all' | 'firstOnly'
  export type Pronouns = {sets: string[][]; displayMode: DisplayMode; raw: Record<string, unknown>}
  export type PluralSystem = {name?: string; description?: string; collectiveNoun?: string; memberCount?: string; raw: Record<string, unknown>}
  export type BlobInfo = {cid: string; mimeType: string; size?: number}
  export type MemberProxy = {id: string; note?: string}
  export type PluralMember = {
    displayName: string
    description?: string
    emoji?: string
    color?: string
    pronouns: string[][]
    roles: string[]
    memberTypes: string[]
    agePresentation?: string
    proxy?: MemberProxy
    avatar?: BlobInfo
    banner?: BlobInfo
    raw: Record<string, unknown>
  }
  export type FrontMember = {id: string; status?: string}
  export type PluralFront = {members: FrontMember[]; state?: string; comment?: string; setAt?: string; raw: Record<string, unknown>}
  export function isEngaging(member: FrontMember): boolean
}

declare module '#/horizon/identity/format' {
  export function blueskyPronouns(sets: readonly (readonly string[])[], displayMode?: 'all' | 'firstOnly'): string | undefined
  export function formatPronouns(pronouns: {sets: string[][]; displayMode: 'all' | 'firstOnly'}): string
  export function formatSets(sets: readonly (readonly string[])[]): string
  export function formatFronterNames(names: readonly string[]): string
  export function formatMemberLabel(member: {displayName: string; emoji?: string}): string
  export function formatFrontState(state: string | undefined): unknown
  export function formatSet(forms: readonly string[]): string
  export function fronterSeparator(index: number, count: number): string
  export const FRONTERS_LAST_SEPARATOR: string
}

declare module '#/lib/strings/display-names' {
  export function sanitizeDisplayName(str: string, moderation?: unknown): string
}

declare module '#/horizon/identity/queries' {
  export type IdentityAnswer<T> = {kind: 'record'; value: T; cid?: string} | {kind: 'none'}
  export function identityQueryOptions(kind: string, args: unknown): Record<string, unknown>
}

declare module '#/horizon/identity/writes' {
  import type {Client} from '@atproto/lex'
  import type {FrontMember, PluralFront, PluralMember, PluralSystem} from '#/horizon/identity/parse'
  import type {IdentityAnswer} from '#/horizon/identity/queries'
  type W = {did: string; pdsClient: Client; queryClient: never}
  type SetInput = {forms: string[]; from?: number}
  export function savePronouns(w: W, previous: unknown, input: {sets: SetInput[]; displayMode: 'all' | 'firstOnly'}): Promise<void>
  export const FRONT_MAX_MEMBERS: number
  export const MEMBER_IMAGE_MAX_BYTES: number
  export type SystemInput = {name: string; description: string; collectiveNoun: string; memberCount: string}
  export function systemProblem(input: SystemInput): string | null
  export function setUpSystem(w: W): Promise<void>
  export function saveSystem(w: W, previous: IdentityAnswer<PluralSystem> | undefined, input: SystemInput): Promise<void>
  export type MemberInput = {
    displayName: string
    description: string
    emoji: string
    color: string
    pronouns: SetInput[]
    roles: string[]
    memberTypes: string[]
    agePresentation: string
    proxy: {id: string; note: string} | null
  }
  export type PickedImage = {path: string; mime: string; size?: number}
  export type MemberImages = {avatar?: PickedImage | null; banner?: PickedImage | null}
  export function memberProblem(input: MemberInput): string | null
  export function createMember(w: W, input: MemberInput, images?: MemberImages): Promise<string>
  export function updateMember(w: W, rkey: string, previous: {value: PluralMember; cid?: string}, input: MemberInput, images?: MemberImages): Promise<void>
  export function deleteMember(w: W, rkey: string, front: IdentityAnswer<PluralFront> | undefined): Promise<void>
  export type FrontInput = {members: FrontMember[]; state: string; comment: string; keepSetAt?: boolean}
  export function frontProblem(input: FrontInput): string | null
  export function saveFront(w: W, previous: IdentityAnswer<PluralFront> | undefined, input: FrontInput): Promise<void>
  export function removePluralSystem(w: W): Promise<void>
  export class IdentityWriteConflictError extends Error {}
  export class PluralRemovalIncompleteError extends Error {}
  export class FrontNotUpdatedError extends Error {}
  export class MemberImageError extends Error {}
}

declare module '#/horizon/identity/edit/front-model' {
  import type {PluralFront, PluralMember} from '#/horizon/identity/parse'
  export type FrontChoice = {status: string; other: boolean}
  export function isKnownStatus(status: string): boolean
  export function choicesFrom(front: PluralFront | undefined): Map<string, FrontChoice>
  export function frontMembersFrom(
    choices: ReadonlyMap<string, FrontChoice>,
    list: {members: Array<{rkey: string; cid?: string; value: PluralMember}>; partial: boolean},
  ): Array<{id: string; status?: string}>
}

declare module '#/horizon/identity/edit/suggestions' {
  export const ROLE_SUGGESTIONS: readonly string[]
  export const MEMBER_TYPE_SUGGESTIONS: readonly string[]
  export const COLOR_PRESETS: readonly {value: string; label: {message?: string; id?: string}}[]
}

declare module '#/horizon/profile-alt/parse' {
  export function altForImage(record: unknown, slot: 'avatar' | 'banner', url: string | undefined): string | undefined
}

declare module '#/horizon/profile-alt/query' {
  export type ProfileAltAnswer = {record: unknown; cid?: string}
  export function fetchProfileAlt(did: string, queryClient?: never): Promise<ProfileAltAnswer>
}

declare module '#/horizon/profile-alt/write' {
  import type {Client} from '@atproto/lex'
  type W = {did: string; pdsClient: Client; queryClient: never}
  export function readOwnProfileImageCids(w: W): Promise<Partial<Record<'avatar' | 'banner', string>>>
  export function saveProfileAlt(w: W, previous: unknown, texts: Record<'avatar' | 'banner', string>, cids: Partial<Record<'avatar' | 'banner', string>>): Promise<void>
}

declare module '#/lib/api/upload-blob' {
  import type {Client} from '@atproto/lex'
  export function uploadBlob(client: Client, input: string | Blob, encoding?: string): Promise<{blob: unknown}>
}

declare module '#/horizon/member-labelers/ids' {
  export function isMemberLabelerId(did: string | undefined): boolean
  export function setKnownMemberLabelerIds(ids: Iterable<string>, publics?: Iterable<string>): void
}

declare module '#/horizon/member-labelers/reports' {
  import type {Client} from '@atproto/lex'
  export function createDirectReport(
    pdsClient: Client,
    input: {labeler: string; subject: {$type: string; did?: string; uri?: string; cid?: string}; reasonType: string; reason?: string},
    options?: {fetchImpl?: typeof fetch},
  ): Promise<unknown>
  /** Why a direct report couldn't be sent. Carries no part of the report. */
  export class DirectReportError extends Error {
    readonly status: number
    readonly error: string | undefined
    /** cairn's "only an Umbrae post is reported to this labeler directly": send it through the PDS instead. */
    readonly notTakenDirectly: boolean
    /** cairn's "labeler not available": a labeler taking reports only from its community, or not one cairn serves. */
    readonly labelerNotAvailable: boolean
    constructor(status: number, error: string | undefined, notTakenDirectly?: boolean, labelerNotAvailable?: boolean)
    readonly notAvailable: boolean
    readonly retryable: boolean
  }
  /** cairn's service DID, from its address (`did:web:<host>`). */
  export function cairnServiceDid(base?: string): string | undefined
  /** Your own reports sent by the direct route, newest first. */
  export function getMyDirectReports(pdsClient: Client, params?: {cursor?: string; limit?: number}): Promise<{reports: {id: number | string; labeler: string; reasonType: string; subject: unknown; state: string; createdAt: string; updatedAt?: string}[]; cursor?: string}>
}

declare module '#/horizon/report/kryphocron-report' {
  export function isKryphocronReportSubject(nsid: string | undefined): boolean
  export function reportPostCollection(uri: string): string
  export function canReceiveKryphocronReport(input: {did: string; collections: string[] | undefined; nsid: string; bskyModerationDid: string}): boolean
}

declare module '#/horizon/private/api/writes' {
  import type {Client} from '@atproto/lex'
  export function deletePrivatePost(pdsClient: Client, uri: string): Promise<void>
}

declare module '#/horizon/private/api/thread-mute' {
  export function muteThreadOnPrism(rootUri: string, mute: boolean): Promise<{}>
  export function mirrorThreadMute(rootUri: string | undefined, mute: boolean): void
}

declare module '#/horizon/video/playback' {
  export function playsAsDirectSource(playlist: string): boolean
  export function directSourceUrl(playlist: string): string
  export function videoPreload(embed: {playlist: string; thumbnail?: string}): 'metadata' | 'none'
}

declare module '#/horizon/spoilers/other-apps' {
  import type {RichText as RichTextAPI} from '@bsky/sdk/richtext'
  export function otherAppSpoilerText(richText: RichTextAPI): RichTextAPI | undefined
}

declare module '#/horizon/spoilers/layout' {
  import type {RichText as RichTextAPI} from '@bsky/sdk/richtext'
  export type SpoilerPart = {kind: 'plain'; richText: RichTextAPI; cwLine?: boolean} | {kind: 'spoiler'; id: number; cw: boolean; richText: RichTextAPI}
  export type SpoilerRun = {kind: 'run'; parts: SpoilerPart[]; arrowFor?: number; tail: SpoilerPart[]}
  export type SpoilerDrawer = {kind: 'drawer'; id: number; label: boolean; cw: boolean; parts: SpoilerPart[]}
  export type SpoilerLayout = {column: boolean; items: (SpoilerRun | SpoilerDrawer)[]}
  export function rendersSpoilers(richText: RichTextAPI): boolean
  export function buildSpoilerLayout(richText: RichTextAPI, opts: {compact: boolean}): SpoilerLayout
}

declare module '#/horizon/media-spoilers/read' {
  export function mediaSpoilerState(record: unknown, view: never): {flags: boolean[]; contentWarning: boolean}
  export function mediaItemKeys(view: never): string[]
}

declare module '#/horizon/private/thread/replies' {
  export function withPrivateBranches(
    anchor: string,
    opts: {below: number; branchingFactor?: number; sort?: string},
    fetchStock: () => Promise<never>,
  ): Promise<unknown>
}

declare module '#/horizon/identity/fronters' {
  export function readFronters(record: unknown): string[] | null
}

declare module '#/horizon/media-spoilers/compose-store' {
  export type ComposeSpoilers = {images: ReadonlySet<string>; videos: ReadonlySet<AbortController>; cw: ReadonlyMap<string, {line: string}>; pendingVideoPosts: ReadonlySet<string>}
  export const EMPTY_COMPOSE_SPOILERS: ComposeSpoilers
  export function replaceComposeSpoilers(next: ComposeSpoilers): void
  export function setImageSpoiler(id: string, on: boolean): void
  export function setContentWarning(postId: string, line: string | undefined): void
}

declare module '#/horizon/private/api/interactions' {
  type Actor = {did: string; handle: string; [k: string]: unknown}
  export function fetchPrivateLikesPage(uri: string, cursor: string | undefined, limit: number): Promise<{uri: string; cursor?: string; likes: Array<{actor: Actor}>}>
  export function fetchPrivateRepostedByPage(uri: string, cursor: string | undefined, limit: number): Promise<{uri: string; cursor?: string; repostedBy: Actor[]}>
  export function fetchPrivateQuotesPage(uri: string, cursor: string | undefined, limit: number): Promise<{uri: string; cursor?: string; posts: unknown[]}>
}

declare module '#/horizon/private/activity-subscriptions/common' {
  export const ACTIVITY_FEATURE: 'private.activitySubscriptions'
}

declare module '#/screens/Onboarding/util' {
  import type {Client} from '@atproto/lex'
  export function bulkWriteFollows(pdsClient: Client, appviewClient: Client, dids: string[], via?: {uri: string; cid: string}): Promise<Map<string, string>>
}

declare module '#/view/com/composer/state/video' {
  import type {Client} from '@atproto/lex'
  export type VideoAsset = {uri: string; width: number; height: number; mimeType?: string; [k: string]: unknown}
  export type VideoState = {
    status: 'compressing' | 'uploading' | 'processing' | 'done' | 'error'
    progress: number
    abortController: AbortController
    asset: VideoAsset | null
    video?: {mimeType: string; [k: string]: unknown} | null
    error?: string
    altText: string
    captions: Array<{lang: string; file: File}>
    pendingPublish?: {blobRef: unknown}
    [k: string]: unknown
  }
  export type VideoAction = {type: string; signal: AbortSignal; [k: string]: unknown}
  export function createVideoState(asset: VideoAsset, abortController: AbortController, telemetry: unknown): VideoState
  export function videoReducer(state: VideoState, action: VideoAction): VideoState
  export function processVideo(
    asset: VideoAsset,
    dispatch: (action: VideoAction) => void,
    client: Client,
    dispatchUrl: string | URL,
    signal: AbortSignal,
    i18n: unknown,
    telemetry: unknown,
  ): Promise<void>
}

declare module '#/view/com/composer/videos/metadata' {
  import type {VideoAsset} from '#/view/com/composer/state/video'
  export function getVideoMetadata(file: File): Promise<VideoAsset>
}

declare module '#/horizon/private/composer/drafts' {
  export type CapturedDraftVisibility = {did: string; visibility: unknown}
  export function captureDraftVisibility(): CapturedDraftVisibility | undefined
  export function recordDraftVisibility(draftId: string, captured: CapturedDraftVisibility | undefined): void
  export function applyDraftVisibility(draftId: string): void
  export function isPrivateDraft(draftId: string): boolean
}

declare module '#/horizon/lexicons' {
  export const nearhorizon: {feedbackSubmit: unknown; [k: string]: unknown}
}

declare module '#/horizon/push/config' {
  import type {Service} from '@atproto/lex'
  export const HORIZON_PUSH_SERVICE: Service
  export const HORIZON_PUSH_DID: string
}

declare module '#/horizon/private/activity-subscriptions/api' {
  import type {Client} from '@atproto/lex'
  type Flags = {post: boolean; reply: boolean}
  export type PrismRow = {subject: string; flags: Flags}
  export function putBlueskySubscription(appview: Client, subject: string, flags: Flags): Promise<void>
  export function putPrismSubscription(prism: Client, subject: string, flags: Flags): Promise<Flags>
  export function listPrismSubscriptions(prism: Client, page: {limit: number; cursor?: string}, opts?: {shared?: boolean}): Promise<{rows: Array<{subject: string; flags: Flags}>; cursor?: string}>
}

/* ---------- Thread Lens (horizon/thread-lens) ---------- */

declare module '@lingui/core' {
  export type MessageDescriptor = {id?: string; message?: string; comment?: string}
  export const i18n: {_(descriptor: MessageDescriptor | string): string}
}

declare module '#/horizon/session/local-store' {
  export function subscribeLocalPrefix(prefix: string, listener: (key: string) => void): () => void
  export function readLocal(key: string): string | undefined
  /** Undefined removes the key. */
  export function writeLocal(key: string, value: string | undefined): void
  export function listLocalKeys(prefix: string): string[]
}

declare module '#/horizon/refract/marker' {
  export function noteRestored(did: string): void
  export function isNotedRestored(did: string | undefined): boolean
  export function clearNotedRestored(): void
  export function readRestored(view: unknown): {community: string; tier: 1 | 2; labeler?: string} | undefined
}

declare module '#/horizon/refract/reads' {
  export const REFRACT_READ: {againMs: number}
  export function resetRefractReads(): void
  export function metAccounts(): string[]
  export function hostMatches(host: string, all: readonly string[]): boolean
  export function refractPost(uri: string): Promise<Record<string, unknown> | undefined>
  export function withRefractReads<A extends object>(agent: A): A
}

declare module '#/horizon/refract/more' {
  export const REFRACT_MORE: {waitMs: number; searchMs: number; emptyMs: number; headMs: number; pages: number}
  export function resetRefractMore(): void
  export function withRefractMore<A extends object>(agent: A): A
}

declare module '#/horizon/refract/timeline' {
  export function withRefractTimeline<A>(feedDesc: string, api: A): A
}

declare module '#/horizon/thread-lens/public-views' {
  export function passReasonOf(node: {post: Record<string, unknown>; embedWhole?: boolean}): string | undefined
  export function setLensIgnoreBlocks(read: (() => boolean) | undefined): void
  export function isShownAcrossBlock(uri: string): boolean
  export function noteShownAcrossBlock(uri: string): void
  export function warmPublicViews(appview: unknown, did: string, uris: Iterable<string>, ttl?: number): void
}

declare module '#/horizon/thread-lens/adapt' {
  export type GapInfo = {uri: string; gap: string; listUri?: string; list?: unknown; retryable: boolean; form: unknown}
  export type LensMarkerRow = {kind: 'parents' | 'replies'}
  export type LensState = {
    kind: 'stock' | 'snapshot' | 'fallback' | 'gap-only' | 'unverified' | 'placeholder'
    note?: unknown
    bridging?: 'full' | 'limited' | 'off'
    gapUris: ReadonlySet<string>
    markers: ReadonlyMap<string, LensMarkerRow>
    fallbackStale: boolean
    queueId?: string
  }
  /** The gap a placeholder post stands for (by identity: keep the very object). */
  export function gapInfoOf(post: object): GapInfo | undefined
}

declare module '#/horizon/thread-lens/aster-preference' {
  export function getAsterPreference(did: string | undefined): boolean
  export function setAsterPreference(did: string | undefined, on: boolean): void
  export function getAsterButtonsPreference(did: string | undefined): boolean
  export function setAsterButtonsPreference(did: string | undefined, on: boolean): void
}

declare module '#/horizon/thread-lens/preference' {
  export function getThreadLensPreference(did: string | undefined): boolean
  export function setThreadLensPreference(did: string | undefined, on: boolean): void
  /** `did`'s stored choice on this device, if any. */
  export function readLensPreference(did: string): boolean | undefined
  export function threadLensPreferenceKey(did: string): string
}

declare module '#/horizon/thread-lens/availability' {
  export function isLensServed(did: string | undefined): boolean
}

declare module '#/horizon/thread-lens/registry' {
  export function hasLensGap(did: string | undefined, uri: string | undefined): boolean
}

declare module '#/horizon/thread-lens/query' {
  import type {QueryClient, QueryKey} from '@tanstack/query-core'
  export type ThreadLensInputs = {
    did: string | undefined
    anchor: string | undefined
    sort: string | undefined
    view: 'tree' | 'linear'
    below: number
    active: boolean
    lensOnly: boolean
    marked: boolean
    inactiveReason?: 'off' | 'not-served'
  }
  export type ThreadLens = {
    key: QueryKey | undefined
    lensOnly: boolean
    run(ctx: {queryKey: QueryKey; signal: AbortSignal}, placeholder: unknown): Promise<{data?: unknown; tag: <T>(result: T) => T}>
    select: <T>(data: T) => T
  }
  export function createThreadLens(qc: QueryClient, inputs: ThreadLensInputs, runId: string | undefined): ThreadLens
  export function renderedBelow(view: 'tree' | 'linear', gtPhone: boolean): number
}

declare module '#/horizon/thread-lens/fetch' {
  import type {QueryClient} from '@tanstack/query-core'
  export function loadMoreLensReplies(qc: QueryClient, queueId: string | undefined, at: {uri: string; depth: number; below: number}): boolean
  export function loadEarlierLensPosts(qc: QueryClient, queueId: string | undefined, at: {uri: string}): boolean
  export function retryLensGaps(qc: QueryClient, queueId: string | undefined, at: {uri: string}): boolean
}

declare module '#/horizon/thread-lens/api' {
  import type {Client} from '@atproto/lex'
  export type LensThreadBody = {anchor: string; depth?: number; parentHeight?: number; repliesCursor?: string}
  export type LensThreadAnswer = {anchor: string; nodes: unknown[]; bridging: string; servedAs?: string; readerLabels?: boolean}
  export function setLensThreadSource(source: ((body: LensThreadBody, signal?: AbortSignal) => Promise<LensThreadAnswer> | undefined) | undefined): void
}

declare module '#/horizon/thread-lens/aster' {
  export function offersAster(uri: string, gap: string): boolean
  export function offersAsterQuote(uri: string): boolean
  export function asterQuoteRecord(view: unknown): unknown
}

declare module '#/horizon/thread-lens/strings' {
  import type {MessageDescriptor} from '@lingui/core'
  export const GAP_TEXT: Record<string, MessageDescriptor>
  export const GAP_GENERIC: MessageDescriptor
  export const BLOCKED_BY_A_LIST: MessageDescriptor
  export const RETRY: MessageDescriptor
  export const ROW_FAILED: MessageDescriptor
  export const STILL_UNAVAILABLE: MessageDescriptor
  export const LOAD_EARLIER: MessageDescriptor
  export const LOAD_MORE_REPLIES: MessageDescriptor
}

declare module '#/horizon/posting-as/compose-store' {
  import type {PluralMember} from '#/horizon/identity/parse'
  export type PostingState = {
    active: boolean
    currentDid: string | undefined
    did: string | undefined
    handle: string | undefined
    members: readonly string[]
    touched: boolean
    heldMembers: readonly string[] | undefined
    hold: {kind: string}
    resetPending: boolean
    currentHandle: string | undefined
    hasVideo: boolean
    data: {did: string; isSystem: boolean; members: Array<{rkey: string; cid?: string; value: PluralMember}>} | undefined
    generation: number
  }
  export function getPostingState(): PostingState
  export function subscribePosting(listener: () => void): () => void
  export function startPostingRecord(did: string, handle: string | undefined): void
  export function endPostingRecord(): void
  export function updatePosting(change: Partial<PostingState & {touched: boolean}>): void
}

declare module '#/horizon/posting-as/fronters' {
  export function postingFronters(queryClient: never, did: string): string[]
}


declare module '#/lib/gif-alt-text' {

  export function parseAltFromGIFDescription(description: string): {isPreferred: boolean; alt: string}

}

declare module '#/features/profileLinks/types' {
  import type {BlobRef} from '@atproto/lex'
  export type ProfileLink = {url: string; title?: string; icon?: BlobRef; iconUrl?: string; uri?: string; cid?: string}
  export const MAX_PROFILE_LINKS: number
  export const MAX_TITLE_LENGTH: number
}

declare module '#/features/profileLinks/providers' {
  export type SupportProviderLogoName = string
  export type SupportProvider = {name: string; logo: SupportProviderLogoName; domain: string; pathPrefix?: string}
  export type LinkInputValidation = {url: string | null; provider: SupportProvider | undefined; isEmpty: boolean; isShortener: boolean; isInsecure: boolean}
  export function validateLinkInput(input: string): LinkInputValidation
  export function getSupportProvider(url: string): SupportProvider | undefined
  export function formatLinkUrl(url: string): string
  export function getLinkHost(url: string): string
  export function normalizeProfileLinkUrl(input: string): string | null
  export function isInsecureLink(url: string): boolean
  export function isShortenerLink(url: string): boolean
  export const SUPPORT_PROVIDERS: SupportProvider[]
}

declare module '#/features/profileLinks/safelink' {
  export function checkSafelink(url: string): Promise<'block' | 'warn' | 'whitelist' | 'none'>
}

declare module '#/features/profileLinks/record' {
  import type {ModerationOpts} from '@bsky/sdk'
  import type {ProfileLink} from '#/features/profileLinks/types'
  export type ProfileLinkView = {uri: string; cid: string; url: string; icon?: string; title?: string; labels?: unknown[]}
  export function filterModeratedLinkViews(views: ProfileLinkView[] | undefined, moderationOpts: ModerationOpts): ProfileLinkView[] | undefined
  export function linksFromProfileView(views: ProfileLinkView[] | undefined): ProfileLink[]
  export function linksFromRecords(refs: {uri: string; cid: string}[] | undefined, records: {uri: string; cid: string; value: unknown}[]): ProfileLink[]
  export function truncateTitle(title: string): string
  export function sameProfileLinks(a: ProfileLink[], b: ProfileLink[]): boolean
}

declare module '#/horizon/profile-links/payment-domains' {
  import type {SupportProvider} from '#/features/profileLinks/providers'
  export function isPaymentUrl(url: string | null | undefined): boolean
  export function paymentLogoProvider(url: string | null | undefined): SupportProvider | undefined
}

/* System accounts. */
declare module '#/horizon/system-accounts/announce' {
  export type AnnouncementKind = 'polite' | 'alert'
  export type AnnouncerState = {polite: [string, string]; alert: [string, string]}
  export function announce(message: string, kind?: AnnouncementKind): void
  export function holdAnnouncements(): () => void
  export function getAnnouncerState(): AnnouncerState
  export function subscribeAnnouncer(listener: () => void): () => void
}

declare module '#/horizon/system-accounts/list-store' {
  export type ListAccount = {did: string; handle?: string; displayName?: string; avatar?: string; addedAt: string}
  export const MAX_SYSTEM_ACCOUNTS: number
  export function getList(registrar: string): {accounts: ListAccount[]} | undefined
  export function getLists(): Record<string, {accounts: ListAccount[]} | undefined>
  export function subscribeLists(listener: () => void): () => void
}

declare module '#/horizon/system-accounts/session-store' {
  export function subscribeEntries(listener: () => void): () => void
}

declare module '#/horizon/system-accounts/sync' {
  import type {Client} from '@atproto/lex'
  export type ListLoadState = 'idle' | 'loading' | 'error' | 'unavailable'
  export function readList(registrar: string, pdsClient: Client, opts?: {force?: boolean}): Promise<boolean>
  export function getListLoadState(registrar: string | undefined): ListLoadState
}

declare module '#/horizon/system-accounts/runtime' {
  export type RuntimeStore = {
    getState(): {accounts: never; currentBundleState: {did: string | undefined}}
    subscribe(listener: () => void): () => void
  }
  export function startSystemAccounts(store: RuntimeStore): () => void
}

declare module '#/horizon/system-accounts/hooks' {
  import type {ListAccount} from '#/horizon/system-accounts/list-store'
  export type RowState = 'ready' | 'signIn' | 'signInAgain' | 'adding'
  export type SystemAccountRow = ListAccount & {state: RowState}
  export function rowsFor(registrar: string | undefined, switcher: readonly unknown[]): SystemAccountRow[]
  export function queueHandleLookups(dids: readonly string[]): void
}

declare module '#/horizon/system-accounts/identity' {
  export type ResolvedAccount = {did: string; handle: string | undefined; pdsUrl: string | undefined}
  export class ServerIdentifierError extends Error {}
  export class UnresolvedIdentifierError extends Error {}
  export function resolveAccount(identifier: string): Promise<ResolvedAccount>
}

declare module '#/horizon/system-accounts/installed-app' {
  export function isInstalledMobileWebApp(): boolean
}

declare module '#/horizon/system-accounts/prism' {
  export function systemAccountsStubActive(): boolean
}

declare module '#/horizon/system-accounts/register' {
  import type {AnnouncementKind} from '#/horizon/system-accounts/announce'
  export type RegistrationMode = 'add' | 'reverify'
  export type RegistrationOutcome = {kind: 'idle' | 'waiting' | 'blocked' | 'timeout' | 'signInFailed' | 'mismatch' | 'switched' | 'adding' | 'added' | 'signedIn' | 'signedInFor' | 'addFailed' | 'needsAuthFactor' | 'mainPassword'}
  export type Registration = {
    id: number
    did: string
    handle: string | undefined
    pdsUrl: string | undefined
    addingFor: string
    addingForHandle: string | undefined
    mode: RegistrationMode
    settled: boolean
    abandoned: boolean
    outcome: RegistrationOutcome
  }
  type Target = {did: string; handle?: string; pdsUrl?: string}
  export function getRegistration(): Registration | undefined
  export function subscribeRegistration(listener: () => void): () => void
  export function registrationDialogOpened(): () => void
  export function hasPendingAttempt(reg: Registration | undefined): boolean
  export function startAgainAt(reg: Registration | undefined): number | undefined
  export function outcomeMessage(reg: Registration): {text: string; kind: AnnouncementKind} | undefined
  export function beginRegistration(target: Target, mode: RegistrationMode): Registration | undefined
  export function clearRegistration(reg: Registration | undefined): void
  export function pressSignIn(): 'started' | 'focused' | 'blocked' | 'none'
  export function startAgain(target?: Target & {mode: RegistrationMode}): 'started' | 'blocked' | 'none'
  export function abandonPendingAttempt(): void
  export function retryAdd(): Promise<'sent' | 'signIn' | 'none'>
  export function addSwitcherAccount(reg: Registration): Promise<void>
  export function isUsableSwitcherAccount(did: string): boolean
  export function signInWithAppPassword(opts: {password: string; authFactorToken?: string}): Promise<void>
  export function removeSystemAccount(registrar: string, did: string, handle: string | undefined): Promise<'removed' | 'failed'>
  export function readRegisteredStatus(): Promise<boolean | undefined>
  export function leaveEverySystem(): Promise<boolean>
  export function atCap(registrar: string): boolean
}

declare module '#/horizon/posting-as/act-as' {
  export type ActAsKind = 'like' | 'repost' | 'follow'
  export type ActAsPost = {uri: string; cid: string}
  export type ActAsEntry =
    | {status: 'loading'}
    | {status: 'error'}
    | {status: 'refused'; reason: 'unseen' | 'blocked'}
    | {status: 'ready'; like?: string; repost?: string; following?: string; cid?: string}
  export class ActAsRefusedError extends Error {}
  export function getActAs(did: string, subject: string): ActAsEntry | undefined
  export function holdActAsClients(dids: readonly string[]): () => void
  export function loadActAsPost(did: string, post: ActAsPost): Promise<void>
  export function loadActAsProfile(did: string, subject: string): Promise<void>
  export function toggleActAs(did: string, kind: ActAsKind, subject: ActAsPost | string): Promise<boolean>
}

declare module '#/horizon/posting-as/gates' {
  export function choosePostingAccount(did: string): void
  export function onPostingReverifyRequested(listener: (did: string) => boolean): () => void
  export function setPostingHasVideo(hasVideo: boolean): void
}

declare module '#/horizon/posting-as/notify' {
  export function setPostingNotifier(next: (message: string) => void): (message: string) => void
}

declare module '#/horizon/posting-as/publish' {
  import type {Client} from '@atproto/lex'
  type StockClients = {appviewClient: Client; chatClient: Client; pdsClient: Client}
  export class PostingAccountNotReadyError extends Error {}
  export class PostingAccountMismatchError extends Error {}
  export type PostingReceipt = {clients: StockClients; postedAs: string | undefined; afterPublish: (postUri: string | undefined) => void}
  export function beginPostingPublish(stock: StockClients, thread: {threadgate?: unknown}, queryClient: never): PostingReceipt
}

declare module '#/horizon/verification/badges' {
  export const BADGE_SHAPES: Record<'check' | 'seal' | 'shield' | 'star' | 'circle' | 'heart' | 'diamond', string>
  export const MARK_CHECK: string
  export const MARK_SCALE: number
  export type BadgeShape = keyof typeof BADGE_SHAPES | 'image'
  export type BadgeFill = {kind: 'solid'; color: string} | {kind: 'gradient'; from: string; to: string; angle: number}
  export type BadgeMark = {kind: 'check' | 'glyph' | 'text'; value?: string; color: string}
  export type BadgeOutline = {color: string; width: number}
  export type BadgeDesign = {shape: BadgeShape; fill: BadgeFill; mark?: BadgeMark; outline?: BadgeOutline; image?: string}
  export type Badge = {id: string; name: string; description: string; color: string; isDefault: boolean; order: number; design: BadgeDesign; dark: BadgeDesign}
  export type HeldBadge = {id: string; issuer: string; uri: string; isValid: boolean; createdAt: string}
  export type ShownBadge = {badge: Badge; awards: HeldBadge[]}
  export function parseBadgeCatalog(answer: unknown, prismUrl: string): Badge[]
  export function parseSubjectBadges(answer: unknown): Map<string, HeldBadge[]>
  export function badgesToShow(held: readonly HeldBadge[] | undefined, catalog: readonly Badge[] | undefined): ShownBadge[]
  export function gradientVector(angle: number): {x1: number; y1: number; x2: number; y2: number}
  export function outlineGeometry(width: number): {scale: number; strokeWidth: number}
  export function markFontSize(value: string): number
}

declare module '#/horizon/verification/api' {
  import type {Badge, HeldBadge} from '#/horizon/verification/badges'
  export function fetchBadgeCatalog(fetchImpl?: typeof fetch): Promise<Badge[]>
  export function fetchSubjectBadges(dids: readonly string[], fetchImpl?: typeof fetch): Promise<Map<string, HeldBadge[]>>
  export class HeldBadgesLoader {
    peek(did: string): HeldBadge[] | undefined
    load(did: string): Promise<HeldBadge[]>
    reset(): void
  }
  export const heldBadgesLoader: HeldBadgesLoader
}

declare module '#/lib/media/video/upload.shared' {
  import type {Client} from '@atproto/lex'
  /** A service token from the account's PDS for one method at one service. */
  export function getServiceAuthToken(input: {client: Client; dispatchUrl?: string | URL; aud?: string; lxm: string; exp?: number}): Promise<string>
}
