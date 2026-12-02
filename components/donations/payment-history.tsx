"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  formatPaymentSourceLabel,
  normalizePaymentSourceChannel,
  PLEDGE_PAYMENT_METHOD_OPTIONS,
  type PaymentSourceChannel,
} from "@/lib/donations/payment-source-channel"

type Payment = {
  id: string
  amount: number | string
  payment_date: string | null
  source: string | null
  source_type?: string | null
  status?: string | null
  memo: string | null
}

export type PledgePaymentDraft = {
  amount: string
  paymentDate: string
  source: string
  memo: string
}

function formatCurrency(value: number | string | null | undefined) {
  const amount = Number(value || 0)

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount)
}

function formatDate(date: string | null) {
  if (!date) return "—"

  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

function methodOptions(source: string | null) {
  const current = normalizePaymentSourceChannel(source)
  if (PLEDGE_PAYMENT_METHOD_OPTIONS.some((option) => option.value === current)) {
    return PLEDGE_PAYMENT_METHOD_OPTIONS
  }
  return [
    ...PLEDGE_PAYMENT_METHOD_OPTIONS,
    { value: current, label: formatPaymentSourceLabel(source) },
  ]
}

function isProcessorPayment(payment: Payment) {
  return String(payment.source_type || "").toLowerCase() === "processor"
}

function isVoidedPayment(payment: Payment) {
  return String(payment.status || "").toLowerCase() === "voided"
}

export function paymentDraftFromRow(payment: Payment): PledgePaymentDraft {
  return {
    amount: String(Number(payment.amount || 0)),
    paymentDate: payment.payment_date ? payment.payment_date.slice(0, 10) : "",
    source: normalizePaymentSourceChannel(payment.source),
    memo: payment.memo || "",
  }
}

export function PaymentHistory({
  payments,
  drafts,
  canUnallocate = false,
  unallocatingId = null,
  onUnallocate,
  canEdit = false,
  disabled = false,
  onDraftChange,
}: {
  payments: Payment[]
  drafts?: Record<string, PledgePaymentDraft>
  canUnallocate?: boolean
  unallocatingId?: string | null
  onUnallocate?: (paymentId: string) => void
  canEdit?: boolean
  disabled?: boolean
  onDraftChange?: (paymentId: string, draft: PledgePaymentDraft) => void
}) {
  if (!payments || payments.length === 0) {
    return (
      <div className="rounded-md border p-4 text-sm text-muted-foreground">
        No payments recorded for this pledge yet.
      </div>
    )
  }

  const totalPaid = payments.reduce((sum, payment) => {
    const draft = drafts?.[payment.id]
    const amount = canEdit && draft ? Number(draft.amount || 0) : Number(payment.amount || 0)
    return sum + (Number.isFinite(amount) ? amount : 0)
  }, 0)

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-base font-semibold">Payment History</h3>
          <p className="text-sm text-muted-foreground">All payments recorded for this pledge.</p>
        </div>

        <div className="text-right text-sm">
          <div className="font-medium">{formatCurrency(totalPaid)}</div>
          <div className="text-xs text-muted-foreground">{payments.length} payments</div>
        </div>
      </div>

      <div className="divide-y overflow-hidden rounded-md border">
        {payments.map((payment) => {
          const draft = drafts?.[payment.id] ?? paymentDraftFromRow(payment)
          const locked = isProcessorPayment(payment)
          const voided = isVoidedPayment(payment)
          const editable = canEdit && !voided
          const busy = disabled || unallocatingId === payment.id

          return (
            <div key={payment.id} className="space-y-3 p-3">
              {editable ? (
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                  <div className="flex flex-col gap-1.5">
                    <Label>Amount</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.amount}
                      disabled={locked || busy}
                      onChange={(event) =>
                        onDraftChange?.(payment.id, { ...draft, amount: event.target.value })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Date</Label>
                    <Input
                      type="date"
                      value={draft.paymentDate}
                      disabled={locked || busy}
                      onChange={(event) =>
                        onDraftChange?.(payment.id, { ...draft, paymentDate: event.target.value })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Method</Label>
                    <Select
                      value={draft.source}
                      onValueChange={(value) =>
                        onDraftChange?.(payment.id, {
                          ...draft,
                          source: value as PaymentSourceChannel,
                        })
                      }
                      disabled={locked || busy}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {methodOptions(draft.source).map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {canUnallocate ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onUnallocate?.(payment.id)}
                    >
                      {unallocatingId === payment.id ? "Removing…" : "Unallocate"}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium">{formatCurrency(payment.amount)}</p>
                    <p className="text-muted-foreground">
                      {formatDate(payment.payment_date)}
                      {" · "}
                      {payment.source ? formatPaymentSourceLabel(payment.source) : "—"}
                    </p>
                  </div>
                  {canUnallocate ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => onUnallocate?.(payment.id)}
                    >
                      {unallocatingId === payment.id ? "Removing…" : "Unallocate"}
                    </Button>
                  ) : null}
                </div>
              )}

              {editable ? (
                <div className="flex flex-col gap-1.5">
                  <Label>Memo</Label>
                  <Textarea
                    rows={2}
                    value={draft.memo}
                    disabled={busy}
                    onChange={(event) =>
                      onDraftChange?.(payment.id, { ...draft, memo: event.target.value })
                    }
                  />
                </div>
              ) : (
                <div>
                  <p className="text-sm font-semibold text-foreground">Memo</p>
                  <p className="mt-1.5 break-all text-sm text-muted-foreground">
                    {payment.memo || "—"}
                  </p>
                </div>
              )}

              {locked && editable ? (
                <p className="text-xs text-muted-foreground">
                  Amount, date, and method stay as collected. You can update the memo.
                </p>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
