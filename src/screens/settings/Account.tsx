import {setPersonalDetails} from '@bsky/sdk'
import {createResource, createSignal, For, onCleanup, Show} from 'solid-js'

import {Field, Gate, StepForm} from '../../components/AccountForms'
import {Dialog} from '../../components/Dialog'
import {Group, SettingsPage, Toggle} from '../../components/settings'
import {type OpenSession} from '../../horizon/password-session'
import {setSelfLabel} from '../../horizon/profile-edit'
import {app, chat, com} from '../../lexicons'
import {formatCode} from '../../lib/settings-edits'
import {accountPrefs, changeAccountPrefs} from '../../state/account-prefs'
import {useApp} from '../../state/api-context'
import {announceDeck} from '../../state/deck'
import {saveBlob} from '../../lib/save-blob'

/*
 * Account: email (verify, change), password, handle, birthday, export,
 * deactivate and delete. Each flow makes its calls in a set order. The server refuses email, handle, deactivate and delete
 * over OAuth, so those dialogs ask for the password first and use a password
 * session for that dialog only (horizon/password-session). Automation label comes with Edit profile; the
 * kryphocron Unsent outbox comes with the kryphocron screens.
 */
type Flow = 'verify' | 'email' | 'password' | 'handle' | 'birthday' | 'export' | 'deactivate' | 'delete' | undefined

/**
 * The password calls, sent without the sign-in: neither needs it (the code
 * proves the account), and Bluesky's servers hand them on to bsky.social,
 * which refuses a DPoP-signed request ("DPoP requests cannot be proxied").
 */
async function passwordCall(pdsUrl: string | undefined, nsid: string, body: Record<string, unknown>): Promise<void> {
  if (!pdsUrl) throw new Error('Couldn’t find your account’s server.')
  const res = await fetch(`${pdsUrl.replace(/\/$/, '')}/xrpc/${nsid}`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)})
  if (res.ok) return
  const err = (await res.json().catch(() => ({}))) as {error?: string; message?: string}
  if (err.error === 'ExpiredToken' || err.error === 'InvalidToken') throw new Error('That code is wrong or has expired. Ask for a new one.')
  throw new Error(err.message || err.error || `Something went wrong (${res.status}).`)
}

export function AccountSettings() {
  const {bridge, signOut} = useApp()
  const pds = bridge.clients.pdsClient
  const [flow, setFlow] = createSignal<Flow>()
  const [notice, setNotice] = createSignal<string>()
  /* The password session for the open dialog, if it needs one. */
  const [gate, setGate] = createSignal<OpenSession>()
  onCleanup(() => void gate()?.close())
  const close = () => {
    void gate()?.close()
    setGate(undefined)
    setFlow(undefined)
  }
  const secure = () => gate()!.client
  const [session, {refetch}] = createResource(async () => {
    const s = await pds.call(com.atproto.server.getSession)
    return s as unknown as {email?: string; emailConfirmed?: boolean; handle: string}
  })
  /* Reading a failed resource throws, so check for the error first. */
  const email = () => (session.error ? undefined : session()?.email)
  const confirmed = () => (session.error ? false : !!session()?.emailConfirmed)
  const done = (text: string) => {
    close()
    setNotice(text)
    /* Through the always-there live region: one made with its text isn't always read. */
    announceDeck(text)
    void refetch()
  }

  /* Email: verify */
  const [verifySent, setVerifySent] = createSignal(false)
  const [code, setCode] = createSignal('')
  /* Email: change */
  const [needsToken, setNeedsToken] = createSignal<boolean>()
  const [newEmail, setNewEmail] = createSignal('')
  /* Password */
  const [resetSent, setResetSent] = createSignal(false)
  const [newPassword, setNewPassword] = createSignal('')
  /* Handle */
  const [handleMode, setHandleMode] = createSignal<'provider' | 'domain'>('provider')
  const [handle, setHandle] = createSignal('')
  const [server] = createResource(
    () => flow() === 'handle' || undefined,
    async () => (await pds.call(com.atproto.server.describeServer)) as unknown as {availableUserDomains: string[]},
  )
  const suffix = () => (server.error ? undefined : server()?.availableUserDomains?.[0])
  /* Birthday */
  const [birthday, setBirthday] = createSignal('')
  /* Delete */
  const [deleteSent, setDeleteSent] = createSignal(false)
  const [password, setPassword] = createSignal('')

  const open = (f: Flow) => {
    setNotice(undefined)
    setCode('')
    setVerifySent(false)
    setNeedsToken(undefined)
    setNewEmail('')
    setResetSent(false)
    setNewPassword('')
    setHandle('')
    setDeleteSent(false)
    setPassword('')
    const b = accountPrefs()?.birthDate
    setBirthday(b ? new Date(b).toISOString().slice(0, 10) : '')
    setFlow(f)
  }

  const exportRepo = async () => {
    const data = (await pds.call(com.atproto.sync.getRepo, {did: bridge.clients.did as never})) as unknown as Uint8Array
    await saveBytes('repo.car', data, 'application/vnd.ipld.car')
  }
  const exportChat = async () => {
    const data = (await bridge.chatClient.call(chat.bsky.actor.exportAccountData)) as unknown as Uint8Array
    await saveBytes('chat.jsonl', data, 'application/jsonl')
  }

  const rows: Array<{label: string; value?: () => string | undefined; action: string; flow: Flow; show?: () => boolean}> = [
    {label: 'Email', value: () => (session.loading ? 'Loading…' : (email() ?? '(no email)')), action: 'Update email', flow: 'email'},
    {label: 'Verify your email', action: 'Verify', flow: 'verify', show: () => !!email() && !confirmed()},
    {label: 'Password', action: 'Change', flow: 'password'},
    {label: 'Handle', value: () => `@${bridge.clients.handle}`, action: 'Change', flow: 'handle'},
    {
      label: 'Birthday',
      value: () => {
        const b = accountPrefs()?.birthDate
        return b ? new Date(b).toLocaleDateString(undefined, {dateStyle: 'long', timeZone: 'UTC'}) : 'Not set'
      },
      action: 'Edit',
      flow: 'birthday',
    },
  ]

  return (
    <SettingsPage title="Account">
      <Show when={notice()}>
        <p class="setting-tip">{notice()}</p>
      </Show>
      <Group title="Your account">
        <ul class="account-rows">
          <For each={rows}>
            {(r) => (
              <Show when={r.show?.() ?? true}>
                <li class="account-row">
                  <span>
                    <b>{r.label}</b>
                    <Show when={r.value}>{(v) => <span class="muted account-value">{v()()}</span>}</Show>
                  </span>
                  <button type="button" class="btn" onClick={() => open(r.flow)}>
                    {r.action}
                    <span class="sr"> {r.label.toLowerCase()}</span>
                  </button>
                </li>
              </Show>
            )}
          </For>
        </ul>
      </Group>
      <AutomationLabel />
      <Group title="Your data">
        <button type="button" class="btn" onClick={() => open('export')}>
          Export my data
        </button>
      </Group>
      <Group title="Leave">
        <div class="account-danger">
          <button type="button" class="btn" onClick={() => open('deactivate')}>
            Deactivate account
          </button>
          <button type="button" class="btn danger" onClick={() => open('delete')}>
            Delete account
          </button>
        </div>
      </Group>

      <Dialog open={flow() === 'verify'} onClose={close} title="Verify your email">
        <Gate open={gate} onOpen={setGate} onCancel={close} account={bridge.clients}>
        <Show
          when={verifySent()}
          fallback={
            <StepForm
              action="Send confirmation email"
              onCancel={close}
              onSubmit={async () => {
                await secure().call(com.atproto.server.requestEmailConfirmation)
                setVerifySent(true)
              }}
            >
              <p>We’ll send a code to {email()}.</p>
            </StepForm>
          }
        >
          <StepForm
            action="Confirm"
            onCancel={close}
            onSubmit={async () => {
              await secure().call(com.atproto.server.confirmEmail, {email: email()!, token: formatCode(code())})
              done('Email verified')
            }}
          >
            <p>Check {email()} for a code and enter it here.</p>
            <Field id="verify-code" label="Confirmation code" value={code()} onInput={setCode} autocomplete="one-time-code" />
          </StepForm>
        </Show>
        </Gate>
      </Dialog>

      <Dialog open={flow() === 'email'} onClose={close} title="Update email">
        <Gate open={gate} onOpen={setGate} onCancel={close} account={bridge.clients}>
        <Show
          when={needsToken() !== undefined}
          fallback={
            <StepForm
              action="Continue"
              onCancel={close}
              onSubmit={async () => {
                /* Ask the server first: a confirmed email needs a code sent to it. */
                const res = (await secure().call(com.atproto.server.requestEmailUpdate)) as unknown as {tokenRequired?: boolean}
                setNeedsToken(!!res?.tokenRequired)
              }}
            >
              <p>Your current email is {email() ?? '(no email)'}.</p>
            </StepForm>
          }
        >
          <StepForm
            action="Update email"
            onCancel={close}
            onSubmit={async () => {
              await secure().call(com.atproto.server.updateEmail, {
                email: newEmail().trim(),
                token: needsToken() ? formatCode(code()) : undefined,
              } as never)
              done('Email updated')
            }}
          >
            <Show when={needsToken()}>
              <p>We sent a code to {email()}.</p>
              <Field id="email-code" label="Confirmation code" value={code()} onInput={setCode} autocomplete="one-time-code" />
            </Show>
            <Field id="new-email" label="New email address" type="email" value={newEmail()} onInput={setNewEmail} autocomplete="email" />
          </StepForm>
        </Show>
        </Gate>
      </Dialog>

      <Dialog open={flow() === 'password'} onClose={close} title="Change password">
        <Show
          when={resetSent()}
          fallback={
            <StepForm
              action="Send code"
              onCancel={close}
              onSubmit={async () => {
                if (!email()) throw new Error('Your account has no email to send a code to.')
                await passwordCall(bridge.clients.pdsUrl, 'com.atproto.server.requestPasswordReset', {email: email()!})
                setResetSent(true)
              }}
            >
              <p>If you want to change your password, we will send you a code to verify that this is your account.</p>
            </StepForm>
          }
        >
          <StepForm
            action="Change password"
            onCancel={close}
            onSubmit={async () => {
              if (newPassword().length < 8) throw new Error('Password must be at least 8 characters long.')
              await passwordCall(bridge.clients.pdsUrl, 'com.atproto.server.resetPassword', {token: formatCode(code()), password: newPassword()})
              done('Password changed')
            }}
          >
            <Field id="reset-code" label="Reset code" value={code()} onInput={setCode} autocomplete="one-time-code" />
            <Field id="new-password" label="New password" type="password" value={newPassword()} onInput={setNewPassword} autocomplete="new-password" />
          </StepForm>
        </Show>
      </Dialog>

      <Dialog open={flow() === 'handle'} onClose={close} title="Change handle">
        <Gate open={gate} onOpen={setGate} onCancel={close} account={bridge.clients}>
        <StepForm
          action={handleMode() === 'domain' ? 'Verify and update' : 'Save'}
          onCancel={close}
          onSubmit={async () => {
            const raw = handle().trim().replace(/^@/, '').toLowerCase()
            if (!raw) throw new Error('Please enter a handle.')
            const full = handleMode() === 'provider' && suffix() ? `${raw}${suffix()}` : raw
            if (handleMode() === 'domain') {
              /* Check the domain resolves to this account before switching. */
              const res = (await pds.call(com.atproto.identity.resolveHandle, {handle: full as never})) as unknown as {did?: string}
              if (res?.did !== bridge.clients.did) throw new Error('That domain doesn’t point to your account yet.')
            }
            await secure().call(com.atproto.identity.updateHandle, {handle: full as never})
            done(`Handle changed to @${full}. It shows everywhere once your profile reloads.`)
          }}
        >
          <fieldset class="setting-choice">
            <legend>Kind of handle</legend>
            <div class="seg">
              <label class="seg-opt">
                <input type="radio" name="handle-mode" checked={handleMode() === 'provider'} onChange={() => setHandleMode('provider')} />
                <span>From your provider</span>
              </label>
              <label class="seg-opt">
                <input type="radio" name="handle-mode" checked={handleMode() === 'domain'} onChange={() => setHandleMode('domain')} />
                <span>Your own domain</span>
              </label>
            </div>
          </fieldset>
          {/* Field, with the DNS steps tied to it as its description (in domain mode). */}
          <label for="new-handle" class="field-label">
            {handleMode() === 'provider' && suffix() ? `New handle (ends ${suffix()})` : 'Your domain'}
          </label>
          <input
            id="new-handle"
            class="input"
            type="text"
            value={handle()}
            autocomplete="off"
            aria-describedby={handleMode() === 'domain' ? 'new-handle-dns' : undefined}
            onInput={(e) => setHandle(e.currentTarget.value)}
          />
          <Show when={handleMode() === 'domain'}>
            <p id="new-handle-dns" class="muted setting-desc">
              Add a DNS TXT record for <code>_atproto.{handle().trim() || 'your-domain.com'}</code> with the value <code>did={bridge.clients.did}</code>, then verify.
            </p>
          </Show>
        </StepForm>
        </Gate>
      </Dialog>

      <Dialog open={flow() === 'birthday'} onClose={close} title="Birthday" description="This information is private and not shared with other users.">
        <StepForm
          action="Save"
          onCancel={close}
          onSubmit={async () => {
            if (!birthday()) throw new Error('Please enter your birthday.')
            const date = new Date(`${birthday()}T00:00:00.000Z`)
            await changeAccountPrefs(
              (p) => ({...p, birthDate: date}),
              (c) => c.call(setPersonalDetails, {birthDate: date}),
            )
            done('Birthday saved')
          }}
        >
          <Field id="birthday" label="Birthday" type="date" value={birthday()} onInput={setBirthday} autocomplete="bday" />
        </StepForm>
      </Dialog>

      <Dialog open={flow() === 'export'} onClose={close} title="Export my data">
        <p>Download your account repository as a CAR file. It contains all public data records. It doesn’t include media such as images, or your kryphocron posts.</p>
        <div class="dialog-actions">
          <ExportButton label="Download CAR file" run={exportRepo} />
          <ExportButton label="Download chat data" run={exportChat} />
          <button type="button" class="btn" onClick={close}>
            Close
          </button>
        </div>
      </Dialog>

      <Dialog
        open={flow() === 'deactivate'}
        onClose={close}
        title="Deactivate account"
        description="Your profile, posts, feeds, and lists will no longer be visible to other Bluesky users. You can reactivate your account at any time by logging in."
      >
        <Gate open={gate} onOpen={setGate} onCancel={close} account={bridge.clients}>
        <StepForm
          action="Yes, deactivate"
          danger
          onCancel={close}
          onSubmit={async () => {
            await secure().call(com.atproto.server.deactivateAccount, {})
            await gate()?.close()
            await signOut()
          }}
        >
          <p class="muted">There is no time limit for account deactivation, come back any time.</p>
          <p class="muted">If you're trying to change your handle or email, do so before you deactivate.</p>
        </StepForm>
        </Gate>
      </Dialog>

      <Dialog open={flow() === 'delete'} onClose={close} title="Delete account">
        <Gate open={gate} onOpen={setGate} onCancel={close} account={bridge.clients}>
        <Show
          when={deleteSent()}
          fallback={
            <StepForm
              action="Send email"
              onCancel={close}
              onSubmit={async () => {
                await secure().call(com.atproto.server.requestAccountDelete)
                setDeleteSent(true)
              }}
            >
              <p>For security reasons, we’ll need to send a confirmation code to your email address {email() ?? ''}.</p>
              <p class="muted">You can also temporarily deactivate your account instead, and reactivate it at any time.</p>
            </StepForm>
          }
        >
          <StepForm
            action="Delete my account"
            danger
            onCancel={close}
            onSubmit={async () => {
              if (!password()) throw new Error('Please enter your password.')
              /* Tell the chat service first; it throws if that fails, so nothing is half done. */
              await bridge.chatClient.call(chat.bsky.actor.deleteAccount)
              await secure().call(com.atproto.server.deleteAccount, {
                did: bridge.clients.did as never,
                password: password(),
                token: formatCode(code()),
              })
              await gate()?.close()
              await signOut()
            }}
          >
            <p>Check {email()} for an email with the confirmation code to enter below.</p>
            <p class="setting-error-inline">This will irreversibly delete your Bluesky account @{bridge.clients.handle} and all associated data.</p>
            <Field id="delete-code" label="Confirmation code" value={code()} onInput={setCode} autocomplete="one-time-code" />
            <Field id="delete-password" label="Password" type="password" value={password()} onInput={setPassword} autocomplete="current-password" />
          </StepForm>
        </Show>
        </Gate>
      </Dialog>
    </SettingsPage>
  )
}

/** The Automation label: the 'bot' self-label on your profile. */
function AutomationLabel() {
  const {bridge} = useApp()
  const c = bridge.clients
  const [on, setOn] = createSignal<boolean>()
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const [profile] = createResource(async () => {
    const p = (await c.appviewClient.call(app.bsky.actor.getProfile, {actor: c.did as never})) as unknown as {labels?: Array<{val: string; src?: string}>}
    return !!p.labels?.some((l) => l.val === 'bot' && l.src === c.did)
  })
  const shown = () => on() ?? (profile.error ? undefined : profile())
  return (
    <Group
      title="Automation label"
      description="This label lets the world know that this account is automated. If turned on, this label appears next to the account's name on their profile and posts. It can be turned on or off at any time."
    >
      <Toggle
        id="automation-label"
        label="Show automation label"
        checked={!!shown()}
        disabled={shown() === undefined}
        busy={busy()}
        onChange={(v) => {
          if (busy()) return
          const before = shown()
          setOn(v)
          setBusy(true)
          setError(undefined)
          void setSelfLabel(c.pdsClient, 'bot', v)
            .catch((e) => {
              setOn(before)
              setError(e instanceof Error ? e.message : String(e))
            })
            .finally(() => setBusy(false))
        }}
      />
      <Show when={error()}>
        <p class="setting-error-inline" role="alert">
          {error()}
        </p>
      </Show>
    </Group>
  )
}

function ExportButton(props: {label: string; run: () => Promise<void>}) {
  const [state, setState] = createSignal<'idle' | 'busy' | 'done' | 'failed'>('idle')
  /* Its own live region, always there and inside the dialog (the page's is inert behind it). */
  const said = () => (state() === 'done' ? `${props.label}: saved` : state() === 'failed' ? `${props.label}: couldn’t save. Try again.` : '')
  return (
    <>
    <span class="sr" role="status">
      {said()}
    </span>
    <button
      type="button"
      class="btn"
      aria-disabled={state() === 'busy' ? 'true' : undefined}
      onClick={() => {
        if (state() === 'busy') return
        setState('busy')
        props.run().then(
          () => setState('done'),
          () => setState('failed'),
        )
      }}
    >
      {state() === 'busy' ? 'Preparing…' : state() === 'done' ? 'Saved' : state() === 'failed' ? 'Couldn’t save – try again' : props.label}
    </button>
    </>
  )
}

function saveBytes(name: string, data: Uint8Array, type: string) {
  return saveBlob(new Blob([data as BlobPart], {type}), name)
}
