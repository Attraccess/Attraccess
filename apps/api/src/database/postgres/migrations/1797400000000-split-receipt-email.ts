import { createHash } from 'node:crypto';
import { MigrationInterface, QueryRunner } from 'typeorm';

const TYPE = 'resource-usage-billing-transaction-summary';

// SHA-256 (LF line endings, trimmed) of the receipt bodies this product shipped and no administrator edited:
//  - d320f641…: the baseline seed, which is also the last default of the SQLite track (ATT-1191),
//  - 4a5bf66a…: that body with the display name in the greeting: the end state of PostgresUserNames1796000000000 and
//    the shipped file until this change.
const SHIPPED_BODY_SHA256 = [
  'd320f6411f7fd625e47d116de40934498d9b40fa9e69dd5767113ba516e7c29a',
  '4a5bf66a0b1aa6e86a2968ba9bbc98bff006cdab1643c5a761fcd4c70d700109',
];

/** The default receipt body this migration ships, frozen so later changes to the template file cannot alter it. */
const BODY = `<mj-section background-color="#FFFFFF" padding="32px 20px 8px 20px">
  <mj-column>
    <mj-text padding="0 0 12px 0">{{t 'greeting' 'Hello {name},' name=user.displayName}}</mj-text>
    <mj-text padding="0 0 8px 0">
      {{#if usage.continues}}{{#if usage.hasProject}}{{t 'body_part' 'Part of your session on <strong>{resource}</strong> was charged to the project <strong>{project}</strong>. Your session continues. Here is your receipt for this part:' resource=resource.name project=usage.projectName}}{{else}}{{t 'body_part_no_project' 'Part of your session on <strong>{resource}</strong> was charged without a project. Your session continues. Here is your receipt for this part:' resource=resource.name}}{{/if}}{{else}}{{t 'body' 'Your session on <strong>{resource}</strong> has ended. Here is your receipt:' resource=resource.name}}{{/if}}
    </mj-text>
    <mj-text font-size="14px" color="#4B5563" padding="0 0 4px 0">
      {{t 'start_label' 'Start: {time}' time=usage.startTime}}<br/>
      {{#if usage.continues}}{{t 'part_end_label' 'Charged until: {time}' time=usage.endTime}}{{else}}{{t 'end_label' 'End: {time}' time=usage.endTime}}{{/if}}
      {{#if usage.billingFactor}}<br/>{{t 'billing_factor_applied' 'Applied billing factor: {factor}' factor=usage.billingFactor}}{{/if}}
    </mj-text>
  </mj-column>
</mj-section>
<mj-section background-color="#FFFFFF" padding="0 20px 24px 20px">
  <mj-column>
    <mj-table table-layout="fixed" cellpadding="4px">
      <tr>
        <th align="left" width="36%">{{t 'col_item' 'Item'}}</th>
        <th align="right" width="24%">{{t 'col_qty' 'Qty'}}</th>
        <th align="right" width="22%">{{t 'col_rate' 'Rate'}}</th>
        <th align="right" width="18%" style="white-space:nowrap;">{{t 'col_total' 'Total'}}</th>
      </tr>
      {{#each items}}
      <tr>
        <td style="vertical-align:top;overflow-wrap:anywhere;word-break:break-word;">
          {{#if this.isSessionDuration}}{{t 'item_session_duration' 'Session time'}}
          {{else if this.isOperatingDuration}}{{t 'item_operating_duration' 'Attributable operating time'}}
          {{else if this.isFixedFee}}{{t 'item_fixed_fee' 'Fixed session fee'}}
          {{else if this.isBillingFactor}}{{t 'item_billing_factor' 'Billing factor adjustment'}}
          {{else}}{{this.name}}{{/if}}
          {{#if this.description}}<br/>{{this.description}}{{/if}}{{#if this.isShared}}<br/><strong>{{t 'shared_marker' 'Shared'}}</strong>{{#if this.isSharedMeter}} · {{t 'share_of_meter' '{share} — your share of {total}' share=this.shareQuantity total=this.totalQuantity}}{{else}} · {{t 'share_of_time' '{share} s — your share of {total} s' share=this.shareQuantity total=this.totalQuantity}}{{/if}}{{/if}}
          {{#if this.isSharePending}}<br/>{{t 'meter_share_pending' 'Pending: your share is charged separately once the meter can be read again.'}}{{/if}}{{#if this.isUnavailable}}<br/>{{t 'meter_unavailable' 'Final reading unavailable; no meter charge included.'}}{{/if}}
          {{#if this.isDuration}}<br/>
            {{#if this.hasDuration}}{{t 'duration_measured' 'Measured: {seconds} s' seconds=this.durationSeconds}}<br/>{{/if}}
            {{t 'duration_billed' 'Billed: {minutes} min' minutes=this.quantity}}
          {{/if}}
        </td>
        <td align="right" style="vertical-align:top;overflow-wrap:anywhere;word-break:break-word;">{{#if this.isSharePending}}{{t 'quantity_pending' 'Pending'}}{{else if this.isUnavailable}}{{t 'quantity_unavailable' 'Unavailable'}}{{else if this.isShared}}{{this.shareQuantity}}{{else}}{{this.quantity}}{{/if}}</td>
        <td align="right" style="vertical-align:top;overflow-wrap:anywhere;word-break:break-word;">{{#if this.isSharedOperatingTime}}—{{else if this.isDuration}}{{t 'duration_rate' '{credits} credits/min' credits=this.unitPrice}}{{else}}{{this.unitPrice}}{{/if}}</td>
        <td align="right" style="vertical-align:top;overflow-wrap:anywhere;word-break:break-word;">{{this.total}}</td>
      </tr>
      {{#if this.segments.length}}
      <tr>
        <td colspan="4" style="overflow-wrap:anywhere;word-break:break-word;padding-top:0;">{{#each this.segments}}<div style="font-size:12px;line-height:1.5;color:#4B5563;padding:0 0 4px 0;">{{#if ../isSharedMeter}}{{t 'segment_meter' '{start} – {end}: People: {people}, total {total} ({totalCredits} credits), your share {share} ({shareCredits} credits)' start=this.startedAt end=this.endedAt people=this.participants total=this.totalQuantity totalCredits=this.totalCredits share=this.shareQuantity shareCredits=this.shareCredits}}{{else}}{{t 'segment_time' '{start} – {end}: People: {people}, total {total} s ({totalCredits} credits), your share {share} s ({shareCredits} credits)' start=this.startedAt end=this.endedAt people=this.participants total=this.totalQuantity totalCredits=this.totalCredits share=this.shareQuantity shareCredits=this.shareCredits}}{{/if}}</div>{{/each}}</td>
      </tr>
      {{/if}}
      {{/each}}
      <tr>
        <td colspan="3" align="right"><strong>{{t 'total_credits' 'Total Credits'}}</strong></td>
        <td align="right" style="overflow-wrap:anywhere;word-break:break-word;"><strong>{{totalCredits}}</strong></td>
      </tr>
      <tr>
        <td colspan="3" align="right">{{t 'new_balance' 'New Balance'}}</td>
        <td align="right" style="overflow-wrap:anywhere;word-break:break-word;">{{newBalance}}</td>
      </tr>
    </mj-table>
  </mj-column>
</mj-section>`;

/** What the template context carries from now on, listed in the editor next to the existing variables. */
const NEW_VARIABLES = ['usage.continues', 'usage.hasProject', 'usage.projectName'];

const GERMAN: Array<[string, string]> = [
  [
    'body_part',
    'Ein Abschnitt Ihrer Sitzung auf <strong>{resource}</strong> wurde dem Projekt <strong>{project}</strong> berechnet. Ihre Sitzung läuft weiter. Hier ist Ihr Beleg für diesen Abschnitt:',
  ],
  [
    'body_part_no_project',
    'Ein Abschnitt Ihrer Sitzung auf <strong>{resource}</strong> wurde ohne Projekt berechnet. Ihre Sitzung läuft weiter. Hier ist Ihr Beleg für diesen Abschnitt:',
  ],
  ['part_end_label', 'Abgerechnet bis: {time}'],
];

/**
 * ATT-1456: the receipt of a part charged at a project switch says so and that the session continues. A stored body
 * that is still a shipped default gets the new wording; a body an administrator edited keeps its content. Every
 * install gets the new German texts and the new variables, so an edited body can adopt them.
 */
export class SplitReceiptEmail1797400000000 implements MigrationInterface {
  name = 'SplitReceiptEmail1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [template]: Array<{ body: string; variables: string }> = await queryRunner.query(
      `SELECT "body", "variables" FROM "email_templates" WHERE "type" = $1`,
      [TYPE],
    );
    if (!template) {
      return;
    }

    const hash = createHash('sha256').update(template.body.replace(/\r\n?/g, '\n').trim()).digest('hex');
    const body = SHIPPED_BODY_SHA256.includes(hash) ? BODY : template.body;
    const variables = [...new Set([...template.variables.split(','), ...NEW_VARIABLES])].filter(Boolean).join(',');
    if (body !== template.body || variables !== template.variables) {
      // The values read above in the condition make an administrator edit after the read win.
      await queryRunner.query(
        `UPDATE "email_templates" SET "body" = $1, "variables" = $2 WHERE "type" = $3 AND "body" = $4 AND "variables" = $5`,
        [body, variables, TYPE, template.body, template.variables],
      );
    }

    for (const [key, value] of GERMAN) {
      await queryRunner.query(
        `INSERT INTO "email_template_translations" ("templateType", "key", "locale", "value") VALUES ($1, $2, 'de', $3) ON CONFLICT DO NOTHING`,
        [TYPE, key, value],
      );
    }
  }

  public async down(): Promise<void> {
    // The old wording is not worth restoring; an administrator may have edited the template since.
  }
}
