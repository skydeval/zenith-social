import {createRoot, createSignal} from 'solid-js'

import type {ProfileBasic} from '../types'

/*
 * An account the chat service names `missing.invalid` (blocked either way,
 * deactivated, taken down or deleted) still has its DID. Its name is found
 * again from that: the signed-out profile first (blocks don't apply there,
 * so a blocked account keeps its name and picture), then the identity
 * directory's last known handle (an account that's gone keeps its handle
 * there). Each account is looked up once a session.
 */
const INVALID = new Set(['missing.invalid', 'handle.invalid', ''])
export const isMissingHandle = (handle: string | undefined) => INVALID.has(handle ?? '')

type Found = Partial<Pick<ProfileBasic, 'handle' | 'displayName' | 'avatar'>>

const store = createRoot(() => {
  const [found, setFound] = createSignal<ReadonlyMap<string, Found>>(new Map())
  return {found, setFound}
})
const asked = new Set<string>()

async function publicProfile(did: string): Promise<Found | undefined> {
  const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`)
  if (!res.ok) return undefined
  const p = (await res.json()) as {handle?: string; displayName?: string; avatar?: string}
  return {handle: p.handle && !isMissingHandle(p.handle) ? p.handle : undefined, displayName: p.displayName || undefined, avatar: p.avatar}
}

const handleIn = (aka: unknown) =>
  (Array.isArray(aka) ? aka : []).map((a) => (typeof a === 'string' && a.startsWith('at://') ? a.slice(5) : undefined)).find(Boolean)

/** The handle the identity directory last had for `did` (a deleted account's included). */
export async function lastHandle(did: string): Promise<string | undefined> {
  if (did.startsWith('did:plc:')) {
    const res = await fetch(`https://plc.directory/${did}/log/audit`)
    if (!res.ok) return undefined
    const log = (await res.json()) as {operation?: {alsoKnownAs?: unknown; handle?: unknown}}[]
    for (let i = log.length - 1; i >= 0; i--) {
      const op = log[i]?.operation
      const h = handleIn(op?.alsoKnownAs) ?? (typeof op?.handle === 'string' ? op.handle : undefined)
      if (h) return h
    }
    return undefined
  }
  if (did.startsWith('did:web:')) {
    const host = decodeURIComponent(did.slice('did:web:'.length).split(':')[0]!)
    const res = await fetch(`https://${host}/.well-known/did.json`)
    if (!res.ok) return undefined
    return handleIn(((await res.json()) as {alsoKnownAs?: unknown}).alsoKnownAs)
  }
  return undefined
}

async function recover(did: string) {
  let got: Found = {}
  try {
    got = (await publicProfile(did)) ?? {}
  } catch {
    /* The directory next. */
  }
  if (!got.handle) {
    try {
      const h = await lastHandle(did)
      if (h) got = {...got, handle: h}
    } catch {
      /* Left as it was. */
    }
  }
  if (got.handle || got.displayName || got.avatar) store.setFound((m) => new Map(m).set(did, got))
}

/** `p`, with its name, handle and picture found again when the chat service left them out. Reactive. */
export function recovered<P extends {did: string; handle: string}>(p: P): P {
  if (!isMissingHandle(p.handle)) return p
  if (!asked.has(p.did)) {
    asked.add(p.did)
    void recover(p.did)
  }
  const got = store.found().get(p.did)
  if (!got) return p
  return {
    ...p,
    handle: got.handle ?? p.handle,
    displayName: (p as {displayName?: string}).displayName || got.displayName,
    avatar: (p as {avatar?: string}).avatar || got.avatar,
  }
}

/*
 * A post Thread Lens filled in for an account that blocks you (or you
 * block) comes with only a handle: no picture or name. Those come from the
 * signed-out profile too, where blocks don't apply. Asked only for an
 * author with neither, once a visit; one with neither of its own just
 * stays as it is.
 */
export function filledIn<P extends {did: string; displayName?: string; avatar?: string}>(p: P): P {
  if (p.avatar || p.displayName || !p.did) return p
  if (!asked.has(p.did)) {
    asked.add(p.did)
    void recover(p.did)
  }
  const got = store.found().get(p.did)
  if (!got || (!got.avatar && !got.displayName)) return p
  return {...p, displayName: got.displayName, avatar: got.avatar}
}
