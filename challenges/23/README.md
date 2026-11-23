# Q23 — Mira's Last Recording

| | |
|---|---|
| Slot | 23 of 30 |
| Tier | hard |
| Base points | 250 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/23/index.ts` |

## Mechanic and design intent

Q23 — Mira's Last Recording

A damaged tape recovered from Mira's effects. Played back it is hiss, rumble and
muffled fragments. Mira did not trust saying it aloud: she wrote it into the
recording's spectrum, where a spectrogram shows "DANIEL" and a deposit box number.

Artifact (served by /{event}/evidence/23/mira-recording-2015-05.wav): 8 kHz mono
WAV, 45 s. The text sits between 3.0 and 3.8 kHz starting near 0:34. The page has
no spectrogram tool; players bring their own (Audacity, Sonic Visualiser).
Personalized: box number, noise and burst timing from ctx.rng.
Answer: the box number. The name alone is guessable from the story, so the
question asks for what only the audio holds.

Q29 contribution: none
Mutable: no

## Hint ladder

1. Nothing useful is audible. Mira hid it where ears do not look — view the frequencies over time instead of listening.

2. Open the WAV in Audacity (track menu → Spectrogram) or Sonic Visualiser and look at the upper band, above 3 kHz, from about 0:34.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): none — the slot is self-contained
- **Randomness**: only the seeded generator from `challengeSeed`; no clock, no `Math.random`, no network (`tests/unit/artefact-determinism.test.ts`).
- **Artifacts**: 1 generated file(s), byte-identical for the same inputs.

If a player could only reach the answer by guessing, that would be recorded here
and fixed — the README changes with the module.

## Answer handling

Accepted and rejected spellings are pinned in `tests/unit/answer-fixtures.test.ts`:
case and surrounding whitespace are ignored, Devanagari digits are folded to ASCII,
and separators are preserved — so a date must still carry its dashes. Anything the
validator strips (for example an `id:` prefix) must leave no trailing text.

## Verification

- `tests/unit/artefact-determinism.test.ts`
- `tests/unit/artifact-cache.test.ts`
- `tests/unit/continuity.test.ts`
- `tests/unit/q23.test.ts`
- `tests/unit/readiness-a11y-walk.test.ts`
- `tests/unit/readiness-voices.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.
