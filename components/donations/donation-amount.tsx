import { donationAmountBreakdown } from "@/lib/donations/payment-net-amount"

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value)
}

/**
 * A gift's amount in a list: what was kept, with the refund spelled out underneath when
 * there was one. The top line is the number that adds up to the totals.
 */
export function DonationAmount({
  amount,
  refundedAmount,
  status,
}: {
  amount: number | string | null | undefined
  refundedAmount?: number | string | null
  status?: string | null
}) {
  const { original, refunded, final } = donationAmountBreakdown({
    amount,
    refunded_amount: refundedAmount,
    status,
  })
  return (
    <>
      <div className="tabular-nums">{formatMoney(final)}</div>
      {refunded > 0 ? (
        <div className="whitespace-nowrap text-xs font-normal text-muted-foreground tabular-nums">
          {formatMoney(original)} − {formatMoney(refunded)} refunded
        </div>
      ) : null}
    </>
  )
}
