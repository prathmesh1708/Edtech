import React, { useState, useEffect, useMemo } from 'react';
import { MoreVertical, Loader, AlertCircle } from 'lucide-react';
import { previewMerge } from '../../../../models/services/syllabusImportService';
import {
  describeSource,
  rangeProblem,
  topicsToText,
  movableFiles,
  applyChapterEdit,
  buildEditedAnalysis
} from '../../../../utils/syllabusImportUtils';

const s = {
  panel: {
    border: '1.5px solid var(--color-primary)',
    borderRadius: 'var(--radius-lg)',
    background: 'var(--color-surface)',
    padding: '14px',
    marginBottom: '14px',
    maxHeight: '60vh',
    overflowY: 'auto'
  },
  title: { fontSize: '13px', fontWeight: '700', margin: 0 },
  meta: { fontSize: '12px', color: 'var(--color-text-secondary)', margin: '2px 0' },
  caution: { fontSize: '12px', color: '#b45309', fontWeight: '600', margin: '2px 0' },
  reassure: { fontSize: '12px', fontWeight: '600', margin: '8px 0', color: 'var(--color-text-primary)' },
  error: {
    display: 'flex', gap: '6px', alignItems: 'flex-start', fontSize: '12px', color: '#dc2626',
    background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '8px', margin: '8px 0'
  },
  bucketHead: {
    fontSize: '11px', fontWeight: '700', letterSpacing: '0.04em', margin: '14px 0 6px',
    color: 'var(--color-text-secondary)'
  },
  row: { border: '1px solid var(--color-border-light)', borderRadius: '8px', padding: '8px', marginBottom: '6px' },
  rowTop: { display: 'flex', alignItems: 'center', gap: '8px' },
  rowTitle: { flex: 1, fontSize: '13px', fontWeight: '600' },
  note: { fontSize: '11px', color: 'var(--color-text-secondary)', margin: '4px 0 0 24px' },
  noteKeep: { fontSize: '11px', color: '#15803d', fontWeight: '600', margin: '4px 0 0 24px' },
  iconBtn: { background: 'none', border: 'none', cursor: 'pointer', padding: '2px', display: 'flex' },
  editor: { margin: '8px 0 0 24px', display: 'flex', flexDirection: 'column', gap: '6px' },
  input: {
    padding: '6px 8px', borderRadius: '6px', border: '1.5px solid var(--color-border)',
    fontSize: '12px', outline: 'none', background: 'var(--color-surface)'
  },
  pageInput: { width: '70px' },
  problem: { fontSize: '11px', color: '#dc2626' },
  footer: { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' },
  btn: {
    padding: '7px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: '600', cursor: 'pointer',
    border: '1.5px solid var(--color-border)', background: 'var(--color-surface)'
  },
  btnPrimary: {
    padding: '7px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: '600', cursor: 'pointer',
    border: 'none', background: 'var(--color-primary)', color: '#fff'
  }
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// `chapters` is the merge base: the chapters in the form right now, unsaved edits
// included. Spec §5 computes the merge "against what is already in the form", and
// sending them means Apply can no longer discard an edit the admin has not saved.
const ImportFromPdfPanel = ({ syllabusId, chapters, analysis, onApply, onCancel }) => {
  const [classification, setClassification] = useState(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  // importKeys the admin unticked among new/updating chapters (default: all ticked).
  const [excluded, setExcluded] = useState(() => new Set());
  // match keys of missing chapters the admin ticked for removal (default: none, i.e. keep all).
  const [removeMissing, setRemoveMissing] = useState(() => new Set());
  const [edits, setEdits] = useState({});
  const [openEditor, setOpenEditor] = useState(null);

  useEffect(() => {
    let cancelled = false;
    previewMerge(syllabusId, analysis, [], chapters)
      .then((res) => { if (!cancelled) setClassification(res.classification); })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // `chapters` is deliberately not a dependency: the classification is a snapshot
    // taken when the panel opens, and re-running it on every keystroke in the form
    // behind the panel would reset the admin's ticks and edits mid-review. Apply
    // re-reads the prop as it stands at the moment it is pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syllabusId, analysis]);

  const source = describeSource(analysis.detectedBy, analysis.confidence, {
    folderName: analysis.folderName,
    fileCount: analysis.chapters?.length || 0
  });
  const detectedChapters = analysis.chapters;
  const file = analysis.file || {};

  const toggle = (setter) => (key) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  const toggleIncluded = toggle(setExcluded);
  const toggleRemove = toggle(setRemoveMissing);

  const setEdit = (key, patch) => setEdits((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  const value = (ch, field) => edits[ch.importKey]?.[field] ?? ch[field];

  const problemFor = (ch) => {
    if (!String(value(ch, 'title')).trim()) return 'A chapter needs a title.';
    return rangeProblem(value(ch, 'pageStart'), value(ch, 'pageEnd'), analysis.pageCount);
  };

  const blocking = useMemo(
    () => detectedChapters.some((ch) => !excluded.has(ch.importKey) && problemFor(ch)),
    // problemFor closes over edits/excluded, both listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detectedChapters, excluded, edits]
  );

  const handleApply = async () => {
    setApplying(true);
    setError('');
    try {
      const edited = buildEditedAnalysis(analysis, edits, excluded);
      // The server's own stored importKey identifies each chapter; no title logic lives here.
      const keys = (classification?.missing || [])
        .map((c) => c.source?.importKey)
        .filter((k) => k && removeMissing.has(k));
      const { merged } = await previewMerge(syllabusId, edited, keys, chapters);
      onApply(merged); // fills the form in memory only; Save is still the admin's call
    } catch (e) {
      setError(e.message);
      setApplying(false);
    }
  };

  const renderEditor = (ch, canRename) => {
    const key = ch.importKey;
    const files = movableFiles(ch);
    const problem = problemFor(ch);
    return (
      <div style={s.editor}>
        {canRename && (
          <input
            style={s.input}
            aria-label="Chapter title"
            value={value(ch, 'title')}
            onChange={(e) => setEdit(key, { title: e.target.value })}
          />
        )}
        {/* A folder-imported chapter IS its whole file: it has no page range by
            design. Rendering the inputs anyway fed React a null value and let a
            half-typed range block Apply on a chapter that never needed one. */}
        {value(ch, 'pageStart') != null || value(ch, 'pageEnd') != null ? (
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '12px' }}>
            Pages
            <input
              style={{ ...s.input, ...s.pageInput }} aria-label="First page" inputMode="numeric"
              value={value(ch, 'pageStart') ?? ''}
              onChange={(e) => setEdit(key, { pageStart: e.target.value === '' ? '' : Number(e.target.value) })}
            />
            to
            <input
              style={{ ...s.input, ...s.pageInput }} aria-label="Last page" inputMode="numeric"
              value={value(ch, 'pageEnd') ?? ''}
              onChange={(e) => setEdit(key, { pageEnd: e.target.value === '' ? '' : Number(e.target.value) })}
            />
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
            This chapter is a whole file, so it has no page range.
          </div>
        )}
        <textarea
          style={{ ...s.input, minHeight: '70px', resize: 'vertical' }}
          aria-label="Topics, one per line"
          value={edits[key]?.topicsText ?? topicsToText(applyChapterEdit(ch, edits[key]).topics)}
          onChange={(e) => setEdit(key, { topicsText: e.target.value })}
        />
        <span style={s.note}>One topic per line.</span>
        {files.map((f) => (
          <label key={f.file.url} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{f.file.filename || f.name}</span>
            <select
              style={s.input}
              aria-label={`Use ${f.file.filename || f.name} as`}
              value={edits[key]?.roles?.[f.file.url] ?? f.role}
              onChange={(e) => setEdit(key, { roles: { ...edits[key]?.roles, [f.file.url]: e.target.value } })}
            >
              <option value="question">Question PDF</option>
              <option value="topic">Topic PDF</option>
            </select>
          </label>
        ))}
        {problem && <span style={s.problem}>{problem}</span>}
      </div>
    );
  };

  const renderDetectedRow = (ch, note, canRename) => {
    const included = !excluded.has(ch.importKey);
    const open = openEditor === ch.importKey;
    const problem = included && problemFor(ch);
    const edited = applyChapterEdit(ch, edits[ch.importKey]);
    const questionCount = edited.questions?.length || 0;
    return (
      <div key={ch.importKey} style={s.row}>
        <div style={s.rowTop}>
          <input
            type="checkbox" checked={included} aria-label={`Include ${value(ch, 'title')}`}
            onChange={() => toggleIncluded(ch.importKey)}
          />
          <span style={s.rowTitle}>{value(ch, 'title')}</span>
          <span style={s.meta}>
            {value(ch, 'pageStart') != null && `pp. ${value(ch, 'pageStart')}–${value(ch, 'pageEnd')} · `}
            {plural(edited.topics.length, 'topic')}
            {questionCount > 0 && ` · ${plural(questionCount, 'question PDF')}`}
            {ch.titleSource === 'filename' && ' · title from the filename'}
          </span>
          <button
            type="button" style={s.iconBtn} aria-label="Edit this chapter"
            onClick={() => setOpenEditor(open ? null : ch.importKey)}
          >
            <MoreVertical size={14} />
          </button>
        </div>
        {note}
        {problem && !open && <div style={{ ...s.problem, marginLeft: '24px' }}>{problem}</div>}
        {open && renderEditor(ch, canRename)}
      </div>
    );
  };

  const c = classification;
  const includedCount = detectedChapters.filter((ch) => !excluded.has(ch.importKey)).length;

  return (
    <div style={s.panel} role="region" aria-label="Import from PDF">
      <p style={s.title}>{file.filename || analysis.folderName || 'PDF'} · {plural(analysis.pageCount, 'page')}</p>
      <p style={source.caution ? s.caution : s.meta}>{source.label}</p>
      {analysis.detectedBy !== 'none' && (
        <p style={analysis.confidence === 'low' ? s.caution : s.meta}>
          Confidence: {analysis.confidence}
          {analysis.confidence === 'low' && ' — this may be wrong, so check every chapter before applying.'}
        </p>
      )}
      {(analysis.warnings || []).map((w, i) => <p key={i} style={s.caution}>{w}</p>)}
      <p style={s.reassure}>
        Nothing is saved until you click Apply here and then Save on the subject. Cancel discards this import.
      </p>

      {error && (
        <div style={s.error} role="alert"><AlertCircle size={14} /> <span>{error}</span></div>
      )}
      {loading && <p style={s.meta}><Loader size={12} /> Comparing with this subject…</p>}

      {c && (
        <>
          <div style={s.bucketHead}>NEW ({c.newChapters.length})</div>
          {c.newChapters.length === 0 && <p style={s.meta}>No new chapters.</p>}
          {c.newChapters.map((ch) => renderDetectedRow(
            detectedChapters.find((d) => d.importKey === ch.importKey) || ch,
            null,
            true
          ))}

          <div style={s.bucketHead}>UPDATES EXISTING ({c.updates.length})</div>
          {c.updates.length === 0 && <p style={s.meta}>No existing chapters will be updated.</p>}
          {c.updates.map((u) => renderDetectedRow(
            detectedChapters.find((d) => d.importKey === u.incoming.importKey) || u.incoming,
            <div style={u.keptResourceCount > 0 ? s.noteKeep : s.note}>
              {u.keptResourceCount > 0
                ? `Keeps ${plural(u.keptResourceCount, 'resource')} you added yourself. Only the PDF link, page range and new topics change.`
                : 'Only the PDF link, page range and new topics change.'}
              {' '}Unticking leaves this chapter exactly as it is.
            </div>,
            false
          ))}

          <div style={s.bucketHead}>NOT IN THIS PDF — kept unless you untick ({c.missing.length})</div>
          {c.missing.length === 0 && <p style={s.meta}>Every previously imported chapter is still in this PDF.</p>}
          {c.missing.map((ch) => {
            const key = ch.source?.importKey;
            const removing = removeMissing.has(key);
            return (
              <div key={key} style={s.row}>
                <div style={s.rowTop}>
                  {/* Ticked means "keep": the default, so nothing is removed unless the admin unticks. */}
                  <input
                    type="checkbox" checked={!removing} aria-label={`Keep ${ch.title}`}
                    onChange={() => toggleRemove(key)}
                  />
                  <span style={s.rowTitle}>{ch.title}</span>
                </div>
                <div style={removing ? s.problem : s.note}>
                  {removing ? 'This chapter will be removed from the form.' : 'Kept as it is.'}
                </div>
              </div>
            );
          })}

          <div style={s.bucketHead}>YOUR OWN CHAPTERS — never changed by import ({c.untouched.length})</div>
          {c.untouched.map((ch) => (
            <div key={ch._id || ch.title} style={s.row}><span style={s.rowTitle}>{ch.title}</span></div>
          ))}

          {c.placeholders?.length > 0 && (
            <>
              <div style={s.bucketHead}>EMPTY STARTER CHAPTER — removed ({c.placeholders.length})</div>
              {c.placeholders.map((ch) => (
                <div key={ch._id || ch.title} style={s.row}>
                  <span style={s.rowTitle}>{ch.title}</span>
                  <div style={s.note}>It has no content. The imported chapters replace it.</div>
                </div>
              ))}
            </>
          )}

          {c.skippedHandMade.length > 0 && (
            <>
              <div style={s.bucketHead}>NOT ADDED — you already have a chapter with this title ({c.skippedHandMade.length})</div>
              {c.skippedHandMade.map((k) => (
                <div key={k.incoming.importKey} style={s.row}>
                  <span style={s.rowTitle}>{k.existing.title}</span>
                  <div style={s.note}>
                    Your chapter kept its own content. The PDF&apos;s chapter &ldquo;{k.incoming.title}&rdquo; {k.incoming.pageStart != null && `(pp. ${k.incoming.pageStart}–${k.incoming.pageEnd}) `}was not attached to it.
                    To add it, rename your chapter and import again.
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}

      <div style={s.footer}>
        <button type="button" style={s.btn} onClick={onCancel} disabled={applying}>Cancel</button>
        <button
          type="button" style={{ ...s.btnPrimary, opacity: loading || applying || blocking ? 0.6 : 1 }}
          onClick={handleApply} disabled={loading || applying || blocking || !classification || (includedCount === 0 && removeMissing.size === 0)}
        >
          {applying ? 'Applying…' : `Apply (${plural(includedCount, 'chapter')})`}
        </button>
      </div>
    </div>
  );
};

export default ImportFromPdfPanel;
