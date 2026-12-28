import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { SupabaseClient } from "@supabase/supabase-js"
import type Stripe from "stripe"

import {
  allocateReceiptNumber,
  buildAnnualGivingStatementPayload,
  buildPaymentReceiptPayload,
} from "@/lib/donations/receipt-data"
import { loadDonationReceiptSettings } from "@/lib/donations/receipt-settings"
import type { DonationReceiptSettings } from "@/lib/donations/receipt-types"
import { processStripeDonationWebhookEvent } from "@/lib/donations/stripe/checkout"
import {
  donationYear,
  formatPaymentDate,
  onlineGiftPaymentDate,
} from "@/lib/donations/donation-local-date"
import { buildPaymentAdminCapabilities } from "@/lib/donations/payment-admin-capabilities"
import {
  createStripeDonationRefund,
  ensureStripePaymentId,
  type PaymentRefundRow,
} from "@/lib/donations/stripe/refund-payment"
import {
  syncStripeSubscriptionStatus,
  updateStripeSubscriptionAmount,
} from "@/lib/donations/stripe/manage-subscription"

// Everything here runs against an in-memory stand-in. No real database or Stripe account is used.

type Row = Record<string, unknown>
type Result = { data: Row[] | null; error: { code?: string; message: string } | null }

function fakeDb(tables: Record<string, Row[]>, failOnce: string[] = []) {
  const failures = [...failOnce]
  const from = (table: string) => {
    const rows = (tables[table] ??= [])
    const filters: Array<(row: Row) => boolean> = []
    let operation = "select"
    let value: Row = {}

    const run = (): Result => {
      const failure = failures.indexOf(`${table}:${operation}`)
      if (failure >= 0) {
        failures.splice(failure, 1)
        return { data: null, error: { message: "temporary database error" } }
      }
      if (operation === "insert") {
        const unique = { payment_processor_events: "stripe_event_id", donation_settings: "organization_id" }[table]
        if (unique && rows.some((row) => row[unique] === value[unique])) {
          return { data: null, error: { code: "23505", message: "duplicate" } }
        }
        const row = { id: `${table}-${rows.length + 1}`, ...value }
        rows.push(row)
        return { data: [row], error: null }
      }
      const matches = rows.filter((row) => filters.every((filter) => filter(row)))
      if (operation === "update") matches.forEach((row) => Object.assign(row, value))
      return { data: matches, error: null }
    }

    const one = async () => {
      const result = run()
      return { data: result.data?.[0] ?? null, error: result.error }
    }
    const query = {
      select: () => query,
      order: () => query,
      range: () => query,
      limit: () => query,
      insert: (row: Row) => ((operation = "insert"), (value = row), query),
      update: (row: Row) => ((operation = "update"), (value = row), query),
      eq: (key: string, expected: unknown) => (filters.push((row) => row[key] === expected), query),
      gte: (key: string, min: string) => (filters.push((row) => String(row[key]) >= min), query),
      lt: (key: string, max: string) => (filters.push((row) => String(row[key]) < max), query),
      maybeSingle: one,
      single: one,
      then: (resolve: (result: Result) => unknown) => Promise.resolve(run()).then(resolve),
    }
    return query
  }
  const rpc = async () => ({ data: null, error: null })
  return { from, rpc } as unknown as SupabaseClient
}

function fakeStripe(subscription: Row, failWith?: string) {
  const calls: Array<{ method: string; params?: unknown; account?: string }> = []
  const record = (method: string) =>
    async (_id: string, params: unknown, options: { stripeAccount: string }) => {
      if (failWith && method !== "retrieve") throw new Error(failWith)
      if (method !== "retrieve") calls.push({ method, params, account: options.stripeAccount })
      return subscription
    }
  const stripe = {
    subscriptions: {
      retrieve: record("retrieve"),
      update: record("update"),
      cancel: record("cancel"),
    },
  } as unknown as Stripe
  return { stripe, calls }
}

const event = (id: string, type: string, object: Row) =>
  ({ id, type, data: { object } }) as unknown as Stripe.Event

const checkoutDetails = {
  organization_id: "org",
  donor_id: "donor",
  contact_id: "contact",
  manaratee_checkout_id: "checkout",
}
const recurringDetails = {
  ...checkoutDetails,
  checkout_type: "recurring_setup",
  recurring_donation_plan_id: "plan",
}
const newPlan = (changes: Row = {}): Row => ({
  id: "plan",
  organization_id: "org",
  donor_id: "donor",
  contact_id: "contact",
  amount: 50,
  frequency: "monthly",
  status: "pending_setup",
  next_payment_date: "2027-01-27",
  goal_amount: null,
  pledge_id: null,
  external_processor: null,
  external_processor_id: null,
  ...changes,
})
const linked = { external_processor: "stripe", external_processor_id: "sub" }
const invoicePaid = (id = "evt_invoice") =>
  event(id, "invoice.paid", {
    id: "in_1",
    amount_paid: 5000,
    metadata: {},
    parent: { subscription_details: { subscription: "sub", metadata: recurringDetails } },
    status_transitions: { paid_at: 1798380000 },
  })
const recurringCheckout = event("evt_checkout", "checkout.session.completed", {
  id: "cs",
  subscription: "sub",
  customer: "cus",
  metadata: recurringDetails,
})
const connectedOrg = () => [{ id: "org", stripe_connect_account_id: "acct_org" }]

describe("year-end statement", () => {
  it("leaves out refunded and voided money", async () => {
    const gift = (id: string, amount: number, refunded: number, status: string) => ({
      id,
      organization_id: "org",
      donor_id: "donor",
      amount,
      refunded_amount: refunded,
      status,
      payment_date: "2026-05-01T12:00:00",
      source: "stripe",
    })
    const db = fakeDb({
      donors: [{ id: "donor", organization_id: "org", full_name: "Test Donor" }],
      payments: [
        gift("full", 500, 0, "unallocated"),
        gift("refunded", 1000, 1000, "refunded"),
        gift("partial", 200, 50, "partially_refunded"),
        gift("voided", 75, 0, "voided"),
      ],
    })
    const statement = await buildAnnualGivingStatementPayload(
      db,
      "org",
      "donor",
      2026,
      { organization_id: "org" } as DonationReceiptSettings,
      "R-1"
    )
    assert.equal(statement.totalGiving, 650)
    assert.deepEqual(
      statement.lineItems.map((item) => item.amount),
      [500, 150]
    )
  })
})

describe("tax year of an online gift", () => {
  const settings = { organization_id: "org" } as DonationReceiptSettings
  // 7:30 PM on December 31 in Texas is already January 1 in UTC.
  const newYearsEve = Date.UTC(2027, 0, 1, 1, 30) / 1000

  it("follows the local date for one-time and monthly gifts", async () => {
    const tables: Record<string, Row[]> = {
      donors: [{ id: "donor", organization_id: "org", full_name: "Test Donor" }],
      donation_checkout_sessions: [{ id: "checkout" }],
      recurring_donation_plans: [newPlan({ ...linked, status: "active" })],
    }
    const db = fakeDb(tables)
    const oneTime = event("evt_nye", "checkout.session.completed", {
      id: "cs",
      payment_intent: "pi",
      amount_total: 10000,
      currency: "usd",
      metadata: { ...checkoutDetails, checkout_type: "one_time" },
    })
    // Handled the next morning, as a late retry would be.
    await processStripeDonationWebhookEvent(db, { ...oneTime, created: newYearsEve } as Stripe.Event)
    const monthly = invoicePaid()
    ;(monthly.data.object as unknown as Row).status_transitions = { paid_at: newYearsEve }
    await processStripeDonationWebhookEvent(db, monthly)

    assert.equal(tables.payments.length, 2)
    for (const payment of tables.payments) {
      assert.match(String(payment.payment_date), /^2026-12-31T12:/)
    }
    const total = async (year: number) =>
      (await buildAnnualGivingStatementPayload(db, "org", "donor", year, settings, "R")).totalGiving
    assert.equal(await total(2026), 150)
    assert.equal(await total(2027), 0)
  })

  it("does not move other dates", () => {
    assert.match(onlineGiftPaymentDate(new Date("2027-01-01T06:05:00Z")), /^2027-01-01/)
    assert.match(onlineGiftPaymentDate(new Date("2026-07-05T04:30:00Z")), /^2026-07-04/)
    assert.ok(
      onlineGiftPaymentDate(new Date("2026-12-27T16:00:00Z")) <
        onlineGiftPaymentDate(new Date("2026-12-27T20:45:00Z"))
    )
    assert.equal(formatPaymentDate("2027-01-01T00:00:00+00:00"), "01/01/2027")
    assert.equal(donationYear(new Date(newYearsEve * 1000)), 2026)
  })
})

describe("receipts", () => {
  const settings = {
    organization_id: "org",
    legal_name: "Test Org",
    receipt_number_format: "{prefix}-{year}-{sequence}",
    receipt_number_prefix: "REC",
    next_receipt_sequence: 1,
  } as DonationReceiptSettings
  const numbers = async (db: SupabaseClient, count: number) =>
    (
      await Promise.all(
        Array.from({ length: count }, () => allocateReceiptNumber(db, settings, 2026))
      )
    )
      .map((item) => item.receiptNumber)
      .sort()

  it("get different numbers before settings are saved, even ten at once", async () => {
    const tables: Record<string, Row[]> = {}
    const issued = await numbers(fakeDb(tables), 10)
    assert.equal(new Set(issued).size, 10)
    assert.equal(issued[0], "REC-2026-00001")
    assert.equal(issued[9], "REC-2026-00010")
    assert.equal(tables.donation_settings.length, 1)
  })

  it("use the organization's name until a legal name is entered", async () => {
    const organizations = [{ id: "org", name: "Horizon" }]
    const nameWith = async (rows: Row[]) =>
      (await loadDonationReceiptSettings(fakeDb({ organizations, donation_settings: rows }), "org"))
        .legal_name
    assert.equal(await nameWith([]), "Horizon")
    assert.equal(await nameWith([{ organization_id: "org", legal_name: null }]), "Horizon")
    assert.equal(await nameWith([{ organization_id: "org", legal_name: "Horizon Inc." }]), "Horizon Inc.")
  })

  it("skip numbers that were already used", async () => {
    const db = fakeDb({
      donation_receipts: [1, 2].map((n) => ({
        id: n,
        organization_id: "org",
        receipt_number: `REC-2026-0000${n}`,
      })),
    })
    assert.deepEqual(await numbers(db, 2), ["REC-2026-00003", "REC-2026-00004"])
  })

  it("show the amount kept, and are refused for a full refund", async () => {
    const gift = (id: string, refunded: number, status: string) => ({
      id,
      organization_id: "org",
      amount: 25,
      refunded_amount: refunded,
      status,
      payment_date: "2026-12-27",
      sender_name: "Test Donor",
    })
    const db = fakeDb({
      payments: [gift("partial", 5, "partially_refunded"), gift("full", 25, "refunded")],
    })
    const receipt = await buildPaymentReceiptPayload(db, "partial", settings, "REC-1")
    assert.equal(receipt.payload.amount, 20)
    await assert.rejects(buildPaymentReceiptPayload(db, "full", settings, "REC-2"), /fully refunded/)
  })
})

describe("Stripe webhook retries", () => {
  const gift = event("evt_gift", "checkout.session.completed", {
    id: "cs",
    payment_intent: "pi",
    amount_total: 10000,
    currency: "usd",
    metadata: { ...checkoutDetails, checkout_type: "one_time" },
  })

  it("records the gift when the first attempt failed, and only once", async () => {
    const tables: Record<string, Row[]> = {
      donation_checkout_sessions: [{ id: "checkout" }],
    }
    const db = fakeDb(tables, ["payments:insert"])

    await assert.rejects(processStripeDonationWebhookEvent(db, gift), /temporary database error/)
    assert.equal(tables.payment_processor_events[0].processing_status, "failed")

    await processStripeDonationWebhookEvent(db, gift)
    assert.equal(tables.payments.length, 1)
    assert.equal(tables.payment_processor_events[0].processing_status, "processed")

    const again = await processStripeDonationWebhookEvent(db, gift)
    assert.equal(again.duplicate, true)
    assert.equal(tables.payments.length, 1)
  })

  it("keeps the real checkout id when the payment message arrives first", async () => {
    const tables: Record<string, Row[]> = {
      donation_checkout_sessions: [
        { id: "checkout", status: "open", stripe_checkout_session_id: "cs" },
      ],
    }
    const db = fakeDb(tables)
    const payment = event("evt_payment", "payment_intent.succeeded", {
      id: "pi",
      amount: 10000,
      amount_received: 10000,
      currency: "usd",
      metadata: { ...checkoutDetails, checkout_type: "one_time" },
    })
    await processStripeDonationWebhookEvent(db, payment)
    await processStripeDonationWebhookEvent(db, gift)

    // The thank-you page looks the gift up by this id.
    assert.equal(tables.donation_checkout_sessions[0].stripe_checkout_session_id, "cs")
    assert.equal(tables.donation_checkout_sessions[0].status, "complete")
    assert.equal(tables.payments.length, 1)
    assert.equal(tables.payments[0].stripe_checkout_session_id, "cs")
  })

  it("marks event types the app does not use as ignored", async () => {
    const tables: Record<string, Row[]> = {}
    await processStripeDonationWebhookEvent(fakeDb(tables), event("evt_x", "customer.created", {}))
    assert.equal(tables.payment_processor_events[0].processing_status, "ignored")
  })
})

describe("first recurring gift", () => {
  for (const order of ["invoice first", "checkout first"]) {
    it(`is recorded once: ${order}`, async () => {
      const tables: Record<string, Row[]> = {
        recurring_donation_plans: [newPlan()],
        donation_checkout_sessions: [{ id: "checkout" }],
      }
      const db = fakeDb(tables)
      const events = [invoicePaid(), recurringCheckout]
      if (order === "checkout first") events.reverse()
      for (const item of [...events, invoicePaid("evt_invoice_2")]) {
        await processStripeDonationWebhookEvent(db, item)
      }
      assert.equal(tables.payments.length, 1)
      assert.equal(tables.payments[0].amount, 50)
      assert.equal(tables.recurring_donation_plans[0].status, "active")
      assert.equal(tables.recurring_donation_plans[0].external_processor_id, "sub")
    })
  }

  it("does not reopen a cancelled plan when a late payment arrives", async () => {
    const tables: Record<string, Row[]> = {
      recurring_donation_plans: [newPlan({ ...linked, status: "cancelled" })],
    }
    await processStripeDonationWebhookEvent(fakeDb(tables), invoicePaid())
    assert.equal(tables.payments.length, 1)
    assert.equal(tables.recurring_donation_plans[0].status, "cancelled")
  })
})

describe("plan with a total", () => {
  it("is not shown as completed until Stripe has stopped charging", async () => {
    const savedKey = process.env.STRIPE_SECRET_KEY
    delete process.env.STRIPE_SECRET_KEY // makes the Stripe call fail
    try {
      const tables: Record<string, Row[]> = {
        organizations: connectedOrg(),
        recurring_donation_plans: [newPlan({ ...linked, status: "active", goal_amount: 50 })],
      }
      const db = fakeDb(tables)
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await assert.rejects(processStripeDonationWebhookEvent(db, invoicePaid()), /STRIPE_SECRET_KEY/)
      }
      assert.equal(tables.payments.length, 1)
      assert.equal(tables.recurring_donation_plans[0].status, "active")
      assert.equal(tables.payment_processor_events[0].processing_status, "failed")
    } finally {
      if (savedKey !== undefined) process.env.STRIPE_SECRET_KEY = savedKey
    }
  })
})

describe("refunding a recurring gift", () => {
  const gift: PaymentRefundRow = {
    id: "payment",
    organization_id: "org",
    amount: 10,
    refunded_amount: 0,
    status: "unallocated",
    pledge_id: null,
    stripe_payment_intent_id: null,
    stripe_charge_id: null,
    stripe_invoice_id: "in_1",
  }

  it("always goes through Stripe, even when the payment id was not saved", () => {
    const allowed = buildPaymentAdminCapabilities({
      ...gift,
      payment_date: "2026-12-27",
      source: "stripe",
      source_type: "processor",
    })
    assert.equal(allowed.canStripeRefund, true)
    assert.equal(allowed.canRecordRefund, false)
    assert.equal(allowed.canVoid, false)
  })

  it("finds and saves the payment id, then refunds that payment", async () => {
    const tables: Record<string, Row[]> = { organizations: connectedOrg(), payments: [{ ...gift }] }
    const refunds: Row[] = []
    const stripe = {
      invoicePayments: {
        list: async (params: Row, options: Row) => {
          assert.equal(params.invoice, "in_1")
          assert.equal(options.stripeAccount, "acct_org")
          return { data: [{ payment: { type: "payment_intent", payment_intent: "pi_10" } }] }
        },
      },
      refunds: { create: async (params: Row) => (refunds.push(params), { id: "re" }) },
    } as unknown as Stripe

    const ready = await ensureStripePaymentId(fakeDb(tables), gift, stripe)
    assert.equal(tables.payments[0].stripe_payment_intent_id, "pi_10")

    await createStripeDonationRefund(stripe, {
      payment: ready,
      refundAmount: 10,
      organizationId: "org",
      connectedAccountId: "acct_org",
    })
    assert.equal(refunds[0].payment_intent, "pi_10")
    assert.equal(refunds[0].amount, 1000)
  })

  it("stops before refunding when Stripe does not know the payment", async () => {
    const stripe = { invoicePayments: { list: async () => ({ data: [] }) } } as unknown as Stripe
    const db = fakeDb({ organizations: connectedOrg(), payments: [{ ...gift }] })
    await assert.rejects(ensureStripePaymentId(db, gift, stripe), /nothing was refunded/)
  })
})

describe("staff changes reach Stripe", () => {
  const plan = { organization_id: "org", ...linked }
  const running = {
    status: "active",
    items: {
      data: [
        {
          id: "item",
          price: {
            currency: "usd",
            product: "prod",
            unit_amount: 5000,
            recurring: { interval: "month", interval_count: 3 },
          },
        },
      ],
    },
  }

  it("cancels, pauses and resumes on the organization's own Stripe account", async () => {
    const { stripe, calls } = fakeStripe(running)
    const db = fakeDb({ organizations: connectedOrg() })
    await syncStripeSubscriptionStatus(db, plan, "paused", stripe)
    await syncStripeSubscriptionStatus(db, plan, "active", stripe)
    await syncStripeSubscriptionStatus(db, plan, "cancelled", stripe)
    assert.deepEqual(calls, [
      { method: "update", params: { pause_collection: { behavior: "void" } }, account: "acct_org" },
      { method: "update", params: { pause_collection: "" }, account: "acct_org" },
      { method: "cancel", params: {}, account: "acct_org" },
    ])
  })

  it("reports a Stripe failure instead of hiding it", async () => {
    const { stripe } = fakeStripe(running, "Stripe is down")
    const db = fakeDb({ organizations: connectedOrg() })
    await assert.rejects(syncStripeSubscriptionStatus(db, plan, "cancelled", stripe), /Stripe is down/)
  })

  it("does nothing for plans Stripe does not charge or has already ended", async () => {
    const { stripe, calls } = fakeStripe({ status: "canceled" })
    const db = fakeDb({ organizations: connectedOrg() })
    const manual = { organization_id: "org", external_processor: null, external_processor_id: null }
    await syncStripeSubscriptionStatus(db, manual, "cancelled", stripe)
    await syncStripeSubscriptionStatus(db, plan, "cancelled", stripe)
    assert.equal(calls.length, 0)
  })

  it("changes the amount from the next charge and keeps the schedule", async () => {
    const { stripe, calls } = fakeStripe(running)
    await updateStripeSubscriptionAmount(fakeDb({ organizations: connectedOrg() }), plan, 75, stripe)
    assert.deepEqual(calls[0].params, {
      items: [
        {
          id: "item",
          price_data: {
            currency: "usd",
            product: "prod",
            unit_amount: 7500,
            recurring: { interval: "month", interval_count: 3 },
          },
        },
      ],
      proration_behavior: "none",
    })
  })

  it("keeps the paused and completed statuses when Stripe reports back", async () => {
    const tables: Record<string, Row[]> = {
      recurring_donation_plans: [newPlan({ ...linked, status: "active" })],
    }
    const db = fakeDb(tables)
    const stored = tables.recurring_donation_plans[0]
    const update = (id: string, changes: Row) =>
      event(id, "customer.subscription.updated", { id: "sub", status: "active", ...changes })

    await processStripeDonationWebhookEvent(db, update("e1", { pause_collection: { behavior: "void" } }))
    assert.equal(stored.status, "paused")
    await processStripeDonationWebhookEvent(db, update("e2", { pause_collection: null }))
    assert.equal(stored.status, "active")

    stored.status = "completed"
    await processStripeDonationWebhookEvent(
      db,
      event("e3", "customer.subscription.deleted", { id: "sub", status: "canceled" })
    )
    assert.equal(stored.status, "completed")
  })
})
