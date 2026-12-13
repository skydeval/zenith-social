import {registerSynced, touchSynced} from '../state/synced'

/*
 * Zenith's own section in the emoji picker: Favorites, the emoji you pin.
 * Kept on this device, and they follow the account to its others.
 */
const FAV_KEY = 'zenith:emoji-favorites'

registerSynced('emoji.favorites', {
  read: () => favoriteEmoji(),
  apply: (v) => {
    if (!Array.isArray(v)) return
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(v.filter((x): x is string => typeof x === 'string')))
    } catch {
      /* Storage blocked: this device keeps what it had. */
    }
  },
})

export function favoriteEmoji(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Pin or unpin an emoji (or a run of them); pinned ones are listed in the order they were pinned. */
export function toggleFavoriteEmoji(text: string): boolean {
  const list = favoriteEmoji()
  const on = !list.includes(text)
  const next = on ? [...list, text] : list.filter((x) => x !== text)
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(next))
  } catch {
    /* Storage blocked: lasts until the picker closes. */
  }
  touchSynced('emoji.favorites')
  return on
}

/* emoji-picker-element's own emoji fonts, in its order (quotes as entities: this goes inside an SVG attribute). */
const PICKER_FONTS = ['Twemoji Mozilla', 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji', 'EmojiOne Color', 'Android Emoji'].map((f) => `&quot;${f}&quot;`).join(',') + ',sans-serif'

/* The picker draws custom entries as pictures: this draws the emoji text itself, with the device's own emoji font. */
export function emojiPicture(text: string): string {
  /*
   * One emoji wide however many code points it takes (a skin tone, a ZWJ
   * sequence), filling its square as the picker's own do, and in the
   * picker's own emoji fonts (emoji-picker-element's list), so a favourite
   * looks the same as it does in its category.
   */
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text x="16" y="16" font-size="30" text-anchor="middle" dominant-baseline="central" font-family="${PICKER_FONTS}">${text}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
