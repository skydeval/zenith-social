/** Your own lists first, then the ones you subscribe to (muting or blocking), each once. */
export function mergeModLists<L extends {uri: string}>(own: L[], ...subscribed: L[][]): L[] {
  const seen = new Set(own.map((l) => l.uri))
  const out = [...own]
  for (const l of subscribed.flat()) {
    if (seen.has(l.uri)) continue
    seen.add(l.uri)
    out.push(l)
  }
  return out
}
