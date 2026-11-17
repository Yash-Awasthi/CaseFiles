/**
 * Attribution slots for tests, derived from the real challenge modules so no test
 * carries its own copy of the list. The dev placeholder fixtures that used to own
 * this constant were deleted in m1.2.2 (nothing in production imported them).
 */
import { REAL_CHALLENGES } from '../../src/lib/challenges/real-challenges';

export const ATTRIBUTION_SLOTS: readonly number[] = REAL_CHALLENGES.filter(
	(m) => m.metadata.attributionEnabled,
).map((m) => m.metadata.slot);
