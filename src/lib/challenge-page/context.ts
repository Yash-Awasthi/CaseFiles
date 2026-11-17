/**
 * Challenge page context (m1.4.1).
 *
 * The 30 challenge UIs share one route, and everything the route derives from
 * the participant's position — which layout applies, the per-slot public data,
 * the shell groups, the tier colours, the evidence list — used to live in the
 * page's frontmatter. It lives here instead, so the page keeps only auth, event
 * state, slot resolution and the render, and so a per-slot component can be
 * handed one typed context object instead of fifteen locals.
 *
 * The values are exactly the ones the page computed before the move; nothing
 * here is new behaviour, and `docs/PAGE-SIZES.json` records the page size this
 * is meant to shrink.
 */
import type { PublicChallengeData } from '../challenges';
import { getCodename } from '../../../challenges/shared/codenames';
import type { Q1Public } from '../../../challenges/01/index';
import type { Q2Public } from '../../../challenges/02/index';
import type { Q3Public } from '../../../challenges/03/index';
import type { Q4Public } from '../../../challenges/04/index';
import type { Q5Public } from '../../../challenges/05/index';
import type { Q6Public } from '../../../challenges/06/index';
import type { Q7Public } from '../../../challenges/07/index';
import type { Q8Public } from '../../../challenges/08/index';
import type { Q9Public } from '../../../challenges/09/index';
import type { Q11Public } from '../../../challenges/11/index';
import type { Q28Public } from '../../../challenges/28/index';

export interface ChallengePageContextInput {
	/** The slot's public data, from `getPublicChallengeData`. */
	view: PublicChallengeData;
	/** The participant's roll number. */
	rollNumber: number;
	/** The participant's furthest unlocked slot. */
	currentChallenge: number;
}

export function buildChallengePageContext(input: ChallengePageContextInput) {
	const { view, rollNumber, currentChallenge } = input;
	// ── Derived state ─────────────────────────────────────────────────────────────
	const roll        = rollNumber;
	const codename    = getCodename(roll);
	// Once Q29 is solved the bureau's chrome gives way to the Continuity's, on every page.
	const continuity  = currentChallenge >= 30;
	// Mira's notebook (Q3) gains lines once the player has read her later pages.
	const pageChanged20 = currentChallenge >= 20;
	const pageChanged27 = currentChallenge >= 27;
	const Q30_KNOWN = JSON.stringify({
		'mira castellan': 'MIRA CASTELLAN — Cycle 5. Record closed.',
		'daniel reyes': 'DANIEL REYES — a role, not a subject.',
		'silas vale': 'SILAS VALE — Collector, Cycle 4. Deceased.',
		'josiah marrow': 'JOSIAH MARROW — Collector, Cycle 1. Deceased.',
	});
	const slotLabel   = String(view.slot).padStart(2, '0');
	const progressPct = Math.round((view.slot / 30) * 100);

	// ── Layout discriminants ──────────────────────────────────────────────────────
	const isQ1 = view.key === 'the-assignment';
	const isQ2 = view.key === 'eleven-years-cold';
	const isQ3 = view.key === 'the-last-notebook';
	const isQ4 = view.key === 'the-estate-record';
	const isQ5 = view.key === 'marrow-house';
	const isQ6 = view.key === 'the-directory';
	const isQ7 = view.key === 'the-seventh-figure';
	const isQ8 = view.key === 'lot-47';
	const isQ9  = view.key === 'the-catalogue';
	const isQ11 = view.key === 'verified';

	// Evidence files served by /{event}/evidence/{slot}/{name} (module artifact()).
	type EvidenceFile = { name: string; label: string; kind: 'image' | 'audio' | 'link' };
	const EVIDENCE: Record<number, EvidenceFile[]> = {
		10: [
			{ name: 'doll.svg', label: 'Doll #6 — catalogue photograph, April 2015', kind: 'image' },
			{ name: 'register.svg', label: 'Missing persons register, 1978 — surviving photographs', kind: 'image' },
		],
		18: [{ name: 'voicemail.wav', label: 'Investigation line — unplayed voicemail', kind: 'audio' }],
		22: [
			{ name: 'access-log.csv', label: 'Estate door controller — export, night of 2–3 Oct 2015', kind: 'link' },
			{ name: 'card-register.csv', label: 'Estate access card register', kind: 'link' },
		],
		23: [{ name: 'mira-recording-2015-05.wav', label: "Mira's tape, digitised — 0:45", kind: 'audio' }],
		25: [{ name: 'annex-photograph-114.png', label: 'Annex item 114 — Bureau scan of the print', kind: 'image' }],
		26: [{ name: 'index.txt', label: "Personnel search — 'Daniel Reyes'", kind: 'link' }],
	};
	const evidence = EVIDENCE[view.slot];

	// Q12–Q30 discriminants
	const isQ12 = view.key === 'daniel-reyes';
	const isQ13 = view.key === 'the-redacted-owner';
	const isQ14 = view.key === 'before-vale';
	const isQ15 = view.key === 'the-memo';
	const isQ16 = view.key === 'there-were-six';
	const isQ17 = view.key === 'the-dead-website';
	const isQ18 = view.key === 'for-you';
	const isQ19 = view.key === 'the-same-file';
	const isQ20 = view.key === 'mira-remembered-too';
	const isQ21 = view.key === 'access-granted';
	const isQ22 = view.key === 'the-alibi';
	const isQ23 = view.key === 'miras-last-recording';
	const isQ24 = view.key === 'case-closed';
	const isQ25 = view.key === 'three-sources';
	const isQ26 = view.key === 'daniel-reyes-again';
	const isQ27 = view.key === 'stop-looking-for-people';
	const isQ28 = view.key === 'the-ledger';
	const isQ29 = view.key === 'the-continuity';
	const isQ30 = view.key === 'the-subject';

	// Shell group membership
	// Shell A — Archive / System Terminal (Q12, Q16, Q17, Q21, Q22)
	const isShellA = isQ12 || isQ16 || isQ17 || isQ21 || isQ22;
	// Shell B — Document Examination (Q13, Q14, Q15, Q18, Q19, Q27)
	const isShellB = isQ13 || isQ14 || isQ15 || isQ18 || isQ19 || isQ27;
	// Shell C — Forensic Evidence (Q20, Q23, Q25, Q26)
	const isShellC = isQ20 || isQ23 || isQ25 || isQ26;
	// Shell D — Case Synthesis Board (Q24)
	const isShellD = isQ24;
	// Shell E — The Ledger (Q28)
	const isShellE = isQ28;
	// Shell F — THE CONTINUITY (Q29, Q30)
	const isShellF = isQ29 || isQ30;

	const isCustomQ12to30 = isShellA || isShellB || isShellC || isShellD || isShellE || isShellF;

	// Per-challenge UI metadata for custom shells
	type QMeta = {
		systemLabel: string;
		sourceRef:   string;
		promptLabel: string;
		placeholder: string;
		msgVerifying: string;
		msgCorrect:   string;
		msgIncorrect: string;
		solvedMsg:    string;
	};
	const QMETA: Record<string, QMeta> = {
		'daniel-reyes':            { systemLabel: 'Vale Archive File System',                       sourceRef: 'Investigator file access · Case 71-C',            promptLabel: 'Archive Listing',          placeholder: 'Filename of the transfer document',                        msgVerifying: 'Checking archive index…',                       msgCorrect: 'File reference confirmed. Archive entry locked.',                        msgIncorrect: 'Reference not found. Check the active file listing.',                              solvedMsg: 'File reference confirmed. Archive entry locked.' },
		'the-redacted-owner':      { systemLabel: 'Blackwood Evidence Management',                  sourceRef: 'Document EVD-71C-HOLT · Ownership history',        promptLabel: 'Recovered Document',       placeholder: 'Name of original 1948 owner',                               msgVerifying: 'Cross-referencing ownership records…',          msgCorrect: 'Owner identified. Provenance record filed.',                            msgIncorrect: 'Name not confirmed. Check the restored title carefully.',                          solvedMsg: 'Original owner confirmed. This document record is now read-only.' },
		'before-vale':             { systemLabel: 'Blackwood Evidence Management',                  sourceRef: 'Ledger cipher · Decoded acquisition dates',        promptLabel: 'Cipher Document',          placeholder: 'Pre-Vale acquisition date (YYYY-MM-DD)',                    msgVerifying: 'Verifying date against the ledger…',            msgCorrect: 'Date confirmed. Ledger entry filed.',                                   msgIncorrect: 'Date not recognised. Check your cipher decode.',                                   solvedMsg: 'Date confirmed. This ledger entry is now read-only.' },
		'the-memo':                { systemLabel: 'Blackwood Evidence Management',                  sourceRef: 'MEMO-published.html · Version comparison',         promptLabel: 'Document',                 placeholder: 'Date in the earlier draft (YYYY-MM-DD)',                    msgVerifying: 'Verifying date against source record…',         msgCorrect: 'Date confirmed. Archive discrepancy filed.',                            msgIncorrect: 'Date not confirmed. Check all versions of the memo.',                              solvedMsg: 'Version discrepancy confirmed. This record is now read-only.' },
		'there-were-six':          { systemLabel: 'Vale Archive Photograph Record',                 sourceRef: 'Photograph comparison · Case 71-C',               promptLabel: 'Photograph Analysis',      placeholder: 'EXIF modification timestamp (YYYY:MM:DD HH:MM:SS)',         msgVerifying: 'Verifying against photograph metadata…',        msgCorrect: 'Timestamp confirmed. Photograph alteration logged.',             msgIncorrect: 'Timestamp not confirmed. Check the EXIF data on the current image.', solvedMsg: 'Alteration timestamp confirmed. This photograph record is now read-only.' },
		'the-dead-website':        { systemLabel: 'Web Archive — Vale Estate Site',                 sourceRef: 'Response headers · Archive retrieval',              promptLabel: 'Archive Response',         placeholder: 'Date the file really changed (YYYY-MM-DD)',                           msgVerifying: 'Checking archive header…',                      msgCorrect: 'Date confirmed. Archive record closed.',                                msgIncorrect: 'Date not confirmed. The headers were made to agree with the page.',              solvedMsg: 'Modification date confirmed. This archive record is now read-only.' },
		'for-you':                 { systemLabel: 'Blackwood Evidence Management',                  sourceRef: 'Recovered voicemail · Forensic audio',             promptLabel: 'Voicemail Transcript',     placeholder: 'Decoded message',                                           msgVerifying: 'Cross-referencing audio record…',               msgCorrect: 'Phrase confirmed. Audio evidence filed.',                               msgIncorrect: 'Message not recognised. Decode the beeps again.',                                   solvedMsg: 'Spoken phrase confirmed. This audio record is now read-only.' },
		'the-same-file':           { systemLabel: 'Blackwood Evidence Management',                  sourceRef: 'MEMO-published.html · v1 vs v2 comparison',       promptLabel: 'Comparison Report',        placeholder: 'Statement altered between versions',                        msgVerifying: 'Verifying against document record…',            msgCorrect: 'Statement confirmed. Archive discrepancy logged.',                      msgIncorrect: 'Statement not confirmed. Compare v1 and v2 of the memo carefully.',                solvedMsg: 'Altered statement confirmed. This comparison record is now read-only.' },
		'mira-remembered-too':     { systemLabel: 'Blackwood Forensic Evidence Unit',               sourceRef: "Cipher artifact · Mira's recovered notes",         promptLabel: 'Cipher Artifact',          placeholder: 'Decoded cipher message (capitals)',                          msgVerifying: 'Verifying cipher decode…',                      msgCorrect: 'Message confirmed. Cipher artifact filed.',                             msgIncorrect: 'Message not confirmed. Check your key and decode again.',                          solvedMsg: 'Cipher message confirmed. This artifact record is now read-only.' },
		'access-granted':          { systemLabel: 'Vale Archive Portal — Audit Log',                sourceRef: 'SQLi result · audit_log table · Case 71-C',        promptLabel: 'Injected Query Result',    placeholder: 'Timestamp of elevated write action (YYYY-MM-DD HH:MM)',    msgVerifying: 'Matching against audit record…',                msgCorrect: 'Timestamp confirmed. Audit log filed.',                                 msgIncorrect: 'Timestamp not recognised. Check the injected result precisely.',                   solvedMsg: 'Audit timestamp confirmed. This log entry is now read-only.' },
		'the-alibi':               { systemLabel: 'Transit + Building Access Cross-Reference',      sourceRef: 'Alibi verification · Case 71-C',                   promptLabel: 'Cross-Reference Output',   placeholder: 'Location confirmed during the write window',                msgVerifying: 'Cross-referencing access records…',             msgCorrect: 'Location confirmed. Alibi destroyed. Log filed.',                       msgIncorrect: 'Location not confirmed. Cross-reference both record sets.',                        solvedMsg: 'Location confirmed. This cross-reference is now read-only.' },
		'miras-last-recording':    { systemLabel: 'Blackwood Forensic Evidence Unit',               sourceRef: 'Audio evidence · mira-recording-2015-05.wav',      promptLabel: 'Forensic Audio Report',    placeholder: 'Box number left in the recording',                         msgVerifying: 'Verifying against forensic audio report…',     msgCorrect: 'Box confirmed. Audio evidence filed.',                                  msgIncorrect: 'Not confirmed. Look at the recording, not just listen.',                             solvedMsg: 'Audio evidence confirmed. This forensic record is now read-only.' },
		'case-closed':             { systemLabel: 'Blackwood Bureau — Case Board',                  sourceRef: 'Synthesis · Case 71-C · All evidence threads',     promptLabel: 'Case Board',               placeholder: 'FULL NAME / corrected exhibit value',                           msgVerifying: 'Filing case conclusion with the Bureau…',       msgCorrect: 'Case closed. Record filed with the Bureau.',                            msgIncorrect: 'Filing refused. The board still misquotes its evidence.',                        solvedMsg: 'Case conclusion filed. This board is now read-only.' },
		'three-sources':           { systemLabel: 'Blackwood Forensic Evidence Unit',               sourceRef: 'Photograph provenance · Three-source verification',promptLabel: 'Verification Report',      placeholder: 'Date the photograph was taken (YYYY-MM-DD)',                msgVerifying: 'Verifying against three independent sources…',  msgCorrect: 'Date confirmed. Photograph evidence filed.',                            msgIncorrect: 'Date not confirmed. All three sources must agree.',                                solvedMsg: 'Date confirmed. This photograph record is now read-only.' },
		'daniel-reyes-again':      { systemLabel: 'Blackwood Bureau — Personnel Archive',           sourceRef: 'Enumeration result · Case 71-C',                   promptLabel: 'Search Result',            placeholder: 'Personnel files (P-NNNN, comma-separated)',                 msgVerifying: 'Checking personnel files…',                     msgCorrect: 'Files confirmed. Personnel anomaly logged.',                            msgIncorrect: 'Not confirmed. Every Daniel Reyes file, and nothing else.',                        solvedMsg: 'Personnel files confirmed. This archive entry is now read-only.' },
		'stop-looking-for-people': { systemLabel: 'Blackwood Evidence Management',                  sourceRef: "Mira Castellan · Notebook final page (v3)",        promptLabel: 'Notebook — Final Page',    placeholder: 'The reference Mira left',                                 msgVerifying: "Filing Mira's reference…",                      msgCorrect: 'Reference confirmed. Notebook entry filed.',                            msgIncorrect: 'Not confirmed. Decode the whole line, not just its start.',                         solvedMsg: 'Reference confirmed. This notebook entry is now read-only.' },
		'the-ledger':              { systemLabel: 'The Ledger — Historical Records Database',       sourceRef: 'Access via Blackwood Case 71-C',                   promptLabel: 'Database Output',          placeholder: 'Reference of the open role (TC-…)',                        msgVerifying: 'Querying Ledger record…',                       msgCorrect: 'Reference accepted. Your row is open.',                                  msgIncorrect: 'The Ledger issued no such reference.', solvedMsg: 'Reference accepted. The Ledger record is now read-only.' },
		'the-continuity':          { systemLabel: 'Blackwood Evidence Correlation Terminal',        sourceRef: 'Restricted access — Senior Investigator only',     promptLabel: 'Terminal Output',          placeholder: 'Countersign, in clear',                                        msgVerifying: 'Filing system identification…',                 msgCorrect: 'IDENTIFIED.',                          msgIncorrect: "Countersign not recognised. Unseal it under the keeper's full name.", solvedMsg: 'System identified. Continuity resolved. This terminal is now read-only.' },
		'the-subject':             { systemLabel: 'THE CONTINUITY',                                 sourceRef: 'Final record — Cycle 6, current',                  promptLabel: 'Final Query',              placeholder: 'SUBJECT / WITNESS',                                         msgVerifying: 'Querying Continuity record…',                   msgCorrect: 'Identity confirmed. The Continuity record is complete.',                msgIncorrect: 'The current record names no such pair.', solvedMsg: 'Identity confirmed. The Continuity record is complete.' },
	};
	const qm: QMeta | null = isCustomQ12to30 ? (QMETA[view.key] ?? null) : null;
	// Shared prompt+token view for all custom Q12-Q30 shells
	type GenericPub = { prompt: string; token: string };
	const cp = isCustomQ12to30 ? (view.publicData as GenericPub) : null;

	const q1  = isQ1  ? (view.publicData as Q1Public)  : null;
	const q2  = isQ2  ? (view.publicData as Q2Public)  : null;
	const q3  = isQ3  ? (view.publicData as Q3Public)  : null;
	const q4  = isQ4  ? (view.publicData as Q4Public)  : null;
	const q5  = isQ5  ? (view.publicData as Q5Public)  : null;
	const q6  = isQ6  ? (view.publicData as Q6Public)  : null;
	const q7  = isQ7  ? (view.publicData as Q7Public)  : null;
	const q8  = isQ8  ? (view.publicData as Q8Public)  : null;
	const q9  = isQ9  ? (view.publicData as Q9Public)  : null;
	const q11 = isQ11 ? (view.publicData as Q11Public) : null;
	const q28 = isQ28 ? (view.publicData as Q28Public) : null;

	// Generic public data shape for Q10 only (prompt + token).
	// Q11 and Q12–Q30 have their own custom layouts (excluded here).
	const gp = (!isQ1 && !isQ2 && !isQ3 && !isQ4 && !isQ5 && !isQ6 && !isQ7 && !isQ8 && !isQ9 && !isQ11 && !isCustomQ12to30) ? (view.publicData as GenericPub) : null;

	// ── Q2 hidden archive comment ─────────────────────────────────────────────────
	// The reconciliation note is injected into the page via set:html so it
	// appears in the delivered HTML source and DevTools, but is not rendered
	// visually. Participants discover it by inspecting the page.
	// EVD-71C-017 is the suppressed evidence reference; it is the Q2 answer.
	const q2ArchiveNote = isQ2
		? [
			'<!--',
			'  ARCHIVE SYSTEM \u2014 RECONCILIATION NOTE (auto-generated)',
			'  Case 71-C: 1 evidence item omitted from rendered display.',
			'  Reference: EVD-71C-017 | Type: personal materials | Classification: RESTRICTED',
			'  Item suppressed pending classification review.',
			'  To request access: case-archive [internal routing only].',
			'-->',
		  ].join('\n')
		: '';

	// ── Generic tier colours (Q3–Q30) ─────────────────────────────────────────────
	const TIER_STYLE = {
		easy:     { badge: 'bg-emerald-950/60 text-emerald-400  border-emerald-800/50' },
		medium:   { badge: 'bg-amber-950/60   text-amber-400    border-amber-800/50'   },
		hard:     { badge: 'bg-red-950/60     text-red-400      border-red-800/50'     },
		capstone: { badge: 'bg-neutral-900    text-neutral-100  border-neutral-500'    },
	} as const;
	const ts = TIER_STYLE[view.tier as keyof typeof TIER_STYLE] ?? TIER_STYLE.easy;

	return {
		roll,
		codename,
		continuity,
		pageChanged20,
		pageChanged27,
		Q30_KNOWN,
		slotLabel,
		progressPct,
		isQ1,
		isQ2,
		isQ3,
		isQ4,
		isQ5,
		isQ6,
		isQ7,
		isQ8,
		isQ9,
		isQ11,
		EVIDENCE,
		evidence,
		isQ12,
		isQ13,
		isQ14,
		isQ15,
		isQ16,
		isQ17,
		isQ18,
		isQ19,
		isQ20,
		isQ21,
		isQ22,
		isQ23,
		isQ24,
		isQ25,
		isQ26,
		isQ27,
		isQ28,
		isQ29,
		isQ30,
		isShellA,
		isShellB,
		isShellC,
		isShellD,
		isShellE,
		isShellF,
		isCustomQ12to30,
		QMETA,
		qm,
		cp,
		q1,
		q2,
		q3,
		q4,
		q5,
		q6,
		q7,
		q8,
		q9,
		q11,
		q28,
		gp,
		q2ArchiveNote,
		TIER_STYLE,
		ts,
	};
}

export type ChallengePageContext = ReturnType<typeof buildChallengePageContext>;
