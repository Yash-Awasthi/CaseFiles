// Q12 — Daniel's archive portal.
import { $, slug } from './shared';

// ── Q12: Daniel's archive portal ──────────────────────────────────────────────
const q12Form = $<HTMLFormElement>('q12-portal');
if (q12Form) {
	const out = $('q12-output')!;
	q12Form.addEventListener('submit', async (e) => {
		e.preventDefault();
		const res = await fetch(`/${slug}/portal/reyes`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ password: $<HTMLInputElement>('q12-password')!.value }),
		});
		const data: any = await res.json().catch(() => ({}));
		out.textContent = data.ok
			? `Logged in.\n\n${data.directory}\n${(data.listing as string[]).map((f) => `  ${f}`).join('\n')}`
			: data.message ?? 'Portal unavailable.';
	});
}
