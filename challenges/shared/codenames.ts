/**
 * CASE 71-C — Shared codename utility.
 *
 * Each participant receives a unique investigator codename derived
 * deterministically from their roll number. The same formula is used
 * in both Q1 (assignment) and Q30 (final query) to guarantee the answer
 * to both challenges is identical for every participant.
 *
 * Collision properties: pool size 195, more than a typical classroom roster.
 * Larger rosters would share codenames; `pnpm event:create` refuses them.
 */

/**
 * 195 single-word investigator codenames — evocative of cold-case archives,
 * old-world craft, and enduring institutional memory.
 */
export const CODENAME_POOL: readonly string[] = [
  'HARBINGER', 'MERIDIAN', 'SOLSTICE', 'PHANTOM', 'RECKONER',
  'HERALD', 'ARCHIVIST', 'SENTINEL', 'CIPHER', 'WARDEN',
  'VESSEL', 'REMNANT', 'PILGRIM', 'AEGIS', 'COVENANT',
  'SPECTER', 'ARBITER', 'CHRONICLE', 'DOSSIER', 'FATHOM',
  'GALLOWS', 'HALLMARK', 'INQUEST', 'JUNCTION', 'KEYSTONE',
  'LACUNA', 'MARINER', 'NEXUS', 'ORACLE', 'PALLOR',
  'QUORUM', 'REDUX', 'SERRATE', 'TALISMAN', 'UMBRA',
  'VANTAGE', 'WAYPOINT', 'ZENITH', 'ALCOVE', 'BASTION',
  'CASEMENT', 'DREDGE', 'ENCLAVE', 'FERROUS', 'GARNET',
  'HALLOW', 'INKWELL', 'JASPER', 'KINDRED', 'LABYRINTH',
  'MORTAR', 'NIGHTFALL', 'OBSIDIAN', 'PENUMBRA', 'QUARTZ',
  'RELIQUARY', 'SULFUR', 'TINDER', 'UMBER', 'VERDANT',
  'WRAITH', 'YARROW', 'ZEPHYR', 'ARDENT', 'BRIMSTONE',
  'CASKET', 'DOCKET', 'EMBER', 'FALLOW', 'GARNER',
  'HEMLOCK', 'INGRESS', 'JUNCTURE', 'KINSHIP', 'MNEMONIC',
  'NULLITY', 'OBLIQUE', 'PARCEL', 'RAMPART', 'SERAPH',
  'TENDRIL', 'UNISON', 'VELLUM', 'WITHSTAND', 'XERIC',
  'YONDER', 'ZEROTH', 'ANCHOR', 'BELLWETHER', 'CAIRN',
  'DOLMEN', 'EGRESS', 'FLINT', 'GRANITE', 'HAVEN',
  'IRONCLAD', 'JETSAM', 'KESTREL', 'LANTERN', 'MOORINGS',
  'NADIR', 'ORISON', 'PORTENT', 'QUARRY', 'RUNIC',
  'SEXTANT', 'THRESHOLD', 'UNDERTOW', 'VESTIGE', 'WANDERER',
  'XENOLITH', 'YEARBOOK', 'ZODIAC', 'ABACUS', 'BRACE',
  'CORNICE', 'DELTA', 'EPITAPH', 'FERMENT', 'GRADIENT',
  'HARDLINE', 'IMPRINT', 'JOURNAL', 'KEEPSAKE', 'LODESTAR',
  'MAST', 'NOTCH', 'OFFSET', 'PIVOT', 'QUARTER',
  'ROWLOCK', 'SPIRE', 'TRIDENT', 'UPSTREAM', 'VALVE',
  'WINDWARD', 'XYLEM', 'YARDSTICK', 'ALCAZAR', 'BURROW',
  'CRYPT', 'DESOLATE', 'ELEGY', 'FALLOUT', 'GLEAM',
  'HOLLOW', 'IMPOST', 'JOINERY', 'KEYRING', 'LEADEN',
  'MORROW', 'NIGHTWATCH', 'ODEUM', 'PYLON', 'RECESS',
  'SCAFFOLD', 'TORCHBEAM', 'UNREST', 'VERMEIL', 'WHETSTONE',
  'XYSTER', 'YEARNING', 'ABEYANCE', 'BELLMAN', 'CINDER',
  'DOSSIL', 'EIDOLON', 'FOOTPRINT', 'GLOAMING', 'HOLDFAST',
  'ISOBAR', 'JOWL', 'KLAXON', 'LOCKSTEP', 'MEMENTO',
  'NIGHTJAR', 'OUTPOST', 'PARAPET', 'QUIETUS', 'RATCHET',
  'SINEW', 'TILLAGE', 'UPHEAVAL', 'VOTIVE', 'WINDLASS',
  'ZEALOT', 'AFTERGLOW', 'BONFIRE', 'CRESTLINE', 'DOWNFALL',
  'EVENSONG', 'FROSTMARK', 'GRIMOIRE', 'HEADSTONE', 'IRONWOOD',
] as const;

/**
 * Derive a participant's investigator codename from their roll number.
 *
 * Uses a fixed-stride permutation over the full pool (1,000 names, stride 37,
 * coprime with 1,000) so consecutive roll numbers map to non-adjacent codenames
 * and every roll in a 1,000-person roster gets its own name.
 *
 * SAME formula used in Q1 and Q30 — never modify one without the other.
 */
export function getCodename(rollNumber: number): string {
  const stride = 37;
  const idx = ((rollNumber - 1) * stride) % EXTENDED_CODENAMES.length;
  return EXTENDED_CODENAMES[idx];
}

/**
 * All codenames in their permuted order for pool/attribution purposes.
 * Returned as an Array (mutable copy) so callers can sort/modify freely.
 */
export function getAllCodenames(): string[] {
  return Array.from(EXTENDED_CODENAMES);
}

/**
 * Beyond the 195 curated names (roster expansion).
 *
 * A literal 1,000-word list would be 805 words nobody reviews, and a hash of the
 * roll would produce noise. The remainder is composed from a reviewed prefix set
 * and a reviewed suffix set, so every generated name reads like a name
 * ("HOLLOWCROFT", "WINDWARDVANE"), in a deterministic order: the product entries
 * not already curated, prefix-major. The result is exactly 1,000 unique names.
 */
const NAME_PREFIXES = [
  'ASH', 'BRAMBLE', 'CINDER', 'DUSK', 'ELM', 'FEN', 'GLOAM', 'HOLLOW',
  'IRON', 'JUNIPER', 'KILN', 'LANTERN', 'MOSS', 'NIGHT', 'OAK', 'PALE',
  'QUILL', 'RAVEN', 'SALT', 'THORN', 'UMBER', 'VALE', 'WILLOW', 'YEW',
] as const;

const NAME_SUFFIXES = [
  'BANK', 'BROOK', 'CROFT', 'DALE', 'FORD', 'GATE', 'GARTH', 'HEDGE',
  'HOLLOW', 'KEEP', 'LANE', 'LEDGE', 'MARSH', 'MEAD', 'MOOR', 'MOUND',
  'PIKE', 'REACH', 'RIDGE', 'RISE', 'ROW', 'SCAR', 'SHAW', 'SHELF',
  'SLADE', 'STOCK', 'STONE', 'STRAND', 'THWAITE', 'VANE', 'WELL', 'WICK',
  'WOLD', 'WORTH',
] as const;

const GENERATED_NAMES: readonly string[] = NAME_PREFIXES.flatMap((prefix) =>
  NAME_SUFFIXES.map((suffix) => `${prefix}${suffix}`),
).filter((name) => !CODENAME_POOL.includes(name));

/** The full pool: the 195 curated names first, then generated names up to 1,000. */
export const EXTENDED_CODENAMES: readonly string[] = [
  ...CODENAME_POOL,
  ...GENERATED_NAMES.slice(0, 1000 - CODENAME_POOL.length),
];

/** Roster cap. `scripts/create-event.ts` refuses a roster larger than this. */
export const CODENAME_CAPACITY = EXTENDED_CODENAMES.length;
