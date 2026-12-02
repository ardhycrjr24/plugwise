import { FlaskConical, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { PageContainer } from './page-container';

export interface AppHeaderProps {
  /** The primary navigation shown beside the product name (≥ 768 px). */
  children?: ReactNode;
}

/** Product name and tagline. The page `h1` belongs to each page, so the name is not a heading. */
export function AppHeader({ children }: AppHeaderProps) {
  return (
    <header className="border-b border-line">
      <PageContainer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
        <div className="flex items-center gap-3">
          <span className="brand-badge" aria-hidden="true">
            <Zap size={20} className="text-primary" />
          </span>
          <div>
            <p className="text-lg leading-tight font-bold">PlugWise</p>
            <p className="text-sm text-ink-muted">Understand your energy. Control your costs.</p>
          </div>
          <span
            aria-hidden="true"
            className="hidden items-center gap-1 rounded-full border border-line-strong px-2 py-0.5 text-xs text-ink-muted md:inline-flex"
          >
            <FlaskConical size={12} />
            Haunted Energy Lab
          </span>
        </div>
        {children}
      </PageContainer>
    </header>
  );
}
