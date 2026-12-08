# Guideline verification — December 2026

Scope: WHO 2024, USPSTF 2021 and NICE NG209 claims cited on the medication, pregnancy, withdrawal and craving pages.

Method: fetched the official publication/guidance pages with `web_fetch` on 2026-12-07. Where the landing page carried only an overview, the linked full text was read from the publisher's own file (WHO IRIS PDF) rather than a secondary summary.

## WHO — Clinical treatment guideline for tobacco cessation in adults (2024)

- Source: https://www.who.int/publications/i/item/9789240096431
- Landing page: 2 July 2024, 53 pages, ISBN 978-92-4-009643-1. Matches R-014.
- Full text: recommendation 4 recommends varenicline, NRT, bupropion and cytisine as pharmacological options; varenicline, NRT or bupropion are described as first-line, with combination NRT as an option. Cytisine is listed separately because certainty is moderate, not because it is less effective.
- Recommendation 5: bupropion plus NRT or varenicline may be offered.
- E-cigarettes are outside the guideline's scope; the separate WHO position (evidence insufficient to recommend them as cessation aids at population level) is what the site cites.
- Site copy checked: medications pillar, cytisine page, e-cigarette comparison and withdrawal timeline match. R-014's summary was tightened to record the first-line distinction; `lastVerified` set to 2026-12-07.

## NICE NG209

- Source: https://www.nice.org.uk/guidance/ng209
- **Drift found.** The guideline was last reviewed on 04 February 2025. The overview states that NICE reviewed the evidence for cytisinicline (cytisine) and made new and updated recommendations in the stop-smoking interventions section.
- Chapter checked: https://www.nice.org.uk/guidance/ng209/chapter/Treating-tobacco-dependence
  - 1.12.2 makes cytisinicline, NRT (short and long acting), varenicline, bupropion and nicotine-containing e-cigarettes accessible to adults who smoke.
  - 1.12.4: do not offer cytisinicline, varenicline or bupropion to people under 18.
  - 1.12.5: do not offer cytisinicline to people aged 66 and over.
  - 1.12.8: cytisinicline, combination NRT, varenicline and nicotine-containing e-cigarettes are the options more likely to succeed when combined with behavioural support.
- Pregnancy chapter checked: https://www.nice.org.uk/guidance/ng209/chapter/Treating-tobacco-dependence-during-pregnancy-and-in-the-first-year-after-childbirth
  - 1.20.11 remains "Do not offer cytisinicline, varenicline or bupropion during pregnancy or breastfeeding" (2010, amended 2025). The pregnancy page's statement is current; only the drug name has changed to the INN cytisinicline.
- Copy corrected:
  - `/medications/` guideline table now lists cytisinicline and the 18/66 age limits.
  - `/medications/` conclusion no longer says WHO is the only body recommending cytisine.
  - `/comparisons/varenicline-vs-cytisine-vs-bupropion/` now records the February 2025 addition.
  - `/medications/cytisine/` guideline status and safety note now name NICE and the age limits.
  - `/withdrawal/timeline/` cytisine row now names NICE as well as WHO.
- Record corrected: R-012 `mainFindings`, `limitations` and `lastVerified`.

## USPSTF — Tobacco smoking cessation in adults, including pregnant persons (2021)

- Source: https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/tobacco-use-in-adults-and-pregnant-women-counseling-and-interventions
- Final recommendation statement dated 19 January 2021. Grades confirmed: A for behavioural interventions plus FDA-approved pharmacotherapy in non-pregnant adults; A for behavioural interventions in pregnant persons; I for pharmacotherapy in pregnancy; I for e-cigarettes.
- The page now carries an "Update in Progress" note. The draft update summary (https://www.uspreventiveservicestaskforce.org/uspstf/draft-update-summary/tobacco-cessation-adults-interventions) was last updated 17 July 2025 and public comments are closed. No final replacement recommendation has been published, so the 2021 statement remains the citable version.
- No site copy change. Watch item: re-check before the March 2027 review in case the final update publishes.

## Withdrawal and craving pages

- Checked `/withdrawal/timeline/`, `/withdrawal/symptom-checker/`, `/cravings/` and `/craving-sos/`.
- No recommendation-level drift. The pages use the guidelines for support and medication class statements, not for doses or schedules. The only correction was the cytisine row in the withdrawal medication table (NICE added alongside WHO).
- No page was added, removed or rescheduled.

## Files changed in this review

- `src/data/research/R-012.md`
- `src/data/research/R-014.md`
- `src/data/methods/cytisine.md`
- `src/data/comparisons/varenicline-vs-cytisine-vs-bupropion.md`
- `src/pages/medications/index.astro`
- `src/pages/withdrawal/timeline.astro`
- `docs/guideline-review-2026-12.md` (this file)
- `docs/nightly-progress.md`

## N31 follow-up — site-wide NG209 wording (2026-12-08)

- Re-read recommendations 1.12.2, 1.12.4, 1.12.5 and 1.12.8 from the treating chapter fetched on 2026-12-07. These are the source for the wording added to the population, question and quit-smoking pages.
- Added cytisinicline (cytisine), the February 2025 addition and the 18/66 limits wherever a page states NG209's medication options. Left the 1.17.2 relapse-prevention wording unchanged: it still offers only varenicline, NRT or bupropion.
- Files changed: 17 population records, `src/data/question-pages/does-relapse-mean-im-addicted-forever.md`, `src/pages/quit-smoking.astro`.
- No new pages, no pregnancy copy change, no dose or efficacy claims.

Next quarterly review due: March 2027.
