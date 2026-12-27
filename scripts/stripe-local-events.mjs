// Passes Stripe TEST events to the app running on this computer.
// Use: npm run stripe:local   (keep it open next to "npm run dev")
//
// It reads new events from the test accounts Manaratee connected, then sends them to the
// app's own webhook, signed the way Stripe signs them. It refuses to run with a live key.
import { randomBytes } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import Stripe from "stripe"

const ENV_FILE = ".env.local"
const APP_URL = "http://localhost:3000/api/webhooks/stripe/donations"
const CHECK_EVERY_MS = 3000
const MAX_TRIES = 5
const EVENT_TYPES = [
  "checkout.session.completed",
  "checkout.session.expired",
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "invoice.paid",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "charge.refunded",
  "account.updated",
]

function stop(message) {
  console.error(`\n${message}\n`)
  process.exit(1)
}

let envText = ""
try {
  envText = readFileSync(ENV_FILE, "utf8")
} catch {
  stop(`Could not find ${ENV_FILE}. Run this from the ManarateeApp folder.`)
}

function envValue(name) {
  const lines = [...envText.matchAll(new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*(.*)$`, "gm"))]
  return (lines.at(-1)?.[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2")
}

const key = envValue("STRIPE_SECRET_KEY")
if (!/^(sk|rk)_test_/.test(key)) {
  stop("Stopped: STRIPE_SECRET_KEY is missing or is not a test key. This script is for testing only.")
}

let secret = envValue("STRIPE_WEBHOOK_SECRET")
if (!secret) {
  // Only this script and the app on this computer use it, so a random value is enough.
  secret = `whsec_local_${randomBytes(24).toString("hex")}`
  const gap = envText === "" || envText.endsWith("\n") ? "" : "\n"
  writeFileSync(ENV_FILE, `${envText}${gap}STRIPE_WEBHOOK_SECRET=${secret}\n`)
  console.log(`Added a local STRIPE_WEBHOOK_SECRET to ${ENV_FILE}. Restart "npm run dev" once.`)
}

const stripe = new Stripe(key)
const startedAt = Math.floor(Date.now() / 1000)
const finished = new Set()
const tries = new Map()

async function connectedAccounts() {
  const accounts = []
  for await (const account of stripe.accounts.list({ limit: 100 })) {
    if (account.metadata?.manaratee_connect === "donations") accounts.push(account.id)
  }
  return accounts
}

async function send(event, account) {
  const body = JSON.stringify({ ...event, account })
  try {
    const response = await fetch(APP_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload: body, secret }),
      },
      body,
    })
    const reply = await response.json().catch(() => ({}))
    if (response.ok) {
      const reason = reply.result?.handled === false ? ` (not used: ${reply.result.reason ?? "no match"})` : ""
      return { ok: true, note: `received${reason}` }
    }
    return { ok: false, note: `error ${response.status}: ${reply.error ?? "no details"}` }
  } catch {
    return { ok: false, note: 'the app did not answer. Is "npm run dev" running on port 3000?' }
  }
}

async function check(accounts) {
  for (const account of accounts) {
    const events = []
    const list = stripe.events.list(
      { created: { gte: startedAt }, types: EVENT_TYPES, limit: 100 },
      { stripeAccount: account }
    )
    for await (const event of list) events.push(event)

    for (const event of events.reverse()) {
      if (finished.has(event.id)) continue
      const result = await send(event, account)
      const attempt = (tries.get(event.id) ?? 0) + 1
      tries.set(event.id, attempt)
      console.log(`${new Date().toLocaleTimeString()}  ${event.type}  ${result.note}`)
      if (result.ok) finished.add(event.id)
      else if (attempt >= MAX_TRIES) {
        finished.add(event.id)
        console.log(`  Gave up on this one after ${MAX_TRIES} tries.`)
      }
    }
  }
}

let accounts = []
try {
  accounts = await connectedAccounts()
} catch (error) {
  stop(`Stripe did not accept the request: ${error.message}`)
}
if (accounts.length === 0) {
  stop("No connected test organization found. Connect Stripe in Fund Development > Settings > Online Payments first.")
}

console.log(`Ready. Watching ${accounts.length} connected test organization(s). Press Ctrl+C to stop.`)
for (;;) {
  try {
    await check(accounts)
  } catch (error) {
    console.log(`Could not reach Stripe, trying again: ${error.message}`)
  }
  await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS))
}
