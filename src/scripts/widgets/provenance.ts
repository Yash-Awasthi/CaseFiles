// Q11 — provenance portal, scope taken from localStorage.
import { $, slug } from './shared';

// ── Q11: provenance portal, scope taken from localStorage ────────────────────
const q11Status = $('q11-status');
if (q11Status) {
	const chainEl = $('q11-chain')!;
	const line = (parent: HTMLElement, text: string, cls: string) => {
		const p = document.createElement('p');
		p.className = cls;
		p.textContent = text;
		parent.appendChild(p);
	};
	const load = async () => {
		let scope = 'standard';
		try {
			scope = localStorage.getItem('prov_clearance') ?? '';
			if (!scope) {
				scope = 'standard';
				localStorage.setItem('prov_clearance', scope);
			}
		} catch {}
		q11Status.replaceChildren();
		chainEl.replaceChildren();
		line(chainEl, 'Querying archive…', 'font-mono text-[10px] text-neutral-700');
		const res = await fetch(`/${slug}/provenance/q11?clearance=${encodeURIComponent(scope)}`);
		const data: any = await res.json().catch(() => ({}));
		chainEl.replaceChildren();
		if (!res.ok) return line(q11Status, 'Archive unavailable.', 'font-mono text-[10px] text-red-500');
		const ok = data.status === 'verified';
		line(q11Status, `${ok ? '✓ VERIFIED' : '⚠ DISCREPANCY'} · confidence ${data.confidence}% · scope: ${data.scope}`,
			`font-mono text-[11px] tracking-[0.15em] uppercase ${ok ? 'text-emerald-500' : 'text-amber-500'}`);
		line(q11Status, data.message, 'mt-1 text-xs text-neutral-500');
		for (const e of data.chain as any[]) {
			const box = document.createElement('div');
			box.className = `mb-3 border-l-2 pl-3 ${e.status === 'suppressed' ? 'border-amber-600' : 'border-neutral-700'}`;
			line(box, `${e.period} — ${e.owner}`, 'font-mono text-[12px] text-neutral-300');
			line(box, `${e.transferType} · ${e.archiveRef}`, 'font-mono text-[10px] text-neutral-600');
			line(box, e.verificationSource, 'text-[11px] text-neutral-500');
			if (e.note) line(box, e.note, 'mt-1 text-[11px] text-amber-600/80');
			chainEl.appendChild(box);
		}
	};
	$('q11-refresh')?.addEventListener('click', load);
	load();
}
