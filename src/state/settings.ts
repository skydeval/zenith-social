import {applyingRemote, registerSynced, touchSynced} from './synced'
import {createEffect, createRoot} from 'solid-js'
import {createStore, reconcile, type SetStoreFunction} from 'solid-js/store'
import {phone} from '../lib/phone'

import {type Appearance, DEFAULT_APPEARANCE} from '#/horizon/appearance/model'
import {DEFAULT_SOFTNESS, type SoftnessValues} from '#/horizon/backdrops/softness'
import {DEFAULT_PRIVATE_DEFAULTS, type PrivateDefaults} from '#/horizon/private/defaults/record'

/*
 * Zenith's own settings, per account. Each device keeps a copy and reads it
 * straight away; a setting changed on one device follows the account to its
 * others (state/synced.ts), through the account's own space or prism's
 * copy. Backdrop softness stays with the device.
 *
 * Bluesky account preferences (feeds, content filters, labelers, mutes)
 * are not here: they belong to the account.
 */
export type AppSettings = {
  v: 2
  appearance: Appearance
  /** The phone layout's own theme, backdrop and text (state/appearance.ts); null until first changed there, until then the same as appearance. */
  phoneAppearance: Appearance | null
  /** Device-only: backdrop softness in dim and dark. */
  softness: SoftnessValues
  grain: boolean
  southern: boolean
  /** Buttons, tabs, badges and the player take the preset backdrop's own colours. */
  matchBackdrop: boolean
  /** Phone layout: the backdrop shows in a strip down each side of the page. */
  backdropSides: boolean
  /** Where the host offers it: links to other sites open in its own browser, or the device's browser. */
  openLinksIn: 'app' | 'browser'
  /** Kryphocron posting defaults: "New posts start as" and the default audience. */
  postingDefaults: PrivateDefaults
  /** Language preferences: codes are BCP-47 without region; post languages are comma-joined. */
  languages: LanguageSettings
  requireAltText: boolean
  largeAltBadge: boolean
  /** Per external media source: show the player, or just a link. */
  externalEmbeds: Partial<Record<string, 'show' | 'hide'>>
  disableAutoplay: boolean
  /** A video you're watching pops out into the floating player when scrolled away, instead of stopping. */
  popOutOnScroll: boolean
  /** The same on a phone, where it's off unless turned on: a floating player covers too much of a small screen. */
  popOutOnScrollPhone: boolean
  /** Accounts Bluesky withholds whose bell is kept at prism (ProfileActions): their public posts join the phone's post alerts. */
  refractBells: string[]
  subtitlesEnabled: boolean
  /** "Use Bluesky's moderation" turned off (only takes effect for adults). */
  bskyModerationOff: boolean
  /** Posts hidden with "Hide post for me". */
  hiddenPosts: string[]
  /** Posts you unhid: shown even where a muted word, label or other rule would cover them (not over a block, or a cover that can't be lifted). */
  unhiddenPosts: string[]
  /** The Home welcome card was dismissed. */
  welcomeDismissed: boolean
  /** "Cover ||spoilers|| from other apps": a post's ||text|| written in another app is drawn as a spoiler. */
  otherAppSpoilers: boolean
  /** "Enable trending topics", turned off. */
  trendingDisabled: boolean
  /** How each labeler's labels look on posts, by the labeler's DID: a colour and a look. */
  labelStyles: Record<string, LabelStyle>
  /** Accessibility: keep motion down always, or follow the system's setting. */
  reduceMotion: 'system' | 'on'
  /** Accessibility: underline every link, not only links in running text. */
  underlineLinks: boolean
  /** Accessibility: stronger borders, dividers and secondary text (also on with the system's "more contrast"). */
  increaseContrast: boolean
  /** Accessibility: text larger than Appearance's sizes, on top of them. */
  textScale: 'default' | 'large' | 'largest'
  /** Accessibility: single-key shortcuts (n for a new post, / for search). */
  shortcuts: boolean
  /** Accessibility: a long song title scrolls by in the player (otherwise it's cut off with …). */
  scrollSongTitle: boolean
  /** What opens in a column of its own (on) or inside the column it came from (off). Settings › Zenith. */
  columns: ColumnOpening
  /** Settings › Zenith: shown at all (lists stay saved either way), and folded down to its main buttons. */
  playerOn: boolean
  playerMini: boolean
  /** Settings › Zenith: your own opened post's view count, when Bluesky sends it. Off unless turned on. */
  viewCounts: boolean
  /** Settings › Zenith: the built-in "Joined Apr ’23" label on profiles and posts. On unless turned off (someone may use a labeler for it instead). */
  joinedLabel: boolean
}

export type LabelLook = 'outline' | 'soft' | 'solid'
export type LabelStyle = {color: string; look: LabelLook}

export type LanguageSettings = {
  /** The language posts are translated into. */
  primaryLanguage: string
  /** The languages you read; feeds are asked for these. Empty means all. */
  contentLanguages: string[]
  /** The language(s) you're posting in now. */
  postLanguage: string
  postLanguageHistory: string[]
  appLanguage: string
}

/** The device's languages as two-letter codes. */
export function deviceLanguageCodes(): string[] {
  const list = typeof navigator !== 'undefined' ? (navigator.languages ?? [navigator.language]) : []
  const out: string[] = []
  for (const tag of list) {
    const code = tag?.split('-')[0]?.toLowerCase()
    if (code && !out.includes(code)) out.push(code)
  }
  return out
}

function defaultLanguages(): LanguageSettings {
  const codes = deviceLanguageCodes()
  return {
    primaryLanguage: codes[0] || 'en',
    contentLanguages: codes,
    postLanguage: codes[0] || 'en',
    postLanguageHistory: [...new Set([...codes, 'en', 'ja', 'pt', 'de'])].slice(0, 6),
    appLanguage: 'en',
  }
}

function prefersReducedMotion() {
  try {
    return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** Each on: it opens in a new column, as Zenith always has. */
export type ColumnOpening = {
  /** A reply you send opens in its own column; off, the compose column closes and focus goes to your reply. */
  replies: boolean
  /** What a notification opens. */
  notifications: boolean
  /** Posts opened from a feed column (Following, a feed, a list). */
  feedPosts: boolean
  /** Posts opened from a trending topic's column. */
  trending: boolean
  /** A chat opened from Chats. */
  chats: boolean
}
export const DEFAULT_COLUMNS: ColumnOpening = {replies: true, notifications: true, feedPosts: true, trending: true, chats: true}

export const DEFAULT_SETTINGS: AppSettings = {
  v: 2,
  appearance: DEFAULT_APPEARANCE,
  phoneAppearance: null,
  softness: DEFAULT_SOFTNESS,
  grain: false,
  southern: false,
  matchBackdrop: true,
  backdropSides: true,
  openLinksIn: 'app',
  postingDefaults: DEFAULT_PRIVATE_DEFAULTS,
  languages: defaultLanguages(),
  requireAltText: false,
  largeAltBadge: false,
  externalEmbeds: {},
  disableAutoplay: prefersReducedMotion(),
  popOutOnScroll: true,
  popOutOnScrollPhone: false,
  refractBells: [],
  subtitlesEnabled: true,
  bskyModerationOff: false,
  hiddenPosts: [],
  unhiddenPosts: [],
  welcomeDismissed: false,
  trendingDisabled: false,
  otherAppSpoilers: true,
  labelStyles: {},
  reduceMotion: 'system',
  underlineLinks: false,
  increaseContrast: false,
  textScale: 'default',
  shortcuts: true,
  scrollSongTitle: true,
  columns: DEFAULT_COLUMNS,
  playerOn: true,
  playerMini: false,
  viewCounts: false,
  joinedLabel: true,
}

const key = (did: string) => `zenith:settings:${did}`

function read(did: string): AppSettings {
  try {
    const raw = localStorage.getItem(key(did))
    if (!raw) return structuredClone(DEFAULT_SETTINGS)
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    /* Missing fields take the defaults, so new settings never break old copies. */
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      appearance: {...DEFAULT_APPEARANCE, ...(parsed.appearance ?? {})},
      phoneAppearance: parsed.phoneAppearance ? {...DEFAULT_APPEARANCE, ...parsed.phoneAppearance} : null,
      softness: {...DEFAULT_SOFTNESS, ...(parsed.softness ?? {})},
      postingDefaults: {...DEFAULT_PRIVATE_DEFAULTS, ...(parsed.postingDefaults ?? {})},
      languages: {...DEFAULT_SETTINGS.languages, ...(parsed.languages ?? {})},
      externalEmbeds: {...(parsed.externalEmbeds ?? {})},
      labelStyles: {...(parsed.labelStyles ?? {})},
      columns: {...DEFAULT_COLUMNS, ...(parsed.columns ?? {})},
      /*
       * v2: popping out videos on scroll became the default. Every copy saved
       * before it holds `false` (the old default, saved with everything
       * else), so it's turned on once; changed afterwards, it stays as set.
       */
      ...(Number(parsed.v ?? 0) < 2 ? {popOutOnScroll: true} : {}),
      v: 2,
    }
  } catch {
    return structuredClone(DEFAULT_SETTINGS)
  }
}

/*
 * Settings that follow the account between devices (state/synced.ts): all
 * but these, which belong to the device. Label colours keep the name they
 * synced under first.
 */
const DEVICE_ONLY = new Set<keyof AppSettings>(['v', 'softness'])
export const SYNCED_FIELDS = (Object.keys(DEFAULT_SETTINGS) as Array<keyof AppSettings>).filter((f) => !DEVICE_ONLY.has(f))
export const syncKey = (field: keyof AppSettings) => (field === 'labelStyles' ? 'labelStyles' : `settings.${field}`)
/* Groups of choices: one from another device fills in what it doesn't know with the defaults. */
const MERGED = new Set<keyof AppSettings>(['appearance', 'phoneAppearance', 'postingDefaults', 'languages', 'columns'])

const state = createRoot(() => {
  const [settings, setSettings] = createStore<AppSettings>(structuredClone(DEFAULT_SETTINGS))
  let did: string | undefined
  createEffect(() => {
    const snapshot = JSON.stringify(settings)
    if (!did) return
    try {
      localStorage.setItem(key(did), snapshot)
    } catch {
      /* Storage full or blocked: the change holds for this visit only. */
    }
  })
  /* Each synced setting as last seen, so a change made here is told apart from loading or another device's. */
  const seen = new Map<keyof AppSettings, string>()
  for (const field of SYNCED_FIELDS) {
    createEffect(() => {
      const now = JSON.stringify(settings[field])
      if (!did) return
      const was = seen.get(field)
      seen.set(field, now)
      if (was !== undefined && was !== now && !applyingRemote()) touchSynced(syncKey(field))
    })
  }
  return {
    settings,
    setSettings,
    load(next: string) {
      did = undefined
      setSettings(reconcile(read(next)))
      did = next
      seen.clear()
      for (const field of SYNCED_FIELDS) seen.set(field, JSON.stringify(settings[field]))
    },
    /** Another device's value put in place: not a change of this device's. */
    applied(field: keyof AppSettings) {
      seen.set(field, JSON.stringify(settings[field]))
    },
  }
})

/** The account's settings. Reactive. */
export const settings = state.settings
export const setSettings: SetStoreFunction<AppSettings> = state.setSettings

/** Load an account's settings (call when it signs in). */
export const loadSettings = state.load

/** Whether `value` from another device has the shape of this setting (a list, a group, or a plain value of the same kind). */
export function fitsSetting(field: keyof AppSettings, value: unknown): boolean {
  const like = DEFAULT_SETTINGS[field] as unknown
  if (value === null || value === undefined) return false
  if (Array.isArray(like)) return Array.isArray(value)
  if (typeof like === 'object') return typeof value === 'object' && !Array.isArray(value)
  return typeof value === typeof like
}

for (const field of SYNCED_FIELDS) {
  registerSynced(syncKey(field), {
    read: () => JSON.parse(JSON.stringify(state.settings[field])) as unknown,
    apply: (v) => {
      if (!fitsSetting(field, v)) return
      const base = field === 'phoneAppearance' ? DEFAULT_APPEARANCE : (DEFAULT_SETTINGS[field] as object)
      const next = MERGED.has(field) ? {...base, ...(v as object)} : v
      state.setSettings(field, (typeof next === 'object' ? reconcile(next as never) : next) as never)
      state.applied(field)
    },
  })
}

/* Whether a video you're watching pops out when scrolled away, on this screen size. */
export const popOutOnScrollNow = () => (phone() ? settings.popOutOnScrollPhone : settings.popOutOnScroll)
export const setPopOutOnScrollNow = (on: boolean) => setSettings(phone() ? 'popOutOnScrollPhone' : 'popOutOnScroll', on)
