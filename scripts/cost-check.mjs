// Cost check (m6.4): prints the modelled cost of one event and warns at 80% of
// the configured budget. Read-only; no Cloudflare API call, because the model is
// the thing under test, not the invoice.
//
//   pnpm cost:check
//   CASEFILES_BUDGET_USD=25 CASEFILES_PARTICIPANTS=116 pnpm cost:check
import { estimateEventCost, budgetVerdict } from '../src/lib/cost/model.ts';

const participants = Number(process.env.CASEFILES_PARTICIPANTS ?? 116);
const durationHours = Number(process.env.CASEFILES_DURATION_HOURS ?? 4);
const budget = Number(process.env.CASEFILES_BUDGET_USD ?? 5);

const estimate = estimateEventCost({ participants, durationHours });
const verdict = budgetVerdict(estimate.totalUsd, budget);

process.stdout.write(`event: ${participants} participants, ${durationHours}h\n`);
for (const line of estimate.lines) {
	process.stdout.write(
		`  ${line.resource.padEnd(26)} ${String(line.quantity).padStart(12)}  overage $${line.overageUsd.toFixed(2)}\n`,
	);
}
process.stdout.write(`total overage: $${estimate.totalUsd.toFixed(2)}\n`);
process.stdout.write(`${verdict.level.toUpperCase()}: ${verdict.message}\n`);
if (verdict.level === 'fail') process.exit(1);
