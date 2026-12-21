import {nanoid} from 'nanoid'
import {isOwnPrivate} from '#/horizon/umbrae/private-writes'
import {isPrivateSpaceUri, ownerOf} from '../horizon/private-reading'
import {accountLabel} from '../state/handles'
import {phone} from '../lib/phone'
import {createEffect, createMemo, createResource, createRoot, createSignal, createUniqueId, For, Index, on, onCleanup, onMount, Show, untrack} from 'solid-js'
import type {JSX} from 'solid-js'

import {EMPTY_COMPOSE_SPOILERS, replaceComposeSpoilers, setContentWarning, setImageSpoiler} from '#/horizon/media-spoilers/compose-store'
import {chooseComposeVisibility} from '#/horizon/private/composer/state'
import {clearComposerEdit, editRestoreFor, takeStagedOutboxEdit} from '#/horizon/private/outbox'
import {recordHasMedia, recordHasMediaFlags} from '#/horizon/private/outbox/record'
import {mediaDroppedText} from '#/horizon/private/outbox/texts'
import {LANGUAGES_MAP_CODE2} from '#/locale/languages'
import {fetchResolveLinkQuery} from '#/state/queries/resolve-link'
import {threadgateAllowUISettingToAllowRecordValue, threadgateRecordToAllowUISetting} from '#/state/queries/threadgate/util'

import {
  type AudienceEntry,
  type ComposeAudience,
  canPostKryphocron,
  chooseVisibility,
  currentVisibility,
  endCompose,
  type ComposeImage,
  type DraftPost,
  type HiddenChoice,
  imageFromFile,
  listAudiences,
  GRID_MAX_IMAGES,
  MAX_IMAGES,
  applyCompose,
  sendCompose as coreSend,
  startCompose,
} from '../horizon/compose'
import {displayName, isHidden, profilePath} from '../lib/paths'
import {FOLLOWERS, ONLY_ME} from '#/horizon/umbrae/compose'
import {SpaceRef} from '#/horizon/umbrae/rules/uri'
import {umbraeAccountsNow, umbraeAvailable} from '../horizon/umbrae'
import {groupName, ownGroups} from '../state/umbrae-groups'
import {myAuthorFeeds, myCommunity, postableCommunities} from '../state/umbrae-communities'
import type {Api} from '../api'
import type {ProfileBasic} from '../types'
import {useApp} from '../state/api-context'
import {showError, showMessage} from '../state/interactions'
import {type AllowSetting, allowFrom, keepListsWhere, QUOTES_DISABLED, type ReplyChoice, replyChoice, toggleReplyGroup} from '../lib/settings-edits'
import {hiddenLists, hiddenListViewUri, isHiddenListViewUri} from '../state/umbrae-lists'
import {app} from '../lexicons'
import {accountPrefs, changeAccountPrefs} from '../state/account-prefs'
import {setPostInteractionSettings} from '@bsky/sdk'
import {createListAudience} from '#/horizon/private/api/audiences'
import {ListEditor as AudienceListEditor} from '../screens/settings/Audiences'
import {ListEditor as UserListEditor} from '../screens/Lists'
import {styleForKey, styleSelection, STYLE_KEYS, STYLE_LABEL, type TextStyle} from '../lib/text-style'
import {type Alphabet, ALPHABETS, plainLetters, toAlphabet} from '../lib/fancy-letters'
import {Avatar} from './Avatar'
import {fronterChoice, frontAfterPost, holdPostingSession, postingState, toggleMember} from '../horizon/posting-as'
import {AuthorPronouns, FronterNames, fronterLabel, memberImageUrl, usePostFronters} from './PostIdentity'
import {RichText} from './RichText'
import {firstLink} from '../lib/first-link'
import {imdbIdOf} from '#/horizon/link-cards/imdb'
import {formatSets} from '#/horizon/identity/format'
import {ComposeField, insertAtCaret} from './ComposeField'
import {focusAfter, neighbourOf} from '../lib/focus'
import {EmojiButton} from './EmojiPicker'
import {AlertIcon, ChevronDownIcon, CloseIcon, EyeOffIcon, GlobeIcon, GripIcon, ImageIcon, LockIcon, PeopleIcon, PlusIcon, PollIcon} from './Icons'
import {provideContextMenu} from '../state/context-menu'
import {DURATIONS, MAX_OPTIONS, MIN_OPTIONS, type PollDraft, pollDraftProblem, POLLS_ON, RESULT_VISIBILITY, type ResultVisibility} from '../lib/poll'
import {openContextMenu} from './ContextMenuHost'
import {announceDeck, deckSlots, insertComposeColumn, openRoute, startDrag} from '../state/deck'
import {Menu, type MenuItem} from './Menu'
import {closeCompose, composePlace, composer, moveCompose, type ComposeEntry, draftKey, MAX_GRAPHEMES, openComposer, submitCompose, type Target} from '../state/reply'
import {setSettings, settings} from '../state/settings'
import {Dialog} from './Dialog'
import {languagesLabel, PostLanguageDialog} from './PostLanguageDialog'
import {DraftsDialog} from './DraftsDialog'
import {GifPicker} from './GifPicker'
import {Embed} from './Embed'
import {moderatePostView} from '../lib/moderation'
import {dragScroll} from '../lib/drag-scroll'
import {deleteDraft, draftThreadgate, type DraftSummary, restoreDraftVisibility, saveDraft} from '../horizon/drafts'
import type {Gif} from '../horizon/gifs'
import {gifPreviewUrl} from '../horizon/gifs'
import {CharRing, ComposeMoreMedia} from './ComposeMoreMedia'
import {createVideoState, processVideo, type VideoState, videoReducer} from '#/view/com/composer/state/video'
import {getVideoMetadata} from '#/view/com/composer/videos/metadata'
import {i18n} from '../../shims/lingui-core'
import {rowsFor} from '#/horizon/system-accounts/hooks'
import {knownAccounts} from '../auth'
import {requestSystemAccountSignIn} from '../state/act-as-request'
import {canActAsOthers, SYSTEM_ACCOUNTS_EDIT, systemAccountsVersion} from '../state/system-accounts-store'
import {ago, fullDate, now} from '../lib/time'

/** The language menu's last entry, which opens the full list. */
const MORE_LANGUAGES = '__more'

/* Video telemetry, not sent from this client: every report is a no-op. */
const NO_TELEMETRY = new Proxy({}, {get: () => () => {}})
const VIDEO_TYPES = 'video/mp4,video/mpeg,video/webm,video/quicktime'
const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif'

/** A link's site, as a link card names it. */
function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : undefined
function graphemes(s: string) {
  return segmenter ? [...segmenter.segment(s)].length : [...s].length
}

const STANDING: Array<{mode: 'everyone' | 'followers' | 'following' | 'nobody'; label: string; detail?: string}> = [
  {mode: 'everyone', label: 'Zenith Social members', detail: 'Everyone who can see kryphocron posts'},
  {mode: 'followers', label: 'Followers'},
  {mode: 'following', label: 'People you follow'},
  {mode: 'nobody', label: 'Only me'},
]

function audienceValue(a: ComposeAudience): string {
  if (a.kind === 'mode') return `mode:${a.mode}`
  if (a.kind === 'list') return `list:${a.uri}`
  if (a.kind === 'parent') return 'parent'
  return 'unpicked'
}

/*
 * One editor in the compose column: a new post, a reply or a quote. Several
 * can be open, one under another. A member also chooses who can see the
 * post, Public or Kryphocron, and for kryphocron the audience. Each editor
 * keeps its own choice; the core compose store, which a send reads, is
 * given this editor's compose right before it sends or changes the choice,
 * and while any send is going no other editor sends or changes it. A reply
 * to a kryphocron post is locked to kryphocron under the parent's audience.
 */
const STYLES: TextStyle[] = ['bold', 'italic', 'underline', 'strike']

/* Your own profile, for your picture beside what you're writing; asked for once. */
let mine: Promise<ProfileBasic> | undefined
function myProfile(api: Api): Promise<ProfileBasic> {
  mine ??= api.profile(api.did).catch((e) => {
    mine = undefined
    throw e
  })
  return mine
}

/* A new value for a text box, as one step Undo takes back, with the selection around what changed. */
function replaceText(ta: HTMLTextAreaElement, r: {value: string; start: number; end: number}) {
  if (r.value === ta.value) return
  ta.focus()
  ta.setSelectionRange(0, ta.value.length)
  if (!document.execCommand?.('insertText', false, r.value)) {
    ta.value = r.value
    ta.dispatchEvent(new Event('input', {bubbles: true}))
  }
  ta.setSelectionRange(r.start, r.end)
}

/* Arrow keys move along a toolbar, as the toolbar pattern has it. */
/* A toolbar's own tools: not the items of a menu open inside it. */
const TOOL_SELECTOR = 'button:not(:disabled):not([role^="menuitem"]), input[type="file"]'
function toolbarKeys(e: KeyboardEvent) {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
  /* An open menu's own keys stay its own. */
  if ((e.target as Element).closest?.('.menu-list')) return
  const bar = e.currentTarget as HTMLElement
  const items = [...bar.querySelectorAll<HTMLElement>(TOOL_SELECTOR)]
  const at = items.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  e.preventDefault()
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length
  items[next]!.focus()
}
/*
 * The toolbar is one Tab stop (roving tabindex): the tool last used keeps
 * it, the others are reached with the arrow keys (toolbarKeys). Tools come
 * and go (images, GIF), so it's set again whenever they change.
 */
function rovingToolbar(bar: HTMLElement) {
  const tools = () => [...bar.querySelectorAll<HTMLElement>(TOOL_SELECTOR)]
  let current: HTMLElement | undefined
  const apply = () => {
    const all = tools()
    const stop = current && all.includes(current) ? current : all[0]
    for (const t of all) {
      const want = t === stop ? '0' : '-1'
      if (t.getAttribute('tabindex') !== want) t.setAttribute('tabindex', want)
    }
  }
  const onFocus = (e: FocusEvent) => {
    const t = e.target as HTMLElement
    if (!tools().includes(t)) return
    current = t
    apply()
  }
  bar.addEventListener('focusin', onFocus)
  const mo = new MutationObserver(apply)
  mo.observe(bar, {childList: true, subtree: true, attributes: true, attributeFilter: ['disabled']})
  queueMicrotask(apply)
  onCleanup(() => {
    bar.removeEventListener('focusin', onFocus)
    mo.disconnect()
  })
}

const STYLE_GLYPH: Record<TextStyle, string> = {bold: 'B', italic: 'I', underline: 'U', strike: 'S'}

/*
 * The character count, said aloud only at set points as it nears the limit
 * (20 left, 10 left, none left, over), not on every keystroke (WCAG 4.1.3).
 */
const countPoint = (n: number) => (n < 0 ? -1 : n === 0 ? 0 : n <= 10 ? 10 : n <= 20 ? 20 : Infinity)
/** What to say going from `was` to `n` characters left: only on reaching a nearer point. */
function countWords(was: number, n: number): string | undefined {
  const p = countPoint(n)
  if (p >= countPoint(was)) return undefined
  return p < 0 ? `${-n} ${-n === 1 ? 'character' : 'characters'} over the limit` : p === 0 ? 'No characters left' : `${n} characters left`
}
function speakCount(left: () => number) {
  let was = untrack(left)
  createEffect(() => {
    const n = left()
    const said = countWords(was, n)
    was = n
    if (said) announceDeck(said)
  })
}

/*
 * "Open a new column?" on each composer, unticked to start. Unticked, the
 * composer goes away once it's sent and nothing else moves; ticked, the
 * post opens in a column. The last choice is remembered on this device.
 */
const OPEN_NEW_KEY = 'zenith.compose.openNewColumn'
const [openNewColumn, setOpenNewColumnSignal] = createRoot(() => {
  let first = false
  try {
    first = localStorage.getItem(OPEN_NEW_KEY) === 'true'
  } catch {}
  return createSignal(first)
})
const setOpenNewColumn = (v: boolean) => {
  setOpenNewColumnSignal(v)
  try {
    localStorage.setItem(OPEN_NEW_KEY, String(v))
  } catch {}
}

export function ComposeEditor(props: {entry: ComposeEntry}) {
  const {api, bridge} = useApp()
  const uid = props.entry.id
  const target = () => props.entry.target
  const [meRes] = createResource(() => myProfile(api))
  /* Without the profile (not loaded, or it failed), a plain circle stands in. */
  const me = () => (meRes.error ? undefined : meRes())
  /*
   * Posting as: from this account or one of its
   * system accounts ("Post from", one choice), as members of the posting
   * account's plural system (any number), and "Manage system accounts…".
   */
  const switcherRows = () => knownAccounts().map((a) => ({did: a.did, handle: a.handle ?? a.did, service: a.pdsUrl ?? '', isOauthSession: true}))
  const postingDid = () => postingState().did ?? bridge.clients.did
  const postingHandle = () => postingState().handle ?? bridge.clients.handle
  const asOther = () => postingDid() !== bridge.clients.did
  /* The posting account's members, read for that account. */
  const postingMembers = () => {
    const s = postingState()
    return s.active && s.data?.did === postingDid() && s.data.isSystem ? s.data.members : []
  }
  const chosenMembers = () => postingState().members
  /* This account's system accounts, each ready here or needing a sign-in. */
  const systemRows = () => (systemAccountsVersion(), canActAsOthers(bridge.clients.did) ? rowsFor(bridge.clients.did, switcherRows()).filter((r) => r.state !== 'adding') : [])
  const postingRow = () => systemRows().find((r) => r.did === postingDid())
  const postingImage = () => {
    const ids = chosenMembers()
    const one = ids.length === 1 ? postingMembers().find((m) => m.rkey === ids[0])?.value.avatar : undefined
    if (one) return memberImageUrl(postingDid(), one, 'avatar_thumbnail')
    return asOther() ? postingRow()?.avatar : undefined
  }
  const postingLabel = () => {
    const names = chosenMembers()
      .map((id) => postingMembers().find((m) => m.rkey === id)?.value.displayName)
      .filter(Boolean) as string[]
    const who = names.length ? (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`) : `@${postingHandle()}`
    return `Posting as ${who}${names.length && asOther() ? ` from @${postingHandle()}` : ''}. ${systemRows().length ? 'Choose an account or members' : 'Choose members'}`
  }
  const choosePosting = (did: string) => {
    if (did !== bridge.clients.did && postingState().hasVideo) return showError(`A video was added as @${bridge.clients.handle}. Remove it to post from another account.`)
    void import('#/horizon/posting-as/gates').then((g) => g.choosePostingAccount(did))
  }
  /* An account that needs a sign-in here: its sign-in opens over the composer. */
  onCleanup(
    (() => {
      let stop = () => {}
      void import('#/horizon/posting-as/gates').then((g) => {
        stop = g.onPostingReverifyRequested((did) => {
          const row = systemRows().find((r) => r.did === did)
          requestSystemAccountSignIn({did, handle: row?.handle})
          return true
        })
      })
      return () => stop()
    })(),
  )
  const postingItems = (): MenuItem[] => {
    const rows = systemRows()
    const named = (r: {did: string; handle?: string}) => accountLabel(r.did, r.handle)
    return [
      ...(rows.length
        ? ([
            {section: 'Post from'},
            {label: `@${bridge.clients.handle}`, radio: true, checked: !asOther(), keepOpen: true, onSelect: () => choosePosting(bridge.clients.did)},
            ...rows
              .filter((r) => r.state === 'ready')
              .map((r) => ({label: named(r), radio: true, checked: postingDid() === r.did, keepOpen: true, onSelect: () => choosePosting(r.did)})),
            ...rows
              .filter((r) => r.state !== 'ready')
              .map((r) => ({
                label: r.state === 'signInAgain' ? `Sign in again as ${named(r)}` : `Sign in as ${named(r)} on this device`,
                onSelect: () => requestSystemAccountSignIn({did: r.did, handle: r.handle}),
              })),
          ] as MenuItem[])
        : []),
      ...(postingMembers().length
        ? ([
            {section: `Members of @${postingHandle()}`},
            ...postingMembers().map((m) => ({
              label: `${m.value.displayName}${formatSets(m.value.pronouns) ? ` (${formatSets(m.value.pronouns)})` : ''}`,
              checked: chosenMembers().includes(m.rkey),
              keepOpen: true,
              onSelect: () => {
                if (!toggleMember(m.rkey) && !chosenMembers().includes(m.rkey)) showError('Up to 20 members on a post.')
              },
            })),
          ] as MenuItem[])
        : []),
      ...(rows.length ? (['divider', {label: 'Manage system accounts…', onSelect: () => openRoute(`${profilePath(bridge.clients.handle)}?edit=${SYSTEM_ACCOUNTS_EDIT}`)}] as MenuItem[]) : []),
    ]
  }
  const [error, setError] = createSignal<string | undefined>(props.entry.error)
  let field: HTMLTextAreaElement | undefined
  const [text, setText] = createSignal('')
  const [images, setImages] = createSignal<ComposeImage[]>([])
  /* A GIF in the first post, in place of images, with its alt text. */
  const [gif, setGif] = createSignal<{gif: Gif; alt: string}>()
  const [pickingGif, setPickingGif] = createSignal(false)
  /* With autoplay off, the GIF shows still and moves only while pointed at or focused (WCAG 2.2.2). */
  const gifStill = () => settings.disableAutoplay
  const [gifLive, setGifLive] = createSignal(false)
  /* The GIF's alt text panel, opened from its ALT button as a picture's is. */
  const [gifAltOpen, setGifAltOpen] = createSignal(false)
  /* A GIF's own description, used when no alt text is written. */
  /* Pictures as a carousel (swiped through) rather than a grid; more than a grid holds always are. */
  const [carousel, setCarousel] = createSignal(false)
  const asCarousel = () => images().length >= 2 && (carousel() || images().length > GRID_MAX_IMAGES)
  /* A poll on the first post: public, quoting, kryphocron or Umbrae (those keep it inside the post, so none of it is public). */
  const [poll, setPoll] = createSignal<PollDraft>()
  const pollAllowed = () => POLLS_ON
  /* Which picture's alt text is open for writing (alt text is at most 2000 characters, as Bluesky's). */
  const [altFor, setAltFor] = createSignal<string>()
  const suggestedAlt = (g: Gif) => (g.content_description || g.title || '').trim()
  /* Saved drafts: the one being edited, the list, and "Save draft?" before opening the list. */
  const [draftId, setDraftId] = createSignal<string>()
  const [draftsOpen, setDraftsOpen] = createSignal(false)
  const [askSave, setAskSave] = createSignal(false)
  const [savingDraft, setSavingDraft] = createSignal(false)
  const [draftNote, setDraftNote] = createSignal<string>()
  const DRAFT_MAX = 1000
  /* What the open draft held when it was opened or last saved, to tell whether it's changed. */
  const [snapshot, setSnapshot] = createSignal<string>()
  /* A video in the first post, through the core video pipeline: compress, upload, process. */
  const [video, setVideo] = createSignal<VideoState>()
  /* A video is uploaded as this account, so while one is attached the post can't go from another. */
  createEffect(
    on(
      () => !!video(),
      (has) => void import('#/horizon/posting-as/gates').then((g) => g.setPostingHasVideo(has)),
    ),
  )
  const videoSrc = createMemo(() => video()?.asset?.uri)
  const videoDone = () => video()?.status === 'done'
  const videoBusy = () => !!video() && !videoDone() && video()!.status !== 'error'
  const addVideo = async (file: File | undefined) => {
    if (!file) return
    try {
      const asset = await getVideoMetadata(file)
      const abort = new AbortController()
      setVideo(createVideoState(asset, abort, NO_TELEMETRY))
      const c = bridge.clients
      void processVideo(
        asset,
        (action) => setVideo((cur) => (cur && cur.abortController.signal === action.signal ? videoReducer(cur, action) : cur)),
        c.pdsClient,
        (c as {pdsUrl?: string}).pdsUrl ?? '',
        abort.signal,
        i18n,
        NO_TELEMETRY,
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const removeVideo = () => {
    video()?.abortController.abort()
    setVideo(undefined)
  }
  const videoStatus = () => {
    const v = video()
    if (!v) return ''
    const pct = `${Math.round((v.progress ?? 0) * 100)}%`
    switch (v.status) {
      case 'compressing':
        return `Compressing video… ${pct}`
      case 'uploading':
        return `Uploading video… ${pct}`
      case 'processing':
        return 'Processing video…'
      case 'done':
        return 'Video ready'
      default:
        return v.error ?? 'The video could not be added.'
    }
  }
  /* Each step of adding a video, said aloud once as it starts, without the percentages (WCAG 4.1.3). */
  createEffect(
    on(
      () => video()?.status,
      (status) => {
        const v = untrack(video)
        if (!v || !status) return
        if (status === 'compressing') announceDeck('Compressing video')
        else if (status === 'uploading') announceDeck('Uploading video')
        else if (status === 'processing') announceDeck('Processing video')
        else if (status === 'done') announceDeck('Video ready')
        else announceDeck(v.error ?? 'The video could not be added.')
      },
    ),
  )
  const [vis, setVis] = createSignal(currentVisibility())
  /* The thread's other posts, its first post's id (keys its content warning), and the choices beyond text. */
  const [firstId, setFirstId] = createSignal(nanoid())
  const [more, setMore] = createSignal<DraftPost[]>([])
  /* A later post being removed, waiting for Remove or Cancel. */
  const [removeAsk, setRemoveAsk] = createSignal<{id: string; n: number}>()
  /* Take a later post out of the thread; focus goes to the post before it. */
  /* The post the cursor was last in (undefined: the first): the toolbar's pictures, GIF, emoji and styles go there. */
  const [activePost, setActivePost] = createSignal<string>()
  const activeMore = () => (activePost() ? more().find((x) => x.id === activePost()) : undefined)
  /* A new later post goes straight after the given post (none: the first post), so one can go anywhere in the thread. */
  const addPostAfter = (afterId?: string) => {
    const id = nanoid()
    setMore((all) => {
      const at = afterId ? all.findIndex((x) => x.id === afterId) + 1 : 0
      return [...all.slice(0, at), {id, text: '', images: []}, ...all.slice(at)]
    })
    /* Straight into the new post (focus moves on purpose here, so it's not left to focusAfter). */
    requestAnimationFrame(() => document.getElementById(`compose-more-${id}`)?.focus())
  }
  /*
   * The format and media buttons sit under the post being written, moving
   * as the cursor does in a thread (a single post looks the same).
   */
  let toolsEl: HTMLDivElement | undefined
  let barEl: HTMLDivElement | undefined
  createEffect(() => {
    const id = activeMore()?.id
    more()
    if (!toolsEl) return
    const slot = document.getElementById(`${uid}-tools-${id ?? 'first'}`)
    const to = slot ?? barEl
    if (to && toolsEl.parentElement !== to) to.prepend(toolsEl)
  })
  const removeMore = (id: string) => {
    if (activePost() === id) setActivePost(undefined)
    const at = more().findIndex((x) => x.id === id)
    const before = at > 0 ? more()[at - 1] : undefined
    focusAfter([before ? document.getElementById(`compose-more-${before.id}`) : field])
    setMore((all) => all.filter((x) => x.id !== id))
  }
  const [spoilered, setSpoilered] = createSignal(new Set<string>(), {equals: false})
  const [cw, setCw] = createSignal<string>()
  const [labels, setLabels] = createSignal<string[]>([])
  const [lang, setLang] = createSignal(settings.languages.postLanguage)
  const [pickingLangs, setPickingLangs] = createSignal(false)
  /* The post's language(s) first, then recent ones, each once. */
  const langChoices = () => [...new Set([lang(), ...settings.languages.postLanguageHistory])].filter((c) => c === lang() || (c && c.split(',').every((x) => LANGUAGES_MAP_CODE2[x])))
  const [gate, setGate] = createSignal<ReplyChoice>()
  const [quotes, setQuotes] = createSignal<boolean>()
  const defaultGate = () => {
    const pi = accountPrefs()?.postInteractionSettings as {threadgateAllowRules?: unknown[]; postgateEmbeddingRules?: Array<{$type: string}>} | undefined
    return {
      reply: replyChoice(threadgateRecordToAllowUISetting({$type: 'app.bsky.feed.threadgate', post: '', createdAt: '', allow: pi?.threadgateAllowRules}) as AllowSetting[]),
      quotes: !(pi?.postgateEmbeddingRules ?? []).some((r) => r.$type === QUOTES_DISABLED),
    }
  }
  /* Who can reply as it will be sent: an Umbrae post keeps only your Umbrae lists. */
  const shownGate = (): ReplyChoice => {
    const g = gate() ?? defaultGate().reply
    return isHid() ? keepListsWhere(g, isHiddenListViewUri) : g
  }
  const gateLabel = () => {
    const g = shownGate()
    const q = quotes() ?? defaultGate().quotes
    const who = g.mode === 'everybody' ? 'Anyone can interact' : g.mode === 'nobody' ? 'Replies disabled' : 'Some people can reply'
    return q ? who : `${who}, quotes off`
  }
  let activeField: HTMLTextAreaElement | undefined
  /* The post a GIF being picked goes into (undefined: the first). */
  let gifTarget: string | undefined
  /* Accessibility setting: "Require alt text before posting". */
  const missingAlt = () =>
    settings.requireAltText && (images().some((i) => !i.alt.trim()) || (!!gif() && !gif()!.alt.trim()) || (!!video() && !video()!.altText.trim()))
  /* Said once as it starts to apply; the line under the bar stays for sighted readers. */
  createEffect(
    on(
      () => !!missingAlt(),
      (now, before) => {
        if (now && before === false) announceDeck('One or more images is missing alt text.')
      },
    ),
  )
  const missingAltAll = () => missingAlt() || (settings.requireAltText && more().some((p) => p.images.some((i) => !i.alt.trim())))
  const moreOk = () => more().every((p) => (p.text.trim() || p.images.length || p.gif) && MAX_GRAPHEMES - graphemes(p.text) >= 0 && (!p.poll || !pollDraftProblem(p.poll)))
  /* The poll of the post the cursor is in: the toolbar's poll button adds or removes it. */
  const activePoll = () => (activeMore() ? activeMore()!.poll : poll())
  const pollOk = () => !poll() || (pollAllowed() && !pollDraftProblem(poll()!))
  const canSend = () =>
    (!!text().trim() || images().length > 0 || !!gif() || videoDone()) && !videoBusy() && video()?.status !== 'error' && left() >= 0 && !missingAltAll() && moreOk() && pollOk()
  /* Why it can't be posted yet, said when Post is pressed (WCAG 3.3.1): the button stays focusable. */
  const blockReason = (): string | undefined => {
    if (!(text().trim() || images().length > 0 || gif() || video())) return 'Write something to post.'
    if (videoBusy()) return 'Wait for the video to finish before posting.'
    if (video()?.status === 'error') return 'The video couldn’t be added. Remove it to post.'
    if (left() < 0) return `This post is ${-left()} ${-left() === 1 ? 'character' : 'characters'} over the limit.`
    if (missingAltAll()) return 'Add alt text to every image to post.'
    if (poll() && pollDraftProblem(poll()!)) return pollDraftProblem(poll()!)
    const badPoll = more().findIndex((p) => p.poll && pollDraftProblem(p.poll))
    if (badPoll >= 0) return `Post ${badPoll + 2}: ${pollDraftProblem(more()[badPoll]!.poll!)}`
    const bad = more().findIndex((p) => !(p.text.trim() || p.images.length || p.gif) || MAX_GRAPHEMES - graphemes(p.text) < 0)
    if (bad >= 0) {
      const p = more()[bad]!
      return p.text.trim() || p.images.length ? `Post ${bad + 2} of the thread is over the limit.` : `Post ${bad + 2} of the thread is empty. Write something or remove it.`
    }
    return undefined
  }
  /* A reason shown from pressing Post goes away once it no longer applies. */
  const [reasonShown, setReasonShown] = createSignal<string>()
  createEffect(() => {
    const shown = reasonShown()
    if (shown && blockReason() !== shown) {
      setReasonShown(undefined)
      if (untrack(error) === shown) setError(undefined)
    }
  })

  const draftPosts = () => [{text: text(), labels: labels()}, ...more().map((p) => ({text: p.text, labels: p.labels}))]
  const canSaveDraft = () => draftPosts().some((p) => p.text.trim()) && draftPosts().every((p) => p.text.length <= DRAFT_MAX)
  const showDraftNote = (note: string) => {
    setDraftNote(note)
    /* Said through the deck's own live region: one made along with its words often isn't read (WCAG 4.1.3). */
    announceDeck(note)
    setTimeout(() => setDraftNote(undefined), 3000)
  }
  const doSaveDraft = async () => {
    const t = target()
    if (savingDraft()) return false
    setSavingDraft(true)
    try {
      const g = gate()
      const id = await saveDraft(bridge, {
        posts: draftPosts(),
        threadgateAllow: t.replyTo || !g ? undefined : draftThreadgate(allowFrom(g)),
        quotesOff: !t.replyTo && quotes() === false,
        id: draftId(),
      })
      setDraftId(id)
      setSnapshot(JSON.stringify(draftPosts()))
      showDraftNote('Draft saved')
      return true
    } catch {
      setError('Couldn’t save the draft. Please try again.')
      return false
    } finally {
      setSavingDraft(false)
    }
  }
  const openDraft = (d: DraftSummary) => {
    setDraftsOpen(false)
    const [first, ...rest] = d.posts
    setText(first?.text ?? '')
    setLabels(first?.labels ?? [])
    setMore(rest.map((p) => ({id: nanoid(), text: p.text, images: [], labels: p.labels})))
    setImages([])
    setGif(undefined)
    setDraftId(d.id)
    setSnapshot(JSON.stringify(draftPosts()))
    restoreDraftVisibility(d.id)
    setVis(currentVisibility())
    requestAnimationFrame(() => field?.focus())
  }
  const openDrafts = () => {
    if (draftPosts().some((p) => p.text.trim())) setAskSave(true)
    else setDraftsOpen(true)
  }

  /* Each picture's file name, to tell them apart by ear until they have alt text. */
  const fileNames = new Map<string, string>()
  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_IMAGES - images().length
    const picked = [...files].filter((f) => f.type.startsWith('image/')).slice(0, room)
    try {
      const read = await Promise.all(picked.map(imageFromFile))
      read.forEach((im, i) => picked[i]?.name && fileNames.set(im.source.id, picked[i]!.name))
      setImages((prev) => [...prev, ...read])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    if (files.length > room) setError(`Posts can have up to ${MAX_IMAGES} images.`)
  }
  /* Pasted or dropped: a video goes in as the video, images as images. */
  const takeFiles = (files: File[]) => {
    const vid = files.find((f) => f.type.startsWith('video/'))
    if (vid) {
      if (images().length || gif() || video()) return setError('A post can have images, a GIF or a video, not more than one of those.')
      return void addVideo(vid)
    }
    if (gif() || video()) return setError('A post can have images, a GIF or a video, not more than one of those.')
    const dt = new DataTransfer()
    files.forEach((f) => dt.items.add(f))
    void addFiles(dt.files)
  }
  /* Pictures for a later post: up to the same number, never beside its GIF; a video goes in the first post. */
  const addFilesToMore = async (id: string, files: File[]) => {
    const p = more().find((x) => x.id === id)
    if (!p) return
    if (files.some((f) => f.type.startsWith('video/'))) return setError('A video can go in the first post of a thread.')
    if (p.gif) return setError('A post can have images, a GIF or a video, not more than one of those.')
    const all = files.filter((f) => f.type.startsWith('image/'))
    const room = MAX_IMAGES - p.images.length
    try {
      const read = await Promise.all(all.slice(0, room).map(imageFromFile))
      setMore((ps) => ps.map((x) => (x.id === id ? {...x, images: [...x.images, ...read]} : x)))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    if (all.length > room) setError(`Posts can have up to ${MAX_IMAGES} images.`)
  }
  /* The toolbar's picture button, pasting and dropping: into the post being written. */
  const takeFilesForActive = (files: File[]) => {
    const p = activeMore()
    if (p) void addFilesToMore(p.id, files)
    else takeFiles(files)
  }
  const removeImage = (id: string) => {
    const gone = images().find((i) => i.source.id === id)
    if (gone) URL.revokeObjectURL(gone.source.path)
    setImages((prev) => prev.filter((i) => i.source.id !== id))
  }
  const setAlt = (id: string, alt: string) =>
    setImages((prev) => prev.map((i) => (i.source.id === id ? {...i, alt} : i)))
  const left = () => MAX_GRAPHEMES - graphemes(text())
  speakCount(left)
  /* The thread's later posts, the same way: one watch over them all, as their rows are redrawn as they change. */
  {
    const lefts = createMemo(() => more().map((p, i) => ({id: p.id, n: MAX_GRAPHEMES - graphemes(p.text), at: i + 2})))
    const byId = new Map<string, number>()
    createEffect(() => {
      for (const {id, n, at} of lefts()) {
        const was = byId.get(id) ?? MAX_GRAPHEMES
        byId.set(id, n)
        const said = countWords(was, n)
        if (said) announceDeck(`${said} in post ${at}`)
      }
    })
  }
  const member = () => canPostKryphocron(bridge)
  /*
   * Hidden (Umbrae): this editor's own choice, beside Public and Kryphocron.
   * A reply to a hidden post, or a quote of one, is Hidden and locked: it
   * goes into that post's group (the shared post() routes it there).
   */
  const umbrae = () => umbraeAvailable()
  const [hid, setHid] = createSignal<HiddenChoice>({on: false})
  const hiddenLocked = () => isHidden(target().replyTo?.uri) || isHidden(target().quote?.uri)
  /*
   * A reply to (or quote of) a post inside a Private account: it goes into
   * that account's space, for the people it lets in, and nothing changes it.
   */
  const privateLocked = () => isPrivateSpaceUri(target().replyTo?.uri) || isPrivateSpaceUri(target().quote?.uri)
  const privateOwner = () => {
    const post = isPrivateSpaceUri(target().replyTo?.uri) ? target().replyTo : target().quote
    return post && post.author.did === ownerOf(post.uri) ? post.author : undefined
  }
  /* Your own account is Private: what would be public goes to the people it lets in. */
  const [mePrivate] = createResource(
    () => bridge.clients.did,
    (did) => isOwnPrivate(bridge.clients.pdsClient, did).catch(() => false),
  )
  /*
   * A reply to a public post can't be an Umbrae post (Umbrae 0.11: it would
   * never be shown). The post can be quoted into Umbrae instead. Replies
   * inside a Private account are their own thing and unaffected.
   */
  const publicReply = () => {
    const r = target().replyTo
    return !!r && !isHidden(r.uri) && !isPrivateSpaceUri(r.uri)
  }
  const isHid = () => hiddenLocked() || (hid().on && !publicReply())
  const isKryph = () => !isHid() && vis().visibility === 'private'

  /*
   * A link card for the first link in the first post, as Bluesky's composer
   * makes one: read once typing pauses, through the same lookup the core
   * post() uses, so the card shown is the card sent. Pictures, a GIF or a
   * video take its place; beside a quote, a web page's card goes with it
   * (a quote with media), but not a link to another post or record, since a
   * post quotes one. An Umbrae post has none. Once a card is attached it
   * stays, whatever else is typed or linked, until its ✕; removed, it stays
   * away for that link.
   */
  const [linkText, setLinkText] = createSignal<{text: string; pasted: boolean}>({text: '', pasted: false})
  let linkTimer: ReturnType<typeof setTimeout> | undefined
  /* When something was last pasted into the post: a pasted link is whole. */
  let pastedAt = 0
  const notePaste = () => (pastedAt = Date.now())
  createEffect(
    on(text, (value) => {
      if (linkTimer) clearTimeout(linkTimer)
      linkTimer = setTimeout(() => setLinkText({text: value, pasted: Date.now() - pastedAt < 2000}), 300)
    }),
  )
  onCleanup(() => linkTimer && clearTimeout(linkTimer))
  const [dismissedLinks, setDismissedLinks] = createSignal<ReadonlySet<string>>(new Set())
  /* The link whose card is attached: set once its card is read, and kept. */
  const [attachedLink, setAttachedLink] = createSignal<string>()
  const linkCardUrl = createMemo(() => {
    if (images().length || gif() || video() || isHid()) return undefined
    const held = attachedLink()
    if (held) return held
    const url = firstLink(linkText().text, linkText().pasted)
    return url && !dismissedLinks().has(url) ? url : undefined
  })
  const [linkCard] = createResource(linkCardUrl, (url) =>
    fetchResolveLinkQuery(bridge.clients.queryClient as never, {appviewClient: bridge.clients.appviewClient, chatClient: bridge.chatClient}, url).catch(() => undefined),
  )
  /* What the card shows: an external page's title, text and picture, or a Bluesky record's name. */
  const linkPreview = (): {url: string; title: string; description?: string; thumb?: string; post?: NonNullable<Target['quote']>} | undefined => {
    const url = linkCardUrl()
    /* Read only once it's in: reading it while it loads would blank the whole column until it arrives. */
    if (!url || linkCard.state !== 'ready') return undefined
    const r = linkCard()
    if (!r) return undefined
    if (r.type === 'external') return {url, title: r.title || url, description: r.description, thumb: r.thumb?.source.path}
    /* Beside a quote, a link to another record has no card: the post quotes one. */
    if (r.type === 'record' && !target().quote) {
      const v = r.view as {author?: {handle?: string}; displayName?: string; name?: string; record?: {text?: string; name?: string}}
      /* A post: shown as the quote it becomes, like Quote's own. */
      if (r.kind === 'post') return {url, title: `Quote of a post by @${v.author?.handle ?? ''}`, description: v.record?.text ?? '', post: r.view as NonNullable<Target['quote']>}
      return {url, title: v.displayName ?? v.name ?? v.record?.name ?? url, description: ''}
    }
    return undefined
  }
  /* A card read and shown is attached: later links and edits leave it be. */
  createEffect(() => {
    const p = linkPreview()
    if (p && !untrack(attachedLink)) setAttachedLink(p.url)
  })
  const dismissLink = (url: string) => {
    setAttachedLink(undefined)
    setDismissedLinks((s) => new Set([...s, url]))
  }

  /*
   * A later post in the thread gets its own link card the same way: the
   * first link in it (pasted, or followed by a space), read, shown with its
   * ✕ and sent with that post. A post with pictures has none.
   */
  function MoreLinkCard(props: {post: DraftPost; onLink: (url: string | undefined) => void; onDismiss: (url: string) => void}) {
    /* What it shows and what's been removed live on the post itself, so a redraw of this part never loses them. */
    const [seen, setSeen] = createSignal<{text: string; pasted: boolean}>({text: props.post.text, pasted: Date.now() - pastedAt < 2000})
    let timer: ReturnType<typeof setTimeout> | undefined
    createEffect(
      on(
        () => props.post.text,
        (value) => {
          if (timer) clearTimeout(timer)
          timer = setTimeout(() => setSeen({text: value, pasted: Date.now() - pastedAt < 2000}), 300)
        },
        {defer: true},
      ),
    )
    onCleanup(() => timer && clearTimeout(timer))
    const url = createMemo(() => {
      if (props.post.images.length || props.post.gif || props.post.video || isHid()) return undefined
      const h = props.post.link
      if (h) return h
      const u = firstLink(seen().text, seen().pasted)
      return u && !props.post.noCards?.includes(u) ? u : undefined
    })
    const [card] = createResource(url, (u) =>
      fetchResolveLinkQuery(bridge.clients.queryClient as never, {appviewClient: bridge.clients.appviewClient, chatClient: bridge.chatClient}, u).catch(() => undefined),
    )
    const preview = (): {url: string; title: string; description?: string; thumb?: string; post?: NonNullable<Target['quote']>} | undefined => {
      const u = url()
      if (!u || card.state !== 'ready') return undefined
      const r = card()
      if (!r) return undefined
      if (r.type === 'external') return {url: u, title: r.title || u, description: r.description, thumb: r.thumb?.source.path}
      if (r.type === 'record') {
        const v = r.view as {author?: {handle?: string}; displayName?: string; name?: string; record?: {text?: string; name?: string}}
        if (r.kind === 'post') return {url: u, title: `Quote of a post by @${v.author?.handle ?? ''}`, description: v.record?.text ?? '', post: r.view as NonNullable<Target['quote']>}
        return {url: u, title: v.displayName ?? v.name ?? v.record?.name ?? u, description: ''}
      }
      return undefined
    }
    /* A card read and shown is attached to the post: it stays, with or without the link in the text, until its ✕. */
    createEffect(() => {
      const p = preview()
      if (p && untrack(() => props.post.link) !== p.url) props.onLink(p.url)
    })
    return (
      <>
        <Show when={url() && card.loading}>
          <p class="muted cmp-link-reading">Reading the link…</p>
        </Show>
        <Show when={preview()}>
          {(lp) => (
            <div class="cmp-link-card" classList={{'cmp-link-quote': !!lp().post}} role="group" aria-label={lp().post ? 'Quoted post' : 'Link card'}>
              <Show
                when={lp().post}
                fallback={
                  <div class="external" classList={{poster: !!imdbIdOf(lp().url)}}>
                    <Show when={lp().thumb}>
                      <img src={lp().thumb} alt="" />
                    </Show>
                    <span class="external-body">
                      <span class="external-host">{linkHost(lp().url)}</span>
                      <span class="external-title">{lp().title}</span>
                      <Show when={lp().description}>
                        <span class="external-desc">{lp().description}</span>
                      </Show>
                    </span>
                  </div>
                }
              >
                {(post) => <ComposeQuote post={post()} />}
              </Show>
              <button
                type="button"
                class="cmp-thumb-x"
                aria-label={lp().post ? 'Remove quote' : 'Remove link card'}
                onClick={() => {
                  focusAfter([document.getElementById(`compose-more-${props.post.id}`)])
                  props.onDismiss(lp().url)
                }}
              >
                <CloseIcon />
              </button>
            </div>
          )}
        </Show>
      </>
    )
  }

  /* Who can see a Hidden post: Only me, Followers (with v0.4.2's permissions), and your own groups. */
  const hiddenGroups = () => {
    const out: Array<{value: string; label: string}> = [{value: ONLY_ME, label: 'Only me'}]
    if (umbraeAccountsNow()) out.push({value: FOLLOWERS, label: 'Followers'})
    for (const g of ownGroups() ?? []) out.push({value: g.space.toString(), label: g.name || 'Untitled group'})
    return out
  }
  /* Communities you can post in (v0.7.0), after your own groups. */
  const communities = () => postableCommunities().map((c) => ({value: c.space, label: c.name}))
  const hiddenGroupName = () => {
    const g = hid().group
    if (!g) return 'Choose group'
    return hiddenGroups().find((x) => x.value === g)?.label ?? communities().find((x) => x.value === g)?.label ?? groupName(g)
  }
  /* A community post can go to up to 3 of that community's feeds you're an author of. */
  const MAX_POST_FEEDS = 3
  const feedChoices = () => {
    const g = hid().group
    if (!g || hiddenLocked() || !communities().some((c) => c.value === g)) return []
    /* A community's feeds sit in their makers' spaces: match by the community the feed names, else its space key. */
    const mine = myCommunity(g)
    const key = SpaceRef.parse(g)
    return (myAuthorFeeds() ?? []).filter((f) => {
      if (f.community && mine) return f.community.app === mine.community.app && f.community.key === mine.community.key
      const fk = SpaceRef.parse(f.space)
      return key.ok && fk.ok && fk.value.skey === key.value.skey
    })
  }
  const chosenFeeds = () => hid().feeds ?? []
  const feedsLabel = () => (chosenFeeds().length ? `Feeds: ${chosenFeeds().length}` : 'No feed')
  const feedItems = (): MenuItem[] => [
    {section: `Also send to (up to ${MAX_POST_FEEDS})`},
    ...feedChoices().map((f): MenuItem => {
      const on = chosenFeeds().some((x) => x.uri === f.uri)
      return {
        label: f.name,
        checked: on,
        keepOpen: true,
        onSelect: () => {
          if (!on && chosenFeeds().length >= MAX_POST_FEEDS) return
          setHid((h) => ({...h, feeds: on ? chosenFeeds().filter((x) => x.uri !== f.uri) : [...chosenFeeds(), {uri: f.uri, cid: f.cid}]}))
        },
      }
    }),
  ]
  const [audiences, {refetch: refetchAudiences}] = createResource(
    () => (member() ? true : undefined),
    () => listAudiences(bridge).catch(() => [] as AudienceEntry[]),
  )
  const lists = () => (audiences.error ? [] : (audiences() ?? []).filter((a) => a.mode === 'list' && a.name))

  /*
   * Edit from Unsent: the composer that opens next takes the staged entry
   * and restores its posts and who can see it
   * (text only; images and video need adding again). The core post() reads
   * the entry's id at the press, so it replaces the old entry. The id is let
   * go when the composer closes unsent, or once a send has settled.
   */
  let editing = false
  let sending = false
  let opens = 0
  /* Set up once, for this editor's compose. */
  onMount(() => {
    const t = target()
    opens++
    const editId = takeStagedOutboxEdit()
    const restore = editId ? editRestoreFor(editId) : undefined
    if (editId && !restore) clearComposerEdit()
    editing = !!restore
    const draft = composer.drafts.get(draftKey(t)) ?? ''
    setText(t.text ? (draft.trim() ? `${draft.trimEnd()} ${t.text}` : t.text) : draft)
    setLang(settings.languages.postLanguage)
    if (restore) {
      const [first, ...rest] = restore.record.posts
      setText(first?.text ?? '')
      setLabels(first?.labels ?? [])
      setMore(rest.map((p) => ({id: nanoid(), text: p.text, images: [], labels: p.labels})))
      if (recordHasMedia(restore.record)) setError(mediaDroppedText(recordHasMediaFlags(restore.record)))
    }
    const r = restore?.record
    /* The store starts this compose's defaults; this editor keeps its own copy from there. */
    void startCompose(bridge, t)
      .catch(() => undefined)
      .then(() => {
        if (r) chooseComposeVisibility({visibility: r.visibility, audience: r.audience})
        setVis(currentVisibility())
      })
    setVis(currentVisibility())
    requestAnimationFrame(() => {
      field?.focus()
      /* Started with text (Post with #tag): the cursor goes after it. */
      if (t.text && field) field.setSelectionRange(field.value.length, field.value.length)
    })
  })
  /* Posting as members of your plural system: the session lasts while an editor is open. */
  onCleanup(holdPostingSession(bridge.clients.did, bridge.clients.handle, bridge.clients.queryClient))
  onCleanup(() => {
    untrack(video)?.abortController.abort()
    if (editing && !sending) clearComposerEdit()
  })

  /* Change who can see this post: from this editor's own choice, never another editor's. */
  const choose = (change: Parameters<typeof chooseVisibility>[0]) => {
    if (composer.sending()) return
    if (change.visibility) setHid((h) => ({...h, on: false}))
    applyCompose(target(), vis())
    chooseVisibility(change)
    setVis(currentVisibility())
  }
  /* Hidden: Public underneath (so no kryphocron machinery runs), the group kept if one was chosen. */
  const chooseHidden = () => {
    if (composer.sending()) return
    applyCompose(target(), vis())
    chooseVisibility({visibility: 'public'})
    setVis(currentVisibility())
    setHid((h) => ({...h, on: true}))
  }

  /* Who can see: Public or Kryphocron, nothing else (the audience has its own menu). */
  const audienceName = (a: ComposeAudience) =>
    a.kind === 'mode' ? (STANDING.find((x) => x.mode === a.mode)?.label ?? 'Kryphocron') : a.kind === 'list' ? `List: ${lists().find((l) => l.uri === a.uri)?.name ?? 'a list'}` : 'Choose who'
  const publicName = () => (mePrivate() ? 'Private account' : 'Public')
  const visLabel = () => (isHid() ? 'Umbrae' : isKryph() ? 'Kryphocron' : publicName())
  const startAs = () => (isKryph() ? 'private' : 'public')
  const visItems = (): MenuItem[] => [
    {label: publicName(), icon: () => (mePrivate() ? <LockIcon /> : <GlobeIcon />), radio: true, checked: !isKryph() && !isHid(), onSelect: () => choose({visibility: 'public'})},
    ...(member() ? [{label: 'Kryphocron', icon: () => <LockIcon />, radio: true, checked: isKryph(), onSelect: () => choose({visibility: 'private'})} as MenuItem] : []),
    ...(umbrae() && !publicReply() ? [{label: 'Umbrae', icon: () => <EyeOffIcon />, radio: true, checked: isHid(), onSelect: chooseHidden} as MenuItem] : []),
    ...(umbrae() && publicReply()
      ? [{label: 'Quote it into Umbrae instead', icon: () => <EyeOffIcon />, onSelect: () => openComposer({quote: target().replyTo!}, composePlace(uid)?.col)} as MenuItem]
      : []),
    ...(isHid() || !member()
      ? []
      : ([
          'divider',
          settings.postingDefaults.startAs === startAs()
            ? {section: 'New posts start this way'}
            : {label: `Start new posts as ${isKryph() ? 'Kryphocron' : publicName()}`, onSelect: () => setSettings('postingDefaults', 'startAs', startAs())},
        ] as MenuItem[])),
  ]
  const hiddenGroupItems = (): MenuItem[] => [
    ...hiddenGroups().map((g): MenuItem => ({label: g.label, radio: true, checked: hid().group === g.value, onSelect: () => setHid({on: true, group: g.value})})),
    ...(communities().length
      ? [
          {section: 'Communities'} as MenuItem,
          ...communities().map((g): MenuItem => ({label: g.label, radio: true, checked: hid().group === g.value, onSelect: () => setHid({on: true, group: g.value})})),
        ]
      : []),
  ]
  const audienceItems = (): MenuItem[] => {
    const cur = audienceValue(vis().audience)
    return [
      ...STANDING.map((st): MenuItem => ({label: st.label, radio: true, checked: cur === `mode:${st.mode}`, onSelect: () => choose({audience: {kind: 'mode', mode: st.mode}})})),
      ...lists().map((l): MenuItem => ({label: `List: ${l.name}`, radio: true, checked: cur === `list:${l.uri}`, onSelect: () => choose({audience: {kind: 'list', uri: l.uri}})})),
      {label: 'New list…', icon: () => <PlusIcon />, onSelect: () => setNewAudience(true)},
      'divider',
      vis().audience.kind === 'unpicked'
        ? {section: 'Choose one to save it as your default'}
        : JSON.stringify(settings.postingDefaults.audience ?? null) === JSON.stringify(vis().audience)
          ? {section: 'This is your default audience'}
          : {label: 'Save as my default audience', onSelect: () => setSettings('postingDefaults', 'audience', vis().audience as never)},
    ]
  }
  const [newAudience, setNewAudience] = createSignal(false)

  /* Who can reply and quote, as a menu: Anyone, Nobody, or any mix of groups and lists; then quotes. Boxes stay open to tick several. */
  const [replyLists, {refetch: refetchReplyLists}] = createResource(
    () => (target().replyTo ? undefined : true),
    async () => {
      const res = await bridge.clients.appviewClient.call(app.bsky.graph.getLists, {actor: bridge.clients.did as never, limit: 100, purposes: ['curatelist']} as never)
      return (res as unknown as {lists: Array<{uri: string; name: string}>}).lists
    },
  )
  /*
   * A community post (v0.8.0): replies can be limited only to people you
   * mention or follow; followers and lists admit nobody there, so they're not
   * offered, and a choice of them is dropped when the audience becomes one.
   */
  const inCommunity = () => isHid() && !!myCommunity(hid().group)
  createEffect(() => {
    if (!inCommunity()) return
    const g = untrack(shownGate)
    if (g.mode !== 'some') return
    const kept = g.some.filter((v) => v !== 'followers' && !v.startsWith('list:'))
    if (kept.length !== g.some.length) untrack(() => setGate(kept.length ? {mode: 'some', some: kept} : {mode: 'everybody', some: []}))
  })
  const gateItems = (): MenuItem[] => {
    const g = shownGate()
    const q = quotes() ?? defaultGate().quotes
    const has = (v: string) => g.mode === 'some' && g.some.includes(v)
    const group = (value: string, label: string): MenuItem => ({label, checked: has(value), keepOpen: true, onSelect: () => setGate(toggleReplyGroup(g, value, !has(value)))})
    return [
      {section: 'Who can reply'},
      {label: 'Anyone', radio: true, checked: g.mode === 'everybody', keepOpen: true, onSelect: () => setGate({mode: 'everybody', some: []})},
      {label: 'Nobody', radio: true, checked: g.mode === 'nobody', keepOpen: true, onSelect: () => setGate({mode: 'nobody', some: []})},
      {section: 'Or only these'},
      ...(inCommunity() ? [] : [group('followers', 'Your followers')]),
      group('following', 'People you follow'),
      group('mention', 'People you mention'),
      ...(inCommunity()
        ? []
        : isHid()
        ? hiddenLists()
            .filter((l) => l.list.purpose === 'curate' || l.list.purpose === 'reference')
            .map((l) => group(`list:${hiddenListViewUri(l)}`, `Umbrae list: ${l.list.name}`))
        : [
            ...(replyLists.error ? [] : (replyLists() ?? [])).map((l) => group(`list:${l.uri}`, `List: ${l.name}`)),
            {label: 'New reply list…', icon: () => <PlusIcon />, onSelect: () => setNewReplyList(true)} as MenuItem,
          ]),
      'divider',
      {label: 'Allow quote posts', checked: q, keepOpen: true, onSelect: () => setQuotes(!q)},
      /* Defaults are public settings: an Umbrae post's choice (its lists) is never saved there. */
      ...(isHid()
        ? []
        : (['divider', isDefaultGate() ? {section: 'These are your defaults'} : {label: 'Save as my defaults', onSelect: saveGateDefaults}] as MenuItem[])),
    ]
  }
  const [newReplyList, setNewReplyList] = createSignal(false)
  const isDefaultGate = () => {
    const d = defaultGate()
    const g = gate() ?? d.reply
    const sameReply = JSON.stringify(allowFrom(g)) === JSON.stringify(allowFrom(d.reply))
    return sameReply && (quotes() ?? d.quotes) === d.quotes
  }
  const saveGateDefaults = () => {
    const next = {
      threadgateAllowRules: threadgateAllowUISettingToAllowRecordValue(allowFrom(gate() ?? defaultGate().reply) as never) as never,
      postgateEmbeddingRules: ((quotes() ?? defaultGate().quotes) ? [] : [{$type: QUOTES_DISABLED}]) as never,
    }
    void changeAccountPrefs(
      (p) => ({...p, postInteractionSettings: next}),
      (pds) => pds.call(setPostInteractionSettings, next),
    ).then(
      () => showDraftNote('Saved as your defaults'),
      () => setError('Couldn’t save your defaults. Please try again.'),
    )
  }

  const send = (e: SubmitEvent) => {
    e.preventDefault()
    const t = target()
    if (composer.sending()) return
    if (!canSend()) {
      const why = blockReason()
      if (why) {
        /* Cleared first, so pressing again says it again. */
        setError(undefined)
        setReasonShown(why)
        queueMicrotask(() => setError(why))
      }
      return
    }
    const attached = images()
    if (isKryph() && vis().audience.kind === 'unpicked') {
      setError('Choose who can see this post.')
      return
    }
    if (isHid() && !hiddenLocked() && !hid().group) {
      setError('Choose the group this post is for.')
      return
    }
    const c = bridge.clients
    /* the shared store gets this editor's compose, and nothing else may change it until this send is through. */
    applyCompose(t, vis(), isHid() ? {on: true, group: hiddenLocked() ? undefined : hid().group, feeds: hiddenLocked() ? undefined : chosenFeeds()} : undefined)
    composer.setSending(true)
    sending = true
    const wasEditing = editing
    const atOpen = opens
    editing = false
    /* A draft that was posted is deleted. */
    const postedDraft = draftId()
    /*
     * The editor closes as the send starts; who it's posted from and as
     * (the account, its members) must outlast it until post() has read
     * them, or the post goes out as the signed-in account with no one named.
     */
    const releasePosting = holdPostingSession(c.did, c.handle, c.queryClient)
    void submitCompose(
      {
        clients: {did: c.did, appviewClient: c.appviewClient},
        canKryphocron: member(),
        composeIsKryphocron: () => currentVisibility().visibility === 'private',
        send: (target: Target, body: string) => {
          /* The compose store carries the content warning and image spoiler flags into post(). */
          replaceComposeSpoilers(EMPTY_COMPOSE_SPOILERS)
          if (cw() !== undefined) setContentWarning(firstId(), cw()!)
          for (const id of spoilered()) setImageSpoiler(id, true)
          const imageLabels = labels()
          /* Who it's posted as, read before it's sent (as post() reads it): the front follows after. */
          const chosen = fronterChoice(c.queryClient, c.did)
          /* Everyone deselected here (not just not loaded yet): the front clears too, so the next post doesn't pick them again. */
          const cleared = !chosen.length && postingState().touched && postingState().did === c.did
          /* From a system account, its own front follows inside the send; this account's front isn't touched. */
          const fromOther = asOther()
          return coreSend(bridge, target, body, (s) => composer.setState(s), attached, {
            firstId: firstId(),
            firstLabels: attached.length ? imageLabels : [],
            firstGif: gif(),
            firstCarousel: asCarousel(),
            firstVideo: videoDone() ? video() : undefined,
            /* The link card shown is the one sent: none while it's still being read, or after its ✕. */
            firstLink: linkPreview()?.url,
            more: more().map((p) => ({...p, labels: p.images.length ? imageLabels : []})),
            /* An Umbrae post always sends its effective choice, so a default naming a public list never reaches it. */
            threadgate: t.replyTo || (!gate() && !isHid()) ? undefined : (allowFrom(shownGate()) as unknown[]),
            quotes: t.replyTo ? undefined : quotes(),
            langs: lang() ? lang().split(',').filter(Boolean) : undefined,
            poll: poll(),
            pollInline: isHid() || isKryph(),
          }).then((uris) => {
            if (!fromOther) void frontAfterPost({did: c.did, pdsClient: c.pdsClient, queryClient: c.queryClient}, uris[0], chosen, cleared).catch(() => showError('Posted, but who’s fronting couldn’t be updated.'))
            return uris
          })
        },
      },
      t,
      text(),
      uid,
      {stay: !openNewColumn()},
    )
      .then((ok) => {
        if (ok && postedDraft) void deleteDraft(bridge, postedDraft).catch(() => {})
      })
      .finally(() => {
        releasePosting()
        composer.setSending(false)
        /* Only if no other composer has opened since (it took its own edit). */
        if (wasEditing && opens === atOpen) clearComposerEdit()
      })
  }

  const title = () => {
    const t = target()
    if (t?.replyTo) return `Reply to ${displayName(t.replyTo.author)}`
    if (t?.quote) return `Quote ${displayName(t.quote.author)}`
    return 'New post'
  }

  /* Leaving: the text is kept as a draft for that post, and this editor closes. */
  const close = () => {
    endCompose()
    closeCompose(uid)
  }
  /*
   * Closing with something written asks first:
   * save it as a draft, keep editing, or discard it. A saved draft that
   * hasn't changed since closes without asking.
   */
  const [confirmClose, setConfirmClose] = createSignal(false)
  const hasContent = () => !!text().trim() || images().length > 0 || !!gif() || !!video() || more().some((p) => p.text.trim() || p.images.length || p.gif)
  const dirty = () => !draftId() || snapshot() !== JSON.stringify(draftPosts())
  const cancel = () => {
    if (hasContent() && dirty()) return setConfirmClose(true)
    composer.drafts.delete(draftKey(target()))
    close()
  }
  const discard = () => {
    setConfirmClose(false)
    composer.drafts.delete(draftKey(target()))
    close()
  }
  const saveAndClose = () =>
    void doSaveDraft().then((ok) => {
      if (!ok) return
      setConfirmClose(false)
      composer.drafts.delete(draftKey(target()))
      close()
    })

  /* Bold, italic, underline or strikethrough on the selected text, as text the post itself carries (lib/text-style.ts). */
  const applyStyle = (ta: HTMLTextAreaElement, style: TextStyle) =>
    replaceText(ta, styleSelection(ta.value, ta.selectionStart, ta.selectionEnd, style))
  /* Fancy letters on the selection, or on all of this post's text when nothing's selected. */
  const applyAlphabet = (ta: HTMLTextAreaElement, alphabet: Alphabet | 'plain') => {
    const all = ta.selectionStart === ta.selectionEnd
    const a = all ? 0 : ta.selectionStart
    const b = all ? ta.value.length : ta.selectionEnd
    const part = ta.value.slice(a, b)
    const styled = alphabet === 'plain' ? plainLetters(part) : toAlphabet(part, alphabet)
    replaceText(ta, {value: ta.value.slice(0, a) + styled + ta.value.slice(b), start: a, end: a + styled.length})
  }
  const fancyItems = (): MenuItem[] => {
    const f = () => activeField ?? field!
    return [
      ...ALPHABETS.map((al) => ({label: `${al.sample}  (${al.label})`, onSelect: () => applyAlphabet(f(), al.id)})),
      'divider',
      {label: 'Plain letters', onSelect: () => applyAlphabet(f(), 'plain')},
    ]
  }
  /* A right-click on selected post text offers the four styles. */
  const styleMenu = (el: HTMLTextAreaElement) =>
    onCleanup(
      provideContextMenu(el, (x, y) =>
        el.selectionStart !== el.selectionEnd &&
        openContextMenu({
          x,
          y,
          from: el,
          label: 'Text style',
          items: [
            ...STYLES.map((st): MenuItem => ({label: `${STYLE_LABEL[st]}  (${STYLE_KEYS[st]})`, onSelect: () => applyStyle(el, st)})),
            'divider',
            ...ALPHABETS.map((al): MenuItem => ({label: `${al.sample}  (${al.label})`, onSelect: () => applyAlphabet(el, al.id)})),
            {label: 'Plain letters', onSelect: () => applyAlphabet(el, 'plain')},
          ],
        }),
      ),
    )

  /* Where a drag let go: another place in a compose column, or any other column (this post then gets a column of its own there). */
  const dropAt = (to: number, _x: number, y: number) => {
    const slot = deckSlots()[to]
    if (!slot) return
    if (slot.kind === 'compose') {
      const others = [...document.querySelectorAll<HTMLElement>(`[data-box-id="${slot.id}"] .compose-stack > [data-compose-id]`)].filter(
        (li) => li.dataset.composeId !== uid,
      )
      moveCompose(uid, slot.id, others.filter((li) => {
        const r = li.getBoundingClientRect()
        return r.top + r.height / 2 < y
      }).length)
    } else moveCompose(uid, insertComposeColumn(to), 0)
  }
  /* The same moves for the keyboard (and touch). */
  const moveMenu = (): MenuItem[] => {
    const items = moveItems()
    return items.some((i) => i !== 'divider' && !('hidden' in i && i.hidden)) ? items : [{section: 'Drag to move it to another column'}]
  }
  const moveItems = (): MenuItem[] => {
    const p = composePlace(uid)
    if (!p) return []
    const colAt = deckSlots().findIndex((s) => s.id === p.col)
    return [
      {label: 'Move up', hidden: p.index === 0, onSelect: () => moveCompose(uid, p.col, p.index - 1)},
      {label: 'Move down', hidden: p.index >= p.count - 1, onSelect: () => moveCompose(uid, p.col, p.index + 1)},
      {label: 'Move to a column of its own', hidden: p.count < 2, onSelect: () => moveCompose(uid, insertComposeColumn(colAt + 1), 0)},
    ]
  }

  const t = target
  /* The ring around the count fills as the post does; it turns red past the limit. */
  const onlyMedia = () => !images().length && !gif() && !video()
  /* What the post being written holds, for the toolbar. */
  const activeImages = () => activeMore()?.images ?? images()
  const activeOnlyMedia = () => {
    const p = activeMore()
    return p ? !p.images.length && !p.gif : onlyMedia()
  }
  const canAddPictures = () => {
    const p = activeMore()
    return p ? p.images.length < MAX_IMAGES && !p.gif : images().length < MAX_IMAGES && !gif() && !video()
  }
  /* Which post the toolbar works on, said with it and shown on the post. */
  const activeN = () => {
    const at = more().findIndex((x) => x.id === activePost())
    return at < 0 ? 1 : at + 2
  }
  const activeFieldEl = () => (activePost() ? (document.getElementById(`compose-more-${activePost()}`) as HTMLTextAreaElement | null) : null) ?? field
  return (
          <form
            onSubmit={send}
            class="composer-form cmp"
            data-has-content={hasContent() && dirty() ? '' : undefined}
            aria-labelledby={`${uid}-compose-title`}
            onKeyDown={(e) => {
              /* Cmd or Ctrl + Enter posts. */
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                e.currentTarget.requestSubmit()
                return
              }
              /* Ctrl+B, I, U, Shift+X style the selected post text. */
              const style = styleForKey(e)
              const ta = e.target as HTMLElement
              if (style && ta instanceof HTMLTextAreaElement && ta.dataset.styleMenu !== undefined) {
                e.preventDefault()
                applyStyle(ta, style)
              }
            }}
          >
            <div class="cmp-head">
              {/* The handle: drag to move this editor within the column or onto another; press it for the same moves from the keyboard. */}
              <h2 id={`${uid}-compose-title`} class="sr">
                {title()}
              </h2>
              <Menu label={`Move ${title()}`} class="hdr-menu cmp-grip" onDragStart={(e) => startDrag(e, {drop: dropAt}, title())} button={<GripIcon />} items={moveMenu()} />
              <span class="cmp-spacer" />
              <Show when={draftNote()}>
                <span class="cmp-note">
                  {draftNote()}
                </span>
              </Show>
              {/* Who can see it and who can interact: wraps onto a second line in a narrow column, keeping Drafts and Cancel in place. */}
              <div class="cmp-audience">
              {/* A reply to (or quote of) a hidden post: Hidden, in that post's group, and nothing to change. */}
              <Show when={hiddenLocked()}>
                <span class="hdr-dd hdr-static" title="Umbrae, in the same group as the post it answers">
                  <EyeOffIcon />
                  <span class="hdr-dd-name" aria-hidden="true">
                    Umbrae
                  </span>
                  <span class="sr">Who can see: Umbrae, the same group as the post it answers</span>
                </span>
              </Show>
              {/* A reply to (or quote of) a post inside a Private account: for the people it lets in, and nothing to change. */}
              <Show when={privateLocked()}>
                <span class="hdr-dd hdr-static" title="Private account, as the post it answers">
                  <LockIcon />
                  <span class="hdr-dd-name" aria-hidden="true">
                    Private account
                  </span>
                  <span class="sr">
                    Who can see: the people {privateOwner() ? `@${privateOwner()!.handle}` : 'its owner'} lets see their Private account, as the post it answers
                  </span>
                </span>
              </Show>
              {/* Who can see it: Public, Kryphocron with its audience (members only), or Hidden with its group (where Umbrae is on). */}
              <Show when={(member() || umbrae()) && !hiddenLocked() && !privateLocked()}>
                <Show
                  when={!vis().locked}
                  fallback={
                    <span class="hdr-dd hdr-static" title="Kryphocron, as the post you’re replying to">
                      <LockIcon />
                      <span class="hdr-dd-name" aria-hidden="true">
                        Kryphocron
                      </span>
                      <span class="sr">Who can see: Kryphocron, as the post you’re replying to</span>
                    </span>
                  }
                >
                  <Menu
                    label={`Who can see: ${visLabel()}`}
                    class="hdr-menu"
                    button={
                      <span class="hdr-dd" title={`Who can see: ${visLabel()}`}>
                        <Show when={isHid()} fallback={<Show when={isKryph() || mePrivate()} fallback={<GlobeIcon />}><LockIcon /></Show>}>
                          <EyeOffIcon />
                        </Show>
                        {/* Spelled out beside its icon (the Menu names it for screen readers). */}
                        <span class="hdr-dd-name" aria-hidden="true">
                          {visLabel()}
                        </span>
                        <ChevronDownIcon />
                      </span>
                    }
                    items={visItems()}
                  />
                  {/* A hidden post's group: its own menu. */}
                  <Show when={isHid()}>
                    <Menu
                      label={`Group: ${hiddenGroupName()}`}
                      class="hdr-menu"
                      button={
                        <span class="hdr-dd hdr-text" classList={{warn: !hid().group}} title={`Group: ${hiddenGroupName()}`}>
                          <span>{hiddenGroupName()}</span>
                          <ChevronDownIcon />
                        </span>
                      }
                      items={hiddenGroupItems()}
                    />
                  </Show>
                  {/* A community post's feeds: its own menu, when you can send to any. */}
                  <Show when={isHid() && feedChoices().length}>
                    <Menu
                      label={`Feeds: ${chosenFeeds().length ? chosenFeeds().length + ' chosen' : 'none'}`}
                      class="hdr-menu"
                      button={
                        <span class="hdr-dd hdr-text" title="Community feeds">
                          <span>{feedsLabel()}</span>
                          <ChevronDownIcon />
                        </span>
                      }
                      items={feedItems()}
                    />
                  </Show>
                  {/* A kryphocron post's audience: its own menu. */}
                  <Show when={isKryph()}>
                    <Menu
                      label={`Audience: ${audienceName(vis().audience)}`}
                      class="hdr-menu"
                      button={
                        <span class="hdr-dd hdr-text" classList={{warn: vis().audience.kind === 'unpicked'}} title={`Audience: ${audienceName(vis().audience)}`}>
                          <span>{audienceName(vis().audience)}</span>
                          <ChevronDownIcon />
                        </span>
                      }
                      items={audienceItems()}
                    />
                  </Show>
                </Show>
              </Show>
              {/* Who can reply and quote: new posts, Umbrae ones too, but not Only me (no one else can reply there). */}
              <Show when={!t().replyTo && !(isHid() && !hiddenLocked() && hid().group === ONLY_ME)}>
                <Menu
                  label={`Who can interact: ${gateLabel()}`}
                  class="hdr-menu"
                  button={
                    <span class="hdr-dd" title={gateLabel()}>
                      <PeopleIcon />
                      <ChevronDownIcon />
                    </span>
                  }
                  items={gateItems()}
                />
              </Show>
              </div>
              <button type="button" class="cmp-link" onClick={openDrafts}>
                Drafts
              </button>
              <button type="button" class="tool cmp-close" aria-label={`Cancel ${title()}`} title="Cancel" onClick={cancel}>
                <CloseIcon />
              </button>
            </div>
            <Show when={t().replyTo}>
              {(p) => {
                /* The reply-to line: who wrote it (its fronters, if any) and their pronouns. */
                const fronters = usePostFronters(
                  () => p().author.did,
                  () => p().record,
                )
                return (
                <blockquote class="composer-parent">
                  <ComposeExpand label={`@${p().author.handle}'s post`}>
                  <span class="composer-parent-name">
                    <Show when={fronters()}>
                      {(f) => (
                        <>
                          <FronterNames fronters={f()} />
                          <span class="sr">{fronterLabel(f(), p().author)}</span>{' '}
                        </>
                      )}
                    </Show>
                    @{p().author.handle}
                    <AuthorPronouns did={p().author.did} fallback={(p().author as {pronouns?: string}).pronouns} fronters={fronters()} />
                  </span>
                  <RichText text={p().record.text} class="composer-parent-text" inline marks />
                  {/* Its pictures (tap one to see it whole), GIF, video, link card or the post it quotes, as the post shows them. */}
                  <Show when={p().embed}>
                    {(e) => {
                      const mod = createMemo(() => moderatePostView(p(), 'list'))
                      return <Embed embed={e()} record={p().record} author={p().author.handle} blurMedia={mod().blurMedia} mediaReasons={mod().reasons} mediaNoOverride={mod().noOverride} depth={1} />
                    }}
                  </Show>
                  </ComposeExpand>
                </blockquote>
                )
              }}
              
            </Show>
            <div class="cmp-post" classList={{'cmp-active': more().length > 0 && !activePost()}}>
              <Show
                when={postingMembers().length > 0 || systemRows().length > 0 ? me() : undefined}
                fallback={
                  <span class="cmp-avatar">
                    <Show when={me()} fallback={<span class="avatar" style={{width: '40px', height: '40px'}} aria-hidden="true" />}>
                      {(p) => <Avatar profile={p()} size={40} noCard />}
                    </Show>
                  </span>
                }
              >
                {(p) => (
                  /* A plural system's picture is a menu: which members this is posted as. */
                  <Menu
                    label={postingLabel()}
                    class="cmp-avatar cmp-posting"
                    button={
                      <span class="cmp-posting-btn">
                        <Avatar profile={asOther() ? {did: postingDid(), handle: postingHandle(), avatar: postingRow()?.avatar} : p()} size={40} noCard image={postingImage()} />
                        <Show when={chosenMembers().length > 1}>
                          <span class="cmp-posting-count" aria-hidden="true">
                            {chosenMembers().length}
                          </span>
                        </Show>
                      </span>
                    }
                    items={postingItems()}
                  />
                )}
              </Show>
              <div class="cmp-post-body" onPaste={notePaste}>
                <label for={`${uid}-compose-text`} class="sr">
                  {t().replyTo ? 'Your reply' : 'Your post'}
                </label>
                <ComposeField
                  id={`${uid}-compose-text`}
                  ref={(el) => {
                    field = el
                    styleMenu(el)
                  }}
                  value={text()}
                  onInput={setText}
                  /* The post being written reads large; the thread's others go small. */
                  small={!!activeMore()}
                  onFocus={(el) => {
                    activeField = el
                    setActivePost(undefined)
                  }}
                  limit={MAX_GRAPHEMES}
                  placeholder={t().replyTo ? 'Write your reply' : 'What’s up?'}
                  describedBy={error() ? `${uid}-compose-error ${uid}-compose-count` : `${uid}-compose-count`}
                  invalid={left() < 0}
                  onFiles={takeFiles}
                />
                <Show when={images().length}>
                  {/*
                   * The pictures in a row, each with its alt text pill, a
                   * spoiler switch and remove. Alt text is written in one
                   * panel under the row, opened from a picture's pill.
                   */}
                  <ul
                    class="cmp-pics"
                    classList={{carousel: asCarousel()}}
                    data-count={images().length}
                    aria-label={`Attached images, ${images().length} of ${MAX_IMAGES}${asCarousel() ? ', as a carousel' : ''}`}
                    onPointerDown={(e) => asCarousel() && dragScroll(e, e.currentTarget)}
                    onDragStart={(e) => e.preventDefault()}
                  >
                    <For each={images()}>
                      {(img, i) => {
                        const hasAlt = () => !!img.alt.trim()
                        /* "image 1, beach.jpg" until it has alt text, so pictures can be told apart. */
                        const named = () => {
                          const file = fileNames.get(img.source.id)
                          return !hasAlt() && file ? `image ${i() + 1}, ${file}` : `image ${i() + 1}`
                        }
                        const open = () => altFor() === img.source.id
                        const ratio = () => (img.source.width && img.source.height ? `${img.source.width} / ${img.source.height}` : '4 / 3')
                        return (
                          <li class="cmp-pic" classList={{spoilered: spoilered().has(img.source.id), editing: open()}} style={images().length === 1 || asCarousel() ? {'aspect-ratio': ratio()} : undefined}>
                            <img src={img.source.path} alt="" draggable={false} />
                            <button
                              type="button"
                              class="cmp-pic-alt"
                              classList={{done: hasAlt()}}
                              id={`${uid}-alt-btn-${img.source.id}`}
                              aria-expanded={open()}
                              aria-controls={`${uid}-alt-panel`}
                              aria-label={hasAlt() ? `Edit alt text for ${named()}` : `Add alt text to ${named()}`}
                              onClick={() => setAltFor(open() ? undefined : img.source.id)}
                            >
                              <Show when={hasAlt()} fallback={<><PlusIcon /> ALT</>}>
                                ALT <span aria-hidden="true">✓</span>
                              </Show>
                            </button>
                            <div class="cmp-pic-tools">
                              <button
                                type="button"
                                class="cmp-pic-btn"
                                aria-pressed={spoilered().has(img.source.id)}
                                aria-label={`Spoiler: ${named()}`}
                                title={spoilered().has(img.source.id) ? 'Spoiler (on)' : 'Mark as spoiler'}
                                onClick={() => setSpoilered((s) => (s.has(img.source.id) ? s.delete(img.source.id) : s.add(img.source.id), s))}
                              >
                                <EyeOffIcon />
                              </button>
                              <button
                                type="button"
                                class="cmp-pic-btn"
                                aria-label={`Remove ${named()}`}
                                title="Remove"
                                onClick={(e) => {
                                  /* Focus goes to the next picture's (or the one before's) alt text button, else the text box. */
                                  focusAfter([neighbourOf(e.currentTarget.closest('li'), '.cmp-pic-alt'), field])
                                  if (open()) setAltFor(undefined)
                                  removeImage(img.source.id)
                                }}
                              >
                                <CloseIcon />
                              </button>
                            </div>
                            <Show when={spoilered().has(img.source.id)}>
                              <span class="cmp-pic-flag" aria-hidden="true">
                                Spoiler
                              </span>
                            </Show>
                          </li>
                        )
                      }}
                    </For>
                  </ul>
                  {/* Keyed by the picture's id, not its record: typing replaces the record, and a new panel would lose the cursor. */}
                  <Show when={images().some((im) => im.source.id === altFor()) ? altFor() : undefined} keyed>
                    {(picId) => {
                      const found = () => images().find((im) => im.source.id === picId)
                      const img = {
                        source: found()!.source,
                        get alt() {
                          return found()?.alt ?? ''
                        },
                      }
                      const n = () => images().findIndex((im) => im.source.id === img.source.id) + 1
                      const close = () => {
                        const id = img.source.id
                        setAltFor(undefined)
                        document.getElementById(`${uid}-alt-btn-${id}`)?.focus()
                      }
                      return (
                        <div
                          id={`${uid}-alt-panel`}
                          class="cmp-alt-panel"
                          role="group"
                          aria-label={`Alt text for image ${n()}`}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault()
                              e.stopPropagation()
                              close()
                            }
                          }}
                        >
                          <img class="cmp-alt-thumb" src={img.source.path} alt="" />
                          <div class="cmp-alt-main">
                            <div class="cmp-alt-head">
                              <label for={`${uid}-alt-text`}>Alt text for image {n()}</label>
                              <span id={`${uid}-alt-count`} class="ep-count" classList={{over: img.alt.length > MAX_ALT}}>
                                {img.alt.length}/{MAX_ALT}
                                <span class="sr"> characters</span>
                              </span>
                            </div>
                            <textarea
                              id={`${uid}-alt-text`}
                              ref={(el) => requestAnimationFrame(() => el.focus())}
                              class="cmp-alt-input"
                              rows={3}
                              value={img.alt}
                              aria-invalid={img.alt.length > MAX_ALT}
                              aria-describedby={img.alt.length > MAX_ALT ? `${uid}-alt-count ${uid}-alt-over` : `${uid}-alt-count`}
                              placeholder="Describe the image for people who can’t see it"
                              onInput={(e) => setAlt(img.source.id, e.currentTarget.value)}
                            />
                            <Show when={img.alt.length > MAX_ALT}>
                              <p id={`${uid}-alt-over`} class="error">
                                Alt text is too long: {img.alt.length - MAX_ALT} over {MAX_ALT} characters.
                              </p>
                            </Show>
                            <div class="cmp-alt-foot">
                              <button type="button" class="btn primary" onClick={close}>
                                Done
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    }}
                  </Show>
                  <Show when={!altFor() && images().some((im) => !im.alt.trim())}>
                    <p class="cmp-alt-note">
                      <span class="cmp-alt-note-i" aria-hidden="true">
                        i
                      </span>
                      {settings.requireAltText
                        ? 'Add alt text to every image to post: it describes images for blind and low-vision people.'
                        : 'Alt text describes images for blind and low-vision people, and gives everyone context.'}
                    </p>
                  </Show>
                </Show>
                <Show when={gif()}>
                  {(g) => {
                    /* Laid out as a picture is: large and moving, its GIF tag and an ALT button that opens the same alt text panel. */
                    const hasAlt = () => !!g().alt.trim()
                    const dims = () => g().gif.media_formats.gif.dims
                    const closeAlt = () => {
                      setGifAltOpen(false)
                      document.getElementById(`${uid}-alt-btn-gif`)?.focus()
                    }
                    return (
                      <>
                        <ul class="cmp-pics" data-count="1" aria-label="Attached GIF" onFocusIn={() => setGifLive(true)} onFocusOut={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setGifLive(false)}>
                          <li class="cmp-pic cmp-pic-gif" classList={{editing: gifAltOpen()}} style={{'aspect-ratio': `${dims()[0]} / ${dims()[1]}`}} onPointerEnter={() => setGifLive(true)} onPointerLeave={() => setGifLive(false)}>
                            <img src={gifPreviewUrl(gifStill() && !gifLive() ? (g().gif.media_formats.preview?.url ?? g().gif.media_formats.tinygif.url) : g().gif.media_formats.gif.url)} alt="" draggable={false} />
                            {/* At the bottom left, where it's looked for: the GIF tag, then the ALT button beside it. */}
                            <div class="cmp-pic-corner">
                            <span class="gif-badge cmp-pic-gif-badge" aria-hidden="true">
                              GIF
                            </span>
                            <button
                              type="button"
                              class="cmp-pic-alt"
                              classList={{done: hasAlt()}}
                              id={`${uid}-alt-btn-gif`}
                              aria-expanded={gifAltOpen()}
                              aria-controls={`${uid}-alt-panel-gif`}
                              aria-label={hasAlt() ? 'Edit alt text for the GIF' : 'Add alt text to the GIF'}
                              onClick={() => setGifAltOpen((v) => !v)}
                            >
                              <Show when={hasAlt()} fallback={<><PlusIcon /> ALT</>}>
                                ALT <span aria-hidden="true">✓</span>
                              </Show>
                            </button>
                            </div>
                            <div class="cmp-pic-tools">
                              <button
                                type="button"
                                class="cmp-pic-btn"
                                aria-label="Remove GIF"
                                title="Remove"
                                onClick={() => {
                                  focusAfter([`#${uid}-add-gif`, field])
                                  setGifAltOpen(false)
                                  setGif(undefined)
                                }}
                              >
                                <CloseIcon />
                              </button>
                            </div>
                          </li>
                        </ul>
                        <Show when={gifAltOpen()}>
                          <div
                            id={`${uid}-alt-panel-gif`}
                            class="cmp-alt-panel"
                            role="group"
                            aria-label="Alt text for the GIF"
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.preventDefault()
                                e.stopPropagation()
                                closeAlt()
                              }
                            }}
                          >
                            <img class="cmp-alt-thumb" src={gifPreviewUrl(g().gif.media_formats.tinygif.url)} alt="" />
                            <div class="cmp-alt-main">
                              <div class="cmp-alt-head">
                                <label for={`${uid}-alt-gif`}>Alt text for the GIF</label>
                                <span id={`${uid}-alt-gif-count`} class="ep-count" classList={{over: g().alt.length > MAX_ALT}}>
                                  {g().alt.length}/{MAX_ALT}
                                  <span class="sr"> characters</span>
                                </span>
                              </div>
                              <textarea
                                id={`${uid}-alt-gif`}
                                ref={(el) => requestAnimationFrame(() => el.focus())}
                                class="cmp-alt-input"
                                rows={3}
                                maxLength={MAX_ALT}
                                value={g().alt}
                                placeholder="Describe the GIF for people who can’t see it"
                                aria-describedby={`${uid}-alt-gif-count ${uid}-alt-gif-hint`}
                                onInput={(e) => {
                                  const alt = e.currentTarget.value
                                  setGif((cur) => (cur ? {...cur, alt} : cur))
                                }}
                              />
                              <p id={`${uid}-alt-gif-hint`} class="gif-card-hint">
                                <Show when={suggestedAlt(g().gif) && g().alt === suggestedAlt(g().gif)} fallback="In your own words is best.">
                                  Filled in from the GIF’s own description. Post it as it is, or put it in your own words.
                                </Show>
                              </p>
                              <div class="cmp-alt-foot">
                                <Show when={suggestedAlt(g().gif) && g().alt !== suggestedAlt(g().gif)}>
                                  <button type="button" class="linklike gif-card-reset" onClick={() => setGif((cur) => (cur ? {...cur, alt: suggestedAlt(cur.gif)} : cur))}>
                                    Use the suggested description
                                  </button>
                                </Show>
                                <button type="button" class="btn primary" onClick={closeAlt}>
                                  Done
                                </button>
                              </div>
                            </div>
                          </div>
                        </Show>
                        <Show when={!gifAltOpen() && !hasAlt()}>
                          <p class="cmp-alt-note">
                            <span class="cmp-alt-note-i" aria-hidden="true">
                              i
                            </span>
                            Alt text describes the GIF for blind and low-vision people, and gives everyone context.
                          </p>
                        </Show>
                      </>
                    )
                  }}
                </Show>
                <Show when={video()}>
                  {(v) => (
                    <div class="compose-image compose-video">
                      <div class="cmp-thumb">
                        {/* Its own memo: setting a video's src, even to the same address, reloads it, so typing alt text made it flicker. */}
                        <video src={videoSrc()} muted playsinline preload="metadata" aria-hidden="true" />
                        <button
                          type="button"
                          class="cmp-thumb-x"
                          aria-label="Remove video"
                          onClick={() => {
                            focusAfter(field)
                            removeVideo()
                          }}
                        >
                          <CloseIcon />
                        </button>
                      </div>
                      {/* Not a live region: each step (not each percent) is said aloud as it starts (videoPhase). */}
                      <p class="muted cmp-video-status">{videoStatus()}</p>
                      <Show when={v().status === 'compressing' || v().status === 'uploading'}>
                        <progress max="1" value={v().progress} aria-label={videoStatus()} />
                      </Show>
                      <label for={`${uid}-alt-video`} class="compose-alt-label">
                        Alt text for the video
                      </label>
                      <textarea
                        id={`${uid}-alt-video`}
                        rows={2}
                        maxLength={2000}
                        value={v().altText}
                        placeholder="Describe the video for people who can’t see it"
                        onInput={(e) => {
                          const altText = e.currentTarget.value
                          setVideo((cur) => (cur ? videoReducer(cur, {type: 'update_alt_text', altText, signal: cur.abortController.signal}) : cur))
                        }}
                      />
                    </div>
                  )}
                </Show>
                {/* The link card, as the post will show it, with its ✕. */}
                <Show when={linkCardUrl() && linkCard.loading}>
                  <p class="muted cmp-link-reading">Reading the link…</p>
                </Show>
                <Show when={linkPreview()}>
                  {(lp) => (
                    <div class="cmp-link-card" classList={{'cmp-link-quote': !!lp().post}} role="group" aria-label={lp().post ? 'Quoted post' : 'Link card'}>
                      <Show
                        when={lp().post}
                        fallback={
                          <div class="external" classList={{poster: !!imdbIdOf(lp().url)}}>
                            <Show when={lp().thumb}>
                              <img src={lp().thumb} alt="" />
                            </Show>
                            <span class="external-body">
                              <span class="external-host">{linkHost(lp().url)}</span>
                              <span class="external-title">{lp().title}</span>
                              <Show when={lp().description}>
                                <span class="external-desc">{lp().description}</span>
                              </Show>
                            </span>
                          </div>
                        }
                      >
                        {(post) => <ComposeQuote post={post()} />}
                      </Show>
                      <button
                        type="button"
                        class="cmp-thumb-x"
                        aria-label={lp().post ? 'Remove quote' : 'Remove link card'}
                        onClick={() => {
                          focusAfter(field)
                          dismissLink(lp().url)
                        }}
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  )}
                </Show>
                <Show when={cw() !== undefined}>
                  <div class="cmp-cw">
                    <label for={`${uid}-compose-cw`} class="compose-alt-label">
                      Content warning
                    </label>
                    <input
                      id={`${uid}-compose-cw`}
                      class="input"
                      maxLength={100}
                      placeholder="What should readers know first?"
                      value={cw()}
                      onInput={(e) => setCw(e.currentTarget.value)}
                    />
                  </div>
                </Show>
                <Show when={t().quote}>
                  {(q) => <ComposeQuote post={q()} />}
                </Show>
                {/* Everything that belongs to the first post sits under it, as each later post's does: its picture layout, then its poll. */}
                {/* From 2 pictures, a grid (Gallery) or a carousel; past 4 it can only be a carousel. */}
                <Show when={images().length >= 2}>
                  <div class="cmp-pills">
                    <label class="sr" for={`${uid}-compose-layout`}>
                      Image layout
                    </label>
                    <select
                      id={`${uid}-compose-layout`}
                      class="cmp-pill pill-select"
                      value={asCarousel() ? 'carousel' : 'gallery'}
                      onChange={(e) => setCarousel(e.currentTarget.value === 'carousel')}
                    >
                      <option value="gallery" disabled={images().length > GRID_MAX_IMAGES}>
                        {images().length > GRID_MAX_IMAGES ? `Gallery (up to ${GRID_MAX_IMAGES} images)` : 'Gallery'}
                      </option>
                      <option value="carousel">Carousel</option>
                    </select>
                  </div>
                </Show>
                <Show when={poll()}>
                  {(pl) => <PollFields poll={pl()} idBase={`${uid}-poll`} onChange={setPoll} withPost={isHid() || isKryph()} />}
                </Show>
                <div class="cmp-tools-slot" id={`${uid}-tools-first`} />
                {/* The first post's count sits under it, as each later post's does, so a single post and a thread look the same. */}
                <div class="cmp-more-foot">
                    <CharRing id={`${uid}-compose-count`} left={left()} limit={MAX_GRAPHEMES} post={more().length ? 1 : undefined} />
                    <Show when={more().length}>
                      <span class="cmp-thread-n">
                        <span aria-hidden="true">1/{more().length + 1}</span>
                        <span class="sr">Post 1 of {more().length + 1}</span>
                      </span>
                    </Show>
                    <button type="button" class="tool cmp-add-here" aria-label="Add a post after post 1" title="Add a post after this one" onClick={() => addPostAfter()}>
                      <PlusIcon />
                    </button>
                    {/* The first post can't be deleted: its place is kept so the +s line up. */}
                    <span class="cmp-link cmp-foot-spacer" aria-hidden="true">
                      Delete
                    </span>
                  </div>
              </div>
            </div>
            <Index each={more()}>
              {(p, i) => (
                <div class="cmp-post cmp-more" classList={{'cmp-active': activePost() === p().id}} role="group" aria-label={`Post ${i + 2} of the thread`}>
                  <span class="cmp-avatar cmp-avatar-small">
                    <Show when={me()}>{(m) => <Avatar profile={m()} size={32} noCard />}</Show>
                  </span>
                  <div class="cmp-post-body" onPaste={notePaste}>
                    <label for={`compose-more-${p().id}`} class="sr">
                      Post {i + 2}
                    </label>
                    <ComposeField
                      id={`compose-more-${p().id}`}
                      ref={styleMenu}
                      small={activePost() !== p().id}
                      value={p().text}
                      limit={MAX_GRAPHEMES}
                      onFocus={(el) => {
                        activeField = el
                        setActivePost(p().id)
                      }}
                      onFiles={(files) => void addFilesToMore(p().id, files)}
                      describedBy={`compose-more-${p().id}-count`}
                      placeholder="Add another post"
                      onInput={(v) => setMore((all) => all.map((x) => (x.id === p().id ? {...x, text: v} : x)))}
                    />
                    <ComposeMoreMedia post={p()} n={i + 2} fieldId={`compose-more-${p().id}`} onChange={(f) => setMore((all) => all.map((x) => (x.id === p().id ? f(x) : x)))} />
                    <MoreLinkCard
                      post={p()}
                      onLink={(link) => setMore((all) => all.map((x) => (x.id === p().id && x.link !== link ? {...x, link} : x)))}
                      onDismiss={(link) => setMore((all) => all.map((x) => (x.id === p().id ? {...x, link: undefined, noCards: [...(x.noCards ?? []), link]} : x)))}
                    />
                    <Show when={p().poll}>
                      {(pl) => (
                        <PollFields
                          poll={pl()}
                          idBase={`${uid}-poll-${p().id}`}
                          withPost={isHid() || isKryph()}
                          onChange={(f) => setMore((all) => all.map((x) => (x.id === p().id ? {...x, poll: f(x.poll)} : x)))}
                        />
                      )}
                    </Show>
                    <div class="cmp-tools-slot" id={`${uid}-tools-${p().id}`} />
                    <div class="cmp-more-foot">
                      <CharRing id={`compose-more-${p().id}-count`} left={MAX_GRAPHEMES - graphemes(p().text)} limit={MAX_GRAPHEMES} post={i + 2} />
                      <span class="cmp-thread-n">
                        <span aria-hidden="true">
                          {i + 2}/{more().length + 1}
                        </span>
                        <span class="sr">
                          Post {i + 2} of {more().length + 1}
                        </span>
                      </span>
                      {/* A new post straight after this one. */}
                      <button
                        type="button"
                        class="tool cmp-add-here"
                        aria-label={`Add a post after post ${i + 2}`}
                        title="Add a post after this one"
                        onClick={() => addPostAfter(p().id)}
                      >
                        <PlusIcon />
                      </button>
                      <button
                        type="button"
                        class="cmp-link"
                        aria-label={`Delete post ${i + 2}`}
                        onClick={() => {
                          /* An empty post goes at once; one with anything in it asks first. */
                          const post = p()
                          if (post.text.trim() || post.images.length || post.gif || post.video) setRemoveAsk({id: post.id, n: i + 2})
                          else removeMore(post.id)
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </Index>
            <div class="cmp-pills">
              <Show when={images().length || more().some((p) => p.images.length)}>
                <label class="sr" for={`${uid}-compose-labels`}>
                  Content labels
                </label>
                <select
                  id={`${uid}-compose-labels`}
                  class="cmp-pill pill-select"
                  value={labels()[0] ?? ''}
                  onChange={(e) => setLabels(e.currentTarget.value ? [e.currentTarget.value] : [])}
                >
                  <option value="">No content labels</option>
                  <option value="sexual">Adult: Suggestive</option>
                  <option value="nudity">Adult: Nudity</option>
                  <option value="porn">Adult: Porn</option>
                  <option value="graphic-media">Graphic media</option>
                </select>
              </Show>
            </div>
            {/* GIFs open inside the composer, which grows for them and shrinks back after. */}
            <Show when={pickingGif()}>
              <GifPicker
                id={`${uid}-gifs`}
                onClose={() => {
                  setPickingGif(false)
                  activeFieldEl()?.focus()
                }}
                onPick={(g) => {
                  /* The GIF's own description goes in to start with, so it can be posted as it is. */
                  const into = gifTarget
                  if (into && more().some((x) => x.id === into)) setMore((all) => all.map((x) => (x.id === into ? {...x, gif: {gif: g, alt: suggestedAlt(g)}} : x)))
                  else setGif({gif: g, alt: suggestedAlt(g)})
                  setPickingGif(false)
                  activeFieldEl()?.focus()
                }}
              />
            </Show>
            <div class="cmp-bar" ref={barEl}>
              <div
                class="cmp-tools"
                role="toolbar"
                aria-label={more().length ? `Add to post ${activeN()}` : 'Add to your post'}
                onKeyDown={toolbarKeys}
                ref={(el) => {
                  toolsEl = el
                  rovingToolbar(el)
                }}
              >
                <div class="tool-group">
                <Show when={canAddPictures()}>
                  <label class="tool" title={activeImages().length || activeMore() ? `Add images${more().length ? ` to post ${activeN()}` : ''}` : 'Add images or a video'}>
                    <ImageIcon />
                    <input
                      class="sr"
                      type="file"
                      aria-label={activeImages().length || activeMore() ? `Add images${more().length ? ` to post ${activeN()}` : ''}` : 'Add images or a video'}
                      accept={activeImages().length || activeMore() ? IMAGE_TYPES : `${IMAGE_TYPES},${VIDEO_TYPES}`}
                      multiple
                      onChange={(e) => {
                        takeFilesForActive([...(e.currentTarget.files ?? [])])
                        e.currentTarget.value = ''
                      }}
                    />
                  </label>
                </Show>
                <Show when={activeOnlyMedia()}>
                  <button
                    id={`${uid}-add-gif`}
                    type="button"
                    class="tool tool-text"
                    aria-label={more().length ? `Add GIF to post ${activeN()}` : 'Add GIF'}
                    title={more().length ? `Add GIF to post ${activeN()}` : 'Add GIF'}
                    aria-expanded={pickingGif()}
                    aria-controls={pickingGif() ? `${uid}-gifs` : undefined}
                    onClick={() => {
                      gifTarget = activePost()
                      setPickingGif(!pickingGif())
                    }}
                  >
                    GIF
                  </button>
                </Show>
                <Show when={pollAllowed()}>
                  <button
                    type="button"
                    class="tool"
                    aria-label={activePoll() ? 'Remove the poll' : 'Add a poll'}
                    title={activePoll() ? 'Remove the poll' : 'Add a poll'}
                    aria-pressed={!!activePoll()}
                    onClick={() => {
                      const m = activeMore()
                      const fresh: PollDraft | undefined = activePoll() ? undefined : {options: ['', ''], durationMs: DURATIONS[2]!.ms}
                      if (m) setMore((all) => all.map((x) => (x.id === m.id ? {...x, poll: fresh} : x)))
                      else setPoll(fresh)
                      if (fresh) requestAnimationFrame(() => document.getElementById(m ? `${uid}-poll-${m.id}-0` : `${uid}-poll-0`)?.focus())
                    }}
                  >
                    <PollIcon />
                  </button>
                </Show>
                <EmojiButton onPick={(e) => insertAtCaret(activeField ?? field!, e)} />
                <span class="tool-sep" aria-hidden="true" />
                <button
                  type="button"
                  class="tool"
                  aria-label="Content warning"
                  title="Content warning"
                  aria-pressed={cw() !== undefined}
                  onClick={() => {
                    const opening = cw() === undefined
                    setCw(opening ? '' : undefined)
                    /* Turned on: straight into its field. */
                    if (opening) requestAnimationFrame(() => document.getElementById(`${uid}-compose-cw`)?.focus())
                  }}
                >
                  <AlertIcon />
                </button>
                <button
                  type="button"
                  class="tool"
                  aria-label="Spoiler: hide the selected text"
                  title="Spoiler (hide the selected text)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    /* Wraps the selection in || markers; post() writes them as spoiler facets. */
                    const f = activeField ?? field
                    if (!f) return
                    const {selectionStart: a, selectionEnd: b, value} = f
                    replaceText(f, {value: `${value.slice(0, a)}||${value.slice(a, b)}||${value.slice(b)}`, start: a + 2, end: b + 2})
                  }}
                >
                  <EyeOffIcon />
                </button>
                </div>
                {/* Text styles: one block, which moves to the next line as a whole when there isn't room. */}
                <div class="tool-group tool-styles" role="group" aria-label="Text style">
                <For each={STYLES}>
                  {(st) => (
                    <button
                      type="button"
                      class={`tool style-${st}`}
                      aria-label={`${STYLE_LABEL[st]} (${STYLE_KEYS[st]})`}
                      title={`${STYLE_LABEL[st]} (${STYLE_KEYS[st]})`}
                      /* Pressing keeps the text box's selection; the style goes on what's selected there. */
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyStyle(activeField ?? field!, st)}
                    >
                      <span aria-hidden="true">{STYLE_GLYPH[st]}</span>
                    </button>
                  )}
                </For>
                <Menu
                  label="Fancy letters (screen readers read these poorly)"
                  class="tool-menu"
                  button={<span aria-hidden="true" class="tool-fancy">𝒜𝒶</span>}
                  items={fancyItems()}
                />
                </div>
              </div>
              {/* On the Post row, at its start. A phone never opens columns, so it isn't offered there. */}
              <Show when={!phone()}>
                <label class="cmp-open-new">
                  <input type="checkbox" checked={openNewColumn()} onChange={(e) => setOpenNewColumn(e.currentTarget.checked)} />
                  Open a new column?
                </label>
              </Show>
              <div class="cmp-send">
                <label class="sr" for={`${uid}-compose-lang`}>
                  Post language
                </label>
                {/* Recent languages (combinations too), then "More languages..." for the rest. */}
                <select
                  id={`${uid}-compose-lang`}
                  class="cmp-pill pill-select pill-lang"
                  value={lang()}
                  onChange={(e) => {
                    const v = e.currentTarget.value
                    if (v !== MORE_LANGUAGES) return setLang(v)
                    e.currentTarget.value = lang()
                    setPickingLangs(true)
                  }}
                >
                  <For each={langChoices()}>{(c) => <option value={c}>{languagesLabel(c) || 'Language'}</option>}</For>
                  <option value={MORE_LANGUAGES}>More languages…</option>
                </select>
                <PostLanguageDialog
                  open={pickingLangs()}
                  current={lang().split(',').filter(Boolean)}
                  onClose={() => setPickingLangs(false)}
                  onDone={(codes) => {
                    const v = codes.join(',')
                    setLang(v)
                    setSettings('languages', 'postLanguageHistory', (h) => [v, ...h.filter((x) => x !== v)].slice(0, 6))
                  }}
                />
                <button type="submit" class="btn primary cmp-post-btn" aria-disabled={!canSend()}>
                  {t().replyTo ? 'Reply' : 'Post'}
                </button>
              </div>
            </div>
            <Show when={missingAlt()}>
              <p class="error">
                One or more images is missing alt text.
              </p>
            </Show>
            <Show when={error()}>
              <p id={`${uid}-compose-error`} class="error" role="alert">
                {error()}
              </p>
            </Show>
            <Show when={draftsOpen()}>
              <DraftsDialog onOpen={openDraft} onClose={() => setDraftsOpen(false)} />
            </Show>
            <Show when={removeAsk()}>
              {(r) => (
                <Dialog open onClose={() => setRemoveAsk(undefined)} title={`Delete post ${r().n}?`} description="What you wrote in this post will be lost. The rest of the thread stays.">
                  <div class="dialog-actions">
                    <button type="button" class="btn" ref={(el) => queueMicrotask(() => el.focus())} onClick={() => setRemoveAsk(undefined)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      class="btn danger"
                      onClick={() => {
                        const id = r().id
                        setRemoveAsk(undefined)
                        removeMore(id)
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </Dialog>
              )}
            </Show>
            <Show when={askSave()}>
              <Dialog
                open
                onClose={() => setAskSave(false)}
                title={canSaveDraft() ? (draftId() ? 'Save changes?' : 'Save draft?') : 'Discard draft?'}
                description={
                  canSaveDraft()
                    ? draftId()
                      ? 'You have unsaved changes. Would you like to save them before viewing your drafts?'
                      : 'Would you like to save this as a draft before viewing your drafts?'
                    : 'You can only save drafts up to 1000 characters. Would you like to discard this post before viewing your drafts?'
                }
              >
                <div class="dialog-actions">
                  <Show when={canSaveDraft()}>
                    <button
                      type="button"
                      class="btn primary"
                      onClick={() =>
                        void doSaveDraft().then((ok) => {
                          if (!ok) return
                          setAskSave(false)
                          setDraftsOpen(true)
                        })
                      }
                    >
                      {draftId() ? 'Save changes' : 'Save draft'}
                    </button>
                  </Show>
                  <button type="button" class="btn" onClick={() => setAskSave(false)}>
                    Keep editing
                  </button>
                  <button
                    type="button"
                    class="btn danger"
                    onClick={() => {
                      setAskSave(false)
                      setDraftsOpen(true)
                    }}
                  >
                    Discard
                  </button>
                </div>
              </Dialog>
            </Show>
            <Show when={newAudience()}>
              <Dialog open onClose={() => setNewAudience(false)} title="New list">
                <AudienceListEditor
                  onCancel={() => setNewAudience(false)}
                  onSave={async (name, members) => {
                    const c = bridge.clients
                    const uri = await createListAudience(c.queryClient as never, {did: c.did, pdsClient: c.pdsClient, prismClient: c.prismClient}, {name, members})
                    setNewAudience(false)
                    await refetchAudiences()
                    choose({audience: {kind: 'list', uri}})
                  }}
                />
              </Dialog>
            </Show>
            <Show when={newReplyList()}>
              <UserListEditor
                purpose="app.bsky.graph.defs#curatelist"
                lockPurpose
                onClose={() => setNewReplyList(false)}
                onSaved={(uri) => {
                  setNewReplyList(false)
                  void refetchReplyLists()
                  const g = gate() ?? defaultGate().reply
                  setGate(toggleReplyGroup(g, `list:${uri}`, true))
                }}
              />
            </Show>
            <Show when={confirmClose()}>
              <Show
                when={!t().replyTo}
                fallback={
                  <Dialog open onClose={() => setConfirmClose(false)} title="Discard draft?">
                    <div class="dialog-actions">
                      <button type="button" class="btn" onClick={() => setConfirmClose(false)}>
                        Keep editing
                      </button>
                      <button type="button" class="btn danger" onClick={discard}>
                        Discard
                      </button>
                    </div>
                  </Dialog>
                }
              >
                <Dialog
                  open
                  onClose={() => setConfirmClose(false)}
                  title={canSaveDraft() ? (draftId() ? 'Save changes?' : 'Save draft?') : 'Discard post?'}
                  description={
                    canSaveDraft()
                      ? draftId()
                        ? 'You have unsaved changes to this draft, would you like to save them?'
                        : 'Would you like to save this as a draft to edit later?'
                      : 'You can only save drafts up to 1000 characters.'
                  }
                >
                  <div class="dialog-actions">
                    <Show when={canSaveDraft()}>
                      <button type="button" class="btn primary" disabled={savingDraft()} onClick={saveAndClose}>
                        {draftId() ? 'Save changes' : 'Save draft'}
                      </button>
                    </Show>
                    <button type="button" class="btn" onClick={() => setConfirmClose(false)}>
                      Keep editing
                    </button>
                    <button type="button" class="btn danger" onClick={discard}>
                      Discard
                    </button>
                  </div>
                </Dialog>
              </Show>
            </Show>
          </form>
  )
}


/* A poll's choices, how long it runs, and who sees results: the same editor under any post of a thread. */
function PollFields(props: {poll: PollDraft; idBase: string; onChange: (f: (cur: PollDraft | undefined) => PollDraft | undefined) => void; withPost: boolean}) {
  return (
    <fieldset class="cmp-poll">
      <legend>Poll</legend>
      {/* The question, as editing the poll offers it. */}
      <label class="form-label" for={`${props.idBase}-q`}>
        Question (optional)
      </label>
      <input
        id={`${props.idBase}-q`}
        class="input"
        type="text"
        maxLength={600}
        value={props.poll.question ?? ''}
        onInput={(e) => {
          const v = e.currentTarget.value
          props.onChange((cur) => (cur ? {...cur, question: v} : cur))
        }}
      />
      <p class="form-label cmp-poll-choices-label" id={`${props.idBase}-choices`}>
        Choices
      </p>
      {/* Index, not For: each box stays the same element while its text changes (For would remake it on every letter). */}
      <div class="cmp-poll-choices" role="group" aria-labelledby={`${props.idBase}-choices`}>
      <Index each={props.poll.options}>
        {(o, i) => (
          <div class="cmp-poll-row">
            <label class="sr" for={`${props.idBase}-${i}`}>
              Choice {i + 1}
            </label>
            <input
              id={`${props.idBase}-${i}`}
              class="input"
              type="text"
              maxLength={200}
              placeholder={`Choice ${i + 1}`}
              value={o()}
              onInput={(e) => {
                const v = e.currentTarget.value
                props.onChange((cur) => (cur ? {...cur, options: cur.options.map((x, j) => (j === i ? v : x))} : cur))
              }}
            />
            <Show when={props.poll.options.length > MIN_OPTIONS}>
              <button
                type="button"
                class="btn"
                aria-label={`Remove choice ${i + 1}`}
                onClick={() => {
                  props.onChange((cur) => (cur ? {...cur, options: cur.options.filter((_, j) => j !== i)} : cur))
                  requestAnimationFrame(() => document.getElementById(`${props.idBase}-${Math.max(0, i - 1)}`)?.focus())
                }}
              >
                ✕
              </button>
            </Show>
          </div>
        )}
      </Index>
      </div>
      <div class="cmp-poll-foot">
        <Show when={props.poll.options.length < MAX_OPTIONS}>
          <button
            type="button"
            class="btn"
            onClick={() => {
              const n = props.poll.options.length
              props.onChange((cur) => (cur ? {...cur, options: [...cur.options, '']} : cur))
              requestAnimationFrame(() => document.getElementById(`${props.idBase}-${n}`)?.focus())
            }}
          >
            Add a choice
          </button>
        </Show>
        <label class="cmp-poll-len">
          Runs for{' '}
          <select value={String(props.poll.durationMs)} onChange={(e) => props.onChange((cur) => (cur ? {...cur, durationMs: Number(e.currentTarget.value)} : cur))}>
            <For each={DURATIONS}>{(d) => <option value={String(d.ms)}>{d.label}</option>}</For>
          </select>
        </label>
        <button type="button" class="btn" onClick={() => props.onChange(() => undefined)}>
          Remove poll
        </button>
      </div>
      <div class="cmp-poll-foot">
        <label class="cmp-poll-len">
          <input type="checkbox" checked={!!props.poll.multiSelect} onChange={(e) => props.onChange((cur) => (cur ? {...cur, multiSelect: e.currentTarget.checked} : cur))} />
          People can pick more than one
        </label>
        <label class="cmp-poll-len">
          Results shown{' '}
          <select value={props.poll.resultVisibility ?? 'afterVote'} onChange={(e) => props.onChange((cur) => (cur ? {...cur, resultVisibility: e.currentTarget.value as ResultVisibility} : cur))}>
            <For each={RESULT_VISIBILITY}>{(r) => <option value={r.value}>{r.label}</option>}</For>
          </select>
        </label>
      </div>
      <p class="cmp-poll-note muted">
        The poll shows only the totals. Votes are private for voters with spaces; without them, a vote is public.
        {' '}
        {(props.poll.resultVisibility ?? 'afterVote') === 'afterVote'
          ? 'People see them once they’ve voted, and everyone when it ends.'
          : props.poll.resultVisibility === 'afterEnd'
            ? 'Everyone sees them when it ends; you see them all along.'
            : props.poll.resultVisibility === 'creatorOnly'
              ? 'Only you see them.'
              : 'Everyone sees them all along.'}
        {' '}These two can’t be changed after posting.
        <Show when={props.withPost}> The poll stays with the post: only people who can see it can see or vote.</Show>
      </p>
    </fieldset>
  )
}

const MAX_ALT = 2000

/*
 * The post you're replying to or quoting, in the composer: all of it (its
 * whole text, pictures, link card, the post it quotes). A long one starts
 * folded to a few lines' height with Show more, so what you're writing stays
 * in view; Show less folds it again.
 */
function ComposeExpand(props: {label: string; children: JSX.Element}) {
  const id = createUniqueId()
  const [open, setOpen] = createSignal(false)
  const [long, setLong] = createSignal(false)
  let box: HTMLDivElement | undefined
  onMount(() => {
    if (!box) return
    const el = box
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 2 || (open() && el.scrollHeight > FOLDED_PX + 2))
    /*
     * What's inside can grow after it's drawn (a picture loading, a quoted
     * post's embed arriving), deep inside: every element is watched, pictures
     * as they load, and anything added later too.
     */
    const ro = new ResizeObserver(measure)
    const watch = () => {
      ro.disconnect()
      ro.observe(el)
      for (const c of el.querySelectorAll('*')) ro.observe(c)
      measure()
    }
    const mo = new MutationObserver(watch)
    mo.observe(el, {childList: true, subtree: true})
    el.addEventListener('load', measure, true)
    watch()
    onCleanup(() => {
      ro.disconnect()
      mo.disconnect()
      el.removeEventListener('load', measure, true)
    })
  })
  return (
    <>
      <div ref={box} id={id} class="cmp-expand" classList={{open: open(), long: long()}} style={{'--folded': `${FOLDED_PX}px`}}>
        {props.children}
      </div>
      <Show when={long()}>
        <button type="button" class="linklike cmp-expand-btn" aria-expanded={open()} aria-controls={id} onClick={() => setOpen((v) => !v)}>
          {open() ? 'Show less' : 'Show more'}
          <span class="sr"> of {props.label}</span>
        </button>
      </Show>
    </>
  )
}
const FOLDED_PX = 180

/* The post being quoted, under what you write: whose it is and what it says, whole (as the post will show it), tall pictures and all. */
function ComposeQuote(props: {post: NonNullable<Target['quote']>}) {
  const fronters = usePostFronters(
    () => props.post.author.did,
    () => props.post.record,
  )
  const name = () => props.post.author.displayName || props.post.author.handle
  const mod = createMemo(() => moderatePostView(props.post, 'list'))
  return (
    <figure class="cmp-quote" aria-label={`Quoting @${props.post.author.handle}`}>
      <div class="cmp-quote-head">
        <Avatar profile={props.post.author} size={20} noCard />
        <span class="cmp-quote-name">
          <Show when={fronters()} fallback={name()}>
            {(f) => (
              <>
                <FronterNames fronters={f()} />
                <span class="sr">{fronterLabel(f(), props.post.author)}</span>
              </>
            )}
          </Show>
        </span>
        <span class="cmp-quote-handle">@{props.post.author.handle}</span>
        <AuthorPronouns did={props.post.author.did} fallback={(props.post.author as {pronouns?: string}).pronouns} fronters={fronters()} />
        {/* When it was posted, as a quoted post says it. */}
        <Show when={(props.post.record as {createdAt?: string}).createdAt ?? props.post.indexedAt}>
          {(at) => (
            <>
              <span class="dot" aria-hidden="true">
                ·
              </span>
              <time class="cmp-quote-time" datetime={at()}>
                {ago(at(), now())}
                <span class="sr">, {fullDate(at())}</span>
              </time>
            </>
          )}
        </Show>
      </div>
      <Show when={(props.post.record as {text?: string}).text}>
        <p class="cmp-quote-text">{(props.post.record as {text?: string}).text}</p>
      </Show>
      {/* Its pictures, GIF, video or link card, as the post shows them (with its labels' blurring). */}
      <Show when={props.post.embed}>
        {(e) => <Embed embed={e()} record={props.post.record} author={props.post.author.handle} blurMedia={mod().blurMedia} mediaReasons={mod().reasons} mediaNoOverride={mod().noOverride} depth={1} />}
      </Show>
    </figure>
  )
}

/*
 * The composer's own bar, for editing a post in place (PostEditDialogs):
 * emoji, spoiler, the text styles, fancy letters, the language and the count
 * work as they do here; what an edit can't change (pictures, a GIF, a
 * content warning, another post) is there but greyed out, saying why.
 */
export function EditToolbar(props: {field: () => HTMLTextAreaElement | undefined; lang: string; onLang: (v: string) => void; left: number; ring: number; children?: JSX.Element}) {
  const uid = createUniqueId()
  const [pickingLangs, setPickingLangs] = createSignal(false)
  const f = () => props.field()
  const applyStyle = (st: TextStyle) => {
    const ta = f()
    if (ta) replaceText(ta, styleSelection(ta.value, ta.selectionStart, ta.selectionEnd, st))
  }
  const applyAlphabet = (alphabet: Alphabet | 'plain') => {
    const ta = f()
    if (!ta) return
    const all = ta.selectionStart === ta.selectionEnd
    const a = all ? 0 : ta.selectionStart
    const b = all ? ta.value.length : ta.selectionEnd
    const part = ta.value.slice(a, b)
    const styled = alphabet === 'plain' ? plainLetters(part) : toAlphabet(part, alphabet)
    replaceText(ta, {value: ta.value.slice(0, a) + styled + ta.value.slice(b), start: a, end: a + styled.length})
  }
  const styleItems = (): MenuItem[] => [...STYLES.map((st): MenuItem => ({label: `${STYLE_LABEL[st]}  (${STYLE_KEYS[st]})`, onSelect: () => applyStyle(st)})), 'divider', ...fancy()]
  const fancy = (): MenuItem[] => [...ALPHABETS.map((al) => ({label: `${al.sample}  (${al.label})`, onSelect: () => applyAlphabet(al.id)})), 'divider', {label: 'Plain letters', onSelect: () => applyAlphabet('plain')}]
  const langChoices = () => [...new Set([props.lang, ...settings.languages.postLanguageHistory])].filter((c) => c === props.lang || (c && c.split(',').every((x) => LANGUAGES_MAP_CODE2[x])))
  return (
    <>
    <div class="cmp-bar">
      <div class="cmp-tools" role="toolbar" aria-label="Edit your post" onKeyDown={toolbarKeys} ref={rovingToolbar}>
        <div class="tool-group">
          <EmojiButton onPick={(e) => f() && insertAtCaret(f()!, e)} />
          <button
            type="button"
            class="tool"
            aria-label="Spoiler: hide the selected text"
            title="Spoiler (hide the selected text)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const ta = f()
              if (!ta) return
              const {selectionStart: a, selectionEnd: b, value} = ta
              replaceText(ta, {value: `${value.slice(0, a)}||${value.slice(a, b)}||${value.slice(b)}`, start: a + 2, end: b + 2})
            }}
          >
            <EyeOffIcon />
          </button>
        </div>
        {/* One menu for the text styles and fancy letters, to keep the bar to a row. */}
        <Menu label="Text style" class="tool-menu" button={<span aria-hidden="true" class="tool-fancy">𝒜𝒶</span>} items={styleItems()} />
      </div>
      <div class="cmp-send">
        <label class="sr" for={`${uid}-lang`}>
          Post language
        </label>
        <select
          id={`${uid}-lang`}
          class="cmp-pill pill-select pill-lang"
          value={props.lang}
          onChange={(e) => {
            const v = e.currentTarget.value
            if (v !== MORE_LANGUAGES) return props.onLang(v)
            e.currentTarget.value = props.lang
            setPickingLangs(true)
          }}
        >
          <For each={langChoices()}>{(c) => <option value={c}>{languagesLabel(c) || 'Language'}</option>}</For>
          <option value={MORE_LANGUAGES}>More languages…</option>
        </select>
        <PostLanguageDialog open={pickingLangs()} current={props.lang.split(',').filter(Boolean)} onClose={() => setPickingLangs(false)} onDone={(codes) => props.onLang(codes.join(','))} />
        <span class="cmp-count" classList={{over: props.left < 0, near: props.left >= 0 && props.left <= 20}}>
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="15" class="cmp-count-track" />
            <circle cx="18" cy="18" r="15" class="cmp-count-fill" style={{'stroke-dasharray': `${props.ring * 94.25} 94.25`}} />
          </svg>
          <span class="cmp-count-n" aria-hidden="true">
            <Show when={props.left <= 20}>{props.left}</Show>
          </span>
          <span class="sr">{props.left < 0 ? `${-props.left} characters over the limit` : `${props.left} characters left`}</span>
        </span>
      </div>
    </div>
    {/* Its own row: Cancel and Save. */}
    <div class="post-edit-actions">{props.children}</div>
    </>
  )
}
