/*
 * A page column's title from its address, since several pages can be open
 * at once and the tab title can only name one.
 */
const FIXED: Record<string, string> = {
  '/feeds': 'Feeds',
  '/lists': 'Lists',
  '/communities': 'Communities',
  '/saved': 'Saved posts',
  '/search': 'Search',
  '/messages': 'Chats',
  '/messages/settings': 'Chat settings',
  '/notifications': 'Notifications',
  '/notifications/post-alerts': 'Post alerts',
  '/notifications/post-alerts/kryphocron': 'Kryphocron post alerts',
  '/notifications/post-alerts/umbrae': 'Umbrae post alerts',
  '/settings': 'Settings',
  '/settings/saved-feeds': 'Pinned feeds',
  '/settings/threads': 'Thread preferences',
  '/settings/following-feed': 'Following feed',
  '/settings/external-embeds': 'External media',
  '/settings/content-and-media': 'Content and media',
  '/settings/privacy-and-security': 'Privacy and security',
  '/settings/hidden-posts': 'Umbrae',
  '/settings/app-passwords': 'App passwords',
  '/settings/notifications/activity': 'Activity',
  '/settings/appviews': 'AppViews',
  '/settings/zenith-social': 'Zenith',
  '/moderation': 'Moderation',
  '/sending': 'Reply',
  '/moderation/inbox': 'Moderation inbox',
  '/moderation/inbox/settings': 'Inbox notifications',
  '/moderation/modlists': 'Moderation lists',
  '/moderation/muted-words': 'Muted words',
  '/moderation/muted-accounts': 'Muted accounts',
  '/moderation/blocked-accounts': 'Blocked accounts',
  '/moderation/interaction-settings': 'Interaction settings',
  '/moderation/verification-settings': 'Verification',
  '/about/support': 'Help',
  '/about/support/privacy-policy': 'Privacy',
  '/about/support/tos': 'Terms',
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ')
const dec = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function routeName(path: string): string {
  const url = new URL(path, 'https://x.invalid')
  const p = url.pathname.replace(/\/+$/, '') || '/'
  if (FIXED[p]) return FIXED[p]!
  const parts = p.split('/').filter(Boolean).map(dec)
  if (parts[0] === 'hashtag' && parts[1]) return `#${parts[1]}`
  if (parts[0] === 'topic' && parts[1]) return parts[1]
  if (parts[0] === 'profile' && parts[1]) {
    const who = parts[1].startsWith('did:') ? 'Profile' : `@${parts[1]}`
    if (parts[2] === 'followers') return `${who}: followers`
    if (parts[2] === 'follows') return `${who}: following`
    if (parts[2] === 'spost') return 'Post'
    if (parts[2] === 'post' || parts[2] === 'ppost' || parts[2] === 'hpost') return parts[4] ? cap(parts[4]) : 'Post'
    return who
  }
  if (parts[0] === 'feed') return parts[3] === 'liked-by' ? 'Liked by' : 'Feed'
  if (parts[0] === 'umbrae-feed') return 'Feed'
  if (parts[0] === 'moderation' && parts[1] === 'inbox') return parts[2] === 'report' ? 'Report' : parts[2] === 'notice' ? 'Moderation notice' : 'Moderation inbox'
  if (parts[0] === 'list') return 'List'
  if (parts[0] === 'lists' && parts[1] === 'umbrae-shared') return 'Shared list'
  if (parts[0] === 'lists' && parts[1] === 'umbrae') return 'List'
  if (parts[0] === 'community') return parts[2] === 'feed' ? 'Community feed' : 'Community'
  if (parts[0] === 'starter-pack' || parts[0] === 'start' || parts[0] === 'umbrae-pack') return 'Starter pack'
  if (parts[0] === 'messages') return 'Chat'
  return cap(parts[parts.length - 1] ?? 'Page')
}

/*
 * Whether a link from a page column stays in it (with Back): the same part
 * of the app, as moving through Settings (with Moderation, Help and Chat's
 * settings), Moderation, Chats or Help is one place. Anything else opens
 * a column of its own.
 */
const SECTIONS = ['/settings', '/moderation', '/about/support', '/messages']
/*
 * The pages the Settings page links to are all of Settings, wherever they
 * live: Moderation, Help, and Chat's settings (not the chats themselves).
 */
const SETTINGS_FAMILY = ['/settings', '/moderation', '/about/support', '/messages/settings']
const under = (p: string, s: string) => p === s || p.startsWith(`${s}/`)
/** Whether a path (no query) is one of Settings' pages, as a Settings column keeps them. */
export const inSettings = (path: string) => SETTINGS_FAMILY.some((s) => under(path, s))
export function sameSection(from: string, to: string): boolean {
  const a = new URL(from, 'https://x.invalid').pathname
  const b = new URL(to, 'https://x.invalid').pathname
  if (inSettings(a) && inSettings(b)) return true
  const top = (p: string) => SECTIONS.find((s) => under(p, s))
  return !!top(a) && top(a) === top(b)
}
