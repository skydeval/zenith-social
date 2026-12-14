import {createSignal, createUniqueId, Index, Show} from 'solid-js'

import {MAX_OPTIONS, type PollEdit, pollEditProblem, type PollView} from '../lib/poll'

/*
 * Editing your running poll, in place of its choices: the question, each
 * choice's wording, adding choices (at the end) and removing them (their
 * votes stop counting; the place is kept so the others don't move), and when
 * it ends (up to 7 days from posting). Order can't change: votes point at a
 * choice by its place.
 */

/** A datetime-local value (local time, to the minute) for an ISO time. */
function localInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function PollEditor(props: {poll: PollView; onSave: (edit: PollEdit) => Promise<void>; onCancel: () => void}) {
  const uid = createUniqueId()
  const [question, setQuestion] = createSignal(props.poll.question ?? '')
  const [options, setOptions] = createSignal(props.poll.options.map((o) => ({text: o.text, removed: !!o.removed, existing: true})))
  const [ends, setEnds] = createSignal(localInput(props.poll.endsAt))
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const createdAt = () => props.poll.createdAt ?? props.poll.endsAt
  const edit = (): PollEdit => ({question: question(), options: options().map(({text, removed}) => ({text, removed})), endsAt: new Date(ends()).toISOString()})
  const problem = () => pollEditProblem(edit(), createdAt())
  const maxEnd = () => (props.poll.createdAt ? localInput(new Date(Date.parse(props.poll.createdAt) + 7 * 86_400_000).toISOString()) : undefined)

  const save = async (e: Event) => {
    e.preventDefault()
    const why = problem()
    if (why) return void setError(why)
    setBusy(true)
    setError(undefined)
    try {
      await props.onSave(edit())
    } catch (err) {
      setError(`Couldn’t save the poll: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      class="poll-edit"
      aria-label="Edit poll"
      aria-busy={busy()}
      onSubmit={save}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          props.onCancel()
        }
      }}
    >
      <label class="form-label" for={`${uid}-q`}>
        Question (optional)
      </label>
      <input id={`${uid}-q`} class="input" type="text" value={question()} onInput={(e) => setQuestion(e.currentTarget.value)} />
      <fieldset class="poll-edit-choices">
        <legend>Choices</legend>
        <Index each={options()}>
          {(o, i) => (
            <div class="cmp-poll-row" classList={{removed: o().removed}}>
              <label class="sr" for={`${uid}-o-${i}`}>
                Choice {i + 1}
                {o().removed ? ' (removed)' : ''}
              </label>
              <input
                id={`${uid}-o-${i}`}
                class="input"
                type="text"
                value={o().text}
                disabled={o().removed}
                onInput={(e) => {
                  const v = e.currentTarget.value
                  setOptions((all) => all.map((x, j) => (j === i ? {...x, text: v} : x)))
                }}
              />
              <Show
                when={o().existing}
                fallback={
                  <button type="button" class="btn" aria-label={`Remove choice ${i + 1}`} onClick={() => setOptions((all) => all.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                }
              >
                {/* A choice already voted on is removed in place (its votes stop counting), or put back. */}
                <button type="button" class="btn" aria-pressed={o().removed} onClick={() => setOptions((all) => all.map((x, j) => (j === i ? {...x, removed: !x.removed} : x)))}>
                  {o().removed ? 'Put back' : 'Remove'}
                  <span class="sr"> choice {i + 1}</span>
                </button>
              </Show>
            </div>
          )}
        </Index>
        <Show when={options().length < MAX_OPTIONS}>
          <button
            type="button"
            class="btn"
            onClick={() => {
              const n = options().length
              setOptions((all) => [...all, {text: '', removed: false, existing: false}])
              requestAnimationFrame(() => document.getElementById(`${uid}-o-${n}`)?.focus())
            }}
          >
            Add a choice
          </button>
        </Show>
      </fieldset>
      <label class="form-label" for={`${uid}-ends`}>
        Ends
      </label>
      <input id={`${uid}-ends`} class="input" type="datetime-local" value={ends()} max={maxEnd()} onInput={(e) => setEnds(e.currentTarget.value)} />
      <p class="poll-note muted">Removing a choice stops its votes counting; people who chose it can vote again. Choices keep their order.</p>
      <Show when={error()}>
        <p class="setting-error-inline" role="alert">
          {error()}
        </p>
      </Show>
      <div class="cmp-poll-foot">
        <button type="submit" class="btn primary" disabled={busy()}>
          Save poll
        </button>
        <button type="button" class="btn" onClick={() => props.onCancel()}>
          Cancel
        </button>
      </div>
    </form>
  )
}
