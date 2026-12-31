"use server"

import { redirect } from "next/navigation"

import {
  readParticipantSelections,
  type ParticipantRegistrationSelection,
} from "@/lib/programs/registration-form-parsing"
import { getActiveOrganization } from "@/lib/organizations/get-active-organization"
import { resolveCustomerPortalSession } from "@/lib/auth/customer-portal-session"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import {
  getDefaultOfferingForProgramByOrg,
  getOfferingByIdForOrg,
} from "@/lib/programs/program-offering-queries"
import {
  getRegistrationOptionById,
  isRegistrationOptionAvailable,
} from "@/lib/programs/program-registration-option-queries"
import type { ProgramRegistrationOptionType } from "@/lib/programs/program-registration-option-types"
import { getActiveSessionIdsForOffering } from "@/lib/programs/program-registration-session-access"
import { syncAffiliationAfterEnrollmentCreation } from "@/lib/programs/program-enrollment-actions"
import {
  getCustomerContactForUser,
  verifyParticipantPersonInRegistrantFamily,
} from "@/lib/programs/registration-contact-resolver"
import { userHasActiveMembership } from "@/lib/memberships/membership-queries"
import {
  claimApprovedApplicationsForParticipants,
  customerProgramApplyPath,
  customerProgramRegisterPath,
  enrollmentStatusForSeatActivation,
  isApplicationBasedProgram,
  normalizeSeatActivationRule,
} from "@/lib/programs/enrollment-process"
import {
  isEnrollmentWindowOpen,
  isProgramPublishedForRegistration,
} from "@/lib/programs/program-enrollment-availability"
import { isOfferingEnrollmentOpenForProgram } from "@/lib/programs/program-offering-display"
import { shouldWaitlistForFullCampPriority } from "@/lib/programs/session-package-priority"

type RegisterForProgramRpcResult = {
  ok: boolean
  mode?: string
  enrollment_id?: string
  waitlist_id?: string
  charge_id?: string
  status?: string
  payment_required?: boolean
  due_today?: number
  total_amount?: number
}

function withRegisterError(redirectBase: string, error: string) {
  const joiner = redirectBase.includes("?") ? "&" : "?"
  return `${redirectBase}${joiner}error=${encodeURIComponent(error)}`
}

function isFull(program: { capacity: number; enrolled: number }) {
  return program.capacity > 0 && program.enrolled >= program.capacity
}

function getRegistrationMode(program: {
  capacity: number
  enrolled: number
  waitlist: number
  enrollment_open_date: string | null
  enrollment_close_date: string | null
}) {
  const enrollmentOpen = isEnrollmentWindowOpen(
    program.enrollment_open_date,
    program.enrollment_close_date
  )

  if (!enrollmentOpen) return "closed"
  if (isFull(program)) return program.waitlist > 0 ? "waitlist" : "full"
  return "enroll"
}

function validateSessionsForOption(
  optionType: ProgramRegistrationOptionType,
  sessionIds: string[]
) {
  if (optionType === "full_program") {
    return sessionIds
  }

  if (optionType === "selected_sessions") {
    if (sessionIds.length === 0) {
      throw new Error("Select at least one session.")
    }
    return sessionIds
  }

  if (optionType === "single_session" || optionType === "drop_in") {
    if (sessionIds.length !== 1) {
      throw new Error("Select exactly one session.")
    }
    return sessionIds
  }

  return sessionIds
}

async function resolveSessionIdsForRegistration(input: {
  organizationId: string
  programId: string
  offeringId: string
  optionType: ProgramRegistrationOptionType
  selectedSessionIds: string[]
}) {
  if (input.optionType === "full_program") {
    return getActiveSessionIdsForOffering(
      input.offeringId,
      input.organizationId,
      input.programId
    )
  }

  return validateSessionsForOption(input.optionType, input.selectedSessionIds)
}

function mapRegisterForProgramError(
  message: string | undefined,
  redirectBase: string,
  programId: string
): never {
  const normalized = message || ""

  if (normalized.includes("register_for_program:unauthorized")) {
    redirect(withRegisterError(redirectBase, "unauthorized"))
  }

  if (normalized.includes("register_for_program:invalid-participant")) {
    redirect(withRegisterError(redirectBase, "invalid-participant"))
  }

  if (normalized.includes("register_for_program:missing-participant-contact")) {
    redirect(withRegisterError(redirectBase, "missing-participant-contact"))
  }

  if (normalized.includes("register_for_program:capacity-full")) {
    redirect(withRegisterError(redirectBase, "capacity-full"))
  }

  if (normalized.includes("grant_enrollment_session_access:capacity-full")) {
    redirect(withRegisterError(redirectBase, "capacity-full"))
  }

  if (normalized.includes("selected-weeks-priority")) {
    redirect(withRegisterError(redirectBase, "selected-weeks-priority"))
  }

  if (normalized.includes("register_for_program:already-enrolled")) {
    redirect(withRegisterError(redirectBase, "already-enrolled"))
  }

  if (normalized.includes("register_for_program:already-waitlisted")) {
    redirect(withRegisterError(redirectBase, "already-waitlisted"))
  }

  if (
    normalized.includes("register_for_program:enrollment-closed") ||
    normalized.includes("register_for_program:invalid-program")
  ) {
    redirect(`/customer/programs/${programId}?registration=unavailable`)
  }

  if (
    normalized.includes("register_for_program:invalid-option") ||
    normalized.includes("register_for_program:invalid-offering")
  ) {
    redirect(withRegisterError(redirectBase, "invalid-option"))
  }

  if (normalized.includes("register_for_program:invalid-session")) {
    redirect(withRegisterError(redirectBase, "invalid-session"))
  }

  if (normalized.includes("quote:no-fee-plan")) {
    redirect(withRegisterError(redirectBase, "no-fee-plan"))
  }

  if (normalized.includes("quote:invalid-fee-plan")) {
    redirect(withRegisterError(redirectBase, "invalid-fee-plan"))
  }

  if (normalized.includes("quote:invalid-lunch")) {
    redirect(withRegisterError(redirectBase, "invalid-lunch"))
  }

  if (
    normalized.includes("quote:invalid-session") ||
    normalized.includes("quote:invalid-option") ||
    normalized.includes("quote:invalid-offering")
  ) {
    redirect(withRegisterError(redirectBase, "invalid-session"))
  }

  if (
    normalized.includes("quote:pricing-error") ||
    normalized.includes("quote:failed")
  ) {
    redirect(withRegisterError(redirectBase, "pricing-error"))
  }

  redirect(withRegisterError(redirectBase, "save-failed"))
}

async function resolveLunchType(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  lunchOptionId: string | null,
  redirectBase: string
) {
  if (!lunchOptionId) {
    return { lunchType: null as string | null, lunchOptionId: null as string | null }
  }

  const { data: lunchOption, error: lunchError } = await supabase
    .from("program_lunch_options")
    .select("id, name, price")
    .eq("id", lunchOptionId)
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .maybeSingle()

  if (lunchError || !lunchOption) {
    redirect(withRegisterError(redirectBase, "invalid-lunch"))
  }

  return {
    lunchType: lunchOption.name as string,
    lunchOptionId,
  }
}

async function registerSingleParticipant(input: {
  supabase: Awaited<ReturnType<typeof createClient>>
  organizationId: string
  programId: string
  offeringId: string
  registrationOptionId: string
  participant: ParticipantRegistrationSelection
  sessionIdsForAccess: string[]
  rpcMode: string
  isAdultProgram: boolean
  customerContact: {
    full_name: string | null
    email: string | null
    phone: string | null
  }
  notes: string | null
  pricedSessions: Array<{ id: string; name: string }>
  redirectBase: string
  applicationId?: string | null
}) {
  const lunch = await resolveLunchType(
    input.supabase,
    input.organizationId,
    input.participant.lunchOptionId,
    input.redirectBase
  )

  const { data: rpcData, error: rpcError } = await input.supabase.rpc(
    "register_for_program",
    {
      p_organization_id: input.organizationId,
      p_program_id: input.programId,
      p_registration_option_id: input.registrationOptionId,
      p_participant_contact_id: input.isAdultProgram
        ? null
        : input.participant.participantContactId,
      p_participant_person_id: input.isAdultProgram
        ? null
        : input.participant.participantPersonId,
      p_session_ids: input.sessionIdsForAccess,
      p_mode: input.rpcMode,
      p_parent_name: input.customerContact.full_name,
      p_parent_email: input.customerContact.email,
      p_parent_phone: input.customerContact.phone,
      p_notes: input.notes,
      p_before_care: input.participant.beforeCare,
      p_after_care: input.participant.afterCare,
      p_lunch_type: lunch.lunchType,
      p_lunch_option_id: lunch.lunchOptionId,
      p_total_amount: 0,
      p_session_name:
        input.pricedSessions.length === 1
          ? (input.pricedSessions[0]?.name ?? null)
          : null,
    }
  )

  if (rpcError) {
    console.error("registerForProgram RPC failed:", rpcError)
    if (rpcError.message?.includes("quote:invalid-fee-plan")) {
      console.warn("[program-fee-plans] Registration blocked by invalid fee_plan_id", {
        programId: input.programId,
        registrationOptionId: input.registrationOptionId,
        participantPersonId: input.participant.participantPersonId,
      })
    }
    mapRegisterForProgramError(
      rpcError.message,
      input.redirectBase,
      input.programId
    )
  }

  const result = rpcData as RegisterForProgramRpcResult | null

  if (!result?.ok) {
    redirect(withRegisterError(input.redirectBase, "save-failed"))
  }

  if (result.enrollment_id && result.mode !== "waitlist") {
    await syncAffiliationAfterEnrollmentCreation({
      supabase: input.supabase,
      organizationId: input.organizationId,
      enrollmentId: result.enrollment_id,
      context: "register_for_program",
    })
    await finalizeEnrollmentAfterRegistration({
      // The database just created this enrollment. Families cannot edit enrollments themselves.
      supabase: createServiceRoleClient(),
      organizationId: input.organizationId,
      programId: input.programId,
      offeringId: input.offeringId,
      enrollmentId: result.enrollment_id,
      participantContactId: input.participant.participantContactId,
      participantPersonId: input.participant.participantPersonId,
      applicationId: input.applicationId,
    })
  }

  if (result.mode === "waitlist" && result.waitlist_id) {
    // The database just created this entry. Families cannot edit waitlist rows themselves.
    const { error: waitlistError } = await createServiceRoleClient()
      .from("program_waitlist")
      .update({ offering_id: input.offeringId })
      .eq("id", result.waitlist_id)
      .eq("organization_id", input.organizationId)

    if (waitlistError) {
      console.error("Could not save the class on the waitlist entry:", waitlistError)
    }
  }

  return result
}

async function finalizeEnrollmentAfterRegistration(input: {
  supabase: Awaited<ReturnType<typeof createClient>>
  organizationId: string
  programId: string
  offeringId: string
  enrollmentId: string
  participantContactId?: string | null
  participantPersonId?: string | null
  applicationId?: string | null
}) {
  const { data: program } = await input.supabase
    .from("programs")
    .select("seat_activation_rule, enrollment_process")
    .eq("id", input.programId)
    .eq("organization_id", input.organizationId)
    .maybeSingle()

  const { data: enrollment } = await input.supabase
    .from("program_enrollments")
    .select("id, status, payment_required, total_amount, amount_paid")
    .eq("id", input.enrollmentId)
    .eq("organization_id", input.organizationId)
    .maybeSingle()

  if (enrollment) {
    const rule = normalizeSeatActivationRule(program?.seat_activation_rule as string | null)
    const paymentRequired = Boolean(enrollment.payment_required) && Number(enrollment.total_amount || 0) > 0.009
    const nextStatus = enrollmentStatusForSeatActivation(rule, paymentRequired)
    const current = String(enrollment.status || "")
    if (current !== nextStatus && (current === "pending" || current === "pending_payment" || current === "enrolled")) {
      await input.supabase
        .from("program_enrollments")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", input.enrollmentId)
        .eq("organization_id", input.organizationId)
    }
  }

  let applicationId = input.applicationId || null
  if (!applicationId) {
    let applicationQuery = input.supabase
      .from("program_applications")
      .select("id")
      .eq("organization_id", input.organizationId)
      .eq("program_id", input.programId)
      .eq("status", "approved")
      .is("enrollment_id", null)
      .limit(1)

    if (input.participantContactId) {
      applicationQuery = applicationQuery.eq(
        "participant_contact_id",
        input.participantContactId
      )
    }

    const { data: application } = await applicationQuery.maybeSingle()
    applicationId = (application?.id as string | undefined) || null
  }

  if (!applicationId) return

  await input.supabase
    .from("program_applications")
    .update({
      enrollment_id: input.enrollmentId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", applicationId)
    .eq("organization_id", input.organizationId)

  await input.supabase
    .from("program_enrollments")
    .update({
      application_id: applicationId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.enrollmentId)
    .eq("organization_id", input.organizationId)
}

export async function registerForProgram(formData: FormData) {
  const session = await resolveCustomerPortalSession()

  if (!session) {
    redirect("/login")
  }

  const supabase = await createClient()
  const userId = session.effectiveUserId

  const { activeOrganization } = await getActiveOrganization()

  if (!activeOrganization?.organization_id) {
    redirect("/customer/programs?error=unauthorized")
  }

  const organizationId = activeOrganization.organization_id

  const programId = String(formData.get("program_id") || "")
  const registrationOptionId = String(formData.get("registration_option_id") || "")
  const mode = String(formData.get("mode") || "")
  const participants = readParticipantSelections(formData)
  const notes = String(formData.get("notes") || "").trim()

  const selectedSessionIds = formData
    .getAll("session_ids")
    .map((sessionId) => String(sessionId))
    .filter(Boolean)

  const offeringIdFromForm = String(formData.get("offering_id") || "")
  let redirectBase = customerProgramRegisterPath(programId, offeringIdFromForm || null)

  if (!programId || !registrationOptionId) {
    redirect(withRegisterError(redirectBase, "missing-fields"))
  }

  const customerContact = await getCustomerContactForUser(organizationId, userId)

  if (!customerContact) {
    redirect(withRegisterError(redirectBase, "unauthorized"))
  }

  const { data: program, error: programError } = await supabase
    .from("programs")
    .select(
      `
      id,
      organization_id,
      department_id,
      program_type,
      capacity,
      enrolled,
      waitlist,
      status,
      enrollment_open_date,
      enrollment_close_date,
      start_date,
      end_date,
      program_type,
      min_age,
      max_age,
      min_grade,
      max_grade,
      grade_levels,
      gender,
      require_guardian,
      require_grade,
      require_emergency_contact,
      enable_waitlist,
      waitlist_capacity,
      waitlist_offer_deadline_days,
      visibility,
      enrollment_process,
      seat_activation_rule
    `
    )
    .eq("id", programId)
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .maybeSingle()

  if (programError || !program) {
    redirect("/customer/programs")
  }

  if (program.visibility === "members_only") {
    const hasMembership = await userHasActiveMembership(organizationId, userId)
    if (!hasMembership) {
      redirect(withRegisterError(redirectBase, "members-only"))
    }
  }

  if (program.visibility === "private") {
    redirect("/customer/programs")
  }

  const isAdultProgram = program.program_type === "adult"

  if (!isAdultProgram && participants.length === 0) {
    redirect(withRegisterError(redirectBase, "missing-fields"))
  }

  const registrantPersonId = customerContact.person_id
  if (!isAdultProgram && registrantPersonId) {
    for (const participant of participants) {
      const participantPersonId = participant.participantPersonId
      if (!participantPersonId) {
        redirect(withRegisterError(redirectBase, "invalid-participant"))
      }
      const isFamilyParticipant = await verifyParticipantPersonInRegistrantFamily(
        {
          organizationId,
          registrantPersonId,
          participantPersonId,
        }
      )

      if (!isFamilyParticipant) {
        redirect(withRegisterError(redirectBase, "invalid-participant"))
      }
    }
  }

  const offering = offeringIdFromForm
    ? await getOfferingByIdForOrg(offeringIdFromForm, organizationId)
    : await getDefaultOfferingForProgramByOrg(programId, organizationId)

  if (!offering || offering.program_id !== programId) {
    redirect(withRegisterError(redirectBase, "invalid-option"))
  }

  redirectBase = customerProgramRegisterPath(programId, offering.id)

  let claimedApplicationIds: string[] = []
  if (isApplicationBasedProgram(program)) {
    const { data: applicationRows } = await supabase
      .from("program_applications")
      .select(
        "id, status, enrollment_id, offering_id, approved_offering_id, participant_contact_id, application_answers"
      )
      .eq("organization_id", organizationId)
      .eq("program_id", programId)
      .eq("registrant_contact_id", customerContact.id)
      .eq("status", "approved")
      .is("enrollment_id", null)

    const registrationTargetsForGate =
      isAdultProgram && participants.length === 0
        ? [{ participantContactId: customerContact.id }]
        : participants

    const claimed = claimApprovedApplicationsForParticipants(
      applicationRows || [],
      {
        offeringId: offering.id,
        participants: registrationTargetsForGate,
      }
    )

    if (!claimed.ok) {
      redirect(
        customerProgramApplyPath(programId, offering.id, "approval-required")
      )
    }
    claimedApplicationIds = claimed.claimed.map((application) => application.id)
  }

  const registrationOption = await getRegistrationOptionById(
    registrationOptionId,
    organizationId
  )

  if (
    !registrationOption ||
    registrationOption.offering_id !== offering.id ||
    registrationOption.program_id !== programId ||
    !isRegistrationOptionAvailable(registrationOption)
  ) {
    redirect(withRegisterError(redirectBase, "invalid-option"))
  }

  const enrollmentOpen =
    isProgramPublishedForRegistration(program.status) &&
    isOfferingEnrollmentOpenForProgram(offering, program)

  if (!enrollmentOpen) {
    redirect(`/customer/programs/${programId}?registration=unavailable`)
  }

  const currentMode = getRegistrationMode(program)

  if (currentMode === "closed" || currentMode === "full") {
    redirect(`/customer/programs/${programId}?registration=unavailable`)
  }

  let sessionIdsForAccess: string[] = []

  try {
    sessionIdsForAccess = await resolveSessionIdsForRegistration({
      organizationId,
      programId,
      offeringId: offering.id,
      optionType: registrationOption.option_type,
      selectedSessionIds,
    })
  } catch {
    redirect(withRegisterError(redirectBase, "invalid-session"))
  }

  const pricedSessions =
    registrationOption.option_type !== "full_program" && sessionIdsForAccess.length > 0
      ? (
          await supabase
            .from("program_sessions")
            .select("id, name, start_date, end_date")
            .eq("organization_id", organizationId)
            .eq("program_id", programId)
            .in("id", sessionIdsForAccess)
        ).data || []
      : []

  const { data: offeringSessions } = await supabase
    .from("program_sessions")
    .select("id, start_date, end_date, status")
    .eq("organization_id", organizationId)
    .eq("offering_id", offering.id)
    .eq("status", "active")

  const forceWaitlistForPriority = shouldWaitlistForFullCampPriority({
    selectedSessionsOpen: offering.selected_sessions_open !== false,
    optionType: registrationOption.option_type,
    selectedSessionIds: sessionIdsForAccess,
    sessions: (offeringSessions || []) as Array<{
      id: string
      start_date: string | null
      end_date: string | null
    }>,
  })

  if (forceWaitlistForPriority && !offering.enable_waitlist) {
    redirect(withRegisterError(redirectBase, "selected-weeks-priority"))
  }

  const rpcMode =
    currentMode === "waitlist" ||
    mode === "waitlist" ||
    forceWaitlistForPriority
      ? "waitlist"
      : "enroll"

  const registrationTargets: ParticipantRegistrationSelection[] = isAdultProgram
    ? participants.length > 0
      ? participants
      : [
          {
            participantPersonId: customerContact.person_id,
            participantContactId: customerContact.id,
            lunchOptionId: null,
            beforeCare: false,
            afterCare: false,
          },
        ]
    : participants

  const results = []

  for (const [index, participant] of registrationTargets.entries()) {
    const result = await registerSingleParticipant({
      supabase,
      organizationId,
      programId,
      offeringId: offering.id,
      registrationOptionId,
      participant,
      sessionIdsForAccess,
      rpcMode,
      isAdultProgram,
      customerContact: {
        full_name: customerContact.full_name,
        email: customerContact.email,
        phone: customerContact.phone,
      },
      notes: notes || null,
      pricedSessions: pricedSessions as Array<{ id: string; name: string }>,
      redirectBase,
      applicationId: claimedApplicationIds[index] ?? null,
    })
    results.push(result)
  }

  if (results[0]?.mode === "waitlist") {
    redirect(
      `/customer/programs/${programId}?registration=waitlist-success&count=${results.length}`
    )
  }

  redirect(
    `/customer/programs/${programId}?registration=success&count=${results.length}`
  )
}
