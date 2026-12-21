# Calculation rules (phase 5)

Code: `api/app/Domain/Pawning/Calculation/` — pure classes, no database access (except `SchemeSelector`).
Tests: `api/tests/Unit/Calculation/` — arrears-letter values copied from the old system's tests (`sampath-old/tests/Unit`), the rest worked out by hand.
All money is exact decimal (bcmath), rounded half-up to 2 dp only at the end.

## Value and maximum loan (`Valuation`, `SchemeSelector`)
- Article value = karat pawn rate ÷ 8 × net weight (rates are per 8 g). Market value = the same with the market rate.
- Staff choose the scheme. It must be active, used in the branch (`pawn_scheme_branches`), for the right metal (any silver article → silver) and cover the amount. Amount limits of schemes may overlap.
- Maximum loan = market value × `max_loan_percent`. Above it, or above the user's `loan_limit`, the loan goes for approval by a second person, valid the same day.
- Term: 1 to `max_term_months`. Maturity = date + calendar months.

## Interest (`StartedMonthInterest`)
- Every calendar month that has started is charged in full. There is no daily share.
- Months elapsed = smallest n ≥ 1 where date ≤ start date + n calendar months. Interest = loan × monthly rate (`rate3`) × (months elapsed − months already paid).
- Example: 100,000 on 10 January at 2%. Up to 10 February = 1 month (2,000); 11 February – 10 March = 2 months (4,000).

## Totals (`TicketStatement`, `RedemptionCalculator`)
- Arrears = interest + service charge + letter postage (no capital). Redemption = capital + arrears (+ stamp duty) − discount.
- The monthly rate is the ticket's frozen version; service charge and postage follow the version in force on the date.
- Discount cannot exceed interest + charges.
- Cash rounding: a gap under Rs. 5 between cash and payable is booked as a rounding adjustment; Rs. 5 or more is rejected.

## Payment (`LoanPaymentService`)
- Interest + letter postage must be paid in full, the rest reduces the loan. No service charge or stamp duty.
- Receipt and due date stay; a loan past its due date stays overdue until renewed.
- Paying the whole loan is refused (use Redemption). The scheme's minimum capital must remain.

## Renewal (`LoanRenewalService`)
- Interest, charges and a chosen part of the loan are collected. The old ticket closes as `renewed`; a linked ticket opens with new numbers and due date.
- The new ticket copies the start date and months paid, so nothing is charged until the paid period ends.
- Articles are re-valued. A new loan above today's maximum goes for approval.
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
The quote returns the monthly interest and the redemption amount at the end of each month of the term, calculated with the same classes as redemption. Reminder-letter postage is not included, and charges are those in force today.

## Arrears letters (`ArrearsSchedule`)
- Letter 1 due on expiry. Letter 2/3 due `letter_N_days` after the previous letter was actually printed (late print pushes later letters).
- In order, once per cycle; a letter from an older cycle never advances the schedule. (`letter_1_days` on the scheme is not used — same as the old system.)
- Forfeit reminder due `forfeit_reminder_days` after letter 3, only if expired and no payment / renewal after letter 3.
