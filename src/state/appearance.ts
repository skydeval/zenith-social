import {unwrap} from 'solid-js/store'

import type {Appearance} from '#/horizon/appearance/model'
import {phoneDevice} from '../lib/phone'
import {setSettings, settings} from './settings'

/*
 * Theme, backdrop and text, kept apart for phones and tablets (any size,
 * either way up) and computers: each follows the account to its other devices on its own
 * (settings.appearance and settings.phoneAppearance). Until something is
 * changed on a phone or tablet, it shows the same as computers; the first
 * change there starts its own copy from them.
 */
export function appearance(): Appearance {
  return (phoneDevice() && settings.phoneAppearance) || settings.appearance
}

/** Change one part of the appearance of this kind of device. */
export function setAppearance<K extends keyof Appearance>(k: K, v: Appearance[K]) {
  if (!phoneDevice()) return void setSettings('appearance', k as never, v as never)
  if (!settings.phoneAppearance) {
    const start = structuredClone(unwrap(settings.appearance)) as Appearance
    return void setSettings('phoneAppearance', {...start, [k]: v})
  }
  setSettings('phoneAppearance', k as never, v as never)
}
