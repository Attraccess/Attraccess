import { describe, expect, it } from 'vitest';
import wizardEn from '../../app/first-time-setup/steps/LicenseStep/en.json';
import wizardDe from '../../app/first-time-setup/steps/LicenseStep/de.json';
import donationEn from '../DonationPrompt/en.json';
import donationDe from '../DonationPrompt/de.json';
import refusalEn from '../licenseRefusal/translations/en.json';
import refusalDe from '../licenseRefusal/translations/de.json';
import dialogEn from './en.json';
import dialogDe from './de.json';

const textsOf = (
  wizard: typeof wizardEn,
  dialog: typeof dialogEn,
  refusal: typeof refusalEn,
  donation: typeof donationEn,
) => ({
  free: {
    'wizard question': wizard.use.question,
    'wizard summary': wizard.community.summary.free,
    'settings dialog': dialog.modal.question,
    'refused action': refusal.LICENSE_KEY_NOT_CONFIGURED.admin,
    'refused page': refusal.page.LICENSE_KEY_NOT_CONFIGURED.admin,
    'donation prompt': donation.subtitle,
  },
  larger: {
    'wizard summary': wizard.community.summary.size,
    'settings dialog': dialog.modal.commercialNotice,
  },
  evaluation: {
    'wizard summary': wizard.community.summary.trial,
    'settings dialog': dialog.modal.commercialNotice,
  },
  paid: {
    'wizard summary': wizard.community.summary.commercial,
    'settings dialog': dialog.modal.commercialNotice,
  },
});

/** LICENSE.md, section 2.1: only private hobby use and small non-profits with legal proof are free, whatever the purpose. */
describe.each([
  {
    language: 'English',
    texts: textsOf(wizardEn, dialogEn, refusalEn, donationEn),
    hobby: /\bprivate(ly)?\b.*\bhobby\b/,
    proof: /non-profit organizations? (that can legally prove|with legal proof)/,
    small:
      /\bsmall non-profit|prove its status(,| and) normally has at most 5 employees \(counted as full-time\) and €500,000 total yearly income/,
    larger: /larger non-profits/i,
    oneEvaluation: /\bonce for up to 30 days|one-time 30-day/,
    nonCommercial: / and uses? it for (its|their) own non-commercial purposes/,
    purpose: /education|research/i,
  },
  {
    language: 'German',
    texts: textsOf(wizardDe, dialogDe, refusalDe, donationDe),
    hobby: /privat.*Hobby/,
    proof: /nachweislich gemeinnützige|gemeinnützige Organisation.*(rechtlich nachweisen k|mit rechtlichem Nachweis)/,
    small:
      /\bkleine,? (nachweislich )?gemeinnützige|nachweisen kann(,| und) normalerweise höchstens 5 Beschäftigte \(in Vollzeit gerechnet\) und 500\.000 € Einnahmen im Jahr/,
    larger: /größere gemeinnützige Organisationen/i,
    oneEvaluation: /einmalig bis zu 30 Tage|einmaligen 30-tägigen/,
    nonCommercial: / und (es|Attraccess) für eigene, nicht-kommerzielle Zwecke nutz/,
    purpose: /Bildung|Forschung/i,
  },
])(
  'who may use Attraccess for free, in $language',
  ({ texts, hobby, proof, small, larger, nonCommercial, oneEvaluation, purpose }) => {
    it.each(Object.entries(texts.free))(
      '%s: private hobby use or a small, proven non-profit, no other purpose',
      (_, text) => {
        expect(text).toMatch(hobby);
        expect(text).toMatch(proof);
        expect(text).toMatch(small);
        expect(text).not.toMatch(purpose);
      },
    );

    // Where the user agrees to the terms, the use must be non-commercial and its own too.
    it.each(['wizard summary', 'settings dialog'] as const)('%s: only for its own non-commercial purposes', (place) => {
      expect(texts.free[place]).toMatch(nonCommercial);
    });

    it.each(Object.entries(texts.larger))('%s: larger non-profits need a paid license', (_, text) => {
      expect(text).toMatch(larger);
    });

    it.each(Object.entries(texts.evaluation))('%s: only one evaluation', (_, text) => {
      expect(text).toMatch(oneEvaluation);
    });

    it.each(Object.entries(texts.paid))('%s: education and research are not free by themselves', (_, text) => {
      expect(text).toMatch(purpose);
    });
  },
);
