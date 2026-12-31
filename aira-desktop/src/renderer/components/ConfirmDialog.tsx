import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  secondaryAction?: { label: string; onClick: () => void };
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmDialog: React.FC<Props> = ({
  open,
  title,
  message,
  confirmLabel = 'Hapus',
  danger = true,
  secondaryAction,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-card compact" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ gap: 10 }}>
          {danger && <AlertTriangle size={20} color="var(--danger)" />}
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>{title}</h3>
        </div>
        <p style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{message}</p>
        <div className="row-between" style={{ marginTop: 4 }}>
          {secondaryAction ? (
            <button className="btn btn-danger" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="btn" onClick={onCancel}>Batal</button>
            <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
