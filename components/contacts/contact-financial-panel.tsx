"use client"

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Calendar,
  DollarSign,
  Info,
  Loader2,
  Mail,
  Phone,
  Scale,
} from "lucide-react"
import { Cell, Pie, PieChart } from "recharts"

import { PledgeDetailsDialog } from "@/components/donations/pledge-details-dialog"
import { DonationRecurringPanel } from "@/components/donations/donation-recurring-panel"
import { DonorPledgesTab } from "@/components/donations/donor-pledges-tab"
import { GivingStatementActions } from "@/components/donations/giving-statement-actions"
import {
  DonationMetricCard,
  DonationMetricCardGrid,
} from "@/components/donations/donation-metric-card"
import { ContactPaymentMethodsPanel } from "@/components/contacts/contact-payment-methods-panel"
import { ContactFundDevelopmentHistory } from "@/components/contacts/contact-fund-development-history"
import { DonationAmount } from "@/components/donations/donation-amount"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { loadContactFinancialSummaryAction, loadCustomerMyTransactionsSummaryAction } from "@/lib/contacts/contact-financial-actions"
import { financialActivityStatusBadgeClass } from "@/lib/donations/donation-status"
import type {
  ContactFinancialSummaryPayload,
  ContactFinancialTimelineEvent,
  ContactOpenBalanceRow,
  ContactFinancialSourceModule,
} from "@/lib/contacts/contact-financial-types"
import { mapPaymentToDonationHistoryRow } from "@/lib/donations/payment-admin-capabilities"
import { getPaymentDetailPageDataAction } from "@/lib/donations/payment-admin-actions"
import type { DonationHistoryRow } from "@/components/donations/donor-donation-history-table"
import { ContactTransactionRowActions } from "@/components/contacts/contact-transaction-row-actions"
import type { ContactProfileModuleFlags } from "@/lib/contacts/contact-profile-module-access"
import type { ContactPaymentMethodRow } from "@/lib/contacts/contact-payment-method-actions"
import {
  detectContactFinancialActivity,
  filterFinancialRowsBySection,
  FINANCIAL_BILLING_MODULE_LABELS,
  getEnabledFinancialBillingModules,
  getFinancialDetailTabs,
  parseFinancialDetailTab,
  parseFinancialModuleSection,
  resolveFinancialModuleSection,
  shouldShowFinancialModuleNav,
  type ContactFinancialDetailTab,
  type ContactFinancialModuleSection,
} from "@/lib/contacts/contact-financial-nav"
import { cn } from "@/lib/utils"

const ContactFinancialPaymentEditDialog = dynamic(
  () =>
    import("@/components/contacts/contact-financial-payment-edit-dialog").then(
      (module) => module.ContactFinancialPaymentEditDialog
    ),
  { ssr: false }
)

const RECENT_TRANSACTION_LIMIT = 5

const MODULE_CHART_COLORS: Record<ContactFinancialSourceModule, string> = {
  donations: "#10b981",
  programs: "#8b5cf6",
  venue_rentals: "#f59e0b",
  vendor_hub: "#ea580c",
  membership: "#06b6d4",
  other: "#94a3b8",
}

const MODULE_LABELS: Record<ContactFinancialSourceModule, string> = {
  donations: "Donations",
  programs: "Programs",
  venue_rentals: "Venue Rentals",
  vendor_hub: "Vendor Hub",
  membership: "Membership",
  other: "Other",
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount)
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

function getTimelinePaymentId(event: ContactFinancialTimelineEvent) {
  if (!event.id.startsWith("payment-")) return null
  return event.id.slice("payment-".length)
}

function isTimelineEventEditable(event: ContactFinancialTimelineEvent) {
  return (
    Boolean(getTimelinePaymentId(event)) ||
    Boolean(event.href && !event.id.startsWith("payment-") && !event.id.startsWith("pledge-"))
  )
}

function isRefundEvent(event: ContactFinancialTimelineEvent) {
  const status = (event.status || "").toLowerCase()
  const type = (event.eventType || "").toLowerCase()
  return status.includes("refund") || type.includes("refund")
}

function usefulTransactionDescription(description: string | null | undefined) {
  const text = description?.trim()
  if (!text) return null
  if (text === "One-Time Donation" || text === "Recurring Donation") return null
  if (/ Recurring Donation$/i.test(text)) return null
  return text
}

function isPaidTransaction(event: ContactFinancialTimelineEvent) {
  const status = (event.status || "").toLowerCase()
  return (
    event.amount != null &&
    event.filterCategory !== "pledges" &&
    !isRefundEvent(event) &&
    status !== "voided" &&
    status !== "failed"
  )
}

function OpenBalancesTable({
  rows,
  onPledgeClick,
  emptyMessage = "No open balances found for this contact.",
}: {
  rows: ContactOpenBalanceRow[]
  onPledgeClick?: (pledgeId: string) => void
  emptyMessage?: string
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyMessage}</p>
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Type</TableHead>
            <TableHead>Description</TableHead>
            <TableHead className="text-right">Original</TableHead>
            <TableHead className="text-right">Paid</TableHead>
            <TableHead className="text-right">Balance</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={`${row.sourceModule}-${row.id}`}>
              <TableCell>{row.type}</TableCell>
              <TableCell className="max-w-[220px] truncate">
                {row.type === "Pledge" && onPledgeClick ? (
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => onPledgeClick(row.id)}
                  >
                    {row.description}
                  </button>
                ) : row.href ? (
                  <Link href={row.href} className="text-primary hover:underline">
                    {row.description}
                  </Link>
                ) : (
                  row.description
                )}
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                {row.originalAmount != null ? formatCurrency(row.originalAmount) : "—"}
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                {row.paidAmount != null ? formatCurrency(row.paidAmount) : "—"}
              </TableCell>
              <TableCell className="text-right font-medium">
                {formatCurrency(row.balanceRemaining)}
              </TableCell>
              <TableCell>
                {row.status ? <Badge variant="secondary">{row.status}</Badge> : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

type ContactFinancialPanelProps = {
  contactId: string
  contactName: string
  contactEmail?: string | null
  contactPhone?: string | null
  donorId?: string | null
  personId?: string | null
  isGroup?: boolean
  modules: ContactProfileModuleFlags
  /** Customer portal read-only mirror of the staff Financial tab. */
  variant?: "staff" | "customer"
  paymentMethods?: ContactPaymentMethodRow[]
  paymentMethodsLoading?: boolean
  showPaymentMethods?: boolean
  /** Parent owns sticky identity; only show KPI cards and activity. */
  hideIdentity?: boolean
  /** When set with hideIdentity, identity + KPI cards share one sticky header. */
  stickyHeader?: ReactNode
  /** Rendered directly under the sticky strip (e.g. Summary/Participation tabs). */
  belowSticky?: ReactNode
  /** Rendered above All Transactions (e.g. Overview). */
  leadingContent?: ReactNode
  /** Sticky offset class for page chrome (omit / top-0 in dialogs). */
  stickyTopClass?: string
  /** Increment to reload summary (e.g. after inline payment/pledge create). */
  refreshToken?: number
  /** Rendered after Statements (e.g. Notes & Activity). */
  trailingContent?: ReactNode
  /**
   * staff-overview: KPI + by-module chart + recent transactions (Contact Overview).
   * staff-details: detail tabs + payment methods / statements (Financial tab).
   * full: customer / legacy complete layout.
   */
  surface?: "full" | "staff-overview" | "staff-details"
  /** Overview third column: lifetime giving, pledges, and other module totals. */
  overviewSummary?: ReactNode
  /** URL `?module=` on the Financial tab (`fund-development`, `programs`, …). */
  initialModuleSection?: string | null
  /** URL `?detail=` on the Financial tab (`transactions`, `recurring`, …). */
  initialDetailTab?: string | null
  onModuleSectionChange?: (section: ContactFinancialModuleSection) => void
  onDetailTabChange?: (tab: ContactFinancialDetailTab | null) => void
  /** Overview “View all transactions” leaves the profile and opens Financial. */
  onViewAllTransactions?: () => void
}

function ContactFinancialIdentity({
  name,
  email,
  phone,
}: {
  name: string
  email?: string | null
  phone?: string | null
}) {
  return (
    <div className="min-w-0 shrink-0 space-y-3 lg:w-[220px] xl:w-[260px]">
      <h2 className="text-lg font-semibold leading-tight text-foreground">{name}</h2>
      <div className="space-y-2 text-sm">
        <div className="flex items-start gap-2 text-muted-foreground">
          <Phone className="mt-0.5 h-4 w-4 shrink-0" />
          {phone ? (
            <a href={`tel:${phone}`} className="break-all text-foreground hover:underline">
              {phone}
            </a>
          ) : (
            <span>—</span>
          )}
        </div>
        <div className="flex items-start gap-2 text-muted-foreground">
          <Mail className="mt-0.5 h-4 w-4 shrink-0" />
          {email ? (
            <a href={`mailto:${email}`} className="break-all text-foreground hover:underline">
              {email}
            </a>
          ) : (
            <span>—</span>
          )}
        </div>
      </div>
    </div>
  )
}

function buildModuleBreakdown(
  timeline: ContactFinancialTimelineEvent[],
  modules: ContactProfileModuleFlags
) {
  const totals: Partial<Record<ContactFinancialSourceModule, number>> = {}

  for (const event of timeline) {
    if (!isPaidTransaction(event) || event.amount == null || event.amount <= 0) continue
    totals[event.sourceModule] = (totals[event.sourceModule] ?? 0) + event.amount
  }

  const order: ContactFinancialSourceModule[] = []
  if (modules.donations) order.push("donations")
  if (modules.programs) order.push("programs")
  if (modules.bookings) order.push("venue_rentals")
  if (modules.vendorHub) order.push("vendor_hub")
  if (modules.membership) order.push("membership")
  if ((totals.other ?? 0) > 0) order.push("other")

  const slices = order
    .map((key) => ({
      key,
      name: MODULE_LABELS[key],
      value: totals[key] ?? 0,
      color: MODULE_CHART_COLORS[key],
    }))
    .filter((slice) => order.length <= 1 || slice.value > 0 || modules.donations || modules.programs)

  // Keep zero slices for enabled modules so legend matches mockup (Donations / Programs)
  const enabledSlices = order.map((key) => ({
    key,
    name: MODULE_LABELS[key],
    value: totals[key] ?? 0,
    color: MODULE_CHART_COLORS[key],
  }))

  const totalPaid = enabledSlices.reduce((sum, slice) => sum + slice.value, 0)
  return { slices: enabledSlices.length > 0 ? enabledSlices : slices, totalPaid }
}

function ContactFinancialMetricsGrid({
  metrics,
  lastPaymentLabel,
  lastPaymentDate,
  onOpenBalances,
}: {
  metrics: ContactFinancialSummaryPayload["metrics"]
  lastPaymentLabel: string | null
  lastPaymentDate?: string | null
  onOpenBalances: () => void
}) {
  return (
    <DonationMetricCardGrid columns={3} colorful compact className="w-full min-w-0">
      <DonationMetricCard
        title="Total payments received"
        value={formatCurrency(metrics.totalPaid)}
        icon={DollarSign}
        accent="rose"
        compact
      />
      <DonationMetricCard
        title="Outstanding Balance"
        value={formatCurrency(metrics.outstandingBalance)}
        description={
          metrics.outstandingBalance > 0 ? "Click to view open balances" : "No unpaid items"
        }
        icon={Scale}
        accent="amber"
        compact
        onClick={onOpenBalances}
      />
      <DonationMetricCard
        title="Last Payment"
        value={lastPaymentDate ? formatDate(lastPaymentDate) : "No payment"}
        description={lastPaymentDate ? lastPaymentLabel || undefined : undefined}
        icon={Calendar}
        accent="purple"
        compact
      />
    </DonationMetricCardGrid>
  )
}

function ModuleBreakdownChart({
  slices,
  totalPaid,
  compact = false,
}: {
  slices: Array<{ key: string; name: string; value: number; color: string }>
  totalPaid: number
  compact?: boolean
}) {
  const chartData = slices.map((slice) => ({
    ...slice,
    fill: slice.color,
  }))
  const hasValues = totalPaid > 0

  const chartSize = compact ? "h-[112px] w-[112px]" : "h-[180px] w-[180px]"
  const innerRadius = compact ? 34 : 52
  const outerRadius = compact ? 50 : 78

  return (
    <Card className={compact ? "h-full gap-3 py-3" : "h-full"}>
      <CardHeader className={compact ? "px-4 pb-0" : "pb-2"}>
        <CardTitle className="text-base">Financial by Module</CardTitle>
      </CardHeader>
      <CardContent className={compact ? "px-4" : undefined}>
        <div
          className={
            compact
              ? "flex flex-col items-center gap-3"
              : "flex flex-col items-center gap-6 sm:flex-row sm:items-center"
          }
        >
          <div className={cn("relative mx-auto shrink-0", chartSize)}>
            <ChartContainer
              config={Object.fromEntries(
                slices.map((slice) => [slice.key, { label: slice.name, color: slice.color }])
              )}
              className="aspect-auto h-full w-full"
            >
              <PieChart>
                <Pie
                  data={
                    hasValues
                      ? chartData.filter((slice) => slice.value > 0)
                      : [{ name: "None", value: 1, fill: "#e2e8f0" }]
                  }
                  cx="50%"
                  cy="50%"
                  innerRadius={innerRadius}
                  outerRadius={outerRadius}
                  paddingAngle={hasValues ? 2 : 0}
                  dataKey="value"
                  strokeWidth={0}
                >
                  {(hasValues
                    ? chartData.filter((slice) => slice.value > 0)
                    : [{ fill: "#e2e8f0" }]
                  ).map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Pie>
                {hasValues ? <ChartTooltip content={<ChartTooltipContent />} /> : null}
              </PieChart>
            </ChartContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <p className={cn("font-semibold tabular-nums", compact ? "text-sm" : "text-lg")}>
                {formatCurrency(totalPaid)}
              </p>
              <p className="text-[11px] text-muted-foreground">Payments received</p>
            </div>
          </div>

          <div className="w-full min-w-0 flex-1 space-y-2">
            {slices.map((slice) => {
              const pct = totalPaid > 0 ? Math.round((slice.value / totalPaid) * 100) : 0
              return (
                <div key={slice.key} className="flex items-center gap-2 text-sm">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {slice.name}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {formatCurrency(slice.value)} ({pct}%)
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function ContactFinancialPanel({
  contactId: contactIdProp,
  contactName: contactNameProp,
  contactEmail: contactEmailProp,
  contactPhone: contactPhoneProp,
  donorId: donorIdProp,
  personId: personIdProp,
  isGroup = false,
  modules: modulesProp,
  variant = "staff",
  paymentMethods = [],
  paymentMethodsLoading = false,
  showPaymentMethods = false,
  hideIdentity = false,
  stickyHeader,
  belowSticky,
  leadingContent,
  trailingContent,
  overviewSummary,
  refreshToken = 0,
  stickyTopClass = "top-0",
  surface = "full",
  initialModuleSection = null,
  initialDetailTab = null,
  onModuleSectionChange,
  onDetailTabChange,
  onViewAllTransactions,
}: ContactFinancialPanelProps) {
  const isCustomer = variant === "customer"
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<ContactFinancialSummaryPayload | null>(null)
  const [contactId, setContactId] = useState(contactIdProp)
  const [contactName, setContactName] = useState(contactNameProp)
  const [contactEmail, setContactEmail] = useState(contactEmailProp)
  const [contactPhone, setContactPhone] = useState(contactPhoneProp)
  const [donorId, setDonorId] = useState(donorIdProp)
  const [modules, setModules] = useState(modulesProp)
  const [openBalancesOpen, setOpenBalancesOpen] = useState(false)
  const [allTransactionsOpen, setAllTransactionsOpen] = useState(false)
  const [requestedModuleSection, setRequestedModuleSection] =
    useState<ContactFinancialModuleSection | null>(() =>
      parseFinancialModuleSection(initialModuleSection)
    )
  const [userDetailTab, setUserDetailTab] = useState<ContactFinancialDetailTab | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [detailsPledgeId, setDetailsPledgeId] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setError(null)

    if (isCustomer) {
      const result = await loadCustomerMyTransactionsSummaryAction()
      if (!result.success) {
        setError(result.error)
        setData(null)
      } else {
        setData(result.data)
        setContactId(result.contactId)
        setContactName(result.contactName)
        setContactEmail(result.contactEmail)
        setContactPhone(result.contactPhone)
        setDonorId(result.donorId)
        setModules(result.modules)
      }
    } else {
      const result = await loadContactFinancialSummaryAction({
        contactId: contactIdProp,
        donorId: donorIdProp,
        personId: personIdProp,
        modules: modulesProp,
        isGroup,
      })

      if (!result.success) {
        setError(result.error)
        setData(null)
      } else {
        setData(result.data)
      }
    }

    setLoading(false)
  }, [
    contactIdProp,
    donorIdProp,
    isCustomer,
    isGroup,
    modulesProp,
    personIdProp,
  ])

  useEffect(() => {
    setLoading(true)
    void loadData()
  }, [loadData, refreshToken])

  useEffect(() => {
    if (isCustomer) return
    setContactId(contactIdProp)
    setContactName(contactNameProp)
    setContactEmail(contactEmailProp)
    setContactPhone(contactPhoneProp)
    setDonorId(donorIdProp)
    setModules(modulesProp)
  }, [
    contactEmailProp,
    contactIdProp,
    contactNameProp,
    contactPhoneProp,
    donorIdProp,
    isCustomer,
    modulesProp,
  ])

  useEffect(() => {
    setRequestedModuleSection(parseFinancialModuleSection(initialModuleSection))
  }, [initialModuleSection])

  useEffect(() => {
    setUserDetailTab(parseFinancialDetailTab(initialDetailTab))
  }, [initialDetailTab])

  const enabledBillingModules = getEnabledFinancialBillingModules(modules)
  const activity = data
    ? detectContactFinancialActivity(data)
    : {
        donations: false,
        programs: false,
        bookings: false,
        vendorHub: false,
        membership: false,
      }
  const moduleSection = resolveFinancialModuleSection(
    modules,
    requestedModuleSection,
    activity
  )
  const showModuleNav =
    shouldShowFinancialModuleNav(modules) && !isCustomer && !isGroup
  const showPaymentMethodsTab = showPaymentMethods && !isCustomer
  const showHomepage =
    surface === "full" || surface === "staff-overview"
  const showDetails =
    surface === "full" || surface === "staff-details"
  const hasAnyModule = enabledBillingModules.length > 0
  const showDetailTabsCard =
    showDetails && !isCustomer && !isGroup && hasAnyModule
  const showFinancialAside = showDetails && !isGroup
  const showFinancialSummaryAside = showFinancialAside && surface === "full"
  const showStatementsCard =
    showFinancialAside &&
    Boolean(modules.donations && donorId) &&
    !isGroup &&
    !isCustomer &&
    moduleSection === "donations"
  const readOnlyTransactions = isCustomer

  const detailTabSpecs = useMemo(
    () =>
      getFinancialDetailTabs({
        section: moduleSection,
        modules,
        isGroup,
        isCustomer,
      }),
    [isCustomer, isGroup, moduleSection, modules]
  )
  const availableDetailTabs = detailTabSpecs.map((tab) => tab.id)
  const resolvedDetailTab =
    userDetailTab && availableDetailTabs.includes(userDetailTab)
      ? userDetailTab
      : (availableDetailTabs[0] ?? "transactions")

  function handleModuleSectionChange(next: string) {
    const parsed = parseFinancialModuleSection(next)
    if (!parsed) return
    setRequestedModuleSection(parsed)
    setUserDetailTab(null)
    onModuleSectionChange?.(parsed)
  }

  const contactIdentity = hideIdentity ? null : (
    <ContactFinancialIdentity
      name={contactName}
      email={contactEmail}
      phone={contactPhone}
    />
  )

  function renderCombinedSticky(metricsContent: ReactNode) {
    if (!hideIdentity || !stickyHeader) return null
    return (
      <div
        className={cn(
          "sticky z-40 -mx-6 space-y-4 border-b border-border bg-background px-6 pb-4 pt-1",
          stickyTopClass
        )}
      >
        {stickyHeader}
        {metricsContent}
      </div>
    )
  }

  const stickyStripClassName = cn(
    "sticky z-40 -mx-6 border-b border-border bg-background px-6 pb-4 pt-1",
    stickyTopClass
  )

  if (loading) {
    return (
      <div className="space-y-6">
        {hideIdentity && stickyHeader ? (
          renderCombinedSticky(
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading financial summary...
            </div>
          )
        ) : hideIdentity ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading financial summary...
          </div>
        ) : (
          <div className={stickyStripClassName}>
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              {contactIdentity}
              <div className="flex flex-1 items-center gap-2 text-sm text-muted-foreground lg:justify-end">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading financial summary...
              </div>
            </div>
          </div>
        )}
        {belowSticky}
        <div className="space-y-3">
          {leadingContent}
          {trailingContent}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-6">
        {hideIdentity && stickyHeader
          ? renderCombinedSticky(null)
          : contactIdentity ? (
              <div className={stickyStripClassName}>{contactIdentity}</div>
            ) : null}
        {belowSticky}
        <div className="space-y-3">
          {leadingContent}
          <Card>
            <CardContent className="p-6 text-sm text-destructive">{error}</CardContent>
          </Card>
          {trailingContent}
        </div>
      </div>
    )
  }

  if (!data || !hasAnyModule) {
    return (
      <div className="space-y-6">
        {hideIdentity && stickyHeader
          ? renderCombinedSticky(null)
          : contactIdentity ? (
              <div className={stickyStripClassName}>{contactIdentity}</div>
            ) : null}
        {belowSticky}
        <div className="space-y-3">
          {leadingContent}
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              No financial modules are enabled for this organization.
            </CardContent>
          </Card>
          {trailingContent}
        </div>
      </div>
    )
  }

  const { metrics, openBalances, timeline } = data
  const transactions = timeline.filter(isPaidTransaction)
  const refunds = timeline.filter(isRefundEvent)
  const sectionTransactions = filterFinancialRowsBySection(transactions, moduleSection)
  const sectionRefunds = filterFinancialRowsBySection(refunds, moduleSection)
  const sectionOpenBalances = filterFinancialRowsBySection(openBalances, moduleSection)
  const lastPayment = transactions[0] ?? null
  const moduleBreakdown = buildModuleBreakdown(timeline, modules)
  const recentTransactions = transactions.slice(0, RECENT_TRANSACTION_LIMIT)

  const donationsPaid = moduleBreakdown.slices.find((s) => s.key === "donations")?.value ?? 0
  const programsPaid = moduleBreakdown.slices.find((s) => s.key === "programs")?.value ?? 0
  const rentalsPaid = moduleBreakdown.slices.find((s) => s.key === "venue_rentals")?.value ?? 0
  const vendorHubPaid = moduleBreakdown.slices.find((s) => s.key === "vendor_hub")?.value ?? 0
  const refundTotal = refunds.reduce((sum, event) => sum + Math.abs(event.amount ?? 0), 0)

  const metricsGrid = !isGroup ? (
    <ContactFinancialMetricsGrid
      metrics={metrics}
      lastPaymentLabel={lastPayment?.eventType ?? null}
      lastPaymentDate={lastPayment?.date ?? null}
      onOpenBalances={() => setOpenBalancesOpen(true)}
    />
  ) : null

  const metricsBlock =
    showHomepage && !isGroup ? (
      metricsGrid
    ) : showHomepage && contactIdentity ? (
      contactIdentity
    ) : null

  const overviewRow = Boolean(overviewSummary) && surface === "staff-overview"

  return (
    <div className={overviewRow ? "space-y-3" : "space-y-6"}>
      {showHomepage && hideIdentity && stickyHeader
        ? renderCombinedSticky(metricsGrid)
        : showHomepage
          ? metricsBlock
          : null}

      {belowSticky}
      {leadingContent}

      {!isGroup && showHomepage ? (
        <Sheet open={openBalancesOpen} onOpenChange={setOpenBalancesOpen}>
          <SheetContent className="flex w-full flex-col sm:max-w-xl">
            <SheetHeader>
              <SheetTitle>Open Balances</SheetTitle>
              <SheetDescription>
                {isCustomer
                  ? "Amounts you still owe or have committed but not fully paid."
                  : `Amounts ${contactName} still owes or has committed but not fully paid.`}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
              <OpenBalancesTable
                rows={openBalances}
                onPledgeClick={
                  isCustomer
                    ? undefined
                    : (pledgeId) => {
                        setDetailsPledgeId(pledgeId)
                        setDetailsOpen(true)
                      }
                }
              />
            </div>
          </SheetContent>
        </Sheet>
      ) : null}

      {showHomepage && !onViewAllTransactions ? (
        <Sheet open={allTransactionsOpen} onOpenChange={setAllTransactionsOpen}>
          <SheetContent className="flex w-full flex-col sm:max-w-3xl">
            <SheetHeader>
              <SheetTitle>All Transactions</SheetTitle>
              <SheetDescription>
                {isCustomer
                  ? "Your full financial timeline."
                  : `Full financial timeline for ${contactName}.`}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
              <FinancialTransactionsTable
                rows={transactions}
                emptyMessage={
                  isCustomer
                    ? "No transactions recorded yet."
                    : "No transactions recorded for this contact yet."
                }
                contactId={contactId}
                contactName={contactName}
                contactEmail={contactEmail}
                onUpdated={() => void loadData()}
                readOnly={readOnlyTransactions}
              />
            </div>
          </SheetContent>
        </Sheet>
      ) : null}

      <div
        className={cn(
          "grid gap-6",
          showFinancialAside && "xl:grid-cols-[minmax(0,1fr)_20rem]"
        )}
      >
        <div className="space-y-6">
          {showHomepage && !isGroup ? (
            <div
              className={cn(
                "grid items-start gap-3",
                overviewRow
                  ? "lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.55fr)_minmax(12.5rem,0.8fr)]"
                  : "lg:grid-cols-2 lg:gap-6"
              )}
            >
              <ModuleBreakdownChart
                slices={moduleBreakdown.slices}
                totalPaid={moduleBreakdown.totalPaid}
                compact={overviewRow}
              />
              <Card className={overviewRow ? "h-full gap-3 py-3" : "h-full"}>
                <CardHeader className={overviewRow ? "px-4 pb-0" : "pb-2"}>
                  <CardTitle className="text-base">Recent Transactions</CardTitle>
                </CardHeader>
                <CardContent className={overviewRow ? "space-y-2 px-4" : "space-y-3"}>
                  <FinancialTransactionsTable
                    rows={recentTransactions}
                    emptyMessage={
                      isCustomer
                        ? "No transactions recorded yet."
                        : "No transactions recorded for this contact yet."
                    }
                    contactId={contactId}
                    contactName={contactName}
                    contactEmail={contactEmail}
                    onUpdated={() => void loadData()}
                    compact
                    readOnly={readOnlyTransactions}
                    allowLinkToPledge={Boolean(modules.donations)}
                  />
                  {transactions.length > 0 ? (
                    <Button
                      variant="ghost"
                      className="h-8 w-full text-sm"
                      onClick={() => {
                        if (onViewAllTransactions) onViewAllTransactions()
                        else setAllTransactionsOpen(true)
                      }}
                    >
                      View all transactions
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
              {overviewRow ? overviewSummary : null}
            </div>
          ) : null}

          {showHomepage && !isCustomer ? (
            <ContactFundDevelopmentHistory
              contactId={contactId}
              enabled={Boolean(modules.donations)}
            />
          ) : null}

          {showHomepage && isGroup ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Transactions</CardTitle>
              </CardHeader>
              <CardContent>
                <FinancialTransactionsTable
                  rows={transactions}
                  emptyMessage="No transactions recorded for this group yet."
                  contactId={contactId}
                  contactName={contactName}
                  contactEmail={contactEmail}
                  onUpdated={() => void loadData()}
                />
              </CardContent>
            </Card>
          ) : null}

          {showDetailTabsCard ? (
            <Card>
              {showModuleNav ? (
                <div className="border-b border-border px-4 pt-4">
                  <Tabs
                    value={moduleSection}
                    onValueChange={handleModuleSectionChange}
                  >
                    <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
                      <TabsTrigger value="all">All</TabsTrigger>
                      {enabledBillingModules.map((module) => (
                        <TabsTrigger key={module} value={module}>
                          {FINANCIAL_BILLING_MODULE_LABELS[module]}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </div>
              ) : null}

              {moduleSection === "membership" ? (
                <CardContent className="pt-6 text-sm text-muted-foreground">
                  Membership dues and billing history will appear here when membership financial
                  records are linked to contacts.
                </CardContent>
              ) : (
                <Tabs
                  value={resolvedDetailTab}
                  onValueChange={(value) => {
                    const next = value as ContactFinancialDetailTab
                    setUserDetailTab(next)
                    onDetailTabChange?.(next)
                  }}
                >
                  <CardHeader className={cn("pb-2", showModuleNav ? "pt-3" : "pt-4")}>
                    <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
                      {detailTabSpecs.map((tab) => (
                        <TabsTrigger key={tab.id} value={tab.id}>
                          {tab.label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </CardHeader>
                  <CardContent className="pt-3">
                    {availableDetailTabs.includes("recurring") ? (
                      <TabsContent value="recurring" className="mt-0">
                        {donorId ? (
                          <DonationRecurringPanel
                            embedded
                            donorId={donorId}
                            onUpdated={() => void loadData()}
                          />
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            No recurring gifts for this contact yet.
                          </p>
                        )}
                      </TabsContent>
                    ) : null}

                    {availableDetailTabs.includes("pledges") ? (
                      <TabsContent value="pledges" className="mt-0">
                        {donorId ? (
                          <DonorPledgesTab
                            donorId={donorId}
                            donorName={contactName}
                            contactId={contactId}
                            embedded
                            onUpdated={() => void loadData()}
                          />
                        ) : (
                          <p className="text-sm text-muted-foreground">There are no pledges.</p>
                        )}
                      </TabsContent>
                    ) : null}

                    {availableDetailTabs.includes("charges") ? (
                      <TabsContent value="charges" className="mt-0">
                        <OpenBalancesTable
                          rows={sectionOpenBalances}
                          emptyMessage={
                            moduleSection === "programs"
                              ? "No open program charges for this contact."
                              : moduleSection === "bookings"
                                ? "No open venue rental charges for this contact."
                                : "No open charges for this contact."
                          }
                          onPledgeClick={
                            isCustomer
                              ? undefined
                              : (pledgeId) => {
                                  setDetailsPledgeId(pledgeId)
                                  setDetailsOpen(true)
                                }
                          }
                        />
                      </TabsContent>
                    ) : null}

                    {availableDetailTabs.includes("transactions") ? (
                      <TabsContent value="transactions" className="mt-0">
                        <FinancialTransactionsTable
                          rows={sectionTransactions}
                          emptyMessage={
                            moduleSection === "programs"
                              ? "No program payments recorded for this contact."
                              : moduleSection === "bookings"
                                ? "No venue rental payments recorded for this contact."
                                : moduleSection === "vendorHub"
                                  ? "No vendor payments recorded for this contact."
                                  : moduleSection === "donations" || moduleSection === "all"
                                    ? "No transactions recorded for this contact yet."
                                    : "No payments recorded for this contact yet."
                          }
                          contactId={contactId}
                          contactName={contactName}
                          contactEmail={contactEmail}
                          onUpdated={() => void loadData()}
                          allowLinkToPledge={Boolean(modules.donations)}
                        />
                      </TabsContent>
                    ) : null}

                    {availableDetailTabs.includes("refunds") ? (
                      <TabsContent value="refunds" className="mt-0">
                        <FinancialTransactionsTable
                          rows={sectionRefunds}
                          emptyMessage="No refunds recorded for this contact."
                          contactId={contactId}
                          contactName={contactName}
                          contactEmail={contactEmail}
                          onUpdated={() => void loadData()}
                          allowLinkToPledge={Boolean(modules.donations)}
                        />
                      </TabsContent>
                    ) : null}

                  </CardContent>
                </Tabs>
              )}
            </Card>
          ) : null}

          {showDetails ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5 shrink-0" />
              {isCustomer
                ? "All financial information is associated with your account."
                : `All financial information is associated with ${contactName}.`}
            </p>
          ) : null}

          {trailingContent}
        </div>

        {showFinancialAside ? (
          <aside className="space-y-4">
            {showFinancialSummaryAside ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Financial Summary</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {modules.donations ? (
                  <SummaryRow label="Donations" value={formatCurrency(donationsPaid)} />
                ) : null}
                {modules.programs ? (
                  <SummaryRow label="Program Payments" value={formatCurrency(programsPaid)} />
                ) : null}
                {modules.bookings ? (
                  <SummaryRow label="Venue Rentals" value={formatCurrency(rentalsPaid)} />
                ) : null}
                {modules.vendorHub ? (
                  <SummaryRow label="Vendor Hub" value={formatCurrency(vendorHubPaid)} />
                ) : null}
                <SummaryRow
                  label="Total Paid"
                  value={formatCurrency(metrics.totalPaid)}
                  valueClassName="text-emerald-600"
                />
                {refundTotal > 0 ? (
                  <SummaryRow
                    label="Refunds"
                    value={formatCurrency(refundTotal)}
                    valueClassName="text-rose-600"
                  />
                ) : null}
                <SummaryRow
                  label="Outstanding Balance"
                  value={formatCurrency(metrics.outstandingBalance)}
                  valueClassName={
                    metrics.outstandingBalance > 0 ? "text-amber-600" : undefined
                  }
                />
                <Button
                  variant="ghost"
                  className="h-8 w-full justify-start px-0 text-sm text-primary"
                  onClick={() => setOpenBalancesOpen(true)}
                >
                  View open balances
                </Button>
              </CardContent>
            </Card>
            ) : null}

            {showPaymentMethodsTab ? (
              paymentMethodsLoading ? (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Payment Methods</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading…
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <ContactPaymentMethodsPanel
                  key={paymentMethods.map((method) => method.id).join(",")}
                  contactId={contactId}
                  paymentMethods={paymentMethods}
                  compact
                />
              )
            ) : null}

            {showStatementsCard && donorId ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Statements</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Generate, preview, download, or email annual giving statements.
                  </p>
                  <GivingStatementActions donorId={donorId} donorName={contactName} />
                </CardContent>
              </Card>
            ) : null}
          </aside>
        ) : null}
      </div>
      {!isCustomer ? (
        <PledgeDetailsDialog
          open={detailsOpen}
          onOpenChange={(open) => {
            setDetailsOpen(open)
            if (!open) setDetailsPledgeId(null)
          }}
          pledgeId={detailsPledgeId}
          onSaved={() => {
            void loadData()
          }}
          onDeleted={() => {
            setDetailsOpen(false)
            setDetailsPledgeId(null)
            void loadData()
          }}
        />
      ) : null}
    </div>
  )
}

function SummaryRow({
  label,
  value,
  valueClassName,
}: {
  label: string
  value: string
  valueClassName?: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-medium tabular-nums", valueClassName)}>{value}</span>
    </div>
  )
}

function FinancialTransactionsTable({
  rows,
  emptyMessage,
  contactId: _contactId,
  contactName,
  contactEmail,
  onUpdated,
  compact = false,
  readOnly = false,
  allowLinkToPledge = true,
}: {
  rows: ContactFinancialTimelineEvent[]
  emptyMessage: string
  contactId: string
  contactName: string
  contactEmail?: string | null
  onUpdated?: () => void
  compact?: boolean
  readOnly?: boolean
  allowLinkToPledge?: boolean
}) {
  const router = useRouter()
  const [openingPaymentId, setOpeningPaymentId] = useState<string | null>(null)
  const [paymentEdit, setPaymentEdit] = useState<{
    donorId: string
    row: DonationHistoryRow
    initialDialog: "edit" | "allocate"
  } | null>(null)

  const openPaymentEditor = useCallback(
    async (paymentId: string, initialDialog: "edit" | "allocate" = "edit") => {
      if (readOnly) return
      setOpeningPaymentId(paymentId)
      try {
        const result = await getPaymentDetailPageDataAction(paymentId)
        if (!result.success) {
          alert(result.error)
          return
        }

        if (!result.donorId) {
          alert("Link this payment to a donor before editing.")
          return
        }

        setPaymentEdit({
          donorId: result.donorId,
          initialDialog,
          row: mapPaymentToDonationHistoryRow({
            id: result.payment.id,
            amount: result.payment.amount,
            refunded_amount: result.payment.refundedAmount,
            payment_date: result.payment.paymentDate,
            source: result.payment.source,
            source_type: result.payment.sourceType,
            status: result.payment.status,
            memo: result.payment.memo,
            pledge_id: result.payment.pledgeId,
            import_batch_id: result.payment.importBatchId,
            stripe_payment_intent_id: result.payment.stripePaymentIntentId,
            stripe_charge_id: result.payment.stripeChargeId,
            donation_categories: result.payment.categoryName
              ? { name: result.payment.categoryName }
              : null,
          }),
        })
      } finally {
        setOpeningPaymentId(null)
      }
    },
    [readOnly]
  )

  const handleTimelineDateClick = useCallback(
    (event: ContactFinancialTimelineEvent) => {
      if (readOnly) return
      const paymentId = getTimelinePaymentId(event)
      if (paymentId) {
        void openPaymentEditor(paymentId)
        return
      }

      if (event.href) {
        router.push(event.href)
      }
    },
    [openPaymentEditor, readOnly, router]
  )

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyMessage}</p>
  }

  const showActions = !compact && !readOnly
  const showDescription =
    !compact && rows.some((event) => usefulTransactionDescription(event.description))

  return (
    <>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Type</TableHead>
              {showDescription ? <TableHead>Description</TableHead> : null}
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              {showActions ? (
                <TableHead className="w-[1%] text-right">Actions</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((event) => {
              const editable = !readOnly && isTimelineEventEditable(event)
              const paymentId = getTimelinePaymentId(event)
              const isOpening = paymentId != null && openingPaymentId === paymentId
              const actionRow = event.paymentActionRow
                ? mapPaymentToDonationHistoryRow(event.paymentActionRow)
                : null

              return (
                <TableRow key={event.id}>
                  <TableCell className="whitespace-nowrap">
                    {editable ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-primary hover:underline disabled:opacity-50"
                        disabled={isOpening}
                        onClick={() => handleTimelineDateClick(event)}
                      >
                        {isOpening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        {formatDate(event.date)}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">{formatDate(event.date)}</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{event.eventType}</TableCell>
                  {showDescription ? (
                    <TableCell className="max-w-[200px] truncate font-medium">
                      {usefulTransactionDescription(event.description) ?? "—"}
                    </TableCell>
                  ) : null}
                  <TableCell className="text-right">
                    {event.paymentActionRow ? (
                      <DonationAmount
                        amount={event.paymentActionRow.amount}
                        refundedAmount={event.paymentActionRow.refunded_amount}
                        status={event.paymentActionRow.status}
                      />
                    ) : event.amount != null ? (
                      formatCurrency(event.amount)
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {event.status ? (
                      <Badge
                        variant="outline"
                        className={cn(financialActivityStatusBadgeClass(event.status))}
                      >
                        {event.status}
                      </Badge>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  {showActions ? (
                    <TableCell className="text-right">
                      <ContactTransactionRowActions
                        event={event}
                        contactName={contactName}
                        contactEmail={contactEmail}
                        donationRow={actionRow}
                        onLinkToPledge={
                          allowLinkToPledge && paymentId
                            ? () => void openPaymentEditor(paymentId, "allocate")
                            : undefined
                        }
                        onUpdated={() => onUpdated?.()}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {!readOnly && paymentEdit ? (
        <ContactFinancialPaymentEditDialog
          donorId={paymentEdit.donorId}
          donation={paymentEdit.row}
          initialDialog={paymentEdit.initialDialog}
          onClosed={() => setPaymentEdit(null)}
          onUpdated={() => {
            setPaymentEdit(null)
            onUpdated?.()
          }}
        />
      ) : null}
    </>
  )
}
