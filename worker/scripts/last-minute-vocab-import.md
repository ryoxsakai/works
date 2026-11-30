# 医学部入試直前語彙テスト: private D1 staging

Nothing in the public branch or Pages build contains round text, answers, or source
documents. The Word II GET route reads ready rows using an existing Works browser
session and returns them with `Cache-Control: private, no-store`.

1. Prepare a UTF-8 JSON array of the reviewed rounds 01–20, stored outside any
   repository or build directory. Each item has `book: "last-minute-vocab"`, a
   two-character `range`, a 20-entry ordered `items` array, and eight distinct
   `bank` entries `{label, text}` in A–H order. Item keys besides `number`,
   `kind` and `answer` are: `before/focus/after` for gloss (1–4),
   `sentence/prompt` for idiom (5–8), `term` for medical (9–16), and
   `first/second` for pair (17–20). Use `[[a]]` for a uppercase or lowercase initial-letter
   blank and an optional `note` for the answer page.
2. In a private working directory with `umask 077`, run
   `node /path/to/worker/scripts/last-minute-vocab-import.mjs stage <private-rounds.json> > stage.sql`.
   Use the same command with `check` and `publish` to generate their SQL files.
   Do not print, commit, or attach generated SQL.
3. Apply migration `0008_fixed_last_minute_vocab_tests.sql` to the intended D1
   database before deploying the route, and stage using `stage.sql`. The existing
   `fixed_word2_tests` table is untouched. Stage is repeatable, and published
   rounds are never overwritten by it. A partially completed stage cannot serve
   the new data.
4. Verify `check.sql` reports `total=20, matched=20, ready=0` for a first
   publication; independently reconcile the reviewed per-round payloads before
   publishing. A mixed or stale stage should not be published. Run `publish.sql`
   only after review: one update flips all matching unready rounds together and
   refuses to publish an incomplete data set. Verify
   `total=20, matched=20, ready=20`, first and last authenticated routes, and
   no changes to the original fixed test counts. A repeat run against the same
   files does not change the data. Revising a published round is a separate,
   explicitly reviewed change, not a stage retry.

## Revising Q17–20 from two to three sentences

Use the exact original reviewed JSON imported into production (not a subsequent
export with different property ordering) and the revised reviewed JSON, both
outside the checkout. Each revised Q17–20 adds `third` with one case-retaining
initial marker, `senses` with the three corresponding concise Japanese meanings
(in sentence order), and optionally `thirdNote`. No previous fields may change.

Generate `pair-check.sql` and `pair-apply.sql` privately with
`node worker/scripts/last-minute-vocab-revise-pairs.mjs check|apply ORIGINAL_JSON REVISED_JSON`.
Check that production reports `total=20, ready=20, old_matches=20, new_matches=0`.
The apply command is one guarded SQLite statement, checks all 20 old hashes in
the same statement, and patches only the four pair objects per round. If the
first check reports a mixed/mismatched version, stop and reconcile; do not apply.
Verify `total=20, ready=20, old_matches=0, new_matches=20` afterward, then
verify authenticated GET and A4 preview samples. Applying the same revision
again does nothing. Deploy the compatible renderer/validator before changing data.
