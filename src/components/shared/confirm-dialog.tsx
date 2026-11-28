import { useId, useRef, type ReactNode } from 'react';

import { Button } from './button';
import { Modal } from './modal';

export interface ConfirmDialogProps {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Styles the confirm action as destructive and puts initial focus on Cancel. */
  destructive?: boolean;
  /** Optional extra action, such as "Export data first". */
  extraAction?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  extraAction,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const messageId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      title={title}
      onCancel={onCancel}
      describedById={messageId}
      initialFocusRef={destructive ? cancelRef : undefined}
    >
      <div id={messageId} className="mb-6 text-ink-muted">
        {message}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button ref={cancelRef} onClick={onCancel}>
          {cancelLabel}
        </Button>
        {extraAction}
        <Button variant={destructive ? 'destructive' : 'primary'} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
