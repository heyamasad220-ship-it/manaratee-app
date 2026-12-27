"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Header } from "@/components/layout/header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DonationMetricCard,
  DonationMetricCardGrid,
} from "@/components/donations/donation-metric-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Plus,
  RefreshCw,
  Users,
  DollarSign,
  Pause,
  MoreHorizontal,
  TrendingUp,
  Eye,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import {
  createRecurringDonationPlanAction,
  getRecurringDashboardAction,
  listDonorContactPaymentMethodsAction,
  listOpenPledgesForRecurringPlanAction,
  markRecurringChargeFailedAction,
  recordRecurringDonationPaymentAction,
  updateRecurringDonationPlanAction,
  updateRecurringPlanStatusAction,
} from "@/lib/donations/recurring-donation-actions"
import {
  DonationAttributionFields,
  EMPTY_DONATION_ATTRIBUTION_VALUE,
  toAttributionIds,
  type DonationAttributionValue,
} from "@/components/donations/donation-attribution-fields"
import { CampaignGroupPicker } from "@/components/donations/campaign-group-picker"
import type { RecurringPlanWithDonor } from "@/lib/donations/recurring-donation-types"
import type { ContactPaymentMethodRow } from "@/lib/contacts/contact-payment-method-actions"
import {
  formatRecurringFrequencyLabel,
  formatRecurringStatusLabel,
  isOnScheduleRecurringPlan,
  type RecurringFrequency,
} from "@/lib/donations/recurring-donation-types"
import { receivePaymentActionLabel } from "@/lib/donations/payment-admin-copy"
import { getDonorProfilePath } from "@/lib/donations/donor-profile-path"
import {
  TableClearFiltersButton,
  TableColumnHeaderFilter,
  TableColumnHeaderSort,
} from "@/components/ui/table-column-header-filter"

const REPORT_TABLE_COLSPAN = 10
const CONTACT_TABLE_COLSPAN = 9

const AMOUNT_SORT_OPTIONS = [
  { value: "amount_desc", label: "Highest first" },
  { value: "amount_asc", label: "Lowest first" },
] as const

const PLAN_START_SORT_OPTIONS = [
  { value: "start_desc", label: "Newest first" },
  { value: "start_asc", label: "Oldest first" },
] as const

const PLAN_END_SORT_OPTIONS = [
  { value: "end_desc", label: "Newest first" },
  { value: "end_asc", label: "Oldest first" },
] as const

type RecurringSortKey =
  | "default"
  | (typeof AMOUNT_SORT_OPTIONS)[number]["value"]
  | (typeof PLAN_START_SORT_OPTIONS)[number]["value"]
  | (typeof PLAN_END_SORT_OPTIONS)[number]["value"]

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value)
}

function formatDate(value: string | null) {
  if (!value) return "—"
  return new Date(value + (value.includes("T") ? "" : "T00:00:00")).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

function formatCategoryFund(plan: RecurringPlanWithDonor) {
  if (plan.category_name && plan.fund_name) {
    return `${plan.category_name} / ${plan.fund_name}`
  }
  return plan.category_name || plan.fund_name || "—"
}

function formatRecurringPlanDescription(plan: RecurringPlanWithDonor) {
  const frequencyLabel = formatRecurringFrequencyLabel(plan.frequency)
  const base = `${frequencyLabel} Recurring Donation`
  if (plan.campaign_name?.trim()) {
    return `${base} — ${plan.campaign_name.trim()}`
  }
  return base
}

function formatPaymentsMade(plan: RecurringPlanWithDonor) {
  if (plan.payments_made != null) return String(plan.payments_made)
  if (plan.linked_payment_count > 0) return String(plan.linked_payment_count)
  return "—"
}

function formatCount(value: number | null) {
  return value == null ? "—" : String(value)
}

function formatPlanTotal(plan: RecurringPlanWithDonor) {
  if (plan.pledge_id) return "Pledge"
  if (plan.goal_amount != null && plan.goal_amount > 0) return formatCurrency(plan.goal_amount)
  if (plan.total_payments != null) return formatCount(plan.total_payments)
  return "Ongoing"
}

function parseGoalInput(value: string): { ok: true; amount: number | null } | { ok: false } {
  const trimmed = value.trim()
  if (!trimmed) return { ok: true, amount: null }
  const amount = Number(trimmed)
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false }
  return { ok: true, amount }
}

function isImportedRecurringPlan(plan: RecurringPlanWithDonor) {
  if (plan.external_processor === "square") return true
  const notes = String(plan.notes || "")
  return (
    notes.includes("MADINA_SQUARE_RECURRING_PLANS_V1") ||
    notes.includes("Imported from Square") ||
    notes.includes("Inferred recurring from Square")
  )
}

function formatNextPaymentDate(plan: RecurringPlanWithDonor) {
  if (isImportedRecurringPlan(plan)) return "—"
  return formatDate(plan.next_payment_date)
}

function recurringDisplayStatus(plan: RecurringPlanWithDonor) {
  if (plan.status === "active" && !isOnScheduleRecurringPlan(plan)) return "past_due"
  return plan.status
}

function getRecurringStatusBadgeClass(status: string) {
  switch (status) {
    case "active":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50"
    case "paused":
      return "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-50"
    case "cancelled":
      return "border-red-200 bg-red-50 text-red-700 hover:bg-red-50"
    case "completed":
      return "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-100"
    case "past_due":
      return "border-red-300 bg-red-100 text-red-800 hover:bg-red-100"
    case "pending_setup":
      return "border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-50"
    default:
      return "border-border bg-muted text-muted-foreground hover:bg-muted"
  }
}

function isCompletedRecurringPlan(plan: RecurringPlanWithDonor) {
  return plan.status === "completed"
}

function dateSortValue(value: string | null) {
  if (!value) return null
  return new Date(value.includes("T") ? value : `${value}T00:00:00`).getTime()
}

function compareDateValues(
  left: string | null,
  right: string | null,
  direction: "asc" | "desc"
) {
  const leftValue = dateSortValue(left)
  const rightValue = dateSortValue(right)

  if (leftValue == null && rightValue == null) return 0
  if (leftValue == null) return 1
  if (rightValue == null) return -1

  return direction === "asc" ? leftValue - rightValue : rightValue - leftValue
}

function sortValueForColumn(sortKey: RecurringSortKey, prefix: string, fallback: string) {
  return sortKey.startsWith(prefix) ? sortKey : fallback
}

function attributionFromPlan(plan: RecurringPlanWithDonor): DonationAttributionValue {
  return {
    campaignId: plan.campaign_id || "",
    categoryId: plan.category_id || "",
    subcategoryId: plan.subcategory_id || "",
  }
}

function formatPaymentMethodOption(method: ContactPaymentMethodRow) {
  const brand = method.cardBrand || "Card"
  const expiry =
    method.expMonth && method.expYear
      ? ` (${String(method.expMonth).padStart(2, "0")}/${String(method.expYear).slice(-2)})`
      : ""
  return `${brand} •••• ${method.last4}${expiry}${method.isDefault ? " — Default" : ""}`
}

function OpenPledgeField({
  id,
  value,
  pledges,
  onChange,
}: {
  id: string
  value: string
  pledges: Array<{
    id: string
    campaignName: string | null
    balanceRemaining: number
  }>
  onChange: (pledgeId: string) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Pay toward a pledge</Label>
      <Select value={value || "none"} onValueChange={(next) => onChange(next === "none" ? "" : next)}>
        <SelectTrigger id={id}>
          <SelectValue placeholder="Ongoing, or choose a pledge" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No pledge</SelectItem>
          {pledges.map((pledge) => (
            <SelectItem key={pledge.id} value={pledge.id}>
              {(pledge.campaignName || "Pledge") + " — " + formatCurrency(pledge.balanceRemaining) + " left"}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        {value
          ? "The pledge balance is the finish line. A check or another payment on that pledge lowers the next charge."
          : pledges.length
            ? "Leave this blank to use the optional total, or to keep the plan going until it is cancelled."
            : "This donor has no open pledge. Leave the total blank to continue until the plan is cancelled."}
      </p>
    </div>
  )
}

export function DonationRecurringPanel({
  embedded = false,
  readOnly = false,
  donorId: scopedDonorId = null,
  onPlansCountChange,
  onUpdated,
}: {
  embedded?: boolean
  /** Analytics view: hide plan create/pause/cancel/receive payment. */
  readOnly?: boolean
  /** When set, show only this donor’s plans (contact profile Payment Plans). */
  donorId?: string | null
  onPlansCountChange?: (count: number) => void
  onUpdated?: () => void
}) {
  const supabase = createClient()
  const pathname = usePathname()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [plans, setPlans] = useState<RecurringPlanWithDonor[]>([])
  const [metrics, setMetrics] = useState({
    activeDonorCount: 0,
    activePlanCount: 0,
    onSchedulePlanCount: 0,
    pastDuePlanCount: 0,
    pastDueMonthlyAmount: 0,
    pausedPlanCount: 0,
    cancelledPlanCount: 0,
    monthlyRecurringRevenue: 0,
    annualRecurringRevenue: 0,
    actualRecurringRevenue: 0,
    upcomingThisMonth: 0,
  })
  const defaultStatusFilter = scopedDonorId ? "all" : "active"
  const [statusFilter, setStatusFilter] = useState(defaultStatusFilter)
  const [categoryFundFilter, setCategoryFundFilter] = useState("all")
  const [frequencyFilter, setFrequencyFilter] = useState("all")
  const [sortKey, setSortKey] = useState<RecurringSortKey>("default")
  const [donorNameFilterInput, setDonorNameFilterInput] = useState("")
  const [donorNameFilter, setDonorNameFilter] = useState("")
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [showPaymentDialog, setShowPaymentDialog] = useState(false)
  const [showViewDialog, setShowViewDialog] = useState(false)
  const [editingPlan, setEditingPlan] = useState<RecurringPlanWithDonor | null>(null)
  const [selectedPlan, setSelectedPlan] = useState<RecurringPlanWithDonor | null>(null)
  const [saving, setSaving] = useState(false)
  const [planToCancel, setPlanToCancel] = useState<RecurringPlanWithDonor | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [cardMethodsLoading, setCardMethodsLoading] = useState(false)
  const [contactPaymentMethods, setContactPaymentMethods] = useState<ContactPaymentMethodRow[]>([])
  const [selectedContactPaymentMethodId, setSelectedContactPaymentMethodId] = useState("none")
  const [cardDialogError, setCardDialogError] = useState<string | null>(null)
  const [cardContactId, setCardContactId] = useState<string | null>(null)

  const [donors, setDonors] = useState<Array<{ id: string; full_name: string | null; email: string | null }>>([])
  const [organizationId, setOrganizationId] = useState<string | null>(null)
  const [attribution, setAttribution] = useState<DonationAttributionValue>(
    EMPTY_DONATION_ATTRIBUTION_VALUE
  )
  const [donorId, setDonorId] = useState(scopedDonorId || "")
  const [amount, setAmount] = useState("")
  const [frequency, setFrequency] = useState<RecurringFrequency>("monthly")
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10))
  const [nextPaymentDate, setNextPaymentDate] = useState(new Date().toISOString().slice(0, 10))
  const [goalAmount, setGoalAmount] = useState("")
  const [pledgeId, setPledgeId] = useState("")
  const [openPledges, setOpenPledges] = useState<
    Array<{
      id: string
      campaignName: string | null
      amountPledged: number
      balanceRemaining: number
    }>
  >([])
  const [notes, setNotes] = useState("")
  const [planCampaignGroupId, setPlanCampaignGroupId] = useState<string | null>(null)
  const [planCampaignGroupLabel, setPlanCampaignGroupLabel] = useState("")
  const [paymentCampaignGroupId, setPaymentCampaignGroupId] = useState<string | null>(null)
  const [paymentCampaignGroupLabel, setPaymentCampaignGroupLabel] = useState("")
  const [paymentSource, setPaymentSource] = useState("cash")

  const isDonorScoped = Boolean(scopedDonorId)
  const contactScopedColumns = isDonorScoped
  const tableColSpan = contactScopedColumns ? CONTACT_TABLE_COLSPAN : REPORT_TABLE_COLSPAN

  async function loadData() {
    setLoading(true)
    setLoadError(null)
    const result = await getRecurringDashboardAction()
    if (result.success) {
      setMetrics(result.metrics)
      const nextPlans = scopedDonorId
        ? result.plans.filter((plan) => plan.donor_id === scopedDonorId)
        : result.plans
      setPlans(nextPlans)
      onPlansCountChange?.(nextPlans.length)
    } else {
      setLoadError(result.error || "Could not load recurring donation plans")
      setPlans([])
      onPlansCountChange?.(0)
    }
    setLoading(false)
  }

  useEffect(() => {
    if (scopedDonorId) {
      setDonorId(scopedDonorId)
      setStatusFilter("all")
    }
  }, [scopedDonorId])

  useEffect(() => {
    loadData()
    async function loadFormOptions() {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return
      const { data: profile } = await supabase
        .from("profiles")
        .select("organization_id")
        .eq("id", user.id)
        .maybeSingle()
      if (!profile?.organization_id) return

      setOrganizationId(profile.organization_id)

      if (scopedDonorId) {
        setDonorId(scopedDonorId)
        return
      }

      const { data: donorRows } = await supabase
        .from("donors")
        .select("id, full_name, email")
        .eq("organization_id", profile.organization_id)
        .order("full_name")

      setDonors((donorRows || []) as typeof donors)
    }
    loadFormOptions()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedDonorId])

  useEffect(() => {
    const id = showCreateDialog ? donorId : ""
    if (!id) return
    let cancelled = false
    void listOpenPledgesForRecurringPlanAction(id).then((result) => {
      if (cancelled || !result.success) return
      setOpenPledges(result.pledges)
    })
    setCardMethodsLoading(true)
    void listDonorContactPaymentMethodsAction(id).then((result) => {
      if (cancelled) return
      setCardMethodsLoading(false)
      if (!result.success) {
        setCardDialogError(result.error || "Could not load payment methods")
        setContactPaymentMethods([])
        return
      }
      setCardDialogError(null)
      setCardContactId(result.contactId)
      setContactPaymentMethods(result.paymentMethods)
    })
    return () => {
      cancelled = true
    }
  }, [showCreateDialog, donorId])

  useEffect(() => {
    const timer = window.setTimeout(() => setDonorNameFilter(donorNameFilterInput.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [donorNameFilterInput])

  const columnFiltersActive =
    Boolean(donorNameFilter || donorNameFilterInput.trim()) ||
    categoryFundFilter !== "all" ||
    frequencyFilter !== "all" ||
    statusFilter !== defaultStatusFilter

  function clearColumnFilters() {
    setDonorNameFilter("")
    setDonorNameFilterInput("")
    setCategoryFundFilter("all")
    setFrequencyFilter("all")
    setStatusFilter(defaultStatusFilter)
  }

  async function refreshAfterChange() {
    await loadData()
    onUpdated?.()
  }

  const categoryFundOptions = useMemo(() => {
    const values = new Set<string>()
    for (const plan of plans) {
      const label = formatCategoryFund(plan)
      if (label !== "—") values.add(label)
    }
    return Array.from(values).sort((a, b) => a.localeCompare(b))
  }, [plans])

  const frequencyOptions = useMemo(() => {
    const order = ["daily", "weekly", "monthly", "quarterly", "annually"]
    const values = new Set(plans.map((plan) => plan.frequency))
    return Array.from(values).sort(
      (a, b) => order.indexOf(a) - order.indexOf(b) || a.localeCompare(b)
    )
  }, [plans])

  const displayedPlans = useMemo(() => {
    let result = plans

    if (statusFilter !== "all") {
      result = result.filter((plan) => plan.status === statusFilter)
    }

    if (categoryFundFilter !== "all") {
      result = result.filter((plan) => formatCategoryFund(plan) === categoryFundFilter)
    }

    if (frequencyFilter !== "all") {
      result = result.filter((plan) => plan.frequency === frequencyFilter)
    }

    if (donorNameFilter) {
      const query = donorNameFilter.toLowerCase()
      result = result.filter(
        (plan) =>
          (plan.donor_name || "").toLowerCase().includes(query) ||
          (plan.donor_email || "").toLowerCase().includes(query)
      )
    }

    const sorted = [...result]

    switch (sortKey) {
      case "amount_asc":
        sorted.sort((a, b) => a.amount - b.amount)
        break
      case "amount_desc":
        sorted.sort((a, b) => b.amount - a.amount)
        break
      case "start_asc":
        sorted.sort((a, b) => compareDateValues(a.start_date, b.start_date, "asc"))
        break
      case "start_desc":
        sorted.sort((a, b) => compareDateValues(a.start_date, b.start_date, "desc"))
        break
      case "end_asc":
        sorted.sort((a, b) => compareDateValues(a.end_date, b.end_date, "asc"))
        break
      case "end_desc":
        sorted.sort((a, b) => compareDateValues(a.end_date, b.end_date, "desc"))
        break
      default:
        break
    }

    return sorted
  }, [plans, statusFilter, categoryFundFilter, frequencyFilter, donorNameFilter, sortKey])

  function todayDate() {
    return new Date().toISOString().slice(0, 10)
  }

  function resetPlanForm() {
    setEditingPlan(null)
    setDonorId(scopedDonorId || "")
    setAttribution(EMPTY_DONATION_ATTRIBUTION_VALUE)
    setAmount("")
    setFrequency("monthly")
    setStartDate(todayDate())
    setNextPaymentDate(todayDate())
    setGoalAmount("")
    setPledgeId("")
    setNotes("")
    setPlanCampaignGroupId(null)
    setPlanCampaignGroupLabel("")
    setSelectedContactPaymentMethodId("none")
    setCardDialogError(null)
  }

  function openCreatePlan() {
    resetPlanForm()
    setShowCreateDialog(true)
  }

  async function handleSavePlan() {
    if (!donorId) {
      alert("Select a donor")
      return
    }
    if (!amount || Number(amount) <= 0) {
      alert("Enter a valid amount")
      return
    }
    const goal = pledgeId ? { ok: true as const, amount: null } : parseGoalInput(goalAmount)
    if (!goal.ok) {
      alert("Enter a total greater than zero, or leave it blank.")
      return
    }

    setSaving(true)
    const attributionIds = toAttributionIds(attribution)
    const cardId =
      selectedContactPaymentMethodId === "none" ? null : selectedContactPaymentMethodId
    const result = editingPlan
      ? await updateRecurringDonationPlanAction({
          planId: editingPlan.id,
          amount: Number(amount),
          frequency,
          startDate: startDate || null,
          nextPaymentDate: nextPaymentDate.trim() ? nextPaymentDate : null,
          goalAmount: goal.amount,
          pledgeId: pledgeId || null,
          campaignId: attributionIds.campaign_id,
          categoryId: attributionIds.category_id,
          subcategoryId: attributionIds.subcategory_id,
          campaignGroupId: planCampaignGroupId,
          notes: notes.trim() ? notes.trim() : null,
          contactPaymentMethodId: cardId,
        })
      : await createRecurringDonationPlanAction({
          donorId,
          campaignId: attributionIds.campaign_id,
          categoryId: attributionIds.category_id,
          subcategoryId: attributionIds.subcategory_id,
          amount: Number(amount),
          frequency,
          startDate,
          nextPaymentDate: nextPaymentDate.trim() ? nextPaymentDate : null,
          goalAmount: goal.amount,
          pledgeId: pledgeId || null,
          notes: notes || null,
          campaignGroupId: planCampaignGroupId,
          contactPaymentMethodId: cardId,
        })
    setSaving(false)

    if (!result.success) {
      alert(result.error || (editingPlan ? "Could not update plan" : "Could not create plan"))
      return
    }

    setShowCreateDialog(false)
    resetPlanForm()
    await refreshAfterChange()
  }

  async function handleRecordPayment() {
    if (!selectedPlan) return
    setSaving(true)
    const result = await recordRecurringDonationPaymentAction({
      planId: selectedPlan.id,
      source: paymentSource,
      campaignGroupId: paymentCampaignGroupId,
    })
    setSaving(false)

    if (!result.success) {
      alert(result.error || "Could not record payment")
      return
    }

    setShowPaymentDialog(false)
    setSelectedPlan(null)
    alert(
      result.completed
        ? `Recorded ${formatCurrency(result.amount)}. This plan is paid in full.`
        : `Recorded ${formatCurrency(result.amount)}. Next payment: ${result.nextPaymentDate}`
    )
    await refreshAfterChange()
  }

  async function handleMarkChargeFailed(planId: string) {
    const result = await markRecurringChargeFailedAction(planId)
    if (!result.success) {
      alert(result.error || "Could not mark the charge failed")
      return
    }
    await refreshAfterChange()
  }

  async function handleStatusChange(planId: string, status: "active" | "paused" | "cancelled" | "completed") {
    const result = await updateRecurringPlanStatusAction(planId, status)
    if (!result.success) {
      alert(result.error || "Could not update status")
      return
    }
    await refreshAfterChange()
  }

  async function confirmCancelPlan() {
    if (!planToCancel) return
    setCancelling(true)
    try {
      await handleStatusChange(planToCancel.id, "cancelled")
    } finally {
      setCancelling(false)
      setPlanToCancel(null)
    }
  }

  function openViewPlan(plan: RecurringPlanWithDonor) {
    setSelectedPlan(plan)
    setShowViewDialog(true)
  }

  function openEditPlan(plan: RecurringPlanWithDonor) {
    if (isCompletedRecurringPlan(plan)) {
      openViewPlan(plan)
      return
    }
    setEditingPlan(plan)
    setDonorId(plan.donor_id)
    setAmount(String(plan.amount))
    setFrequency(plan.frequency)
    setStartDate(plan.start_date || "")
    setNextPaymentDate(plan.next_payment_date || "")
    setGoalAmount(plan.goal_amount == null ? "" : String(plan.goal_amount))
    setPledgeId(plan.pledge_id || "")
    setAttribution(attributionFromPlan(plan))
    setPlanCampaignGroupId(plan.campaign_group_id)
    setPlanCampaignGroupLabel("")
    setNotes(plan.notes || "")
    setSelectedContactPaymentMethodId(plan.contact_payment_method_id || "none")
    setCardDialogError(null)
    setShowCreateDialog(true)
  }

  return (
    <>
      {!embedded && !isDonorScoped ? <Header title="Recurring Donations" /> : null}
      <div className={embedded || isDonorScoped ? (isDonorScoped ? "space-y-3" : "space-y-6") : "space-y-6 p-6"}>
        {isDonorScoped ? (
          <div className="flex justify-start">
            <Button
              size="sm"
              onClick={openCreatePlan}
            >
              <Plus className="mr-2 h-4 w-4" />
              New Plan
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {readOnly ? "Recurring Giving" : "Recurring Donations"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {readOnly
                  ? "Analyze recurring donors, revenue, and plan status. Pause, resume, and new plans live under Donations → Recurring."
                  : "Manage ongoing recurring giving plans and recurring payment activity."}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" onClick={() => void loadData()}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Refresh
              </Button>
              {readOnly ? null : (
              <Button onClick={openCreatePlan}>
                <Plus className="mr-2 h-4 w-4" />
                New Plan
              </Button>
              )}
            </div>
          </div>
        )}

        {!isDonorScoped ? (
          <DonationMetricCardGrid colorful columns={4}>
            <DonationMetricCard
              title="Active Recurring Donors"
              value={metrics.activeDonorCount}
              icon={Users}
              accent="emerald"
              description={`${metrics.onSchedulePlanCount} on schedule · ${metrics.pastDuePlanCount} past due`}
            />
            <DonationMetricCard
              title="Monthly Recurring Revenue"
              value={formatCurrency(metrics.monthlyRecurringRevenue)}
              icon={DollarSign}
              accent="blue"
              description={
                metrics.pastDuePlanCount > 0
                  ? `${formatCurrency(metrics.pastDueMonthlyAmount)} past due is not included`
                  : "Plans due today or later"
              }
            />
            <DonationMetricCard
              title="Annual Recurring Revenue"
              value={formatCurrency(metrics.annualRecurringRevenue)}
              icon={TrendingUp}
              accent="purple"
              description="MRR × 12"
            />
            <DonationMetricCard
              title="Paused / Cancelled"
              value={`${metrics.pausedPlanCount} / ${metrics.cancelledPlanCount}`}
              icon={Pause}
              accent="amber"
              description={`${formatCurrency(metrics.actualRecurringRevenue)} received to date`}
            />
          </DonationMetricCardGrid>
        ) : null}

        {loadError ? (
          <p className="text-sm text-destructive">{loadError}</p>
        ) : null}

        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table className={contactScopedColumns ? "table-fixed w-full min-w-[720px]" : undefined}>
              <TableHeader>
                <TableRow
                  className={
                    columnFiltersActive ? "[&>th:nth-last-child(2)]:pr-16" : undefined
                  }
                >
                  {contactScopedColumns ? (
                    <>
                      <TableHead className="w-[88px]">Type</TableHead>
                      <TableHead className="w-[22%]">Description</TableHead>
                    </>
                  ) : (
                    <>
                      <TableHead>
                        <TableColumnHeaderFilter
                          label="Donor"
                          active={Boolean(donorNameFilter)}
                        >
                          {({ close }) => (
                            <Input
                              placeholder="Search by donor name or email"
                              value={donorNameFilterInput}
                              onChange={(event) => setDonorNameFilterInput(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  setDonorNameFilter(donorNameFilterInput.trim())
                                  close()
                                }
                              }}
                            />
                          )}
                        </TableColumnHeaderFilter>
                      </TableHead>
                      <TableHead>
                        <TableColumnHeaderFilter
                          label="Category / Fund"
                          active={categoryFundFilter !== "all"}
                        >
                          {({ close }) => (
                            <Select
                              value={categoryFundFilter}
                              onValueChange={(value) => {
                                setCategoryFundFilter(value)
                                close()
                              }}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="all">All categories</SelectItem>
                                {categoryFundOptions.map((option) => (
                                  <SelectItem key={option} value={option}>
                                    {option}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        </TableColumnHeaderFilter>
                      </TableHead>
                    </>
                  )}
                  <TableHead className={contactScopedColumns ? "w-[100px] text-right" : "text-right"}>
                    <div className="flex items-center justify-end gap-1">
                      <span className="font-medium">Amount</span>
                      <TableColumnHeaderSort
                        label="Amount"
                        value={sortValueForColumn(sortKey, "amount_", "amount_desc")}
                        active={sortKey.startsWith("amount_")}
                        options={[...AMOUNT_SORT_OPTIONS]}
                        onChange={(value) => setSortKey(value as RecurringSortKey)}
                      />
                    </div>
                  </TableHead>
                  <TableHead className={contactScopedColumns ? "w-[110px]" : undefined}>
                    <TableColumnHeaderFilter
                      label="Frequency"
                      active={frequencyFilter !== "all"}
                    >
                      {({ close }) => (
                        <Select
                          value={frequencyFilter}
                          onValueChange={(value) => {
                            setFrequencyFilter(value)
                            close()
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All frequencies</SelectItem>
                            {frequencyOptions.map((option) => (
                              <SelectItem key={option} value={option}>
                                {formatRecurringFrequencyLabel(option)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </TableColumnHeaderFilter>
                  </TableHead>
                  <TableHead className={contactScopedColumns ? "w-[120px]" : undefined}>
                    <div className="flex items-center gap-1">
                      <span className="font-medium">
                        {contactScopedColumns ? "Start Date" : "Plan Start"}
                      </span>
                      <TableColumnHeaderSort
                        label={contactScopedColumns ? "Start Date" : "Plan Start"}
                        value={sortValueForColumn(sortKey, "start_", "start_desc")}
                        active={sortKey.startsWith("start_")}
                        options={[...PLAN_START_SORT_OPTIONS]}
                        onChange={(value) => setSortKey(value as RecurringSortKey)}
                      />
                    </div>
                  </TableHead>
                  {!contactScopedColumns ? (
                    <TableHead>
                      <div className="flex items-center gap-1">
                        <span className="font-medium">Plan End</span>
                        <TableColumnHeaderSort
                          label="Plan End"
                          value={sortValueForColumn(sortKey, "end_", "end_desc")}
                          active={sortKey.startsWith("end_")}
                          options={[...PLAN_END_SORT_OPTIONS]}
                          onChange={(value) => setSortKey(value as RecurringSortKey)}
                        />
                      </div>
                    </TableHead>
                  ) : null}
                  <TableHead
                    className={contactScopedColumns ? "w-[110px] text-right" : "text-right"}
                  >
                    Total
                  </TableHead>
                  <TableHead
                    className={contactScopedColumns ? "w-[110px] text-right" : "text-right"}
                  >
                    Payments Made
                  </TableHead>
                  <TableHead className={contactScopedColumns ? "w-[120px]" : undefined}>
                    <TableColumnHeaderFilter
                      label="Status"
                          active={statusFilter !== defaultStatusFilter}
                    >
                      {({ close }) => (
                        <Select
                          value={statusFilter}
                          onValueChange={(value) => {
                            setStatusFilter(value)
                            close()
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="all">All Statuses</SelectItem>
                            <SelectItem value="paused">Paused</SelectItem>
                            <SelectItem value="cancelled">Cancelled</SelectItem>
                            <SelectItem value="completed">Completed</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </TableColumnHeaderFilter>
                  </TableHead>
                  <TableHead className="w-[52px]" />
                  {columnFiltersActive ? (
                    <TableClearFiltersButton onClear={clearColumnFilters} />
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={tableColSpan} className="py-8 text-center text-muted-foreground">
                      Loading recurring plans...
                    </TableCell>
                  </TableRow>
                ) : displayedPlans.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={tableColSpan} className="py-8 text-center text-muted-foreground">
                      {contactScopedColumns
                        ? "No recurring payments"
                        : "No recurring donation plans found."}
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedPlans.map((plan) => (
                    <TableRow key={plan.id}>
                      {contactScopedColumns ? (
                        <>
                          <TableCell className="whitespace-nowrap">Donation</TableCell>
                          <TableCell className="truncate font-medium">
                            {formatRecurringPlanDescription(plan)}
                          </TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell className="font-medium">
                            {plan.donor_name ? (
                              <Link
                                href={getDonorProfilePath(
                                  plan.donor_id,
                                  null,
                                  plan.contact_id,
                                  pathname
                                )}
                                className="text-primary hover:underline"
                              >
                                {plan.donor_name}
                              </Link>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="max-w-[200px] truncate">
                            {formatCategoryFund(plan)}
                          </TableCell>
                        </>
                      )}
                      <TableCell className="text-right">{formatCurrency(plan.amount)}</TableCell>
                      <TableCell>{formatRecurringFrequencyLabel(plan.frequency)}</TableCell>
                      <TableCell>{formatDate(plan.start_date)}</TableCell>
                      {!contactScopedColumns ? (
                        <TableCell>{formatDate(plan.end_date)}</TableCell>
                      ) : null}
                      <TableCell className="text-right">{formatPlanTotal(plan)}</TableCell>
                      <TableCell className="text-right">{formatPaymentsMade(plan)}</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={getRecurringStatusBadgeClass(recurringDisplayStatus(plan))}
                        >
                          {formatRecurringStatusLabel(recurringDisplayStatus(plan))}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="icon"
                              className="h-8 w-8 bg-primary text-primary-foreground hover:bg-primary/90"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                              <span className="sr-only">Plan actions</span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {readOnly || isCompletedRecurringPlan(plan) ? (
                              <DropdownMenuItem onClick={() => openViewPlan(plan)}>
                                <Eye className="mr-2 h-4 w-4" />
                                View Details
                              </DropdownMenuItem>
                            ) : (
                              <>
                                <DropdownMenuItem onClick={() => openEditPlan(plan)}>
                                  Edit Plan
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => openEditPlan(plan)}>
                                  Change Credit Card
                                </DropdownMenuItem>
                                {(plan.status === "active" ||
                                  plan.status === "paused" ||
                                  plan.status === "past_due") && (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setSelectedPlan(plan)
                                      setPaymentCampaignGroupId(plan.campaign_group_id)
                                      setPaymentCampaignGroupLabel("")
                                      setShowPaymentDialog(true)
                                    }}
                                  >
                                    Receive Payment
                                  </DropdownMenuItem>
                                )}
                                {(plan.status === "active" || plan.status === "paused") && (
                                  <DropdownMenuItem
                                    onClick={() => void handleMarkChargeFailed(plan.id)}
                                  >
                                    Mark charge failed
                                  </DropdownMenuItem>
                                )}
                                {plan.status === "active" && (
                                  <DropdownMenuItem
                                    onClick={() => void handleStatusChange(plan.id, "paused")}
                                  >
                                    Pause Plan
                                  </DropdownMenuItem>
                                )}
                                {plan.status === "paused" && (
                                  <DropdownMenuItem
                                    onClick={() => void handleStatusChange(plan.id, "active")}
                                  >
                                    Resume Plan
                                  </DropdownMenuItem>
                                )}
                                {(plan.status === "active" ||
                                  plan.status === "paused" ||
                                  plan.status === "past_due") && (
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onClick={() => setPlanToCancel(plan)}
                                  >
                                    Cancel Plan
                                  </DropdownMenuItem>
                                )}
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={showCreateDialog}
        onOpenChange={(open) => {
          setShowCreateDialog(open)
          if (!open) setEditingPlan(null)
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingPlan ? "Edit Recurring Plan" : "New Recurring Donation Plan"}
            </DialogTitle>
            <DialogDescription>
              Charge this amount on the schedule until the donor cancels. Add a total to stop when
              that amount is collected, or choose an open pledge and stop when the pledge is paid.
              Choose a card on file for the plan. A failed charge does not count, and the last
              charge is only what is still owed.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            {!isDonorScoped ? (
              <div className="flex flex-col gap-2">
                <Label>Donor</Label>
                <Select
                  value={donorId}
                  onValueChange={(value) => {
                    setDonorId(value)
                    setSelectedContactPaymentMethodId("none")
                  }}
                  disabled={Boolean(editingPlan)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select donor" />
                  </SelectTrigger>
                  <SelectContent>
                    {donors.map((donor) => (
                      <SelectItem key={donor.id} value={donor.id}>
                        {donor.full_name || donor.email || donor.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label>Amount</Label>
                <Input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="50"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Frequency</Label>
                <Select value={frequency} onValueChange={(value) => setFrequency(value as RecurringFrequency)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily">Daily</SelectItem>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="quarterly">Quarterly</SelectItem>
                    <SelectItem value="annually">Annually</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="recurring-create-start">Start Date</Label>
                <Input
                  id="recurring-create-start"
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="recurring-plan-next">Next Payment</Label>
                <Input
                  id="recurring-plan-next"
                  type="date"
                  value={nextPaymentDate}
                  onChange={(event) => setNextPaymentDate(event.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="recurring-create-total">Total amount</Label>
              <Input
                id="recurring-create-total"
                type="number"
                min="0"
                step="0.01"
                placeholder="Optional"
                value={pledgeId ? "" : goalAmount}
                disabled={Boolean(pledgeId)}
                onChange={(event) => setGoalAmount(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="recurring-plan-card">Payment method</Label>
              <Select
                value={selectedContactPaymentMethodId}
                onValueChange={setSelectedContactPaymentMethodId}
                disabled={!donorId || cardMethodsLoading}
              >
                <SelectTrigger id="recurring-plan-card">
                  <SelectValue placeholder={cardMethodsLoading ? "Loading cards..." : "Select a card"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No card assigned</SelectItem>
                  {contactPaymentMethods.map((method) => (
                    <SelectItem key={method.id} value={method.id}>
                      {formatPaymentMethodOption(method)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {cardDialogError ? (
                <p className="text-xs text-destructive">{cardDialogError}</p>
              ) : contactPaymentMethods.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {donorId
                    ? "No cards on file. Add one from Payment Methods on this contact."
                    : "Select a donor to choose a card."}
                </p>
              ) : null}
            </div>
            <OpenPledgeField
              id="recurring-create-pledge"
              value={pledgeId}
              pledges={openPledges}
              onChange={(next) => {
                setPledgeId(next)
                if (next) setGoalAmount("")
              }}
            />
            <DonationAttributionFields
              organizationId={organizationId}
              value={attribution}
              onChange={(value) => {
                setAttribution(value)
                if (value.campaignId !== attribution.campaignId) {
                  setPlanCampaignGroupId(null)
                  setPlanCampaignGroupLabel("")
                }
              }}
            />
            <CampaignGroupPicker
              campaignId={attribution.campaignId || null}
              groupId={planCampaignGroupId}
              groupLabel={planCampaignGroupLabel}
              onChange={(nextGroupId, label) => {
                setPlanCampaignGroupId(nextGroupId)
                setPlanCampaignGroupLabel(label)
              }}
              disabled={saving}
            />
            <div className="flex flex-col gap-2">
              <Label>Notes</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowCreateDialog(false)
                setEditingPlan(null)
              }}
            >
              Cancel
            </Button>
            <Button onClick={() => void handleSavePlan()} disabled={saving}>
              {saving ? "Saving..." : editingPlan ? "Save Changes" : "Create Plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showPaymentDialog} onOpenChange={setShowPaymentDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Receive Payment</DialogTitle>
            <DialogDescription>
              Records the next successful charge. If a total or a pledge is set, the charge stops
              at what is still owed. A failed charge stays unpaid until you record it here.
            </DialogDescription>
          </DialogHeader>
          {selectedPlan && (
            <div className="space-y-3 text-sm">
              <p>
                <span className="text-muted-foreground">Donor:</span> {selectedPlan.donor_name}
              </p>
              <p>
                <span className="text-muted-foreground">Amount:</span>{" "}
                {formatCurrency(selectedPlan.amount)}
              </p>
              <div className="flex flex-col gap-2">
                <Label>Payment Method</Label>
                <Select value={paymentSource} onValueChange={setPaymentSource}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="check">Check</SelectItem>
                    <SelectItem value="zelle">Zelle</SelectItem>
                    <SelectItem value="venmo">Venmo</SelectItem>
                    <SelectItem value="stripe">Stripe</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <CampaignGroupPicker
                campaignId={selectedPlan.campaign_id}
                groupId={paymentCampaignGroupId}
                groupLabel={paymentCampaignGroupLabel}
                onChange={(nextGroupId, label) => {
                  setPaymentCampaignGroupId(nextGroupId)
                  setPaymentCampaignGroupLabel(label)
                }}
                disabled={saving}
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPaymentDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleRecordPayment} disabled={saving}>
              {saving ? "Processing..." : "Receive Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showViewDialog}
        onOpenChange={(open) => {
          setShowViewDialog(open)
          if (!open) setSelectedPlan(null)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Payment Plan Details</DialogTitle>
            <DialogDescription>
              Completed plans are read-only. Create a new plan if this donor wants to continue
              giving on a schedule.
            </DialogDescription>
          </DialogHeader>
          {selectedPlan ? (
            <div className="space-y-3 py-2 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Donor</p>
                  <p>{selectedPlan.donor_name || selectedPlan.donor_email || "—"}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Status</p>
                  <Badge
                    variant="outline"
                    className={getRecurringStatusBadgeClass(selectedPlan.status)}
                  >
                    {formatRecurringStatusLabel(recurringDisplayStatus(selectedPlan))}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Amount</p>
                  <p>{formatCurrency(selectedPlan.amount)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Frequency</p>
                  <p>{formatRecurringFrequencyLabel(selectedPlan.frequency)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Category / Fund</p>
                  <p>{formatCategoryFund(selectedPlan)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Next Payment</p>
                  <p>{formatNextPaymentDate(selectedPlan)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Plan Start</p>
                  <p>{formatDate(selectedPlan.start_date)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Plan End</p>
                  <p>{formatDate(selectedPlan.end_date)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Total</p>
                  <p>{formatPlanTotal(selectedPlan)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Payments Made</p>
                  <p>{formatPaymentsMade(selectedPlan)}</p>
                </div>
              </div>
              {selectedPlan.notes ? (
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Notes</p>
                  <p className="whitespace-pre-wrap">{selectedPlan.notes}</p>
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              variant="outline"
              onClick={() => {
                setShowViewDialog(false)
                openCreatePlan()
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              New Plan
            </Button>
            <Button onClick={() => setShowViewDialog(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={planToCancel != null}
        onOpenChange={(open) => {
          if (!open && !cancelling) setPlanToCancel(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this recurring plan?</AlertDialogTitle>
            <AlertDialogDescription>
              {planToCancel
                ? `${planToCancel.donor_name || "This donor"}: ${formatCurrency(planToCancel.amount)}, ${formatRecurringFrequencyLabel(planToCancel.frequency).toLowerCase()}. `
                : null}
              {planToCancel?.external_processor === "stripe"
                ? "Stripe will stop charging the donor. "
                : null}
              A cancelled plan cannot be restarted; a new one would have to be set up. Payments
              already received are kept. To stop for a while, pause the plan instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>Keep Plan</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={cancelling}
              onClick={() => void confirmCancelPlan()}
            >
              {cancelling ? "Cancelling..." : "Yes, Cancel Plan"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
