// Q8 — legacy auction catalogue search.
import { $, slug } from './shared';

function cell(tr: HTMLTableRowElement, text: string, style = '') {
	const td = tr.insertCell();
	td.textContent = text;
	td.style.cssText = `padding:5px 10px 5px 0;${style}`;
}

// ── Q8: legacy auction catalogue search ────────────────────────────────────────
const q8Input = $<HTMLInputElement>('q8-search-input');
const q8Btn = $<HTMLButtonElement>('q8-search-btn');
if (q8Input && q8Btn) {
	const tbody = $<HTMLTableSectionElement>('q8-lot-tbody')!;
	const out = $('q8-console')!;
	const outText = $('q8-console-text')!;
	const note = $('q8-search-note')!;
	const search = async () => {
		q8Btn.disabled = true;
		note.textContent = 'Searching…';
		try {
			const res = await fetch(`/${slug}/auction/search`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ query: q8Input.value }),
			});
			const data: any = await res.json().catch(() => ({}));
			out.style.display = 'none';
			if (data.type === 'clean') {
				const q = q8Input.value.trim().toLowerCase();
				const lots = (data.lots as any[]).filter((l) => !q || String(l.id).includes(q) || l.title.toLowerCase().includes(q));
				tbody.replaceChildren();
				for (const l of lots) {
					const tr = tbody.insertRow();
					tr.style.borderBottom = '1px solid #d0ccc0';
					cell(tr, String(l.id)); cell(tr, l.title); cell(tr, l.origin, 'font-size:10px'); cell(tr, l.status, 'font-size:10px');
				}
				note.textContent = `${lots.length} public lot(s) matched. Some entries may be restricted.`;
			} else if (data.type === 'syntax_error') {
				outText.textContent = data.error;
				out.style.display = '';
				note.textContent = 'Query failed.';
			} else if (data.type === 'bypass') {
				const l = data.injected;
				const tr = tbody.insertRow();
				tr.style.cssText = 'border-bottom:1px solid #d0ccc0;background:#f6e7c8';
				cell(tr, String(l.lot_id), 'font-weight:bold'); cell(tr, l.title); cell(tr, l.origin, 'font-size:10px'); cell(tr, 'RESTRICTED', 'font-size:10px;color:#9a3a28');
				outText.textContent = `lot_id: ${l.lot_id}\ntitle:  ${l.title}\norigin: ${l.origin}\nnotes:  ${l.notes}`;
				out.style.display = '';
				note.textContent = 'Warning: restricted rows returned.';
			} else {
				note.textContent = 'Search unavailable.';
			}
		} catch {
			note.textContent = 'Search unavailable.';
		}
		q8Btn.disabled = false;
	};
	q8Btn.addEventListener('click', search);
	q8Input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
}
