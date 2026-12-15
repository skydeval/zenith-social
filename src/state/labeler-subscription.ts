import {Client as LexClient} from '@atproto/lex'
import {addLabeler, removeLabeler, updatePreferences} from '@bsky/sdk'

import {listLocalKeys, readLocal} from '#/horizon/session/local-store'
import {isNonConfigurableModerationAuthority} from '#/state/session/additional-moderation-authorities'

import {accountPrefs, changeAccountPrefs} from './account-prefs'
import {showError, showMessage} from './interactions'

/*
 * Subscribing to a labeler: a labeler's
 * profile offers Subscribe / Unsubscribe in place of Follow. Moderation
 * picks the change up from the preferences (its labels, its headers).
 */

/** The most labelers an account can subscribe to. */
export const MAX_LABELERS = 20

/** Bluesky's own moderation service: always on, never a subscription. */
export const BSKY_MODERATION = 'did:plc:ar7c4by46qjdydhdevvrndac'

/*
 * Kryphocron labelers, kept on this device (horizon:kryphocronLabelers:*):
 * never subscribed to, since a subscription would put one
 * in the labeler header. Read directly; the core module needs React.
 */
function isKryphocronLabeler(did: string): boolean {
  for (const key of listLocalKeys('horizon:kryphocronLabelers:')) {
    try {
      const list: unknown = JSON.parse(readLocal(key) ?? '[]')
      if (Array.isArray(list) && list.includes(did)) return true
    } catch {
      /* A broken entry names no one. */
    }
  }
  return false
}

/**
 * Whether a labeler can be subscribed to at all: not one of the app's own
 * (always on, like Bluesky's moderation), not a global authority, not a
 * kryphocron labeler.
 */
export function canSubscribe(did: string): boolean {
  return did !== BSKY_MODERATION && !(LexClient.appLabelers as readonly string[]).includes(did) && !isNonConfigurableModerationAuthority(did) && !isKryphocronLabeler(did)
}

export function isSubscribed(did: string): boolean {
  return !!accountPrefs()?.moderationPrefs?.labelers?.some((l) => l.did === did)
}

export function toggleSubscribe(did: string): void {
  const on = !isSubscribed(did)
  const count = accountPrefs()?.moderationPrefs?.labelers?.length ?? 0
  if (on && count >= MAX_LABELERS) {
    showError('You can only subscribe to twenty labelers, and you’ve reached your limit of twenty.')
    return
  }
  void changeAccountPrefs(
    (p) => ({
      ...p,
      moderationPrefs: {
        ...p.moderationPrefs,
        labelers: on ? [...p.moderationPrefs.labelers, {did: did as `did:${string}:${string}`, labels: {}}] : p.moderationPrefs.labelers.filter((l) => l.did !== did),
      },
    }),
    (pds) => pds.call(on ? addLabeler : removeLabeler, did as never),
  ).catch(() => showError(on ? 'Couldn’t subscribe to this labeler.' : 'Couldn’t unsubscribe from this labeler.'))
}

/**
 * The labeler list in a new order (Moderation's drag). The order is the
 * account's own list, so it follows the account to every device; posts show
 * their labels in it. Labelers not named keep their order after the rest
 * (one subscribed elsewhere meanwhile).
 */
export function setLabelerOrder(dids: readonly string[]): Promise<void> {
  const ordered = <T extends {did: string}>(list: readonly T[]): T[] => {
    const rank = new Map(dids.map((d, i) => [d, i]))
    const at = (l: T) => rank.get(l.did) ?? dids.length
    return list
      .map((l, i) => ({l, i}))
      .sort((a, b) => at(a.l) - at(b.l) || a.i - b.i)
      .map((x) => x.l)
  }
  return changeAccountPrefs(
    (p) => ({...p, moderationPrefs: {...p.moderationPrefs, labelers: ordered(p.moderationPrefs.labelers)}}),
    (pds) =>
      pds.call(updatePreferences, (prefs) => {
        let changed = false
        const next = prefs.map((p) => {
          if (p.$type !== 'app.bsky.actor.defs#labelersPref') return p
          const list = (p as {labelers: Array<{did: string}>}).labelers
          const sorted = ordered(list)
          if (sorted.every((l, i) => l === list[i])) return p
          changed = true
          return {...p, labelers: sorted}
        })
        return changed ? (next as typeof prefs) : false
      }),
  ).then(() => undefined)
}
