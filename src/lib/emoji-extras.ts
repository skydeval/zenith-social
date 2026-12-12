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

/* The picker draws custom entries as pictures: this draws the emoji text itself, with the device's own emoji font. */
export function emojiPicture(text: string): string {
  /* One emoji wide however many code points it takes (a skin tone, a ZWJ sequence), so it's drawn as big as the picker's own. */
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><text x="50%" y="23" font-size="24" text-anchor="middle">${text}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
