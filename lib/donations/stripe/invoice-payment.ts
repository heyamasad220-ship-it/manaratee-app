import type { SupabaseClient } from "@supabase/supabase-js"
import type Stripe from "stripe"

import {
  loadOrganizationStripeConnect,
  stripeConnectRequestOptions,
} from "@/lib/stripe/stripe-connect-queries"
import { getStripeServerClient } from "@/lib/stripe/stripe-server"

/**
 * Current Stripe versions no longer put the payment id on the invoice, so it has to be
 * asked for. Without it a recurring gift cannot be refunded or matched to a refund.
 */
export async function findInvoicePaymentIntentId(
  supabase: SupabaseClient,
  input: { organizationId: string; invoiceId: string },
  stripeOverride?: Stripe
): Promise<string | null> {
  const connect = await loadOrganizationStripeConnect(supabase, input.organizationId)
  if (!connect.stripeConnectAccountId) return null

  const stripe = stripeOverride ?? getStripeServerClient()
  const list = await stripe.invoicePayments.list(
    { invoice: input.invoiceId, status: "paid", limit: 10 },
    stripeConnectRequestOptions(connect.stripeConnectAccountId)
  )
  for (const item of list.data) {
    const intent = item.payment.payment_intent
    if (intent) return typeof intent === "string" ? intent : intent.id
  }
  return null
}
