import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { DonorSummaryReportRow } from "./donation-list-actions"
import { buildDonorGivingReportCsvRows } from "./donor-report-csv"

const donor: DonorSummaryReportRow = {
  id: "donor-1",
  contact_id: "contact-1",
  full_name: "Marwan Nafal",
  email: "marwan@example.com",
  phone: "4692365685",
  address: "100 Main St",
  city: "Dallas",
  state: "TX",
  zip: "75201",
  country: "USA",
  donor_type: "individual",
  total_donations: 410000,
  donation_count: 8,
  last_donation_date: "2026-02-27",
  lifetime_last_donation_date: "2026-02-27",
  pledge_status: null,
  has_open_pledge: false,
  outstanding_pledge_balance: 0,
}

describe("donor giving report csv", () => {
  it("keeps address columns out until they are checked", () => {
    const rows = buildDonorGivingReportCsvRows([donor])
    assert.deepEqual(Object.keys(rows[0]), [
      "Name",
      "Email",
      "Phone",
      "Total Given",
      "Gifts",
      "Last Gift",
    ])
    assert.equal("Address" in rows[0], false)
  })

  it("exports the address fields that are checked", () => {
    const rows = buildDonorGivingReportCsvRows(
      [donor],
      ["donor", "address", "city", "state", "zip", "country"]
    )
    assert.deepEqual(rows[0], {
      Name: "Marwan Nafal",
      Address: "100 Main St",
      City: "Dallas",
      State: "TX",
      ZIP: "75201",
      Country: "USA",
    })
  })
})
