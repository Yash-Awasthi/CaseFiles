// Q28 — the Ledger, checked on the server; it says how many rows reconcile, not which.
import { $, slug } from './shared';

// ── Q28: the Ledger, checked on the server; it says how many rows reconcile, not which ─
const q28Form = $<HTMLFormElement>('q28-ledger');
if (q28Form) {
	const status = $('q28-status')!;
	q28Form.addEventListener('submit', async (e) => {
		e.preventDefault();
		const cells: Record<string, string> = {};
		q28Form.querySelectorAll<HTMLInputElement>('[data-cell]').forEach((i) => {
			cells[i.dataset.cell!] = i.value;
		});
		const folio = $<HTMLInputElement>('q28-folio')?.value ?? '';
		status.textContent = 'Checking the Ledger…';
		const res = await fetch(`/${slug}/ledger`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ folio, cells }),
		});
		const data: any = await res.json().catch(() => ({}));
		if (!res.ok) {
			status.textContent = 'Ledger unavailable.';
			return;
		}
		if (!data.folio) {
			status.textContent = 'The Ledger has no folio by that number.';
			return;
		}
		if (!data.complete) {
			status.textContent = `${data.reconciled} of ${data.total} rows reconcile. The current row stays blank.`;
			return;
		}
		status.textContent = 'All rows reconstructed. The Ledger printed one more.';
		const row = $('q28-current')!;
		row.replaceChildren();
		for (const text of [`${data.current.cycle} ${data.current.years}`, ...data.current.cells]) {
			const td = document.createElement('td');
			td.className = 'px-2 py-2 text-amber-300';
			td.textContent = text;
			row.appendChild(td);
		}
		row.classList.remove('hidden');
	});
}
