import React, { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react';
import type { ChatSession } from '../../shared/types';

interface Props {
  open: boolean;
  sessions: ChatSession[];
  activeSessionId: string | null;
  incognito: boolean;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onRenameSession: (sessionId: string, newTitle: string) => void;
  onTogglePin: (sessionId: string, pinned: boolean) => void;
  onToggleArchive: (sessionId: string, archived: boolean) => void;
  onRequestDeleteSession: (session: ChatSession) => void;
  onOpenSettings: () => void;
}

export const SessionSidebar: React.FC<Props> = ({
  open,
  sessions,
  activeSessionId,
  incognito,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onTogglePin,
  onToggleArchive,
  onRequestDeleteSession,
  onOpenSettings,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [archiveOpen, setArchiveOpen] = useState(false);

  if (!open) return null;

  const activeSessions = sessions.filter((s) => !s.archived);
  const archivedSessions = sessions.filter((s) => s.archived);

  const commitRename = (id: string) => {
    const clean = editText.trim();
    if (clean) onRenameSession(id, clean);
    setEditingId(null);
  };

  const renderRow = (s: ChatSession) => {
    const isEditing = editingId === s.id;
    return (
      <div
        key={s.id}
        className={`session-item ${s.id === activeSessionId && !incognito ? 'active' : ''}`}
        onClick={() => !isEditing && onSelectSession(s.id)}
        title={s.title}
      >
        {s.pinned ? (
          <Pin size={12} style={{ flexShrink: 0, color: 'var(--accent-candy)' }} />
        ) : (
          <MessageSquare size={13} style={{ flexShrink: 0, opacity: 0.75 }} />
        )}

        {isEditing ? (
          <input
            className="session-rename-input"
            value={editText}
            autoFocus
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setEditText(e.target.value)}
            onBlur={() => commitRename(s.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename(s.id);
              if (e.key === 'Escape') setEditingId(null);
            }}
          />
        ) : (
          <span className="session-title">{s.title}</span>
        )}

        {!isEditing && (
          <div className="session-item-actions" onClick={(e) => e.stopPropagation()}>
            <button
              className="mini-icon-btn"
              onClick={() => {
                setEditingId(s.id);
                setEditText(s.title);
              }}
              title="Ubah nama"
            >
              <Pencil size={11} />
            </button>
            {!s.archived && (
              <button
                className="mini-icon-btn"
                onClick={() => onTogglePin(s.id, !s.pinned)}
                title={s.pinned ? 'Lepas sematan' : 'Sematkan di atas'}
              >
                {s.pinned ? <PinOff size={11} /> : <Pin size={11} />}
              </button>
            )}
            <button
              className="mini-icon-btn"
              onClick={() => onToggleArchive(s.id, !s.archived)}
              title={s.archived ? 'Pulihkan dari arsip' : 'Arsipkan'}
            >
              {s.archived ? <ArchiveRestore size={11} /> : <Archive size={11} />}
            </button>
            <button
              className="mini-icon-btn danger"
              onClick={() => onRequestDeleteSession(s)}
              title="Hapus sesi ini"
            >
              <Trash2 size={11} />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="session-sidebar">
      <div className="sidebar-top">
        <button className="btn btn-primary" style={{ width: '100%' }} onClick={onNewSession}>
          <Plus size={14} /> Obrolan Baru
        </button>
        <div className="sidebar-section-label">Riwayat Obrolan ({activeSessions.length})</div>
      </div>

      <div className="session-list">
        {activeSessions.length === 0 ? (
          <div className="empty-hint" style={{ fontSize: 12 }}>
            Belum ada obrolan aktif.
          </div>
        ) : (
          activeSessions.map(renderRow)
        )}

        {archivedSessions.length > 0 && (
          <>
            <button className="archive-toggle" onClick={() => setArchiveOpen((v) => !v)}>
              {archiveOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span>Arsip ({archivedSessions.length})</span>
            </button>
            {archiveOpen && archivedSessions.map(renderRow)}
          </>
        )}
      </div>

      <div className="sidebar-footer">
        <button
          className="btn"
          style={{ width: '100%', fontSize: 12.5, justifyContent: 'flex-start' }}
          onClick={onOpenSettings}
        >
          <Settings size={14} /> Pengaturan
        </button>
      </div>
    </aside>
  );
};
