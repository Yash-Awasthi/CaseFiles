import { describe, expect, it } from 'vitest';
import { defineChallengeTests, ctx } from './helpers/challenge-factory';
import { generateChallengeForParticipant } from '../../src/lib/challenges/engine';
import q10, { type Q10Private } from '../../challenges/10/index';
import { sameMarks } from '../../challenges/shared/portrait';

const marksDiffer = (a: object, b: object) =>
  Object.keys(a).filter((k) => (a as any)[k] !== (b as any)[k]).length;

interface RenderedFace { mole: string; scar: string; parting: string }

/**
 * Read the three marks back out of the markup that was actually served, without
 * looking at privateData. Geometry only: it has to hold at any scale, which is
 * the difference between "the answer is in the file" and "the faces match".
 */
function readFace(svg: string, cx: number, cy: number, s: number): RenderedFace {
  const moleHit = svg.match(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="[-\d.]+" fill="#3b2418"\/>/);
  let mole = 'none';
  if (moleHit) {
    const dx = Number(moleHit[1]) - cx;
    const dy = Number(moleHit[2]) - cy;
    mole = dy > 30 * s ? 'chin' : dx < 0 ? 'left-cheek' : 'right-cheek';
  }
  const scarHit = svg.match(/<line x1="([-\d.]+)"[^>]*stroke="#b07a6a"/);
  const scar = !scarHit ? 'none' : Number(scarHit[1]) - cx < 0 ? 'left-brow' : 'right-brow';
  // The parting is the only vertical line stroked in skin tone.
  const vertical = [...svg.matchAll(/<line x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)" y2="[-\d.]+" stroke="#[0-9a-f]{6}"/g)]
    .filter((m) => m[1] === m[2]);
  if (vertical.length !== 1) throw new Error(`expected exactly one parting line, saw ${vertical.length}`);
  const partDx = Number(vertical[0][1]) - cx;
  const parting = Math.abs(partDx) < 1e-9 ? 'centre' : partDx < 0 ? 'left' : 'right';
  return { mole, scar, parting };
}

const sameFace = (a: RenderedFace, b: RenderedFace) => a.mole === b.mole && a.scar === b.scar && a.parting === b.parting;
const faceDiffer = (a: RenderedFace, b: RenderedFace) =>
  (a.mole !== b.mole ? 1 : 0) + (a.scar !== b.scar ? 1 : 0) + (a.parting !== b.parting ? 1 : 0);

defineChallengeTests({
  slot: 10,
  key: 'doll-number-six',
  title: 'The Sitter',
  tier: 'medium',
  basePoints: 150,
  attributionEnabled: false,
  customTests: () => {
    describe('Q10 image comparison', () => {
      it('has exactly one matching photograph and each decoy differs by one mark', async () => {
        for (let i = 0; i < 20; i++) {
          const { instance } = await generateChallengeForParticipant(ctx(25_115_000 + i), 10);
          const priv = instance.privateData as Q10Private;
          const matches = priv.entries.filter((e) => sameMarks(e.marks, priv.doll));
          expect(matches).toHaveLength(1);
          expect(matches[0].file).toBe(priv.answer);
          for (const e of priv.entries) if (e !== matches[0]) expect(marksDiffer(e.marks, priv.doll)).toBe(1);
          expect(new Set(priv.entries.map((e) => e.file)).size).toBe(6);
          expect(priv.entries.some((e) => e.register === 71)).toBe(false);
        }
      });

      it('keeps the answer out of page text and in the register image only', async () => {
        const { instance } = await generateChallengeForParticipant(ctx(25_115_003), 10);
        const priv = instance.privateData as Q10Private;
        expect(JSON.stringify(instance.publicData)).not.toContain(priv.answer);
        const register = (await q10.artifact!(instance as any, 'register.svg'))!;
        const doll = (await q10.artifact!(instance as any, 'doll.svg'))!;
        expect(String(register.body)).toContain(priv.answer);
        expect(String(doll.body)).not.toContain('MP-78');
        expect(await q10.artifact!(instance as any, 'other.svg')).toBeNull();
      });

      it('served photographs match by geometry: one register face carries the doll marks', async () => {
        for (const roll of [25_115_007, 25_115_044, 25_115_099]) {
          const { instance } = await generateChallengeForParticipant(ctx(roll), 10);
          const priv = instance.privateData as Q10Private;
          const doll = readFace(String((await q10.artifact!(instance as any, 'doll.svg'))!.body), 310, 250, 2.2);
          // Doll draws at 2.2x, register cells at 1.15x and in a grid: parse both.
          const reg = String((await q10.artifact!(instance as any, 'register.svg'))!.body);
          const starts = [...reg.matchAll(/<g><rect x="(\d+)" y="(\d+)" width="270"/g)];
          expect(starts).toHaveLength(6);
          const cells = starts.map((m, i) => ({
            face: readFace(reg.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : reg.length), Number(m[1]) + 135, Number(m[2]) + 118, 1.15),
            file: reg.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : reg.length).match(/font-weight="bold"[^>]*>([^<]+)<\/text>/)?.[1],
          }));
          const matches = cells.filter((c) => sameFace(c.face, doll));
          expect(matches).toHaveLength(1);
          expect(matches[0].file).toBe(priv.answer);
          for (const c of cells) if (c !== matches[0]) expect(faceDiffer(c.face, doll)).toBe(1);
        }
      });

      it('personalises the answer', async () => {
        const answers = new Set<string>();
        for (let i = 0; i < 10; i++) {
          const { instance } = await generateChallengeForParticipant(ctx(25_115_000 + i), 10);
          answers.add((instance.privateData as Q10Private).answer);
        }
        expect(answers.size).toBeGreaterThan(8);
      });
    });
  },
});
