import type { DonorSummaryReportRow } from "@/lib/donations/donation-list-actions"
import {
  DONOR_GIVING_REPORT_COLUMNS,
  defaultDonorGivingReportColumns,
  type DonorGivingReportColumnId,
} from "@/lib/donations/donor-giving-report-columns"
import { formatPhoneDisplay } from "@/lib/ui/format-phone"

function escapeCsvValue(value: unknown) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`
}

function formatReportDate(value: string | null) {
  if (!value) return ""
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

function csvColumnValue(donor: DonorSummaryReportRow, column: DonorGivingReportColumnId) {
  switch (column) {
    case "donor":
      return donor.full_name ?? ""
    case "email":
      return donor.email ?? ""
    case "phone":
      return formatPhoneDisplay(donor.phone)
    case "address":
      return donor.address ?? ""
    case "city":
      return donor.city ?? ""
    case "state":
      return donor.state ?? ""
    case "zip":
      return donor.zip ?? ""
    case "country":
      return donor.country ?? ""
    case "totalGiven":
      return Number(donor.total_donations || 0).toFixed(2)
    case "gifts":
      return donor.donation_count ?? 0
    case "lastGift":
      return formatReportDate(donor.last_donation_date)
    default:
      return ""
  }
}

export function buildDonorGivingReportCsvRows(
  donors: DonorSummaryReportRow[],
  columns: DonorGivingReportColumnId[] = defaultDonorGivingReportColumns()
) {
  const selected = DONOR_GIVING_REPORT_COLUMNS.filter((column) => columns.includes(column.id))
  return donors.map((donor) => {
    const row: Record<string, string | number> = {}
    for (const column of selected) {
      const header = column.id === "donor" ? "Name" : column.label
      row[header] = csvColumnValue(donor, column.id)
    }
    return row
  })
}

export function downloadDonorGivingReportCsv(
  donors: DonorSummaryReportRow[],
  generatedAt: string,
  periodLabel: string,
  columns?: DonorGivingReportColumnId[]
) {
  if (donors.length === 0) return

  const rows = buildDonorGivingReportCsvRows(donors, columns)
  const headers = Object.keys(rows[0])
  const csv = [
    `# Donor Giving Report — ${periodLabel}`,
    `# Generated ${generatedAt}`,
    headers.join(","),
    ...rows.map((row) => headers.map((header) => escapeCsvValue(row[header])).join(",")),
  ].join("\n")

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  const dateStamp = generatedAt.slice(0, 10)

  link.href = url
  link.download = `donor-giving-report-${dateStamp}.csv`
  link.click()

  URL.revokeObjectURL(url)
}
