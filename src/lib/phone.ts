import {createRoot, createSignal} from 'solid-js'

/*
 * The phone layout (screens/Phone.tsx): under 800px wide. The same width as
 * phone.css's
 * `@media (max-width: 799px)`.
 */
export const PHONE_QUERY = '(max-width: 799px)'

export const phone = createRoot(() => {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE_QUERY) : undefined
  const [on, setOn] = createSignal(!!q?.matches)
  q?.addEventListener?.('change', (e) => setOn(e.matches))
  return on
})

/*
 * A phone, whichever way it's turned: the phone layout, or a touch screen
 * under 800px tall (a phone on its side, in the wide layout). Theme,
 * backdrop and text follow this rather than the layout, so turning a phone
 * doesn't change them.
 */
export const PHONE_DEVICE_QUERY = `${PHONE_QUERY}, (max-height: 799px) and (pointer: coarse)`

export const phoneDevice = createRoot(() => {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE_DEVICE_QUERY) : undefined
  const [on, setOn] = createSignal(!!q?.matches)
  q?.addEventListener?.('change', (e) => setOn(e.matches))
  return on
})
