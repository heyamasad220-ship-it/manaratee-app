import type { SupabaseClient } from "@supabase/supabase-js"
import type Stripe from "stripe"

import {
  loadOrganizationStripeConnect,
  stripeConnectRequestOptions,
} from "@/lib/stripe/stripe-connect-queries"
import { getStripeServerClient } from "@/lib/stripe/stripe-server"

/** The plan columns that say whether Stripe is the one charging the donor. */
export type StripeLinkedPlan = {
  organization_id: string
  external_processor: string | null
  external_processor_id: string | null
}

export function isStripeBilledPlan(plan: {
  external_processor: string | null
  external_processor_id: string | null
}): boolean {
  return plan.external_processor === "stripe" && Boolean(plan.external_processor_id)
}

async function openSubscription(
  supabase: SupabaseClient,
  plan: StripeLinkedPlan,
  stripeOverride?: Stripe
) {
  // Only the account id is needed. An organization whose Stripe account is
  // restricted must still be able to stop charging its donors.
  const connect = await loadOrganizationStripeConnect(supabase, plan.organization_id)
  if (!connect.stripeConnectAccountId) {
    throw new Error("This plan is charged by Stripe, but the organization's Stripe account is not connected.")
  }

  const stripe = stripeOverride ?? getStripeServerClient()
  const options = stripeConnectRequestOptions(connect.stripeConnectAccountId)
  const subscriptionId = plan.external_processor_id as string
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {}, options)
  return { stripe, options, subscriptionId, subscription }
}

function isEndedSubscription(subscription: Stripe.Subscription): boolean {
  return subscription.status === "canceled" || subscription.status === "incomplete_expired"
}

/**
 * Make Stripe match a plan status chosen in Manaratee. Call this BEFORE saving the
 * status, so the app never says "cancelled" while the donor is still being charged.
 * Plans that Stripe does not charge are left alone.
 */
export async function syncStripeSubscriptionStatus(
  supabase: SupabaseClient,
  plan: StripeLinkedPlan,
  status: string,
  stripeOverride?: Stripe
): Promise<void> {
  if (!isStripeBilledPlan(plan)) return
  if (!["active", "paused", "cancelled", "completed"].includes(status)) return

  const { stripe, options, subscriptionId, subscription } = await openSubscription(
    supabase,
    plan,
    stripeOverride
  )

  if (status === "cancelled" || status === "completed") {
    if (isEndedSubscription(subscription)) return
    await stripe.subscriptions.cancel(subscriptionId, {}, options)
    return
  }

  if (isEndedSubscription(subscription)) {
    throw new Error(
      "This recurring gift has already ended in Stripe. The donor needs to set up a new one."
    )
  }

  await stripe.subscriptions.update(
    subscriptionId,
    // "void" skips the charges that fall during the pause; donors are not billed for them later.
    { pause_collection: status === "paused" ? { behavior: "void" } : "" },
    options
  )
}

/** Change what Stripe charges from the next billing date on. No immediate or partial charge. */
export async function updateStripeSubscriptionAmount(
  supabase: SupabaseClient,
  plan: StripeLinkedPlan,
  amount: number,
  stripeOverride?: Stripe
): Promise<void> {
  if (!isStripeBilledPlan(plan)) return

  const amountCents = Math.round(amount * 100)
  if (amountCents < 50) throw new Error("Minimum donation amount is $0.50")

  const { stripe, options, subscriptionId, subscription } = await openSubscription(
    supabase,
    plan,
    stripeOverride
  )
  if (isEndedSubscription(subscription)) {
    throw new Error(
      "This recurring gift has already ended in Stripe. The donor needs to set up a new one."
    )
  }

  const item = subscription.items.data[0]
  if (!item?.price?.recurring) {
    throw new Error("Stripe did not return the price for this recurring gift.")
  }
  if (item.price.unit_amount === amountCents) return

  await stripe.subscriptions.update(
    subscriptionId,
    {
      items: [
        {
          id: item.id,
          price_data: {
            currency: item.price.currency,
            product: typeof item.price.product === "string" ? item.price.product : item.price.product.id,
            unit_amount: amountCents,
            recurring: {
              interval: item.price.recurring.interval,
              interval_count: item.price.recurring.interval_count,
            },
          },
        },
      ],
      proration_behavior: "none",
    },
    options
  )
}
