# LLM model test (14 Oct 2026)

**Pick: Opus 5.5 writes CVs (~$0.12 each); Haiku 5.5 ranks jobs (~$0.006 per 32 jobs).**
Script: `scripts/compare_models.py`. Raw results: `data/model-test/`.

## CV tailoring

5 jobs (REA, WEX, TikTok, Blank Theory, Starling). Opus 5.5 at high effort judged each job's CVs blind, 1-10.
Round 2, after the one-page limits (every CV fit on one page).

| Rank | Model | Fit | Truth | Writing | Judge's avg place | $ per CV | Seconds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Opus 5.5, default effort (medium) | 8.2 | 9.8 | 8.0 | 1.2 | 0.12 | 39 |
| 2 | Sonnet 5.5, low effort | 7.8 | 9.0 | 8.0 | 2.8 | 0.02 | 10 |
| 3 | Opus 5.5, low effort | 7.2 | 9.4 | 8.0 | 3.0 | 0.06 | 16 |
| 4 | Haiku 5.5 | 7.2 | 9.2 | 8.0 | 3.0 | ~0.00 | 21 |
| - | Fable 5.1, low effort (round 1 only) | 7.8 | 9.0 | 7.6 | 3.0 of 5 | 0.25 | 38 |

- Truth matters most: Opus medium had 1 overclaim in 5 CVs; Haiku had 5 (it mixed up facts between projects).
- Fable cost the most, broke the rules twice on the first try and placed mid-table, so it was dropped from round 2.

## Job ranking

32 jobs the owner already answered (16 no, 16 yes). AUC = chance a yes job scores above a no job.

| Model | AUC | Avg score, yes | Avg score, no | No jobs still shown | $ per 32 jobs |
| --- | --- | --- | --- | --- | --- |
| Haiku 5.5 | 0.94 (0.97 after a second fix, 0.92 after a third) | 54 | 9 | 3 of 16 | 0.006 |
| Sonnet 5.5, low | 0.93 | 52 | 8 | 3 of 16 | 0.08 |
| Opus 5.5, low | 0.93 | 51 | 8 | 3 of 16 | 0.16 |
| Opus 5.5, medium | 0.93 | 49 | 6 | 2 of 16 | 0.20 |

- All models tie, so the cheapest one wins.
- Before the fix in `rank.brief()` every model scored 0.52-0.77: postings say "citizens only" near the end, past the
  1,500 characters the ranker read. The ranker now also reads short bits around those words.
- The third fix (14 Oct) changed one job's input: LexisNexis now shows "graduate by Feb 2027, no visa
  sponsorship", so it fell 22 -> 12. The other moves are score noise (about ±10 a run).
- 11 of the 16 no jobs are copies of one IBM posting, so this test is small; re-run it as answers grow.

## Cost of the test

About $6: round 1 $3.67, round 2 $1.92, ranking re-runs $0.46.
