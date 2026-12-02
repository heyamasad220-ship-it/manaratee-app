"use server"

import { revalidatePath } from "next/cache"
import type { SupabaseClient } from "@supabase/supabase-js"

import { handleDonationAffiliationSync, syncContactAffiliations } from "@/lib/contacts/contact-affiliation-sync"
import { ensureGroupMembershipForDonationAction } from "@/lib/contacts/group-giving-actions"
import { requireDonationStaffAccess } from "@/lib/donations/donation-action-auth"
import { ensureDonorExtensionForContact } from "@/lib/donations/donor-contact-bridge"
import { pledgeDisplayStatus } from "@/lib/donations/donation-status"
import {
  buildPledgePlanWriteFields,
  validatePledgePaymentPlanInput,
  type PledgePlanFrequency,
} from "@/lib/donations/pledge-payment-plan"
import {
  fetchPledgeAttribution,
  toPaymentAttributionColumns,
} from "@/lib/donations/payment-attribution"
import { campaignGroupIdForCampaign } from "@/lib/donations/campaign-group-helpers"
import { paymentNetAmount } from "@/lib/donations/payment-net-amount"
import { validateOpenDonationFund } from "@/lib/donations/donation-fund-status"
import {
  ORGANIZATION_AUDIT_ACTIONS,
  formatMoney,
  writeOrganizationAuditLog,
} from "@/lib/audit/organization-audit-log"

function normalizeDateInput(date?: string | null) {
  if (!date) return null
  return date.slice(0, 10)
}

function getTodayPlainDate() {
  const today = new Date()
  const timezoneOffset = today.getTimezoneOffset() * 60 * 1000
  return new Date(today.getTime() - timezoneOffset).toISOString().slice(0, 10)
}

async function resolveSolicitorContactId(
  supabase: SupabaseClient,
  orgId: string,
  contactId: string | null | undefined
) {
  const id = contactId?.trim() || ""
  if (!id) return { ok: true as const, id: null as string | null }
  const { data, error } = await supabase
    .from("contacts")
    .select("id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle()
  if (error) return { ok: false as const, error: error.message }
  if (!data) return { ok: false as const, error: "Solicitor was not found in this organization." }
  return { ok: true as const, id: data.id as string }
}

function frequencyToDisplay(value: string | null | undefined) {
  if (!value) return "One-Time"
  const normalized = value.trim().toLowerCase().replace(/_/g, "-")
  if (normalized === "one-time" || normalized === "one time") return "One-Time"
  if (normalized === "monthly") return "Monthly"
  if (normalized === "quarterly") return "Quarterly"
  if (normalized === "yearly" || normalized === "annual" || normalized === "annually") {
    return "Yearly"
  }
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function pledgeLabel(pledge: {
  id: string
  donor_name?: string | null
  campaign_name?: string | null
}) {
  return [pledge.donor_name, pledge.campaign_name].filter(Boolean).join(" — ") || pledge.id
}

function revalidatePledgePaths(
  donorId: string | null | undefined,
  contactIds: Array<string | null | undefined> = []
) {
  revalidatePath("/donations/campaigns/pledges")
  revalidatePath("/donations/reports/pledges")
  revalidatePath("/donations/pledges")
  revalidatePath("/donations/campaigns")
  if (donorId) {
    revalidatePath(`/donations/donors/individuals/${donorId}`)
    revalidatePath(`/donations/donors/organizations/${donorId}`)
  }
  for (const contactId of contactIds) {
    if (contactId) {
      revalidatePath(`/contacts/${contactId}`)
    }
  }
}

async function loadOrgPledge(pledgeId: string) {
  const access = await requireDonationStaffAccess("manage")
  if (!access.ok) return { ok: false as const, error: access.error }

  const { data, error } = await access.supabase
    .from("pledge_status_view")
    .select(
      "id, organization_id, donor_id, donor_name, campaign_id, campaign_name, amount_pledged, amount_paid, balance_remaining, calculated_status, pledge_date, frequency, notes, status, installment_amount, total_payments, first_payment_date, next_payment_date"
    )
    .eq("id", pledgeId)
    .eq("organization_id", access.orgId)
    .maybeSingle()

  if (error) return { ok: false as const, error: error.message }
  if (!data) return { ok: false as const, error: "Pledge not found" }

  return { ok: true as const, access, pledge: data }
}

async function resolveDonorContactId(
  supabase: SupabaseClient,
  donorId: string | null | undefined
) {
  if (!donorId) return null

  const { data, error } = await supabase
    .from("donors")
    .select("contact_id")
    .eq("id", donorId)
    .maybeSingle()

  if (error) return null
  return (data?.contact_id as string | null) ?? null
}

async function reassignPledgeContact(
  access: { supabase: SupabaseClient; orgId: string },
  pledgeId: string,
  currentDonorId: string | null | undefined,
  newContactId: string
) {
  const { supabase, orgId } = access

  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .select("id, full_name")
    .eq("organization_id", orgId)
    .eq("id", newContactId)
    .maybeSingle()

  if (contactError || !contact) {
    return { ok: false as const, error: "Selected contact was not found." }
  }

  const newDonorId = await ensureDonorExtensionForContact(orgId, newContactId, supabase)
  if (!newDonorId) {
    return { ok: false as const, error: "Could not resolve a donor record for the selected contact." }
  }

  const oldContactId = await resolveDonorContactId(supabase, currentDonorId)
  if (currentDonorId === newDonorId) {
    return {
      ok: true as const,
      changed: false,
      oldContactId,
      newContactId,
      newDonorId,
      oldDonorId: currentDonorId ?? null,
    }
  }

  const senderName = (contact.full_name as string | null) || "Unnamed"

  const { error: pledgeError } = await supabase
    .from("pledges")
    .update({ donor_id: newDonorId })
    .eq("id", pledgeId)
    .eq("organization_id", orgId)

  if (pledgeError) {
    return { ok: false as const, error: pledgeError.message }
  }

  const paymentPatch = {
    donor_id: newDonorId,
    contact_id: newContactId,
    sender_name: senderName,
  }

  const { error: paymentsError } = await supabase
    .from("payments")
    .update(paymentPatch)
    .eq("organization_id", orgId)
    .eq("pledge_id", pledgeId)

  if (paymentsError) {
    return { ok: false as const, error: paymentsError.message }
  }

  const { error: remindersError } = await supabase
    .from("pledge_reminders")
    .update({
      donor_id: newDonorId,
      contact_id: newContactId,
    })
    .eq("organization_id", orgId)
    .eq("pledge_id", pledgeId)

  if (remindersError && remindersError.code !== "42P01") {
    return { ok: false as const, error: remindersError.message }
  }

  try {
    await handleDonationAffiliationSync({
      organizationId: orgId,
      donorId: newDonorId,
      contactId: newContactId,
    })
    if (oldContactId && oldContactId !== newContactId) {
      await syncContactAffiliations(oldContactId, orgId, supabase)
    }
  } catch (syncError) {
    console.error(
      `[pledge-admin] affiliation sync failed after reassignment: ${
        syncError instanceof Error ? syncError.message : String(syncError)
      }`
    )
  }

  return {
    ok: true as const,
    changed: true,
    oldContactId,
    newContactId,
    newDonorId,
    oldDonorId: currentDonorId ?? null,
  }
}

export async function createPledgeAction(input: {
  contactId: string
  amountPledged: number
  pledgeDate?: string | null
  frequency?: string | null
  firstPaymentDate?: string | null
  numberOfPayments?: number | null
  endDate?: string | null
  notes?: string | null
  campaignId?: string | null
  categoryId?: string | null
  subcategoryId?: string | null
  wishlistItemId?: string | null
  campaignGroupId?: string | null
  solicitorContactId?: string | null
}): Promise<{ success: true; pledgeId: string } | { success: false; error: string }> {
  const access = await requireDonationStaffAccess("manage")
  if (!access.ok) return { success: false, error: access.error }

  const amount = Number(input.amountPledged)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, error: "Amount must be greater than zero." }
  }

  const contactId = input.contactId.trim()
  if (!contactId) {
    return { success: false, error: "Please select a contact." }
  }

  const donorId = await ensureDonorExtensionForContact(
    access.orgId,
    contactId,
    access.supabase
  )
  if (!donorId) {
    return { success: false, error: "Could not resolve a donor record for the selected contact." }
  }

  if (input.subcategoryId) {
    const fundCheck = await validateOpenDonationFund(
      access.supabase,
      access.orgId,
      input.subcategoryId
    )
    if (!fundCheck.ok) {
      return { success: false, error: fundCheck.error }
    }
  }

  const plan = buildPledgePlanWriteFields({
    frequency: input.frequency || "One-Time",
    amountPledged: amount,
    firstPaymentDate: input.firstPaymentDate,
    numberOfPayments: input.numberOfPayments,
    endDate: input.endDate,
  })
  if (!plan.ok) {
    return { success: false, error: plan.error }
  }

  const group = await campaignGroupIdForCampaign(
    access.supabase,
    access.orgId,
    input.campaignId,
    input.campaignGroupId
  )
  if (!group.ok) return { success: false, error: group.error }

  const solicitor = await resolveSolicitorContactId(
    access.supabase,
    access.orgId,
    input.solicitorContactId
  )
  if (!solicitor.ok) return { success: false, error: solicitor.error }

  const { data: pledge, error } = await access.supabase
    .from("pledges")
    .insert({
      organization_id: access.orgId,
      donor_id: donorId,
      campaign_id: input.campaignId || null,
      category_id: input.categoryId || null,
      subcategory_id: input.subcategoryId || null,
      wishlist_item_id: input.campaignId ? input.wishlistItemId || null : null,
      amount_pledged: amount,
      pledge_date: normalizeDateInput(input.pledgeDate) || getTodayPlainDate(),
      pledge_type: plan.fields.pledge_type,
      frequency: plan.fields.frequency,
      status: "open",
      notes: input.notes?.trim() || null,
      installment_amount: plan.fields.installment_amount,
      total_payments: plan.fields.total_payments,
      first_payment_date: plan.fields.first_payment_date,
      next_payment_date: plan.fields.next_payment_date,
      campaign_group_id: input.campaignId ? group.campaignGroupId : null,
      solicitor_contact_id: solicitor.id,
    })
    .select("id")
    .single()

  if (error || !pledge) {
    return { success: false, error: error?.message || "Could not create pledge." }
  }

  try {
    await handleDonationAffiliationSync({
      organizationId: access.orgId,
      donorId,
      contactId,
    })
  } catch (syncError) {
    console.error(
      `[create-pledge] affiliation sync failed: ${
        syncError instanceof Error ? syncError.message : String(syncError)
      }`
    )
  }

  await writeOrganizationAuditLog({
    organizationId: access.orgId,
    category: "financial",
    action: ORGANIZATION_AUDIT_ACTIONS.PLEDGE_CREATED,
    actorUserId: access.userId,
    actorEmail: access.userEmail,
    targetType: "pledge",
    targetId: pledge.id,
    targetLabel: formatMoney(amount),
    summary: `Created pledge ${formatMoney(amount)}`,
    metadata: {
      amount,
      frequency: plan.fields.frequency,
      totalPayments: plan.fields.total_payments,
      contactId,
      campaignId: input.campaignId || null,
      campaignGroupId: group.campaignGroupId,
    },
  })

  revalidatePledgePaths(donorId, [contactId])
  return { success: true, pledgeId: pledge.id as string }
}

function relatedOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

export async function getPledgeForEditAction(pledgeId: string) {
  const access = await requireDonationStaffAccess("manage")
  if (!access.ok) return { success: false as const, error: access.error }

  const { data, error } = await access.supabase
    .from("pledges")
    .select(
      [
        "id",
        "donor_id",
        "amount_pledged",
        "pledge_date",
        "notes",
        "campaign_id",
        "category_id",
        "subcategory_id",
        "wishlist_item_id",
        "campaign_group_id",
        "solicitor_contact_id",
        "frequency",
        "status",
        "installment_amount",
        "total_payments",
        "first_payment_date",
        "next_payment_date",
        "donors(full_name, contact_id)",
        "campaigns(name)",
        "campaign_groups(name)",
        "solicitor:contacts!pledges_solicitor_contact_id_fkey(full_name)",
        "payments(id, amount, refunded_amount, status, payment_date, source, source_type, memo)",
      ].join(", ")
    )
    .eq("id", pledgeId)
    .eq("organization_id", access.orgId)
    .maybeSingle()

  if (error) return { success: false as const, error: error.message }
  if (!data) return { success: false as const, error: "Pledge not found" }

  const row = data as Record<string, unknown>
  const donor = relatedOne(
    row.donors as { full_name?: string | null; contact_id?: string | null } | null
  )
  const campaign = relatedOne(row.campaigns as { name?: string | null } | null)
  const group = relatedOne(row.campaign_groups as { name?: string | null } | null)
  const solicitor = relatedOne(row.solicitor as { full_name?: string | null } | null)
  const paymentRows = (Array.isArray(row.payments) ? row.payments : []) as Array<{
    id: string
    amount: number | string | null
    refunded_amount?: number | string | null
    status?: string | null
    payment_date?: string | null
    source?: string | null
    source_type?: string | null
    memo?: string | null
  }>
  const amountPledged = Number(row.amount_pledged || 0)
  const amountPaid = paymentRows.reduce((sum, payment) => {
    if (String(payment.status || "").toLowerCase() === "voided") return sum
    return sum + paymentNetAmount(Number(payment.amount || 0), Number(payment.refunded_amount || 0))
  }, 0)
  const cancelled = String(row.status || "").toLowerCase() === "cancelled"
  const balanceRemaining = cancelled ? 0 : Math.max(amountPledged - amountPaid, 0)
  const calculatedStatus = cancelled
    ? "cancelled"
    : amountPaid >= amountPledged
      ? "fulfilled"
      : "open"

  return {
    success: true as const,
    organizationId: access.orgId,
    payments: paymentRows.map((payment) => ({
      id: payment.id,
      amount: payment.amount ?? 0,
      payment_date: payment.payment_date ?? null,
      source: payment.source ?? null,
      source_type: payment.source_type ?? null,
      status: payment.status ?? null,
      memo: payment.memo ?? null,
    })),
    pledge: {
      id: row.id as string,
      donorId: (row.donor_id as string | null) ?? null,
      donorName: donor?.full_name || "",
      contactId: donor?.contact_id || null,
      amountPledged,
      amountPaid,
      balanceRemaining,
      pledgeDate: normalizeDateInput(row.pledge_date as string | null) || "",
      frequency: frequencyToDisplay(row.frequency as string | null),
      status: pledgeDisplayStatus(calculatedStatus, amountPledged, amountPaid),
      campaignId: (row.campaign_id as string | null) || "",
      categoryId: (row.category_id as string | null) || "",
      subcategoryId: (row.subcategory_id as string | null) || "",
      wishlistItemId: (row.wishlist_item_id as string | null) || "",
      notes: (row.notes as string | null) || "",
      calculatedStatus,
      installmentAmount:
        row.installment_amount == null ? null : Number(row.installment_amount),
      totalPayments: row.total_payments == null ? null : Number(row.total_payments),
      firstPaymentDate: normalizeDateInput(row.first_payment_date as string | null) || "",
      nextPaymentDate: normalizeDateInput(row.next_payment_date as string | null) || "",
      campaignName: campaign?.name || "",
      campaignGroupId: (row.campaign_group_id as string | null) || null,
      campaignGroupName: group?.name || "",
      solicitorContactId: (row.solicitor_contact_id as string | null) || null,
      solicitorName: solicitor?.full_name || "",
    },
  }
}

export async function updatePledgeAction(input: {
  pledgeId: string
  amountPledged: number
  pledgeDate: string
  campaignId?: string | null
  categoryId?: string | null
  subcategoryId?: string | null
  wishlistItemId?: string | null
  notes?: string | null
  contactId?: string | null
  campaignGroupId?: string | null
  solicitorContactId?: string | null
}) {
  const loaded = await loadOrgPledge(input.pledgeId)
  if (!loaded.ok) return { success: false as const, error: loaded.error }

  const amount = Number(input.amountPledged)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false as const, error: "Amount must be greater than zero." }
  }

  let reassignment:
    | Awaited<ReturnType<typeof reassignPledgeContact>>
    | null = null

  if (input.contactId) {
    reassignment = await reassignPledgeContact(
      loaded.access,
      input.pledgeId,
      loaded.pledge.donor_id,
      input.contactId
    )
    if (!reassignment.ok) {
      return { success: false as const, error: reassignment.error }
    }
  }

  const activeDonorId =
    reassignment && reassignment.ok && reassignment.changed
      ? reassignment.newDonorId
      : loaded.pledge.donor_id

  const currentAttribution = await fetchPledgeAttribution(loaded.access.supabase, input.pledgeId)
  const nextSubcategoryId = input.subcategoryId || null
  if (nextSubcategoryId && nextSubcategoryId !== currentAttribution.subcategory_id) {
    const fundCheck = await validateOpenDonationFund(
      loaded.access.supabase,
      loaded.access.orgId,
      nextSubcategoryId
    )
    if (!fundCheck.ok) {
      return { success: false as const, error: fundCheck.error }
    }
  }

  const group = await campaignGroupIdForCampaign(
    loaded.access.supabase,
    loaded.access.orgId,
    input.campaignId,
    input.campaignGroupId
  )
  if (!group.ok) return { success: false as const, error: group.error }

  const solicitor = await resolveSolicitorContactId(
    loaded.access.supabase,
    loaded.access.orgId,
    input.solicitorContactId
  )
  if (!solicitor.ok) return { success: false as const, error: solicitor.error }

  const { error } = await loaded.access.supabase
    .from("pledges")
    .update({
      amount_pledged: amount,
      campaign_id: input.campaignId || null,
      category_id: input.categoryId || null,
      subcategory_id: input.subcategoryId || null,
      wishlist_item_id: input.campaignId ? input.wishlistItemId || null : null,
      campaign_group_id: input.campaignId ? group.campaignGroupId : null,
      pledge_date: normalizeDateInput(input.pledgeDate) || getTodayPlainDate(),
      notes: input.notes?.trim() || null,
      solicitor_contact_id: solicitor.id,
    })
    .eq("id", input.pledgeId)
    .eq("organization_id", loaded.access.orgId)

  if (error) return { success: false as const, error: error.message }

  const { access, pledge } = loaded
  const label = pledgeLabel(pledge)

  await writeOrganizationAuditLog({
    organizationId: access.orgId,
    category: "financial",
    action: ORGANIZATION_AUDIT_ACTIONS.PLEDGE_UPDATED,
    actorUserId: access.userId,
    actorEmail: access.userEmail,
    targetType: "pledge",
    targetId: input.pledgeId,
    targetLabel: label,
    summary: `Updated pledge ${label} (${formatMoney(amount)})`,
    metadata: {
      amount,
      contactReassigned: Boolean(reassignment?.ok && reassignment.changed),
    },
  })

  revalidatePledgePaths(activeDonorId, [
    reassignment && reassignment.ok ? reassignment.oldContactId : null,
    reassignment && reassignment.ok ? reassignment.newContactId : null,
    input.contactId,
  ])
  return { success: true as const }
}

export async function recordPledgePaymentAction(input: {
  pledgeId: string
  amount: number
  paymentDate?: string
  source?: string
  memo?: string | null
  campaignGroupId?: string | null
  attributedGroupContactId?: string | null
  auditAction?:
    | typeof ORGANIZATION_AUDIT_ACTIONS.PLEDGE_PAYMENT_RECORDED
    | typeof ORGANIZATION_AUDIT_ACTIONS.PLEDGE_MARKED_PAID
}) {
  const loaded = await loadOrgPledge(input.pledgeId)
  if (!loaded.ok) return { success: false as const, error: loaded.error }

  const amount = Number(input.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false as const, error: "Amount must be greater than zero." }
  }

  const balanceRemaining = Number(loaded.pledge.balance_remaining || 0)
  if (amount > balanceRemaining + 0.0001) {
    return {
      success: false as const,
      error: `Payment cannot exceed the remaining balance of ${balanceRemaining.toFixed(2)}.`,
    }
  }

  if (String(loaded.pledge.calculated_status || "").toLowerCase() === "cancelled") {
    return { success: false as const, error: "Cancelled pledges cannot receive payments." }
  }

  const { supabase, orgId } = loaded.access
  const pledge = loaded.pledge

  let contactId: string | null = null
  if (pledge.donor_id) {
    const { data: donorRow } = await supabase
      .from("donors")
      .select("contact_id")
      .eq("id", pledge.donor_id)
      .maybeSingle()
    contactId = (donorRow?.contact_id as string | null) ?? null
  }

  const paymentDateValue = normalizeDateInput(input.paymentDate) || getTodayPlainDate()
  const pledgeAttribution = await fetchPledgeAttribution(supabase, input.pledgeId)
  const { data: pledgeGroupRow } = await supabase
    .from("pledges")
    .select("campaign_id, campaign_group_id")
    .eq("id", input.pledgeId)
    .eq("organization_id", orgId)
    .maybeSingle()
  const resolvedGroup = await campaignGroupIdForCampaign(
    supabase,
    orgId,
    (pledgeGroupRow?.campaign_id as string | null) ?? pledge.campaign_id ?? null,
    input.campaignGroupId === undefined
      ? ((pledgeGroupRow?.campaign_group_id as string | null) ?? null)
      : input.campaignGroupId
  )
  if (!resolvedGroup.ok) return { success: false as const, error: resolvedGroup.error }

  if (input.attributedGroupContactId && contactId) {
    const groupResult = await ensureGroupMembershipForDonationAction({
      memberContactId: contactId,
      groupContactId: input.attributedGroupContactId,
    })
    if (!groupResult.success) {
      return { success: false as const, error: groupResult.error }
    }
  }

  const { error: paymentError } = await supabase.from("payments").insert({
    organization_id: orgId,
    donor_id: pledge.donor_id,
    contact_id: contactId,
    attributed_group_contact_id: input.attributedGroupContactId || null,
    campaign_group_id: resolvedGroup.campaignGroupId,
    pledge_id: input.pledgeId,
    sender_name: pledge.donor_name,
    amount,
    payment_date: `${paymentDateValue}T12:00:00`,
    source: input.source?.trim() || "manual",
    source_type: "manual",
    memo: input.memo?.trim() || null,
    status: "allocated",
    is_verified: false,
    ...toPaymentAttributionColumns(pledgeAttribution),
  })

  if (paymentError) return { success: false as const, error: paymentError.message }

  const label = pledgeLabel(pledge)
  const auditAction =
    input.auditAction ?? ORGANIZATION_AUDIT_ACTIONS.PLEDGE_PAYMENT_RECORDED
  const summary =
    auditAction === ORGANIZATION_AUDIT_ACTIONS.PLEDGE_MARKED_PAID
      ? `Marked pledge ${label} as paid (${formatMoney(amount)})`
      : `Recorded ${formatMoney(amount)} payment on pledge ${label}`

  await writeOrganizationAuditLog({
    organizationId: orgId,
    category: "financial",
    action: auditAction,
    actorUserId: loaded.access.userId,
    actorEmail: loaded.access.userEmail,
    targetType: "pledge",
    targetId: input.pledgeId,
    targetLabel: label,
    summary,
    metadata: { amount, source: input.source?.trim() || "manual" },
  })

  if (contactId || pledge.donor_id) {
    try {
      await handleDonationAffiliationSync({
        organizationId: orgId,
        donorId: pledge.donor_id,
        contactId,
      })
    } catch (syncError) {
      console.error(
        `[pledge-admin] affiliation sync failed: ${
          syncError instanceof Error ? syncError.message : String(syncError)
        }`
      )
    }
  }

  revalidatePledgePaths(pledge.donor_id)
  return { success: true as const }
}

export async function markPledgePaidAction(input: {
  pledgeId: string
  paymentDate?: string
  source?: string
  memo?: string | null
  attributedGroupContactId?: string | null
}) {
  const loaded = await loadOrgPledge(input.pledgeId)
  if (!loaded.ok) return { success: false as const, error: loaded.error }

  const balanceRemaining = Number(loaded.pledge.balance_remaining || 0)
  if (balanceRemaining <= 0) {
    return { success: false as const, error: "This pledge is already fully paid." }
  }

  return recordPledgePaymentAction({
    pledgeId: input.pledgeId,
    amount: balanceRemaining,
    paymentDate: input.paymentDate,
    source: input.source,
    memo: input.memo || "Marked as paid",
    attributedGroupContactId: input.attributedGroupContactId,
    auditAction: ORGANIZATION_AUDIT_ACTIONS.PLEDGE_MARKED_PAID,
  })
}

export async function updatePledgePaymentPlanAction(input: {
  pledgeId: string
  installmentAmount: number
  numberOfPayments: number
  frequency: PledgePlanFrequency
  firstPaymentDate: string
}) {
  const loaded = await loadOrgPledge(input.pledgeId)
  if (!loaded.ok) return { success: false as const, error: loaded.error }

  if (String(loaded.pledge.calculated_status).toLowerCase() === "fulfilled") {
    return { success: false as const, error: "This pledge is already fulfilled." }
  }

  const totalAmount = Number(loaded.pledge.amount_pledged || 0)
  const validated = validatePledgePaymentPlanInput(totalAmount, {
    installmentAmount: input.installmentAmount,
    numberOfPayments: input.numberOfPayments,
    frequency: input.frequency,
    firstPaymentDate: input.firstPaymentDate,
  })

  if (!validated.ok) {
    return { success: false as const, error: validated.error }
  }

  const { installmentAmount, totalPayments, frequency, firstPaymentDate } = validated.plan

  const { error } = await loaded.access.supabase
    .from("pledges")
    .update({
      installment_amount: installmentAmount,
      total_payments: totalPayments,
      first_payment_date: firstPaymentDate,
      next_payment_date: firstPaymentDate,
      pledge_type: frequency,
      frequency,
    })
    .eq("id", input.pledgeId)
    .eq("organization_id", loaded.access.orgId)

  if (error) return { success: false as const, error: error.message }

  const { access, pledge } = loaded
  const label = pledgeLabel(pledge)
  const contactId = await resolveDonorContactId(access.supabase, pledge.donor_id)

  await writeOrganizationAuditLog({
    organizationId: access.orgId,
    category: "financial",
    action: ORGANIZATION_AUDIT_ACTIONS.PLEDGE_UPDATED,
    actorUserId: access.userId,
    actorEmail: access.userEmail,
    targetType: "pledge",
    targetId: input.pledgeId,
    targetLabel: label,
    summary: `Updated payment plan for pledge ${label}`,
    metadata: {
      installmentAmount,
      totalPayments,
      frequency,
      firstPaymentDate,
    },
  })

  revalidatePledgePaths(pledge.donor_id, [contactId])
  return { success: true as const }
}

export async function cancelPledgeAction(pledgeId: string) {
  const loaded = await loadOrgPledge(pledgeId)
  if (!loaded.ok) return { success: false as const, error: loaded.error }

  const { error } = await loaded.access.supabase
    .from("pledges")
    .update({ status: "cancelled" })
    .eq("id", pledgeId)
    .eq("organization_id", loaded.access.orgId)

  if (error) return { success: false as const, error: error.message }

  const { access, pledge } = loaded
  const label = pledgeLabel(pledge)

  await writeOrganizationAuditLog({
    organizationId: access.orgId,
    category: "financial",
    action: ORGANIZATION_AUDIT_ACTIONS.PLEDGE_CANCELLED,
    actorUserId: access.userId,
    actorEmail: access.userEmail,
    targetType: "pledge",
    targetId: pledgeId,
    targetLabel: label,
    summary: `Cancelled pledge ${label}`,
  })

  revalidatePledgePaths(loaded.pledge.donor_id)
  return { success: true as const }
}

export async function deletePledgeAction(pledgeId: string) {
  const loaded = await loadOrgPledge(pledgeId)
  if (!loaded.ok) return { success: false as const, error: loaded.error }

  const { supabase, orgId } = loaded.access
  const contactId = await resolveDonorContactId(supabase, loaded.pledge.donor_id)

  const { error: unlinkError } = await supabase
    .from("payments")
    .update({ pledge_id: null })
    .eq("pledge_id", pledgeId)
    .eq("organization_id", orgId)

  if (unlinkError) {
    return { success: false as const, error: unlinkError.message }
  }

  const { error } = await supabase
    .from("pledges")
    .delete()
    .eq("id", pledgeId)
    .eq("organization_id", orgId)

  if (error) return { success: false as const, error: error.message }

  const label = pledgeLabel(loaded.pledge)
  await writeOrganizationAuditLog({
    organizationId: orgId,
    category: "financial",
    action: ORGANIZATION_AUDIT_ACTIONS.PLEDGE_DELETED,
    actorUserId: loaded.access.userId,
    actorEmail: loaded.access.userEmail,
    targetType: "pledge",
    targetId: pledgeId,
    targetLabel: label,
    summary: `Deleted pledge ${label}`,
  })

  revalidatePledgePaths(loaded.pledge.donor_id, [contactId])
  return { success: true as const }
}
