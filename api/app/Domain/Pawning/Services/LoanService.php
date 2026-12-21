<?php

namespace App\Domain\Pawning\NewProcess;

use App\Domain\Accounting\Services\DayOpeningService;
use App\Domain\Core\Services\FeatureService;
use App\Domain\Core\Support\BranchContext;
use App\Domain\Core\Support\Feature;
use App\Domain\Core\Support\Money;
use App\Domain\Customers\Models\Customer;
use App\Domain\Customers\Services\CustomerExposure;
use App\Domain\Masters\Models\PawnSchemeVersion;
use App\Domain\Pawning\Calculation\SchemeSelector;
use App\Domain\Pawning\Calculation\Valuation;
use App\Domain\Pawning\Models\LoanApproval;
use App\Domain\Pawning\Models\PawnTicket;
use App\Domain\Pawning\Services\ItemValuer;
use App\Domain\Pawning\Services\LoanPreview;
use App\Domain\Pawning\Services\PawnService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * New loan of the new process. Staff choose the scheme; the maximum is a
 * percentage of market value. Above the maximum or the staff member's own
 * limit, a LoanApproval is created instead and no money moves.
 */
class LoanService
{
    public function __construct(
        private ItemValuer $valuer,
        private SchemeSelector $selector,
        private CustomerExposure $exposure,
        private PawnService $pawns,
        private DayOpeningService $day,
        private FeatureService $features,
        private BranchContext $branch,
    ) {}

    /** Value, and (once a scheme is chosen) the maximum loan and any reasons approval is needed. */
    public function quote(array $items, ?int $schemeId, ?string $amount, ?int $months = null): array
    {
        $valuation = $this->valuer->value($items);
        $version = $schemeId ? $this->selector->versionOn($schemeId, today()) : null;
        $max = $version ? Valuation::maxLoan($valuation['market_value'], $version->max_loan_percent) : null;

        return $valuation + [
            'max_loan' => $max,
            'max_loan_percent' => $version?->max_loan_percent,
            'monthly_rate' => $version?->rate3,
            'max_term' => $version?->max_term_months,
            'approval_reasons' => $max !== null && $amount !== null ? $this->approvalReasons($amount, $max) : [],
            'preview' => $version ? app(LoanPreview::class)->make($version->load('scheme'), $amount, $months) : null,
        ];
    }

    /**
     * @param  array{customer_id:int, items:list<array>, scheme_id:int, amount:string|float, months:int, remarks?:?string}  $data
     */
    public function create(array $data): PawnTicket|LoanApproval
    {
        $this->assertNotStopped();

        return DB::transaction(function () use ($data) {
            $p = $this->prepare($data);
            $reasons = $this->approvalReasons($p['amount'], $p['max_loan']);
            if ($reasons === []) {
                return $this->issue($p, $data);
            }

            return LoanApproval::create([
                'branch_id' => $this->branch->requireId(),
                'type' => LoanApproval::LOAN,
                'customer_id' => $p['customer']->id,
                'business_date' => today(),
                'amount' => $p['amount'],
                'max_loan' => $p['max_loan'],
                'reasons' => $reasons,
                'payload' => $data,
                'requested_by' => auth()->id(),
            ]);
        });
    }

    /** Pay out an approved request. Called by LoanApprovalService with the row locked. */
    public function completeApproved(LoanApproval $approval): PawnTicket
    {
        $this->assertNotStopped();
        $p = $this->prepare($approval->payload);
        LoanApprovalService::assertMaximumUnchanged($approval, $p['max_loan']);

        return $this->issue($p, $approval->payload);
    }

    private function issue(array $p, array $data): PawnTicket
    {
        return $this->pawns->persist(
            $p['customer'], $p['valuation'], $p['version'], $p['amount'], (int) $data['months'], CarbonImmutable::today(),
            false, null, $data['remarks'] ?? null, ['loan_process' => PawnTicket::PROCESS_NEW],
        );
    }

    /** @return array{customer: Customer, valuation: array, version: PawnSchemeVersion, amount: string, max_loan: string} */
    private function prepare(array $data): array
    {
        $this->day->assertOpen($this->branch->requireId());
        $customer = Customer::lockForUpdate()->findOrFail($data['customer_id']);
        $amount = Money::of($data['amount']);
        $valuation = $this->valuer->value($data['items']);
        $version = $this->selector->chosen((int) $data['scheme_id'], $amount, $valuation['is_silver'], $this->branch->requireId());

        if (! Money::isPositive($valuation['market_value'])) {
            throw ValidationException::withMessages(['items' => 'These articles have no market value. Check the market rate of the karat grade.']);
        }
        if ((int) $data['months'] < 1 || (int) $data['months'] > $version->max_term_months) {
            throw ValidationException::withMessages(['months' => "Term must be 1 to {$version->max_term_months} months."]);
        }
        $this->exposure->assertCanBorrow($customer, $amount);

        return [
            'customer' => $customer, 'valuation' => $valuation, 'version' => $version, 'amount' => $amount,
            'max_loan' => Valuation::maxLoan($valuation['market_value'], $version->max_loan_percent),
        ];
    }

    /** @return list<string> */
    private function approvalReasons(string $amount, string $maxLoan): array
    {
        $reasons = [];
        if (Money::compare($amount, $maxLoan) > 0) {
            $reasons[] = 'Above the maximum loan of Rs. '.number_format((float) $maxLoan, 2);
        }
        $limit = auth()->user()?->loan_limit;
        if ($limit !== null && Money::compare($amount, $limit) > 0) {
            $reasons[] = 'Above the staff limit of Rs. '.number_format((float) $limit, 2);
        }

        return $reasons;
    }

    private function assertNotStopped(): void
    {
        if (! $this->features->enabled(Feature::NewLoanProcess, $this->branch->requireId())) {
            throw ValidationException::withMessages(['loan_process' => 'New Ticket loans are turned off in this branch. Reload the page and try again.']);
        }
    }
}
