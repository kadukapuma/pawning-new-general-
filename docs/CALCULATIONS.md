# Calculation rules (phase 5)

Code: `api/app/Domain/Pawning/Calculation/` — pure classes, no database access (except `SchemeSelector`).
Tests: `api/tests/Unit/Calculation/` — arrears-letter values copied from the old system's tests (`sampath-old/tests/Unit`), the rest worked out by hand.
All money is exact decimal (bcmath), rounded half-up to 2 dp only at the end.

## Value and maximum loan (`Valuation`, `SchemeSelector`)
- Article value = karat pawn rate ÷ 8 × net weight (rates are per 8 g). Market value = the same with the market rate.
- New Pawn automatically selects the only eligible scheme. When several qualify, staff choose one. A scheme must be active, used in the branch (`pawn_scheme_branches`), for the right metal (any silver article → silver) and cover the amount. With no match, staff cannot issue the loan.
- Maximum loan = market value × `max_loan_percent`. Above it, or above the user's `loan_limit`, the loan goes for approval by a second person, valid the same day.
- Term: 1 to `max_term_months`. Maturity = date + calendar months.

## Monthly rates by loan amount

- Rates are set in Masters → Loan Rates. A new scheme starts with 4% below Rs. 10,000 and 5% from Rs. 10,000; every amount and rate can be changed. Use **Add another loan type** to enter each higher starting amount and its rate. The next range starts at that exact amount, so the previous range ends one cent earlier. The outer limits are the scheme's smallest and largest loans. Both ends of a type can be edited (**Loans from** and **Loans up to**), and the neighbouring type follows. Leave **Loans up to** empty on the last type to cover all higher amounts.
- Example with a 4% base and a 5% range from Rs. 10,000.00. Rs. 9,999.99 costs Rs. 400.00 for a full month after rounding. Rs. 10,000.00 costs Rs. 500.00. The selected rate applies to the entire loan.
- All ranges share the same charges, maximum loan percentage and term. Each range has its own monthly rate and early rates (rate, days and months), or no early rate. An early rate must be below its own range's monthly rate.
- The original loan amount decides the range for the whole life of the ticket. A part payment never moves it to another range. Renewal picks the range again from the new loan. Versions saved before ranges had their own early rates share the scheme's early rates across all ranges.
- The quote returns `rate_range` with inclusive `from`, nullable `to` and `rate`. A new or opening ticket stores the resolved rate in `monthly_interest_rate`. An ordinary part payment keeps that rate. Old single-rate versions retain their original calculation.
- Renewal calculates the old interest at the frozen rate and returns `new_rate_range` for the remaining principal. On the example scheme, renewing Rs. 15,000 after paying Rs. 7,000 of principal changes the new monthly rate from 5% to 4% on Rs. 8,000.

## Interest (`StartedMonthInterest`)
- Each started calendar month costs the full monthly rate unless the optional early rate applies. There is no daily share.
- Months elapsed = smallest n ≥ 1 where date ≤ start date + n calendar months, clamped to the last day of short months from the original start. Standard interest = loan × resolved monthly rate × (months elapsed − months already paid).
- Example: 100,000 on 10 January at 2%. Up to 10 February = 1 month (2,000); 11 February – 10 March = 2 months (4,000).

### Optional early rate
- In Masters → Loan Rates, tick **Lower rate for customers who come early** in the loan type. Enter the rate, the days allowed (1–27) and the number of months it covers, counted from month 1 (up to 60). Tick **Different for each month** to give each month its own rate and days. Months left empty cost the full rate. Each month is saved as its own row.
- Use the issued version's row for the elapsed loan month, even if some previous months were paid. The last early date is the previous anniversary plus that row's days, inclusive. Use the loan date as anniversary zero. Older uniform settings apply the same rate and days to each of the first `early_months` months.
- If no months are due, interest is zero. When early, interest = principal × ((months due − 1) × monthly rate + early rate) ÷ 100, with rates in percent. Round the combined amount once. Earlier unpaid months always cost the full rate.
- Example for Rs. 10,000 on 10 January 2027 at 4% monthly, with 1% early for 7 days in the first 2 months. No prior payments or charges.

| Inclusive dates | Cumulative rate | Interest (Rs.) |
|---|---:|---:|
| 10–17 January | 1% | 100.00 |
| 18 January–10 February | 4% | 400.00 |
| 11–17 February | 5% | 500.00 |
| 18 February–10 March | 8% | 800.00 |
| 11 March–10 April | 12% | 1,200.00 |

With different settings on the same example loan, each month uses its own row. The interest column includes all earlier unpaid months at 4%.

| Loan month | Early rate | Early days | Early dates | Interest (Rs.) | After cutoff (Rs.) |
|---|---:|---:|---|---:|---:|
| 1 | 1% | 7 | 10–17 January | 100.00 | 400.00 |
| 2 | 2% | 4 | 11–14 February | 600.00 | 800.00 |
| 3 | 1.5% | 9 | 11–19 March | 950.00 | 1,200.00 |

On 11 April, month 4 starts at Rs. 1,600.00 total interest because it has no early row. A fresh renewal starts with month 1 of the chosen version, even if that month has no early row.

## Totals (`TicketStatement`, `RedemptionCalculator`)
- Interest = the interest of the unpaid months − what was part paid towards them (`interest_part_paid`), never below 0.
- Arrears = interest + service charge + letter postage (no capital). Redemption = capital + arrears (+ stamp duty) − discount.
- The monthly rate is the ticket's frozen version; service charge follows the version in force on the date. Each issued letter keeps the postage charged at printing.
- Discount cannot exceed interest + charges.
- Cash rounding: a gap under Rs. 5 between cash and payable is booked as a rounding adjustment; Rs. 5 or more is rejected.

## Payment (`LoanPaymentService`)
- Less than the interest + letter postage due is a part payment. Postage is taken first, then interest. The loan amount, receipt, due date and unpaid months stay, and the amount is taken off the interest at the next payment, renewal or redemption. No discount is allowed on it.
- Example with the early-rate loan above: Rs. 50 paid on 15 January leaves Rs. 50 due that day and Rs. 350 due from 18 January.
- A part payment leaves a queued ticket in the forfeit queue and a pending promise open. A full payment removes it from the queue and keeps the promise.
- Tickets issued with early terms take only part payments here, even after the eligible months. Once the interest is covered, use Renew. Blocked tickets still allow Take payment.
- From the full interest + letter postage upwards, the rest reduces the loan. No service charge or stamp duty.
- Receipt and due date stay; a loan past its due date stays overdue until renewed.
- Paying the whole loan is refused (use Redemption). The scheme's minimum capital must remain.

## Renewal (`LoanRenewalService`)
- Staff enter the full amount the customer pays (`amount`). Interest and charges, less any discount, are taken first and the rest reduces the loan. An empty amount pays only what is due; less than that never renews (on the screen, less than the interest is saved as a part payment instead). Example: Rs. 600 due and Rs. 2,600 paid takes Rs. 2,000 off the loan. The API also accepts `principal_payment` on top of what is due instead.
- The old ticket closes as `renewed`; a linked ticket opens with new numbers and due date.
- The old ticket's version determines whether interest restarts, even on a scheme change. Ordinary tickets carry forward the original start and months paid through renewal. Early-rate tickets restart on the renewal date with zero months paid, using the new version's rates on the remaining principal.
- In the example above, renewal on 15 January costs 1% interest. The new ticket costs 1% through 22 January, 4% from 23 January through 15 February and 5% from 16 through 22 February. Renewal on 25 January costs 4% and the new ticket costs 1% through 1 February. Redeeming on the renewal day incurs interest again on the new ticket.
- Articles are re-valued. A new loan above today's maximum goes for approval.
- The ticket page lists every receipt of a renewed loan under **Renewal history**, from the first pawn to the latest, with what was paid at each renewal. Reversed renewals are not listed.
- A renewal may always stay on the loan's own scheme, even after it was turned off or removed from the branch.

## Reversal (`LoanReversalService`)
- Latest transaction only; the journal is reversed today. Reversing the first one (pawn or opening entry) cancels the ticket.
- Refused after a later letter, promise or forfeit step.

## Opening tickets (`PawnService::createOpening`)
- Loans given before this system. Staff choose the scheme and enter the months of interest already paid, counted from the original pawn date (not more than the months that have started).
- Booked against the head-office account, not cash. The maximum loan is not checked, because the money was already lent.

## Open day (`DayOpeningService`)
- A manager opens the day in each branch before any loan, opening ticket, payment, renewal, redemption or reversal. Blocking a ticket does not need it.

## Loan details on New Pawn (`LoanPreview`)
The quote includes monthly and early interest amounts and redemption totals at each eligible early cutoff and month end. Only the last row marks maturity. Totals are calculated with the same classes as redemption. Reminder-letter postage is not included, and charges are those in force today.

## Arrears letters (`ArrearsSchedule`)
- Masters → Letter Setup saves postage and intervals separately for gold and silver across branches. Changes apply to unprinted letters on new and existing loans. Until a metal is saved, the applicable scheme version supplies its settings. With no scheme the form suggests 14 days and zero postage.
- Letter 1 due on expiry. Letter 2/3 due `letter_N_days` after the previous letter was actually printed (late print pushes later letters).
- In order, once per cycle; a letter from an older cycle never advances the schedule.
- Forfeit reminder due `forfeit_reminder_days` after letter 3, only if expired and no payment / renewal after letter 3.
