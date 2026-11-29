import { Zap } from 'lucide-react';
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
        <div className="flex items-center gap-2">
          <Zap aria-hidden="true" size={24} className="text-primary" />
          <div>
            <p className="text-lg leading-tight font-bold">PlugWise</p>
            <p className="text-sm text-ink-muted">Understand your energy. Control your costs.</p>
          </div>
        </div>
        {children}
      </PageContainer>
    </header>
  );
}
