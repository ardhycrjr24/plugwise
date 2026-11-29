/**
 * Layout primitives of the global layout refinement (design §8.1, §11.3): PageContainer,
 * PageHeader, PageSection and NoticePanel. Class assertions check tokens only; real widths and
 * padding are measured in tests/e2e/responsive.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PageContainer } from '@/components/layout/page-container';
import { PageHeader } from '@/components/layout/page-header';
import { PageSection } from '@/components/layout/page-section';
import { NoticePanel } from '@/components/shared/notice-panel';

describe('PageContainer', () => {
  it('centres children in a 1200 px column with 16/24/32 px horizontal padding', () => {
    const { container } = render(<PageContainer>content</PageContainer>);
    const element = container.firstElementChild;
    expect(element).toHaveTextContent('content');
    expect(element).toHaveClass('mx-auto', 'w-full', 'max-w-300', 'px-4', 'md:px-6', 'lg:px-8');
    expect(element).toHaveAttribute('data-page-container');
  });

  it('merges className and can render a labelled section', () => {
    render(
      <PageContainer as="section" aria-label="Notifications" className="pt-4">
        x
      </PageContainer>
    );
    const section = screen.getByRole('region', { name: 'Notifications' });
    expect(section).toHaveClass('pt-4', 'max-w-300');
  });
});

describe('PageHeader', () => {
  it('renders the title as the single h1 with tabIndex -1', () => {
    render(<PageHeader title="Dashboard" />);
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Dashboard');
    expect(headings[0]).toHaveAttribute('tabindex', '-1');
  });

  it('renders the description and actions slots only when given', () => {
    const { rerender } = render(<PageHeader title="Scenarios" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(
      <PageHeader
        title="Scenarios"
        description="Supporting text"
        actions={<button type="button">Create scenario</button>}
      />
    );
    expect(screen.getByText('Supporting text')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create scenario' })).toBeInTheDocument();
  });

  it('renders no actions container for a false action and merges className', () => {
    const { container } = render(<PageHeader title="T" actions={false} className="extra" />);
    expect(container.firstElementChild).toHaveClass('extra', 'border-b');
    expect(container.firstElementChild?.children).toHaveLength(1);
  });
});

describe('PageSection and NoticePanel', () => {
  it('names the section by its h2', () => {
    render(
      <PageSection title="Summary">
        <p>body</p>
      </PageSection>
    );
    expect(screen.getByRole('region', { name: 'Summary' })).toHaveTextContent('body');
    expect(screen.getByRole('heading', { level: 2, name: 'Summary' })).toBeInTheDocument();
  });

  it('groups notices and merges className', () => {
    const { container } = render(
      <NoticePanel className="extra">
        <p>one</p>
        <p>two</p>
      </NoticePanel>
    );
    expect(container.firstElementChild).toHaveClass('extra', 'rounded-lg');
    expect(container.firstElementChild?.children).toHaveLength(2);
  });
});
