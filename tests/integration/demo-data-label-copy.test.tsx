/**
 * Regression for the Demo_Data_Label copy (13.13, 26.9, D-4): the sample-appliance wording is
 * shown exactly once on the Dashboard and Appliances pages, and earlier wordings are gone.
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEMO_DATA_LABEL_TEXT } from '@/components/shared/demo-data-label';
import { AppliancesPage } from '@/pages/appliances-page';
import { DashboardPage } from '@/pages/dashboard-page';
import { renderWithProviders } from '../support/render-with-providers';

const NEW_TEXT =
  'These are sample appliances to help you explore PlugWise. You can edit or delete them anytime.';
const PREVIOUS_TEXT =
  'These are sample appliances (demonstration data from the PRD reference example) to help you explore PlugWise. You can edit or delete them anytime.';
const OLD_TEXT =
  'These appliances are demonstration data from the PRD reference example. You can edit or delete them.';

describe('Demo_Data_Label copy', () => {
  it('uses the approved text without any PRD wording', () => {
    expect(DEMO_DATA_LABEL_TEXT).toBe(NEW_TEXT);
    expect(DEMO_DATA_LABEL_TEXT).not.toContain('PRD');
  });

  it.each([
    ['Dashboard', <DashboardPage key="d" />],
    ['Appliances', <AppliancesPage key="a" />],
  ])('shows the new text exactly once on the %s page and never an earlier text', (_name, page) => {
    renderWithProviders(page);
    const label = screen.getAllByText(NEW_TEXT);
    expect(label).toHaveLength(1);
    expect(label[0]?.textContent).not.toContain('PRD');
    expect(document.body.textContent).not.toContain(PREVIOUS_TEXT);
    expect(document.body.textContent).not.toContain(OLD_TEXT);
  });
});
