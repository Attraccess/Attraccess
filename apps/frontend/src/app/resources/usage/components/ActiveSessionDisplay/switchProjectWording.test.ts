import { describe, expect, it } from 'vitest';
import en from './switchProject/en.json';
import de from './switchProject/de.json';
import summaryEn from '../../../../billing/sessionSummary/en.json';
import summaryDe from '../../../../billing/sessionSummary/de.json';
import historyEn from '../HistoryTable/utils/translations/en.json';
import historyDe from '../HistoryTable/utils/translations/de.json';
import continuationEn from '../ContinuationLabel/en.json';
import continuationDe from '../ContinuationLabel/de.json';
import liveEn from '../../../details/resourceBillingInfo/metering/en.json';
import liveDe from '../../../details/resourceBillingInfo/metering/de.json';
import drawerEn from '../UsageNotesModal/translations/en';
import drawerDe from '../UsageNotesModal/translations/de';
import projectsSelectEn from '../../../../../components/projectsSelect/translations/en.json';
import projectsSelectDe from '../../../../../components/projectsSelect/translations/de.json';

// One switch is one action and one result, wherever it shows; the reader says the same.
describe.each([
  ['en', en, summaryEn, historyEn, drawerEn, projectsSelectEn, { move: /^Move\b/, split: /^Split\b/ }],
  ['de', de, summaryDe, historyDe, drawerDe, projectsSelectDe, { move: /\bumbuchen$/, split: /\baufteilen$/ }],
])('the wording of a project change (%s)', (_language, texts, summary, history, drawer, projectsSelect, verbs) => {
  it('names the action the same on the session and in the dialog title', () => {
    expect(texts.dialog.title).toBe(texts.change);
  });

  it('offers both ways of changing the project, each with its own confirm button', () => {
    expect(Object.keys(texts.mode.options)).toEqual(['whole-session', 'split']);
    expect(Object.keys(texts.dialog.confirm)).toEqual(['whole-session', 'split']);
  });

  // The whole session is moved to the other project, not swapped for another session.
  it('says what each confirm button does to the session', () => {
    expect(texts.dialog.confirm['whole-session']).toMatch(verbs.move);
    expect(texts.dialog.confirm.split).toMatch(verbs.split);
  });

  it('names the result the same in the notice and in the charge popup', () => {
    expect(summary.part.title).toBe(texts.success.title);
  });

  it('names a session without a project the same when switching and in the history', () => {
    expect(history.rows.machine.project.unassigned).toBe(texts.noProject);
  });

  // The usage drawer shows and picks the project with these labels; the reader says the same.
  it('names a session without a project the same in the usage drawer and the project picker', () => {
    expect(drawer.unassignedProject).toBe(texts.noProject);
    expect(projectsSelect.unassigned).toBe(texts.noProject);
  });
});

// The running record of a continuation starts at the last split. A whole move is a project change too, but leaves
// that time as it is, so nothing that counts from it may speak of the last project change.
// Only a split ends a part and bills it; a whole move does not, so the charge popup speaks of splits too.
describe.each([
  ['en', continuationEn, liveEn, summaryEn, /split/i],
  ['de', continuationDe, liveDe, summaryDe, /Aufteilung/],
])('the wording of what starts at the last split (%s)', (_language, continuation, billing, summary, split) => {
  const { partTime, partEstimate, partEstimateNote } = billing.live;

  it.each([
    ['the history label', continuation.continuation],
    ['the running time', partTime],
    ['the estimate', partEstimate],
    ['the note below the estimate', partEstimateNote],
    ['the total of all parts', summary.allParts],
    ['the charge of the part that ended', summary.part.total],
    ['the note that the session continued', summary.part.continues],
  ])('names the split in %s', (_name, text) => {
    expect(text).toMatch(split);
    expect(text).not.toMatch(/project change|Projektwechsel|\bWechsel/i);
  });
});
