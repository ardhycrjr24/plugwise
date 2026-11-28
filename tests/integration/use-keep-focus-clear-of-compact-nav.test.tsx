import { useRef } from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useKeepFocusClearOfCompactNav } from '@/hooks/use-keep-focus-clear-of-compact-nav';

function Harness() {
  const navRef = useRef<HTMLElement>(null);
  useKeepFocusClearOfCompactNav(navRef);
  return (
    <>
      <div id="app-root">
        <button type="button">page control</button>
        <nav ref={navRef} aria-label="bar">
          <a href="#/x">item</a>
        </nav>
      </div>
      <div id="modal-root">
        <button type="button">dialog control</button>
      </div>
    </>
  );
}

function rect(top: number, height: number): DOMRect {
  return {
    top,
    height,
    bottom: top + height,
    left: 0,
    right: 0,
    width: 0,
    x: 0,
    y: top,
  } as DOMRect;
}

describe('useKeepFocusClearOfCompactNav', () => {
  const scrollIntoView = vi.fn();
  const originalDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  let navRect = rect(504, 64);
  let targetRect = rect(480, 40);

  beforeEach(() => {
    scrollIntoView.mockReset();
    navRect = rect(504, 64);
    targetRect = rect(480, 40);
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      return this.tagName === 'NAV' ? navRect : targetRect;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalDescriptor === undefined) {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    } else {
      Object.defineProperty(Element.prototype, 'scrollIntoView', originalDescriptor);
    }
  });

  function focusButton(name: string): void {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === name);
    button?.focus();
  }

  it('scrolls a control that is behind the bar and fits above it', () => {
    targetRect = rect(512, 40);
    render(<Harness />);
    focusButton('page control');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('does not pull back a page scrolled after focus (control above the viewport)', () => {
    targetRect = rect(-300, 40);
    render(<Harness />);
    focusButton('page control');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing when focus has moved on before the frame', () => {
    targetRect = rect(512, 40);
    let pending: FrameRequestCallback | null = null;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pending = callback;
      return 1;
    });
    render(<Harness />);
    focusButton('page control');
    (document.activeElement as HTMLElement | null)?.blur();
    (pending as FrameRequestCallback | null)?.(0);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing when the control is clear of the bar', () => {
    targetRect = rect(400, 40);
    render(<Harness />);
    focusButton('page control');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing when the control is taller than the space above the bar', () => {
    targetRect = rect(100, 600);
    render(<Harness />);
    focusButton('page control');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing for focus inside the bar', () => {
    targetRect = rect(512, 40);
    const { getByText } = render(<Harness />);
    getByText('item').focus();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing for focus inside the modal root', () => {
    targetRect = rect(512, 40);
    render(<Harness />);
    focusButton('dialog control');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing when the bar is hidden (height 0)', () => {
    navRect = rect(0, 0);
    targetRect = rect(512, 40);
    render(<Harness />);
    focusButton('page control');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('removes the focusin listener on unmount', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const { unmount } = render(<Harness />);
    const added = add.mock.calls.find(([type]) => type === 'focusin');
    expect(added).toBeDefined();
    unmount();
    expect(remove).toHaveBeenCalledWith('focusin', added?.[1]);
  });
});
