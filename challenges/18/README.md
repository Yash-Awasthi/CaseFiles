# Q18 — For You

| | |
|---|---|
| Slot | 18 of 30 |
| Tier | medium |
| Base points | 200 |
| Answer personalisation | derived from the player (no shuffled pool) |
| Module | `challenges/18/index.ts` |

## Mechanic and design intent

Q18 — For You

A voicemail arrives on the investigation line. Nobody speaks: the caller keyed
the message in Morse over a hissing line, and the message names the owner this
player uncovered at Q11. Someone knows what you found. The phrase is the answer.

Artifact (served by /{event}/evidence/18/voicemail.wav): 8 kHz mono WAV with
line noise, the phrase keyed at 1 kHz, and a quiet 440 Hz carrier keyed
"NAMES REMAIN" on repeat. The page offers a spectrogram view of the same file.
Personalized: template, keying speed and noise from ctx.rng; the name comes from
this player's own Q11 answer. The phrase never appears in page text or data.

Q29 contribution: the carrier spells NAMES REMAIN, one doctrine line.
Mutable: no

## Hint ladder

1. Nobody speaks. The pattern of long and short beeps is the message — an old code for sending letters over a wire.

2. Decode the 1 kHz beeps as Morse code (the spectrogram shows them as dots and dashes). Ignore the quiet 440 Hz tone. Submit the decoded words.

Hints halve the slot's score once, whatever the number revealed (`src/lib/scoring/calculate.ts`).

## Deterministic path

There is no guessing here: one answer follows from the material, and the same inputs
always give the same answer (red-herring budget, `plan.md` M5.4).

- **Answer source**: derived from this player's own inputs (roll number / codename), so it is computable from the evidence the page ships
- **Feeder slots** (this player's own earlier instance, read through `ctx.related`): Q11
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

- `tests/unit/assets-pipeline.test.ts`
- `tests/unit/q18.test.ts`
- `tests/unit/readiness-a11y-walk.test.ts`
- `tests/unit/readiness-rehearsal.test.ts`
- `tests/unit/readiness-voices.test.ts`
- `tests/unit/slot-a11y.test.ts`
- `tests/unit/slot-reachability.test.ts`

Determinism is covered by `tests/unit/artefact-determinism.test.ts` for the slots
that build artefacts, and by the seeded generation path for the rest.
