import { useId, type ReactNode } from 'react';

export interface PageSectionProps {
  /** Text of the section's `h2`. */
  title: string;
  children: ReactNode;
}

/** A titled page section. The heading sits 12 px above its content, closer than sections are to each other. */
export function PageSection({ title, children }: PageSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <h2 id={headingId} className="text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}
