/*
 * The sign-in helper.
 *
 * Zenith Social is a confidential OAuth client: its sign-in requests carry a
 * client assertion signed with Zenith Social's private key, which lives only
 * here, as the SIGNIN_KEY secret (a private JWK with its kid). The browser
 * keeps the session and its own DPoP key and talks to the PDS directly for
 * everything else; only the requests that need the client's signature (PAR,
 * token: the code exchange and every renewal, revocation) come through here.
 * This adds the assertion, forwards the request to the account's
 * authorization server otherwise unchanged (the browser's DPoP proof
 * included), and returns the answer unchanged. It keeps nothing and logs no
 * bodies.
 */

type Env = {SIGNIN_KEY?: string}
type Ctx = {request: Request; env: Env}

const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const METADATA_TTL_MS = 5 * 60_000

/* Authorization server metadata, per origin, in this isolate (the Cache API does nothing on *.pages.dev). */
const metadataCache = new Map<string, {at: number; meta: Record<string, unknown>}>()

/*
 * Per address, in this isolate: Bluesky's server gives a confidential client
 * one shared budget for starting sign-ins (3000 per 5 minutes for the whole
 * client), so one address can't spend it for everyone. Best effort (isolates
 * are many); a Cloudflare rate-limiting rule backs it up.
 */
const LIMITS = {par: {n: 6, ms: 60_000}, any: {n: 60, ms: 60_000}}
const hits = new Map<string, {n: number; reset: number}>()
function allowed(key: string, limit: {n: number; ms: number}, now: number): boolean {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
  const h = hits.get(key)
  if (!h || h.reset < now) {
    hits.set(key, {n: 1, reset: now + limit.ms})
    return true
  }
  h.n++
  return h.n <= limit.n
}

const json = (status: number, error: string, message: string) =>
  new Response(JSON.stringify({error, error_description: message}), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}})

const b64url = (bytes: Uint8Array | ArrayBuffer) => {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const b64urlJson = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)))

let keyCache: {raw: string; key: CryptoKey; kid: string} | undefined
async function signingKey(env: Env) {
  const raw = env.SIGNIN_KEY
  if (!raw) throw new Error('no signing key')
  if (keyCache?.raw === raw) return keyCache
  const jwk = JSON.parse(raw) as JsonWebKey & {kid?: string}
  if (!jwk.kid || !jwk.d) throw new Error('bad signing key')
  const key = await crypto.subtle.importKey('jwk', {kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d}, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign'])
  keyCache = {raw, key, kid: jwk.kid}
  return keyCache
}

/** A client assertion for `issuer`: ES256, iss = sub = the client id, a fresh jti, 60 seconds. */
async function assertion(env: Env, clientId: string, issuer: string): Promise<string> {
  const {key, kid} = await signingKey(env)
  const iat = Math.floor(Date.now() / 1000)
  const head = b64urlJson({alg: 'ES256', kid, typ: 'JWT'})
  const body = b64urlJson({iss: clientId, sub: clientId, aud: issuer, jti: crypto.randomUUID(), iat, exp: iat + 60})
  /* WebCrypto's ECDSA signature is raw r||s, the form JWS wants. */
  const sig = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, new TextEncoder().encode(`${head}.${body}`))
  return `${head}.${body}.${b64url(sig)}`
}

async function serverMetadata(origin: string): Promise<Record<string, unknown>> {
  const hit = metadataCache.get(origin)
  if (hit && hit.at > Date.now() - METADATA_TTL_MS) return hit.meta
  const res = await fetch(`${origin}/.well-known/oauth-authorization-server`, {headers: {accept: 'application/json'}, redirect: 'manual'})
  /* Redirects aren't followed (manual): anything but a plain 200 means no server there. */
  if (res.status !== 200) throw new Error(`no authorization server there (${res.status})`)
  const meta = (await res.json()) as Record<string, unknown>
  metadataCache.set(origin, {at: Date.now(), meta})
  return meta
}

export const onRequestPost = async ({request, env}: Ctx): Promise<Response> => {
  const self = new URL(request.url).origin
  const clientId = `${self}/client-metadata.json`
  /* A browser always sends Origin on a POST; a non-browser can lie, and gains nothing (codes only reach this origin, refresh tokens are DPoP-bound). */
  if (request.headers.get('origin') !== self) return json(403, 'invalid_request', 'wrong origin')
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const now = Date.now()
  if (!allowed(`any:${ip}`, LIMITS.any, now)) return json(429, 'slow_down', 'too many sign-in requests')

  let target: URL
  try {
    target = new URL(request.headers.get('x-zenith-target') ?? '')
  } catch {
    return json(400, 'invalid_request', 'no target')
  }
  if (target.protocol !== 'https:') return json(400, 'invalid_request', 'target must be https')
  const text = await request.text()
  if (text.length > 16_000) return json(413, 'invalid_request', 'too large')
  const form = new URLSearchParams(text)
  if (form.get('client_id') !== clientId) return json(400, 'invalid_client', 'not this client')

  let meta: Record<string, unknown>
  try {
    meta = await serverMetadata(target.origin)
  } catch (e) {
    return json(502, 'server_error', `couldn’t read the authorization server: ${e instanceof Error ? e.message : 'no answer'}`)
  }
  /* Signed only for a real authorization server, at exactly one of its own endpoints. */
  const issuer = typeof meta.issuer === 'string' ? meta.issuer.replace(/\/+$/, '') : ''
  if (issuer !== target.origin) return json(400, 'invalid_request', 'target isn’t that server’s own endpoint')
  const endpoints = ['pushed_authorization_request_endpoint', 'token_endpoint', 'revocation_endpoint'].map((k) => meta[k])
  if (!endpoints.includes(target.href)) return json(400, 'invalid_request', 'target isn’t a sign-in endpoint')
  if (target.href === meta.pushed_authorization_request_endpoint && !allowed(`par:${ip}`, LIMITS.par, now)) return json(429, 'slow_down', 'too many sign-ins started')
  const dpop = request.headers.get('dpop')
  if (form.get('grant_type') === 'refresh_token' && !dpop) return json(400, 'invalid_request', 'a renewal needs its DPoP proof')

  form.delete('client_assertion')
  form.delete('client_assertion_type')
  let signed: string
  try {
    signed = await assertion(env, clientId, issuer)
  } catch {
    return json(500, 'server_error', 'sign-in helper not set up')
  }
  form.set('client_assertion_type', ASSERTION_TYPE)
  form.set('client_assertion', signed)

  const headers = new Headers({'content-type': 'application/x-www-form-urlencoded', accept: request.headers.get('accept') ?? 'application/json'})
  if (dpop) headers.set('dpop', dpop)
  const ua = request.headers.get('user-agent')
  if (ua) headers.set('user-agent', ua)
  let upstream: Response
  try {
    /* Never followed: a redirect from a sign-in endpoint is passed back as it is (Workers don't offer redirect: error). */
    upstream = await fetch(target.href, {method: 'POST', headers, body: form.toString(), redirect: 'manual'})
  } catch {
    return json(502, 'server_error', 'the authorization server didn’t answer')
  }
  const out = new Headers({'cache-control': 'no-store', 'content-type': upstream.headers.get('content-type') ?? 'application/json'})
  for (const h of ['dpop-nonce', 'www-authenticate', 'retry-after', 'ratelimit-reset', 'ratelimit-remaining', 'ratelimit-limit']) {
    const v = upstream.headers.get(h)
    if (v) out.set(h, v)
  }
  /* The library reads the nonce from the answer: let the page see it. */
  out.set('access-control-expose-headers', 'DPoP-Nonce, WWW-Authenticate')
  return new Response(upstream.body, {status: upstream.status, headers: out})
}
