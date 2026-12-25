import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Edit2, Trash2, X } from 'lucide-react';
import syllabusManagementService from '../../../models/services/syllabusManagementService';
import { useToast } from './Toast/Toast';

export const BOARDS_UPDATED_EVENT = 'boards_updated';

export const notifyBoardsUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(BOARDS_UPDATED_EVENT));
  }
};

export const boardToOptionValue = (board, valueMode = 'slug') => {
  if (!board) return '';
  if (valueMode === 'name') return String(board.boardName || '').trim();
  const name = String(board.boardName || '').trim().toLowerCase();
  const stateCode = String(board.stateCode || '').trim().toLowerCase();
  if (board.boardType === 'State Board') {
    if (stateCode) return `state-${stateCode}`;
    const slug = name.replace(/\bboard\b/g, '').trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return slug ? `state-${slug}` : name;
  }
  if (name === 'cbse') return 'cbse';
  if (name === 'icse') return 'icse';
  if (name === 'ib') return 'ib';
  if (name.includes('cambridge')) return 'cambridge';
  return name.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
};

const modalOverlayStyle = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(0, 0, 0, 0.5)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  zIndex: 1300,
  padding: '20px',
};

const modalCardStyle = {
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-2xl, 16px)',
  width: '100%',
  maxWidth: '480px',
  boxShadow: 'var(--shadow-2xl, 0 20px 50px rgba(0,0,0,0.2))',
  border: '1px solid var(--color-border-light)',
  padding: '24px',
};

const labelStyle = {
  display: 'block',
  fontSize: '12px',
  fontWeight: '700',
  color: 'var(--color-text-secondary)',
  marginBottom: '6px',
};

const inputStyle = {
  width: '100%',
  padding: '9px 12px',
  borderRadius: 'var(--radius-lg, 10px)',
  border: '1.5px solid var(--color-border)',
  fontSize: '13.5px',
  background: 'var(--color-surface)',
  color: 'var(--color-text-primary)',
  boxSizing: 'border-box',
  outline: 'none',
};

const iconBtnStyle = (danger = false) => ({
  width: '36px',
  height: '36px',
  borderRadius: 'var(--radius-lg, 8px)',
  border: `1.5px solid ${danger ? 'rgba(239,68,68,0.35)' : 'var(--color-border)'}`,
  background: danger ? 'rgba(239,68,68,0.06)' : 'var(--color-surface)',
  color: danger ? '#DC2626' : 'var(--color-text-secondary)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  flexShrink: 0,
});

const EMPTY_FORM = {
  boardName: '',
  code: '',
  boardType: 'National',
  stateName: '',
  stateCode: '',
  description: '',
  status: 'Active',
};

export const useManagedBoards = () => {
  const [boards, setBoards] = useState([]);
  const [loading, setLoading] = useState(false);

  const refreshBoards = useCallback(async () => {
    setLoading(true);
    try {
      const res = await syllabusManagementService.getBoards();
      setBoards(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setBoards([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBoards();
    const handler = () => refreshBoards();
    window.addEventListener(BOARDS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(BOARDS_UPDATED_EVENT, handler);
  }, [refreshBoards]);

  const nationalBoards = useMemo(
    () => boards.filter((b) => b.boardType !== 'State Board'),
    [boards]
  );

  const stateBoards = useMemo(
    () => boards.filter((b) => b.boardType === 'State Board'),
    [boards]
  );

  return { boards, nationalBoards, stateBoards, loading, refreshBoards };
};

export const BoardSelectOptions = ({ boards = [], valueMode = 'slug', legacyValue = '' }) => {
  const national = boards.filter((b) => b.boardType !== 'State Board');
  const state = boards.filter((b) => b.boardType === 'State Board');
  const hasLegacy = Boolean(
    legacyValue &&
    !boards.some((b) => boardToOptionValue(b, valueMode).toLowerCase() === String(legacyValue).trim().toLowerCase())
  );

  if (boards.length === 0 && !hasLegacy) {
    return <option value="">No boards yet — add one in Global Syllabus</option>;
  }

  return (
    <>
      {national.length > 0 && (
        <optgroup label="National & International">
          {national.map((b) => (
            <option key={b._id} value={boardToOptionValue(b, valueMode)}>
              {b.boardName}
            </option>
          ))}
        </optgroup>
      )}
      {state.length > 0 && (
        <optgroup label="State Boards (UP, MP, Maharashtra, Bihar, etc.)">
          {state.map((b) => (
            <option key={b._id} value={boardToOptionValue(b, valueMode)}>
              {b.boardName}{b.stateName ? ` (${b.stateName})` : ''}
            </option>
          ))}
        </optgroup>
      )}
      {hasLegacy && (
        <optgroup label="Other / Legacy">
          <option value={legacyValue}>{legacyValue}</option>
        </optgroup>
      )}
    </>
  );
};

export const BoardDropdownManager = ({
  label = 'Select Board',
  boards = [],
  value,
  onChange,
  onBoardsChanged,
  selectStyle,
  showAllOption = false,
  valueMode = 'slug',
}) => {
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBoard, setEditingBoard] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const selectedDoc = useMemo(
    () => boards.find((b) => boardToOptionValue(b, valueMode) === value) || null,
    [boards, value, valueMode]
  );

  const openAdd = () => {
    setEditingBoard(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = () => {
    if (!selectedDoc) {
      toast?.error?.('Select a specific board from the dropdown to edit.');
      return;
    }
    setEditingBoard(selectedDoc);
    setForm({
      boardName: selectedDoc.boardName || '',
      code: selectedDoc.code || '',
      boardType: selectedDoc.boardType || 'National',
      stateName: selectedDoc.stateName || '',
      stateCode: selectedDoc.stateCode || '',
      description: selectedDoc.description || '',
      status: selectedDoc.status || 'Active',
    });
    setModalOpen(true);
  };

  const openDelete = () => {
    if (!selectedDoc) {
      toast?.error?.('Select a specific board from the dropdown to delete.');
      return;
    }
    setDeleteTarget(selectedDoc);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.boardName.trim()) {
      toast?.error?.('Board Name is required.');
      return;
    }
    setSaving(true);
    try {
      let saved;
      if (editingBoard) {
        const res = await syllabusManagementService.updateBoard(editingBoard._id, form);
        saved = res.data;
        toast?.success?.(`Board "${saved.boardName}" updated across all modules.`);
      } else {
        const res = await syllabusManagementService.createBoard(form);
        saved = res.data;
        toast?.success?.(`Board "${saved.boardName}" added and available in Subject Management.`);
      }
      setModalOpen(false);
      notifyBoardsUpdated();
      await onBoardsChanged?.();
      if (saved && onChange) {
        onChange(boardToOptionValue(saved, valueMode));
      }
    } catch (err) {
      toast?.error?.(err?.response?.data?.message || 'Failed to save board.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await syllabusManagementService.deleteBoard(deleteTarget._id);
      toast?.success?.(`Board "${deleteTarget.boardName}" deleted.`);
      const deletedVal = boardToOptionValue(deleteTarget, valueMode);
      const remaining = boards.filter((b) => b._id !== deleteTarget._id);
      setDeleteTarget(null);
      notifyBoardsUpdated();
      await onBoardsChanged?.();
      if (value === deletedVal && onChange) {
        onChange(showAllOption ? '' : (remaining[0] ? boardToOptionValue(remaining[0], valueMode) : ''));
      }
    } catch (err) {
      toast?.error?.(err?.response?.data?.message || 'Failed to delete board.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--color-text-tertiary)', fontWeight: '700' }}>
        {label}
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <select
          style={selectStyle || { ...inputStyle, width: 'auto', minWidth: '210px', fontWeight: 600 }}
          value={value || ''}
          onChange={(e) => onChange?.(e.target.value)}
        >
          {showAllOption && <option value="">All Boards ({boards.length})</option>}
          <BoardSelectOptions boards={boards} valueMode={valueMode} />
        </select>
        <button type="button" style={iconBtnStyle(false)} title="Add new board" onClick={openAdd}>
          <Plus size={16} />
        </button>
        <button
          type="button"
          style={{ ...iconBtnStyle(false), opacity: selectedDoc ? 1 : 0.45 }}
          title={selectedDoc ? `Edit ${selectedDoc.boardName}` : 'Select a board to edit'}
          disabled={!selectedDoc}
          onClick={openEdit}
        >
          <Edit2 size={15} />
        </button>
        <button
          type="button"
          style={{ ...iconBtnStyle(true), opacity: selectedDoc ? 1 : 0.45 }}
          title={selectedDoc ? `Delete ${selectedDoc.boardName}` : 'Select a board to delete'}
          disabled={!selectedDoc}
          onClick={openDelete}
        >
          <Trash2 size={15} />
        </button>
      </div>

      {modalOpen && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                {editingBoard ? `Edit Board: ${editingBoard.boardName}` : 'Add Education Board'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={labelStyle}>Board Name *</label>
                <input
                  type="text"
                  required
                  style={inputStyle}
                  placeholder="e.g. CBSE, ICSE, IB, NIOS, UP Board"
                  value={form.boardName}
                  onChange={(e) => setForm({ ...form, boardName: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={labelStyle}>Board Code</label>
                  <input
                    type="text"
                    style={inputStyle}
                    placeholder="e.g. CBSE-IND"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Board Type</label>
                  <select
                    style={inputStyle}
                    value={form.boardType}
                    onChange={(e) => setForm({ ...form, boardType: e.target.value })}
                  >
                    <option value="National">National</option>
                    <option value="International">International</option>
                    <option value="State Board">State Board</option>
                  </select>
                </div>
              </div>

              {form.boardType === 'State Board' && (
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={labelStyle}>State Name</label>
                    <input
                      type="text"
                      style={inputStyle}
                      placeholder="e.g. Madhya Pradesh"
                      value={form.stateName}
                      onChange={(e) => setForm({ ...form, stateName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>State Code</label>
                    <input
                      type="text"
                      style={inputStyle}
                      placeholder="e.g. MP"
                      value={form.stateCode}
                      onChange={(e) => setForm({ ...form, stateCode: e.target.value.toUpperCase() })}
                    />
                  </div>
                </div>
              )}

              <div>
                <label style={labelStyle}>Description</label>
                <textarea
                  rows={2}
                  style={inputStyle}
                  placeholder="Optional description..."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>

              <div>
                <label style={labelStyle}>Status</label>
                <select
                  style={inputStyle}
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--color-border)', background: 'var(--color-surface)', cursor: 'pointer', fontWeight: 600 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: '#1A73E8', color: '#fff', cursor: 'pointer', fontWeight: 600 }}
                >
                  {saving ? 'Saving...' : editingBoard ? 'Update Board' : 'Add Board'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalCardStyle, maxWidth: '420px', textAlign: 'center' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '17px', fontWeight: 700 }}>Delete Board?</h3>
            <p style={{ margin: '0 0 10px 0', fontSize: '13.5px', color: 'var(--color-text-secondary)' }}>
              Remove <strong>{deleteTarget.boardName}</strong> from all board dropdowns?
            </p>
            {deleteTarget.subjectCount > 0 && (
              <p style={{ margin: '0 0 16px 0', fontSize: '12.5px', color: '#B45309', background: '#FEF3C7', padding: '8px 12px', borderRadius: '8px' }}>
                {deleteTarget.subjectCount} existing record(s) reference this board — they will remain in the database, but <strong>{deleteTarget.boardName}</strong> will be hidden from dropdowns.
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginTop: '12px' }}>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--color-border)', background: 'var(--color-surface)', cursor: 'pointer', fontWeight: 600 }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDelete}
                style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: '#DC2626', color: '#fff', cursor: 'pointer', fontWeight: 600 }}
              >
                {saving ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
