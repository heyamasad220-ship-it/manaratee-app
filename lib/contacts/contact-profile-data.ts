import type { SupabaseClient } from "@supabase/supabase-js"
import {
  type ContactActivityRecord,
  type ContactActivitySummary,
  emptyActivitySummary,
} from "@/lib/contacts/contact-activities"
import type { ContactRoleValue } from "@/lib/contacts/contact-constants"
import { ROLE_VALUE_TO_LABEL } from "@/lib/contacts/contact-constants"
import {
  isImportTimelinePayment,
  isImportTimelinePledge,
  parseContactTimelineResetAt,
  shouldIncludeInContactTimeline,
} from "@/lib/contacts/contact-timeline-rules"
import { getVenueRentalStatusLabel } from "@/lib/bookings/venue-rental-status"
import { formatPaymentSourceLabel } from "@/lib/donations/payment-source-channel"
import type { VenueRentalStatus } from "@/lib/bookings/venue-rental-types"
import { getActiveFaAwardsByEnrollmentIds } from "@/lib/programs/fa-awards"
import {
  VENDOR_ORG_APPLICATION_MODULE,
  VENDOR_ORG_APPLICATION_TYPE,
} from "@/lib/vendor-hub/vendor-participation-model"

export type ContactRelationshipSummary = {
  affiliationsCount: number
  teamsCount: number
  programsCount: number
  ticketsCount: number
  bookingsCount: number
  donationsTotal: number
  donationsCount: number
  vendorActivityCount: number
  lastActivityDate: string | null
}

export type ContactTimelineItem = {
  id: string
  date: string
  title: string
  module: string
  subtitle?: string
  amount?: number | null
  status?: string | null
}

export type ContactDonorStats = {
  totalDonated: number
  donationCount: number
  lastDonationDate: string | null
  pledgeCount: number
}

export type ContactDonationRecord = {
  id: string
  date: string
  amount: number
  memo: string | null
  status: string | null
}

export type ContactRentalRecord = {
  id: string
  date: string
  status: string
  statusLabel: string
  eventTypeName: string | null
  spacesSummary: string | null
}

export type ContactRentalStats = {
  rentalCount: number
  lastRentalDate: string | null
}

export type ContactNoteRecord = {
  id: string
  note: string
  created_at: string
  author_id?: string | null
  note_type?: string | null
}

export type ContactEnrollmentRecord = {
  id: string
  programName: string
  offeringName: string | null
  childName: string | null
  /** How this contact relates to the enrollment. */
  relation: "participant" | "registrant" | "payer" | "child"
  status: string | null
  enrollmentDate: string | null
  totalAmount: number | null
  amountPaid: number | null
  faOriginalAmount: number | null
  faAssistedAmount: number | null
  faPlanLabel: string | null
  faNote: string | null
}

export type ContactVendorStats = {
  applicationCount: number
  participationCount: number
  paymentCount: number
  paymentTotal: number
  /** Sum of application + participation + payment + legacy vendor rows used in the timeline. */
  activityCount: number
}

export type ContactProfileData = {
  summary: ContactRelationshipSummary
  activity: ContactActivitySummary
  timeline: ContactTimelineItem[]
  donorId: string | null
  donorStats: ContactDonorStats
  donationRecords: ContactDonationRecord[]
  rentalStats: ContactRentalStats
  rentalRecords: ContactRentalRecord[]
  enrollmentRecords: ContactEnrollmentRecord[]
  vendorStats: ContactVendorStats
  activeTeamsCount: number
  notes: ContactNoteRecord[]
}

export type FetchContactProfileInput = {
  contactId: string
  personId?: string | null
  email?: string | null
  roles: ContactRoleValue[]
  contactCreatedAt?: string | null
}

function parseDate(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function latestDate(dates: (string | null | undefined)[]) {
  const parsed = dates
    .map(parseDate)
    .filter(Boolean) as string[]
  if (parsed.length === 0) return null
  return parsed.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0]
}

function isPaymentDonation(record: ContactActivityRecord) {
  return (
    record.module === "donations" &&
    (record.activityType === "donation_made" || !record.activityType.includes("pledge"))
  )
}

export async function fetchContactProfileData(
  supabase: SupabaseClient,
  orgId: string,
  input: FetchContactProfileInput
): Promise<ContactProfileData> {
  const { contactId, personId, email, roles, contactCreatedAt } = input
  const activity = emptyActivitySummary()
  const timeline: ContactTimelineItem[] = []
  const donationRecords: ContactDonationRecord[] = []
  const rentalRecords: ContactRentalRecord[] = []
  const enrollmentRecords: ContactEnrollmentRecord[] = []
  let activeTeamsCount = 0
  const notes: ContactNoteRecord[] = []

  let timelineResetAt: string | null = null
  const { data: orgRow, error: orgRowError } = await supabase
    .from("organizations")
    .select("contact_timeline_reset_at")
    .eq("id", orgId)
    .maybeSingle()

  if (!orgRowError) {
    timelineResetAt = parseContactTimelineResetAt(
      orgRow?.contact_timeline_reset_at as string | null | undefined
    )
  }

  function pushTimeline(
    item: ContactTimelineItem,
    options: { imported?: boolean } = {}
  ) {
    if (!shouldIncludeInContactTimeline(item.date, timelineResetAt, options)) return
    timeline.push(item)
  }

  if (contactCreatedAt) {
    pushTimeline({
      id: `contact-created-${contactId}`,
      date: contactCreatedAt,
      title: "Contact created",
      module: "Contacts",
    })
  }

  const { data: roleRows } = await supabase
    .from("contact_roles")
    .select("id, role, created_at")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)

  for (const roleRow of roleRows || []) {
    const roleLabel =
      ROLE_VALUE_TO_LABEL[roleRow.role as ContactRoleValue] ||
      roleRow.role.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())
    pushTimeline({
      id: `role-${roleRow.id}`,
      date: roleRow.created_at || contactCreatedAt || new Date().toISOString(),
      title: `${roleLabel} role added`,
      module: "Roles",
    })
  }

  const { data: teamMemberships } = await supabase
    .from("hr_team_memberships")
    .select(`
      id,
      status,
      start_date,
      created_at,
      hr_teams:team_id (name),
      hr_team_positions:team_position_id (name)
    `)
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .is("deleted_at", null)

  for (const row of teamMemberships || []) {
    if (row.status === "active") activeTeamsCount += 1
    const teamName = (row as any).hr_teams?.name || "Team"
    const positionName = (row as any).hr_team_positions?.name
    pushTimeline({
      id: `team-${row.id}`,
      date: row.start_date || row.created_at,
      title: `Assigned to ${teamName}`,
      module: "Teams",
      subtitle: positionName ? `Position: ${positionName}` : undefined,
      status: row.status,
    })
  }

  const { data: ledgerRows } = await supabase
    .from("contact_activities")
    .select("id, module, activity_type, title, subtitle, activity_date, amount, status, created_at")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .order("activity_date", { ascending: false })
    .limit(100)

  if (ledgerRows?.length) {
    for (const row of ledgerRows) {
      const record: ContactActivityRecord = {
        id: row.id,
        module: row.module as ContactActivityRecord["module"],
        activityType: row.activity_type,
        title: row.title,
        subtitle: row.subtitle || undefined,
        date: row.activity_date || row.created_at,
        amount: row.amount != null ? Number(row.amount) : null,
        status: row.status,
      }
      if (row.module === "programs") activity.programs.push(record)
      else if (row.module === "ticketing") activity.ticketing.push(record)
      else if (row.module === "spaces") activity.spaces.push(record)
      else if (row.module === "donations") activity.donations.push(record)
      else if (row.module === "vendorHub") activity.vendorHub.push(record)

      pushTimeline({
        id: `ledger-${row.id}`,
        date: row.activity_date || row.created_at,
        title: row.title,
        module: formatModuleLabel(row.module),
        subtitle: row.subtitle || undefined,
        amount: row.amount != null ? Number(row.amount) : null,
        status: row.status,
      })
    }
  }

  const { data: payments } = await supabase
    .from("payments")
    .select("id, amount, payment_date, source, source_type, import_batch_id, status, memo")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .order("payment_date", { ascending: false })
    .limit(50)

  for (const payment of payments || []) {
    const record: ContactActivityRecord = {
      id: payment.id,
      module: "donations",
      activityType: "donation_made",
      title: payment.memo || "Donation",
      subtitle: payment.source ? formatPaymentSourceLabel(payment.source) : undefined,
      date: payment.payment_date,
      amount: Number(payment.amount) || 0,
      status: payment.status,
    }
    activity.donations.push(record)
    donationRecords.push({
      id: payment.id,
      date: payment.payment_date,
      amount: Number(payment.amount) || 0,
      memo: payment.memo,
      status: payment.status,
    })
    pushTimeline(
      {
        id: `payment-${payment.id}`,
        date: payment.payment_date,
        title: payment.memo || "Donation made",
        module: "Donations",
        amount: Number(payment.amount) || 0,
        status: payment.status,
      },
      { imported: isImportTimelinePayment(payment) }
    )
  }

  const { data: donorRows } = await supabase
    .from("donors")
    .select("id")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)

  const donorIds = (donorRows || []).map((row) => row.id as string)

  let pledges: Array<{
    id: string
    amount_pledged?: number | string | null
    pledge_date?: string | null
    calculated_status?: string | null
    campaign_name?: string | null
    amount_paid?: number | string | null
  }> = []

  if (donorIds.length > 0) {
    const { data: pledgeRows } = await supabase
      .from("pledge_status_view")
      .select("id, amount_pledged, pledge_date, calculated_status, campaign_name, amount_paid, notes")
      .eq("organization_id", orgId)
      .in("donor_id", donorIds)
      .order("pledge_date", { ascending: false })
      .limit(20)

    pledges = pledgeRows || []
  }

  for (const pledge of pledges) {
    const pledgeTitle = pledge.campaign_name || "Pledge"
    const pledgeDate = pledge.pledge_date || null
    activity.donations.push({
      id: pledge.id,
      module: "donations",
      activityType: "pledge_created",
      title: pledgeTitle,
      date: pledgeDate,
      amount: Number(pledge.amount_pledged) || 0,
      status: pledge.calculated_status,
    })
    pushTimeline(
      {
        id: `pledge-${pledge.id}`,
        date: pledgeDate,
        title: `Pledge: ${pledgeTitle}`,
        module: "Donations",
        amount: Number(pledge.amount_pledged) || 0,
        status: pledge.calculated_status,
      },
      { imported: isImportTimelinePledge(pledge) }
    )
  }

  async function appendEnrollmentActivity(
    enrollments: Array<{
      id: string
      enrollment_date: string | null
      status: string | null
      payment_status: string | null
      created_at: string | null
      child_name?: string | null
      participant_contact_id?: string | null
      registrant_contact_id?: string | null
      payer_contact_id?: string | null
      total_amount?: number | null
      amount_paid?: number | null
      programs?: { name?: string } | null
      offerings?: { name?: string } | null
      offering?: { name?: string } | null
    }>,
    relationFallback: ContactEnrollmentRecord["relation"] = "participant"
  ) {
    for (const enrollment of enrollments) {
      const programName = enrollment.programs?.name || "Program"
      const offeringName =
        enrollment.offering?.name || enrollment.offerings?.name || null
      const childName = (enrollment.child_name || "").trim() || null

      let relation: ContactEnrollmentRecord["relation"] = relationFallback
      if (enrollment.participant_contact_id === contactId) {
        relation = "participant"
      } else if (enrollment.registrant_contact_id === contactId) {
        relation = "registrant"
      } else if (enrollment.payer_contact_id === contactId) {
        relation = "payer"
      }

      enrollmentRecords.push({
        id: enrollment.id,
        programName,
        offeringName,
        childName,
        relation,
        status: enrollment.status || enrollment.payment_status,
        enrollmentDate: enrollment.enrollment_date || enrollment.created_at,
        totalAmount:
          enrollment.total_amount == null
            ? null
            : Number(enrollment.total_amount),
        amountPaid:
          enrollment.amount_paid == null ? null : Number(enrollment.amount_paid),
        faOriginalAmount: null,
        faAssistedAmount: null,
        faPlanLabel: null,
        faNote: null,
      })

      const activityTitle = offeringName
        ? `${programName} — ${offeringName}`
        : programName
      const timelineTitle =
        relation === "registrant" || relation === "payer"
          ? childName
            ? `Registered ${childName} for ${offeringName || programName}`
            : `Registered a participant for ${offeringName || programName}`
          : offeringName
            ? `Registered for ${offeringName}`
            : `Registered for ${programName}`

      activity.programs.push({
        id: enrollment.id,
        module: "programs",
        activityType: "registered_program",
        title: activityTitle,
        date: enrollment.enrollment_date || enrollment.created_at,
        status: enrollment.status || enrollment.payment_status,
      })
      pushTimeline({
        id: `enrollment-${enrollment.id}`,
        date: enrollment.enrollment_date || enrollment.created_at || new Date().toISOString(),
        title: timelineTitle,
        module: "Programs",
        status: enrollment.status || enrollment.payment_status,
      })
    }
  }

  const enrollmentSelect = `
    id,
    enrollment_date,
    status,
    payment_status,
    created_at,
    child_name,
    participant_contact_id,
    registrant_contact_id,
    payer_contact_id,
    total_amount,
    amount_paid,
    programs:program_id (name),
    offering:offering_id (name)
  `

  const { data: enrollmentsForContact } = await supabase
    .from("program_enrollments")
    .select(enrollmentSelect)
    .eq("organization_id", orgId)
    .or(
      [
        `participant_contact_id.eq.${contactId}`,
        `registrant_contact_id.eq.${contactId}`,
        `payer_contact_id.eq.${contactId}`,
      ].join(",")
    )
    .order("enrollment_date", { ascending: false })
    .limit(50)

  await appendEnrollmentActivity((enrollmentsForContact || []) as any[])

  if (personId) {
    const { data: enrollmentsByPerson } = await supabase
      .from("program_enrollments")
      .select(enrollmentSelect)
      .eq("organization_id", orgId)
      .eq("child_person_id", personId)
      .is("participant_contact_id", null)
      .order("enrollment_date", { ascending: false })
      .limit(50)

    await appendEnrollmentActivity((enrollmentsByPerson || []) as any[], "child")
  }

  if (enrollmentRecords.length > 0) {
    const faByEnrollment = await getActiveFaAwardsByEnrollmentIds(
      orgId,
      enrollmentRecords.map((row) => row.id)
    )
    for (const record of enrollmentRecords) {
      const award = faByEnrollment.get(record.id)
      if (!award) continue
      record.faOriginalAmount = award.originalAmount
      record.faAssistedAmount = award.assistedAmount
      record.faPlanLabel = award.planLabel
      record.faNote = award.note
    }
  }

  if (email) {
    const { data: bookings } = await supabase
      .from("venue_bookings")
      .select("id, event_name, event_date, status, total_amount, created_at")
      .eq("organization_id", orgId)
      .ilike("contact_email", email)
      .order("event_date", { ascending: false })
      .limit(30)

    for (const booking of bookings || []) {
      activity.spaces.push({
        id: booking.id,
        module: "spaces",
        activityType: "booked_venue",
        title: booking.event_name || "Venue booking",
        date: booking.event_date || booking.created_at,
        amount: booking.total_amount != null ? Number(booking.total_amount) : null,
        status: booking.status,
      })
      pushTimeline({
        id: `booking-${booking.id}`,
        date: booking.event_date || booking.created_at,
        title: booking.event_name ? `Booked ${booking.event_name}` : "Venue booked",
        module: "Spaces",
        amount: booking.total_amount != null ? Number(booking.total_amount) : null,
        status: booking.status,
      })
    }
  }

  const { data: venueRentals, error: venueRentalsError } = await supabase
    .from("venue_rentals")
    .select(`
      id,
      status,
      created_at,
      venue_rental_event_types(name),
      rental_reservations(start_at, venues(name))
    `)
    .eq("organization_id", orgId)
    .eq("billing_contact_id", contactId)
    .order("created_at", { ascending: false })
    .limit(50)

  if (!venueRentalsError && venueRentals?.length) {
    for (const rental of venueRentals) {
      const status = rental.status as VenueRentalStatus
      const eventTypeRel = rental.venue_rental_event_types as
        | { name: string }
        | { name: string }[]
        | null
      const eventTypeName = Array.isArray(eventTypeRel)
        ? eventTypeRel[0]?.name
        : eventTypeRel?.name

      const reservations = (rental.rental_reservations || []) as Array<{
        start_at: string
        venues?: { name: string } | { name: string }[] | null
      }>
      const spaceNames = reservations
        .map((row) => {
          const venueRel = row.venues
          if (Array.isArray(venueRel)) return venueRel[0]?.name
          return venueRel?.name
        })
        .filter(Boolean) as string[]
      const primaryDate = reservations[0]?.start_at || rental.created_at

      rentalRecords.push({
        id: rental.id,
        date: primaryDate || rental.created_at,
        status: rental.status,
        statusLabel: getVenueRentalStatusLabel(status),
        eventTypeName: eventTypeName ?? null,
        spacesSummary: spaceNames.length ? spaceNames.join(", ") : null,
      })

      activity.spaces.push({
        id: rental.id,
        module: "spaces",
        activityType: "venue_rental",
        title: eventTypeName ? `Venue rental: ${eventTypeName}` : "Venue rental",
        subtitle: spaceNames.length ? spaceNames.join(", ") : undefined,
        date: primaryDate || rental.created_at,
        status: rental.status,
      })

      pushTimeline({
        id: `venue-rental-${rental.id}`,
        date: primaryDate || rental.created_at,
        title: eventTypeName ? `Venue rental: ${eventTypeName}` : "Venue rental",
        module: "Rentals",
        subtitle: spaceNames.length ? spaceNames.join(", ") : undefined,
        status: getVenueRentalStatusLabel(status),
      })
    }
  }

  // Vendor Hub is contact-centric (role + applications / participation / payments).
  // Legacy `vendors` rows are included only when still linked.
  let vendorApplicationCount = 0
  let vendorParticipationCount = 0
  let vendorPaymentCount = 0
  let vendorPaymentTotal = 0

  const { data: vendorApplications } = await supabase
    .from("applications")
    .select("id, status, submitted_at, created_at, form_data, module_owner")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .eq("application_type", VENDOR_ORG_APPLICATION_TYPE)
    .order("created_at", { ascending: false })
    .limit(20)

  for (const application of vendorApplications || []) {
    const moduleOwner = (application.module_owner as string | null) || null
    if (
      moduleOwner &&
      moduleOwner !== VENDOR_ORG_APPLICATION_MODULE &&
      moduleOwner !== "bazaar"
    ) {
      continue
    }
    vendorApplicationCount += 1
    const formData =
      application.form_data && typeof application.form_data === "object"
        ? (application.form_data as Record<string, unknown>)
        : {}
    const businessName =
      typeof formData.business_name === "string" ? formData.business_name.trim() : ""
    const occurredAt =
      (application.submitted_at as string | null) ||
      (application.created_at as string | null) ||
      new Date().toISOString()
    activity.vendorHub.push({
      id: application.id,
      module: "vendorHub",
      activityType: "vendor_application",
      title: businessName || "Vendor application",
      date: occurredAt,
      status: application.status,
    })
    pushTimeline({
      id: `vendor-app-${application.id}`,
      date: occurredAt,
      title: businessName
        ? `Vendor application: ${businessName}`
        : "Vendor application submitted",
      module: "Vendor Hub",
      status: application.status,
    })
  }

  const { data: vendorParticipations } = await supabase
    .from("vendor_hub_participant_status")
    .select("id, lifecycle_status, created_at, updated_at, vendor_hub_event_id")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .order("updated_at", { ascending: false })
    .limit(50)

  const participationEventIds = Array.from(
    new Set(
      (vendorParticipations || [])
        .map((row) => row.vendor_hub_event_id as string | null)
        .filter((id): id is string => Boolean(id))
    )
  )
  const participationEventNameById = new Map<string, string>()
  if (participationEventIds.length > 0) {
    const { data: participationEvents } = await supabase
      .from("vendor_hub_events")
      .select("id, name")
      .in("id", participationEventIds)
    for (const event of participationEvents || []) {
      participationEventNameById.set(event.id as string, (event.name as string) || "Bazaar event")
    }
  }

  for (const participation of vendorParticipations || []) {
    vendorParticipationCount += 1
    const eventId = participation.vendor_hub_event_id as string | null
    const eventName = eventId
      ? participationEventNameById.get(eventId) || "Bazaar event"
      : "Vendor Hub event"
    const occurredAt =
      (participation.updated_at as string | null) ||
      (participation.created_at as string | null) ||
      new Date().toISOString()
    activity.vendorHub.push({
      id: participation.id,
      module: "vendorHub",
      activityType: "vendor_participation",
      title: `Vendor participation: ${eventName}`,
      date: occurredAt,
      status: participation.lifecycle_status,
    })
    pushTimeline({
      id: `vendor-participation-${participation.id}`,
      date: occurredAt,
      title: `Vendor participation: ${eventName}`,
      module: "Vendor Hub",
      status: participation.lifecycle_status,
    })
  }

  const { data: vendorPayments } = await supabase
    .from("vendor_hub_payments")
    .select("id, amount, payment_date, payment_type, event_id, created_at")
    .eq("contact_id", contactId)
    .order("payment_date", { ascending: false })
    .limit(50)

  const paymentEventIds = Array.from(
    new Set(
      (vendorPayments || [])
        .map((row) => row.event_id as string | null)
        .filter((id): id is string => Boolean(id))
    )
  )
  const paymentEventNameById = new Map<string, string>()
  if (paymentEventIds.length > 0) {
    const { data: paymentEvents } = await supabase
      .from("vendor_hub_events")
      .select("id, name")
      .in("id", paymentEventIds)
    for (const event of paymentEvents || []) {
      paymentEventNameById.set(event.id as string, (event.name as string) || "Bazaar event")
    }
  }

  for (const payment of vendorPayments || []) {
    const amount = Number(payment.amount || 0)
    vendorPaymentCount += 1
    if (Number.isFinite(amount)) vendorPaymentTotal += amount
    const eventId = payment.event_id as string | null
    const eventName = eventId
      ? paymentEventNameById.get(eventId) || "Bazaar event"
      : "Vendor Hub"
    const occurredAt =
      (payment.payment_date as string | null) ||
      (payment.created_at as string | null) ||
      new Date().toISOString()
    activity.vendorHub.push({
      id: payment.id,
      module: "vendorHub",
      activityType: "vendor_participation",
      title: `${eventName} booth payment`,
      date: occurredAt,
      amount: Number.isFinite(amount) ? amount : null,
      status: "Paid",
    })
    pushTimeline({
      id: `vendor-payment-${payment.id}`,
      date: occurredAt,
      title: `${eventName} booth payment`,
      module: "Vendor Hub",
      amount: Number.isFinite(amount) ? amount : null,
      status: "Paid",
    })
  }

  const { data: legacyVendors } = await supabase
    .from("vendors")
    .select("id, business_name, status, created_at")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .limit(20)

  for (const vendor of legacyVendors || []) {
    activity.vendorHub.push({
      id: vendor.id,
      module: "vendorHub",
      activityType: "vendor_application",
      title: vendor.business_name || "Vendor record",
      date: vendor.created_at,
      status: vendor.status,
    })
    pushTimeline({
      id: `vendor-legacy-${vendor.id}`,
      date: vendor.created_at,
      title: vendor.business_name
        ? `Vendor application: ${vendor.business_name}`
        : "Vendor application submitted",
      module: "Vendor Hub",
      status: vendor.status,
    })
  }

  const vendorStats: ContactVendorStats = {
    applicationCount: vendorApplicationCount,
    participationCount: vendorParticipationCount,
    paymentCount: vendorPaymentCount,
    paymentTotal: vendorPaymentTotal,
    activityCount: activity.vendorHub.length,
  }

  const notesSelect = await supabase
    .from("contact_notes")
    .select("id, note, created_at, author_id, note_type")
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })

  if (!notesSelect.error) {
    for (const note of notesSelect.data || []) {
      notes.push({
        id: note.id,
        note: note.note,
        created_at: note.created_at,
        author_id: (note as any).author_id ?? null,
        note_type: (note as any).note_type ?? null,
      })
      pushTimeline({
        id: `note-${note.id}`,
        date: note.created_at,
        title: "Note added",
        module: "Notes",
        subtitle: note.note.length > 80 ? `${note.note.slice(0, 80)}…` : note.note,
      })
    }
  }

  activity.hasTransactionalActivity =
    activity.programs.length +
      activity.ticketing.length +
      activity.spaces.length +
      activity.donations.filter(isPaymentDonation).length +
      activity.vendorHub.length >
    0

  const paymentRecords = activity.donations.filter(isPaymentDonation)
  const donorStats: ContactDonorStats = {
    totalDonated: paymentRecords.reduce((sum, row) => sum + (row.amount || 0), 0),
    donationCount: paymentRecords.length,
    lastDonationDate: paymentRecords[0]?.date || null,
    pledgeCount: pledges?.length || 0,
  }

  const rentalStats: ContactRentalStats = {
    rentalCount: rentalRecords.length,
    lastRentalDate: rentalRecords[0]?.date || null,
  }

  const allDates = timeline.map((item) => item.date)
  const relationshipSummary: ContactRelationshipSummary = {
    affiliationsCount: roles.length,
    teamsCount: activeTeamsCount,
    programsCount: activity.programs.length,
    ticketsCount: activity.ticketing.length,
    bookingsCount: activity.spaces.length,
    donationsTotal: donorStats.totalDonated,
    donationsCount: donorStats.donationCount,
    vendorActivityCount: vendorStats.activityCount,
    lastActivityDate: latestDate(allDates),
  }

  timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const uniqueEnrollmentRecords = Array.from(
    new Map(enrollmentRecords.map((record) => [record.id, record])).values()
  )

  return {
    summary: relationshipSummary,
    activity,
    timeline,
    donorId: donorIds[0] ?? null,
    donorStats,
    donationRecords,
    rentalStats,
    rentalRecords,
    enrollmentRecords: uniqueEnrollmentRecords,
    vendorStats,
    activeTeamsCount,
    notes,
  }
}

function formatModuleLabel(module: string) {
  switch (module) {
    case "programs":
      return "Programs"
    case "ticketing":
      return "Ticketing"
    case "spaces":
      return "Spaces"
    case "donations":
      return "Donations"
    case "vendorHub":
      return "Vendor Hub"
    default:
      return module.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  }
}

export function formatContactDate(value?: string | null) {
  if (!value) return "-"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "-"
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

export function formatContactMoney(value?: number | null) {
  if (value == null) return "$0"
  return Number(value).toLocaleString(undefined, { style: "currency", currency: "USD" })
}
