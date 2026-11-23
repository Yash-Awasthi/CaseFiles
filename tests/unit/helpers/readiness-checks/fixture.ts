import type { ReadinessCheck } from '../../../../scripts/lib/readiness/types';

export const check: ReadinessCheck = {
	id: 'fixture',
	rows: ['9.9'],
	needs: 'a test fixture',
	evaluate: () => ({ level: 'pass', detail: 'fixture ok', problems: [] }),
};
