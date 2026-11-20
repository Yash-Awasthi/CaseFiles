import { test, expect } from '@playwright/test';
import { sql, sqlVerified } from './helpers/db';

/**
 * Mobile pass (m4.4): the event is played on a phone, in a room, on bad wifi.
 *
 * Two things are asserted on every key surface at iPhone-SE width (375×667):
 *  1. no horizontal overflow — a page wider than the viewport means a hidden
 *     control, which on a phone is a dead end with no scrollbar to hint at it;
 *  2. every tap target is at least 40×40 CSS px, the practical floor for a thumb
 *     (WCAG 2.2 AA asks for 24×24; the stricter number is the one that actually
 *     works when a player is standing up).
 *
 * Screenshots are written to `test-results/mobile/` for review; the assertions are
 * the gate, the screenshots are evidence.
 */

const SLUG = 'case-files-dev-2026';
const ROLL = '25115030';

test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

async function login(page: import('@playwright/test').Page) {
	await page.goto(`/${SLUG}/login`);
	await page.fill('input[name="rollNumber"]', ROLL);
	await page.fill('input[name="password"]', ROLL);
	await page.click('button[type="submit"]');
	await page.waitForURL(`**/${SLUG}/home`);
}

test.beforeAll(() => {
	sqlVerified(
		`UPDATE events SET state='LIVE', started_at=unixepoch(), duration_seconds=3600 WHERE slug='${SLUG}';`,
		`SELECT state FROM events WHERE slug='${SLUG}'`,
		'LIVE',
	);
});

test.afterAll(() => {
	sql(`UPDATE events SET state='READY', started_at=NULL WHERE slug='${SLUG}';`);
});

const PAGES = [
	{ name: 'login', path: `/${SLUG}/login`, auth: false },
	{ name: 'home', path: `/${SLUG}/home`, auth: true },
	{ name: 'challenge', path: `/${SLUG}/challenge/1`, auth: true },
	{ name: 'practice', path: `/${SLUG}/practice`, auth: true },
	{ name: 'practice-slot', path: `/${SLUG}/practice/1`, auth: true },
	{ name: 'ledger', path: `/${SLUG}/ledger`, auth: true },
] as const;

for (const target of PAGES) {
	test(`mobile: ${target.name} fits the viewport and is thumb-reachable`, async ({ page }) => {
		if (target.auth) await login(page);
		await page.goto(target.path);

		// 1. No horizontal overflow. Compare against the viewport, not the body,
		//    because an absolutely positioned element can overflow without widening body.
		const overflow = await page.evaluate(() => {
			const widest = Array.from(document.querySelectorAll<HTMLElement>('body *'))
				.map((el) => ({ tag: el.tagName.toLowerCase(), right: el.getBoundingClientRect().right, width: el.scrollWidth }))
				.filter((el) => el.right > window.innerWidth + 1 || el.width > window.innerWidth + 1);
			return { docScroll: document.documentElement.scrollWidth, viewport: window.innerWidth, offenders: widest.slice(0, 5) };
		});
		expect(
			overflow.docScroll,
			`${target.name} scrolls horizontally: ${JSON.stringify(overflow.offenders)}`,
		).toBeLessThanOrEqual(overflow.viewport + 1);

		// 2. Tap targets. Only interactive elements that are actually visible count;
		//    inline text links inside a paragraph are exempt (WCAG target-size
		//    "inline" exception) — they are words in a sentence, not buttons.
		const small = await page.evaluate(() => {
			const selector = 'button, a, input[type="text"], input[type="password"], select, [role="button"]';
			return Array.from(document.querySelectorAll<HTMLElement>(selector))
				.filter((el) => {
					const style = getComputedStyle(el);
					if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
					const rect = el.getBoundingClientRect();
					if (rect.width === 0 || rect.height === 0) return false;
					const inline = el.closest('p, li, dd, dt, label > span') !== null && el.tagName === 'A';
					if (inline) return false;
					return rect.height < 40 || rect.width < 40;
				})
				.map((el) => {
					const rect = el.getBoundingClientRect();
					return `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
				});
		});
		expect(small, `${target.name} has targets under 40x40`).toEqual([]);

		await page.screenshot({ path: `test-results/mobile/${target.name}.png`, fullPage: true });
	});
}
