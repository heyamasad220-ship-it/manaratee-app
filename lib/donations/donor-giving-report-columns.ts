export const DONOR_GIVING_REPORT_COLUMNS = [
  { id: "donor", label: "Donor", locked: true },
  { id: "email", label: "Email", locked: false },
  { id: "phone", label: "Phone", locked: false },
  { id: "address", label: "Address", locked: false },
  { id: "city", label: "City", locked: false },
  { id: "state", label: "State", locked: false },
  { id: "zip", label: "ZIP", locked: false },
  { id: "country", label: "Country", locked: false },
  { id: "totalGiven", label: "Total Given", locked: false },
  { id: "gifts", label: "Gifts", locked: false },
  { id: "lastGift", label: "Last Gift", locked: false },
] as const

export type DonorGivingReportColumnId = (typeof DONOR_GIVING_REPORT_COLUMNS)[number]["id"]

const STORAGE_KEY = "manaratee.donorGiving.visibleColumns.v1"

const DEFAULT_DONOR_GIVING_REPORT_COLUMN_IDS: DonorGivingReportColumnId[] = [
  "donor",
  "email",
  "phone",
  "totalGiven",
  "gifts",
  "lastGift",
]

export function defaultDonorGivingReportColumns(): DonorGivingReportColumnId[] {
  return [...DEFAULT_DONOR_GIVING_REPORT_COLUMN_IDS]
}

export function loadDonorGivingReportColumns(): DonorGivingReportColumnId[] {
  const defaults = defaultDonorGivingReportColumns()
  const allowed = DONOR_GIVING_REPORT_COLUMNS.map((column) => column.id)
  if (typeof window === "undefined") return defaults
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return defaults
    const selected = new Set(
      parsed.filter((id) => allowed.includes(id as DonorGivingReportColumnId))
    )
    selected.add("donor")
    return allowed.filter((id) => selected.has(id))
  } catch {
    return defaults
  }
}

export function saveDonorGivingReportColumns(columns: DonorGivingReportColumnId[]) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(columns))
}

export function orderDonorGivingReportColumns(
  columns: DonorGivingReportColumnId[]
): DonorGivingReportColumnId[] {
  const selected = new Set(columns)
  selected.add("donor")
  return DONOR_GIVING_REPORT_COLUMNS.map((column) => column.id).filter((id) => selected.has(id))
}
