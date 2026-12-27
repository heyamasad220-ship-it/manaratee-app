-- Allow refunds and voids to be saved on donations.
--
-- The rule payments_status_check on public.payments rejected "refunded", so a refund could
-- not be recorded. This keeps every status the current rule already allows and adds the
-- three the app uses. No payment is changed. Safe to run more than once.

DO $$
DECLARE
  existing_rule text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid)
    INTO existing_rule
  FROM pg_constraint
  WHERE conrelid = 'public.payments'::regclass
    AND conname = 'payments_status_check'
    AND contype = 'c';

  IF existing_rule IS NULL THEN
    RAISE NOTICE 'payments_status_check does not exist. Nothing to change.';
    RETURN;
  END IF;

  IF existing_rule LIKE '%''partially_refunded''%'
     AND existing_rule LIKE '%''refunded''%'
     AND existing_rule LIKE '%''voided''%' THEN
    RAISE NOTICE 'Refund statuses are already allowed. Nothing to change.';
    RETURN;
  END IF;

  ALTER TABLE public.payments DROP CONSTRAINT payments_status_check;
  EXECUTE format(
    'ALTER TABLE public.payments ADD CONSTRAINT payments_status_check CHECK ((%s) OR status IN (''refunded'', ''partially_refunded'', ''voided''))',
    existing_rule
  );
END $$;

-- Shows the rule now in place. It should mention refunded, partially_refunded and voided.
SELECT pg_get_constraintdef(oid) AS payments_status_rule
FROM pg_constraint
WHERE conrelid = 'public.payments'::regclass
  AND conname = 'payments_status_check';
