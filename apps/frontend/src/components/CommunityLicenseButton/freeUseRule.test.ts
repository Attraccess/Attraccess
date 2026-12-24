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
  paid: {
    'wizard summary': wizard.community.summary.commercial,
    'settings dialog': dialog.modal.commercialNotice,
  },
});

/** LICENSE.md, section 2.1: only private hobby use and non-profits with legal proof are free, whatever the purpose. */
describe.each([
  {
    language: 'English',
    texts: textsOf(wizardEn, dialogEn, refusalEn, donationEn),
    hobby: /\bprivate(ly)?\b.*\bhobby\b/,
    proof: /non-profit organizations? (that can legally prove|with legal proof)/,
    purpose: /education|research/i,
  },
  {
    language: 'German',
    texts: textsOf(wizardDe, dialogDe, refusalDe, donationDe),
    hobby: /privat.*Hobby/,
    proof: /nachweislich gemeinnützige|gemeinnützige Organisation.*(rechtlich nachweisen k|mit rechtlichem Nachweis)/,
    purpose: /Bildung|Forschung/i,
  },
])('who may use Attraccess for free, in $language', ({ texts, hobby, proof, purpose }) => {
  it.each(Object.entries(texts.free))('%s: private hobby use or a proven non-profit, no other purpose', (_, text) => {
    expect(text).toMatch(hobby);
    expect(text).toMatch(proof);
    expect(text).not.toMatch(purpose);
  });

  it.each(Object.entries(texts.paid))('%s: education and research are not free by themselves', (_, text) => {
    expect(text).toMatch(purpose);
  });
});
