import {createEffect, createSignal, For, on, onMount, Show, type JSX} from 'solid-js'

import {PATTERN_NAMES, PRESET_SLOT_COUNT, STRIPES_MAX} from '#/horizon/appearance/model'
import {
  addStripe,
  canAddStripe,
  canRemoveStripe,
  type Channel,
  type ColorDraft,
  editorConfig,
  type EditorState,
  initEditor,
  isDraftValid,
  isEditorValid,
  moveStripe,
  onHexBlur,
  onHexChange,
  onSlider,
  removeStripe,
  sameConfig,
  setMode,
  setStripe,
} from '#/horizon/appearance/settings/editor'
import {PICKER_SECTIONS} from '#/horizon/appearance/settings/picker'
import {
  BACKDROP_CUSTOM,
  BACKDROP_SEASON_AUTO,
  BACKDROP_SKIES_AUTO,
  type BackdropDef,
  customDef,
  resolveBackdrop,
} from '#/horizon/backdrops/registry'

import {BackdropSwatch} from '../../components/BackdropSwatch'
import {Dialog} from '../../components/Dialog'
import {focusAfter} from '../../lib/focus'
import {phoneDevice} from '../../lib/phone'
import {Choice, Group, SettingsPage, Toggle} from '../../components/settings'
import {LabelColours} from './LabelColours'
import {setSettings, settings} from '../../state/settings'
import {appearance, setAppearance} from '../../state/appearance'
import type {Appearance} from '#/horizon/appearance/model'

/*
 * Appearance, with its Zenith sections, on the app's own settings.
 * Everything applies as it changes. The phone frame waits for the phone
 * layout.
 */
const SWATCH = 36

const SECTION_TITLE: Record<string, string> = {
  system: 'None',
  pride: 'Flags',
  materials: 'Materials',
  calm: 'Calm',
  nature: 'Nature',
  seasonal: 'Seasonal',
  skies: 'Skies',
  space: 'Space',
  gems: 'Gems',
  blobs: 'Color blobs',
  aesthetics: 'Aesthetics',
}

/** A def's display name: its message descriptor in English. */
function nameOf(def: BackdropDef) {
  const n = def.name as {message?: string; id?: string} | string | undefined
  return typeof n === 'string' ? n : (n?.message ?? n?.id ?? def.id)
}

/* ---------- Backdrops ---------- */

function BackdropPicker() {
  const [hover, setHover] = createSignal<{section: string; name: string}>()
  const selected = () => appearance().backdrop
  const season = () => ({month: new Date().getMonth(), southern: settings.southern})
  const pick = (id: string) => setAppearance('backdrop', id)
  /* The auto backdrops show what they'd draw now. */
  const shown = (def: BackdropDef) =>
    def.id === BACKDROP_SKIES_AUTO || def.id === BACKDROP_SEASON_AUTO
      ? (resolveBackdrop({...appearance(), backdrop: def.id}, undefined, season()) ?? def)
      : def

  return (
    <fieldset class="backdrop-picker">
      <legend>Backdrop</legend>
      <For each={PICKER_SECTIONS}>
        {(section) => (
          <div class="backdrop-section">
            <p class="backdrop-section-title" aria-hidden="true">
              {SECTION_TITLE[section.collection] ?? section.collection}
              <Show when={hover()?.section === section.collection && section.collection !== 'system'}>
                <span class="muted"> · {hover()!.name}</span>
              </Show>
            </p>
            <div class="swatches">
              <For each={section.defs}>
                {(def) => {
                  const isNone = () => (def.stripes?.length ?? 0) === 0 && !def.layers
                  return (
                    <label
                      class="swatch"
                      classList={{none: isNone()}}
                      title={nameOf(def)}
                      onMouseEnter={() => setHover({section: section.collection, name: nameOf(def)})}
                      onMouseLeave={() => setHover(undefined)}
                    >
                      <input
                        type="radio"
                        name="backdrop"
                        class="sr"
                        value={def.id}
                        checked={selected() === def.id}
                        onChange={() => pick(def.id)}
                        onFocus={() => setHover({section: section.collection, name: nameOf(def)})}
                        onBlur={() => setHover(undefined)}
                      />
                      <Show when={!isNone()} fallback={<span class="swatch-none" aria-hidden="true" />}>
                        <BackdropSwatch def={shown(def)} size={SWATCH} />
                      </Show>
                      <span class="sr">
                        {SECTION_TITLE[section.collection]}: {nameOf(def)}
                      </span>
                    </label>
                  )
                }}
              </For>
            </div>
          </div>
        )}
      </For>
      <Toggle
        id="grain"
        label="Film grain"
        checked={settings.grain}
        onChange={(v) => setSettings('grain', v)}
        description="A fine grain over the backdrop that softens its gradients."
      />
      <label class="swatch custom-chip">
        <input type="radio" name="backdrop" class="sr" value={BACKDROP_CUSTOM} checked={selected() === BACKDROP_CUSTOM} onChange={() => pick(BACKDROP_CUSTOM)} />
        <BackdropSwatch def={customDef(appearance().custom) as BackdropDef} size={14} round />
        <span>Custom</span>
      </label>
      <Show when={selected() === BACKDROP_SEASON_AUTO}>
        <Toggle
          id="southern"
          label="Southern hemisphere"
          checked={settings.southern}
          onChange={(v) => setSettings('southern', v)}
          description="Follows the seasons by southern months: summer from December, winter from June."
        />
      </Show>
      <Show when={selected() === BACKDROP_CUSTOM}>
        <CustomEditor />
      </Show>
    </fieldset>
  )
}

/* ---------- Custom editor, on the shared backdrop editor state ---------- */

const CHANNELS: Array<{c: Channel; label: string}> = [
  {c: 'r', label: 'Red'},
  {c: 'g', label: 'Green'},
  {c: 'b', label: 'Blue'},
]

function ColorField(props: {id: string; label: string; draft: ColorDraft; onChange: (d: ColorDraft) => void}) {
  return (
    <fieldset class="color-field">
      <legend>{props.label}</legend>
      <div class="color-row">
        <span class="color-dot" aria-hidden="true" style={{background: `rgb(${props.draft.rgb.r} ${props.draft.rgb.g} ${props.draft.rgb.b})`}} />
        <label class="sr" for={`${props.id}-hex`}>
          {props.label}, hex
        </label>
        <input
          id={`${props.id}-hex`}
          class="hex-input"
          value={props.draft.hexDraft}
          aria-invalid={!isDraftValid(props.draft)}
          aria-describedby={`${props.id}-hex-hint`}
          onInput={(e) => props.onChange(onHexChange(props.draft, e.currentTarget.value))}
          onBlur={() => props.onChange(onHexBlur(props.draft))}
        />
      </div>
      {/* The format, always tied to the field; it turns into the error when the code isn't valid (not colour alone). */}
      <p id={`${props.id}-hex-hint`} class="muted setting-desc" classList={{'setting-error-inline': !isDraftValid(props.draft)}}>
        {isDraftValid(props.draft) ? '6-digit hex, like #1A2B3C' : 'Not a colour yet: use a 6-digit hex, like #1A2B3C'}
      </p>
      <For each={CHANNELS}>
        {(ch) => (
          <label class="rgb-slider">
            <span>{ch.label}</span>
            <input
              type="range"
              min="0"
              max="255"
              value={props.draft.rgb[ch.c]}
              onInput={(e) => props.onChange(onSlider(props.draft, ch.c, Number(e.currentTarget.value)))}
            />
            {/* Shown, not part of the name: the slider gives its own value. */}
            <output aria-hidden="true">{props.draft.rgb[ch.c]}</output>
          </label>
        )}
      </For>
    </fieldset>
  )
}

function CustomEditor() {
  const [state, setState] = createSignal<EditorState>(initEditor(appearance().custom))
  /* Apply each valid change at once, as the backdrop's preview. */
  createEffect(
    on(state, (s) => {
      if (!isEditorValid(s)) return
      const next = editorConfig(s)
      if (!sameConfig(next, appearance().custom)) setAppearance('custom', next)
    }),
  )
  const update = (fn: (s: EditorState) => EditorState) => setState((s) => fn(s))

  return (
    <div class="custom-editor">
      <Choice
        legend="Custom style"
        name="custom-mode"
        value={state().mode}
        options={[
          {value: 'solid', label: 'Solid'},
          {value: 'twoTone', label: 'Two-tone'},
          {value: 'stripes', label: 'Stripes'},
        ]}
        onChange={(m) => update((s) => setMode(s, m))}
      />
      <Show when={state().mode !== 'stripes'}>
        <ColorField
          id="color-a"
          label={state().mode === 'solid' ? 'Color' : 'Top left'}
          draft={state().a}
          onChange={(d) => update((s) => ({...s, a: d}))}
        />
        <Show when={state().mode === 'twoTone'}>
          <ColorField id="color-b" label="Bottom right" draft={state().b} onChange={(d) => update((s) => ({...s, b: d}))} />
        </Show>
        <Show when={state().mode === 'solid'}>
          <Choice
            legend="Pattern"
            name="custom-pattern"
            value={(state().pattern ?? 'none') as string}
            options={[{value: 'none', label: 'None'}, ...PATTERN_NAMES.map((p) => ({value: p, label: p[0]!.toUpperCase() + p.slice(1)}))]}
            onChange={(p) => update((s) => ({...s, pattern: p === 'none' ? undefined : (p as never)}))}
          />
        </Show>
      </Show>
      <Show when={state().mode === 'stripes'}>
        <ol class="stripes" aria-label="Stripes, top to bottom">
          <For each={state().stripes ?? []}>
            {(stripe, i) => (
              <li class="stripe">
                <ColorField id={`stripe-${i()}`} label={`Stripe ${i() + 1}`} draft={stripe} onChange={(d) => update((s) => setStripe(s, i(), d))} />
                <div class="stripe-actions">
                  {/* aria-disabled, and focus follows the stripe, so it isn't lost as stripes move (WCAG 2.4.3). */}
                  <button
                    type="button"
                    class="btn"
                    data-op="up"
                    aria-disabled={i() === 0 ? 'true' : undefined}
                    onClick={(e) => {
                      if (i() === 0) return
                      const list = e.currentTarget.closest('ol')
                      const to = i() - 1
                      update((s) => moveStripe(s, i(), -1))
                      focusAfter(() => list?.children[to]?.querySelector('[data-op="up"]'))
                    }}
                  >
                    Move stripe {i() + 1} up
                  </button>
                  <button
                    type="button"
                    class="btn"
                    data-op="down"
                    aria-disabled={i() === (state().stripes?.length ?? 0) - 1 ? 'true' : undefined}
                    onClick={(e) => {
                      if (i() === (state().stripes?.length ?? 0) - 1) return
                      const list = e.currentTarget.closest('ol')
                      const to = i() + 1
                      update((s) => moveStripe(s, i(), 1))
                      focusAfter(() => list?.children[to]?.querySelector('[data-op="down"]'))
                    }}
                  >
                    Move stripe {i() + 1} down
                  </button>
                  <button
                    type="button"
                    class="btn"
                    data-op="remove"
                    aria-disabled={canRemoveStripe(state()) ? undefined : 'true'}
                    onClick={(e) => {
                      if (!canRemoveStripe(state())) return
                      const list = e.currentTarget.closest('ol')
                      const at = i()
                      update((s) => removeStripe(s, at))
                      focusAfter([() => (list?.children[at] ?? list?.children[at - 1])?.querySelector('[data-op="remove"]'), '#add-stripe'])
                    }}
                  >
                    Remove stripe {i() + 1}
                  </button>
                </div>
              </li>
            )}
          </For>
        </ol>
        <button
          id="add-stripe"
          type="button"
          class="btn"
          aria-disabled={canAddStripe(state()) ? undefined : 'true'}
          onClick={() => canAddStripe(state()) && update(addStripe)}
        >
          Add a stripe ({state().stripes?.length ?? 0} of {STRIPES_MAX})
        </button>
      </Show>
      <Presets onLoad={(custom) => setState(initEditor(custom))} />
    </div>
  )
}

function Presets(props: {onLoad: (custom: Appearance['custom']) => void}) {
  const slots = () => {
    const p = (appearance().presets ?? []) as Array<{custom: Appearance['custom']; savedAt: string} | null>
    return Array.from({length: PRESET_SLOT_COUNT}, (_, i) => p[i] ?? null)
  }
  const [replacing, setReplacing] = createSignal<number>()
  const save = (i: number) => {
    const next = [...slots()]
    next[i] = {custom: {...appearance().custom}, savedAt: new Date().toISOString()}
    setAppearance('presets', next as never)
  }
  return (
    <fieldset class="presets">
      <legend>Presets</legend>
      <p class="muted setting-desc">Save your custom backdrop to a slot, and load it back any time.</p>
      <ol class="preset-slots">
        <For each={slots()}>
          {(slot, i) => (
            <li class="preset">
              <Show when={slot} fallback={<span class="preset-empty" aria-hidden="true" />}>
                {(s) => <BackdropSwatch def={customDef(s().custom) as BackdropDef} size={28} />}
              </Show>
              <button
                type="button"
                class="btn"
                disabled={!slot}
                onClick={() => {
                  const s = slot
                  if (s) {
                    setAppearance('custom', {...s.custom})
                    props.onLoad(s.custom)
                  }
                }}
              >
                Load preset {i() + 1}
              </button>
              {/* A filled slot asks first: saving replaces what's there. */}
              <button type="button" class="btn" onClick={() => (slot ? setReplacing(i()) : save(i()))}>
                Save to preset {i() + 1}
              </button>
            </li>
          )}
        </For>
      </ol>
      <Dialog
        open={replacing() !== undefined}
        onClose={() => setReplacing(undefined)}
        title={`Replace preset ${(replacing() ?? 0) + 1}?`}
        description="Your custom backdrop takes its place. The one saved there now is lost."
      >
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={() => setReplacing(undefined)}>
            Cancel
          </button>
          <button
            type="button"
            class="btn primary"
            onClick={() => {
              const i = replacing()
              setReplacing(undefined)
              if (i !== undefined) save(i)
            }}
          >
            Replace
          </button>
        </div>
      </Dialog>
    </fieldset>
  )
}

/* ---------- Softness ---------- */

function SoftnessSliders() {
  return (
    <div class="softness">
      <p class="muted setting-desc">In dim and dark, calms the backdrop’s colors without darkening them. 0 shows them in full.</p>
      <For each={['dim', 'dark'] as const}>
        {(t) => (
          <label class="rgb-slider">
            <span>
              {t === 'dim' ? 'Dim' : 'Dark'}
              <span class="sr"> softness</span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              value={settings.softness[t]}
              aria-valuetext={settings.softness[t] === 0 ? '0, full colour' : `${settings.softness[t]} of 100`}
              onInput={(e) => setSettings('softness', t, Number(e.currentTarget.value))}
            />
            <output aria-hidden="true">{settings.softness[t]}</output>
          </label>
        )}
      </For>
    </div>
  )
}

export function AppearanceSettings() {
  return (
    <SettingsPage title="Appearance">
      <p class="setting-tip pad">
        {phoneDevice() ? 'Theme, backdrop and text here are for phones and tablets: they follow your account to your other phones and tablets, and computers keep their own.' : 'Theme, backdrop and text here are for computers: they follow your account to your other computers, and phones and tablets keep their own.'}
      </p>
      <Group title="Theme">
        <Choice
          legend="Color mode"
          name="color-mode"
          value={appearance().colorMode ?? 'system'}
          options={[
            {value: 'system', label: 'System'},
            {value: 'light', label: 'Light'},
            {value: 'dark', label: 'Dark'},
          ]}
          onChange={(v) => setAppearance('colorMode', v)}
        />
        <Choice
          legend="Dark theme"
          name="dark-theme"
          value={appearance().darkTheme ?? 'dark'}
          options={[
            {value: 'dim', label: 'Dim'},
            {value: 'dark', label: 'Dark'},
          ]}
          onChange={(v) => setAppearance('darkTheme', v)}
        />
        <Toggle
          id="match-backdrop"
          label="Match colors to backdrop"
          checked={settings.matchBackdrop}
          onChange={(v) => setSettings('matchBackdrop', v)}
          description="Buttons, tabs, badges and the music player take your backdrop's colors, in light, dim and dark. Off, they stay Zenith Social's own. Custom backdrops keep Zenith Social's own for now."
        />
        <Toggle
          id="backdrop-sides"
          label="Backdrop down the sides"
          checked={settings.backdropSides}
          onChange={(v) => setSettings('backdropSides', v)}
          description="On a phone, your backdrop shows in a strip down each side of the page. Off, the page fills the screen from edge to edge."
        />
      </Group>
      <Group title="Text">
        <Choice
          legend="Font"
          name="font"
          value={appearance().font ?? 'theme'}
          options={[
            {value: 'theme', label: 'Theme'},
            {value: 'system', label: 'System'},
          ]}
          onChange={(v) => setAppearance('font', v)}
        />
        <Choice
          legend="Font size"
          name="font-size"
          value={appearance().fontSize ?? 'default'}
          options={[
            {value: 'smaller', label: 'Smaller'},
            {value: 'default', label: 'Default'},
            {value: 'larger', label: 'Larger'},
          ]}
          onChange={(v) => setAppearance('fontSize', v)}
        />
      </Group>
      <Group title="Backdrops">
        <BackdropPicker />
      </Group>
      <Group title="Backdrop softness">
        <SoftnessSliders />
      </Group>
      <Group title="Label colours" description="Give each labeler’s labels their own colour and look, so you can tell at a glance who labelled a post.">
        <LabelColours />
      </Group>
    </SettingsPage>
  )
}
