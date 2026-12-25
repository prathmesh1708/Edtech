import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Trash2, Edit2, BookOpen, Layers, X, Check, Search, RefreshCw, AlertCircle, Video, FileText, Paperclip, Upload, Loader } from 'lucide-react';
import { BOARDS, STATE_BOARDS, CLASSES } from '../../../../config/constants';
import {
  useManagedBoards,
  BoardDropdownManager,
  BoardSelectOptions,
  boardToOptionValue,
} from '../../../components/common/BoardManagerBar';
import syllabusService from '../../../../models/services/syllabusService';
import { useSyllabusState } from '../../../../models/context/SyllabusContext';
import { useToast } from '../../../../views/components/common/Toast/Toast';
import Card from '../../../components/common/Card/Card';
import Button from '../../../components/common/Button/Button';
import Badge from '../../../components/common/Badge/Badge';
import { detectProvider, toEmbedUrl } from '../../../../utils/resourceUtils';
import { toFormChapter, cleanChaptersForSave } from '../../../../utils/syllabusChapterForm';
import { uploadResourceFile, UPLOAD_ACCEPT, MAX_UPLOAD_MB } from '../../../../models/services/uploadService';
import { analyzePdf, analyzeFolder } from '../../../../models/services/syllabusImportService';
import ImportFromPdfPanel from './ImportFromPdfPanel';

const COLOR_OPTIONS = [
  '#4F6EF7', '#22C55E', '#F59E0B', '#EF4444', '#7C5CFC', '#3B82F6', '#10B981', '#EC4899', '#6366F1', '#14B8A6'
];

const s = {
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 'var(--space-6)',
    flexWrap: 'wrap',
    gap: 'var(--space-4)'
  },
  filterRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 'var(--space-4)',
    alignItems: 'center',
    background: 'var(--color-surface)',
    padding: 'var(--space-4) var(--space-6)',
    borderRadius: 'var(--radius-xl)',
    border: '1px solid var(--color-border-light)',
    marginBottom: 'var(--space-6)'
  },
  select: {
    padding: '8px 16px',
    borderRadius: 'var(--radius-lg)',
    border: '1.5px solid var(--color-border)',
    fontSize: 'var(--text-sm)',
    color: 'var(--color-text-primary)',
    fontWeight: '600',
    outline: 'none',
    background: 'var(--color-surface)'
  },
  subjectGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
    gap: 'var(--space-5)'
  },
  subjectCard: {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 'var(--radius-xl)',
    padding: 'var(--space-5)',
    boxShadow: 'var(--shadow-card)',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between'
  },
  modalOverlay: {
    position: 'fixed',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    backdropFilter: 'blur(4px)',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1100,
    padding: '20px'
  },
  modalContent: {
    background: 'var(--color-surface)',
    borderRadius: 'var(--radius-2xl)',
    width: '100%',
    maxWidth: '650px',
    maxHeight: '90vh',
    overflowY: 'auto',
    boxShadow: 'var(--shadow-2xl)',
    border: '1px solid var(--color-border-light)',
    padding: 'var(--space-6)'
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    marginBottom: 'var(--space-4)'
  },
  input: {
    padding: '10px 14px',
    borderRadius: 'var(--radius-lg)',
    border: '1.5px solid var(--color-border)',
    fontSize: 'var(--text-sm)',
    outline: 'none'
  },
  chapterBox: {
    background: 'var(--color-bg)',
    padding: 'var(--space-4)',
    borderRadius: 'var(--radius-lg)',
    marginBottom: 'var(--space-3)',
    border: '1px solid var(--color-border-light)'
  }
};

/** Identity for a row that is not stored yet, so an upload finds it wherever it has moved to. */
let newRowCount = 0;
const newRowId = () => `new-${newRowCount += 1}`;

/** The fields a chapter's own `resources[]` is edited through. Together they cover every row. */
const CHAPTER_FIELDS = [
  { key: 'chapter', label: 'Chapter PDF', hint: 'What students read', types: ['pdf'], category: 'chapter' },
  { key: 'question', label: 'Question PDF', hint: 'Question banks, PYQs, worksheets', types: ['pdf'], category: 'question' },
  { key: 'video', label: 'Chapter videos', hint: 'Lectures', types: ['video'] }
];

/**
 * Attach videos and PDFs to a chapter or to a single topic.
 *
 * Both levels use the same `resources[]` shape. A chapter renders one editor per
 * field in CHAPTER_FIELDS, each showing only its own rows of the shared array; a
 * topic renders one editor for everything. Rows are addressed by id, never by
 * position, because a position in one field is not a position in the array.
 */
const ResourceEditor = ({ resources = [], field = null, onAdd, onChange, onRemove, onError, onUploadStart, onUploadEnd }) => {
  const types = field?.types || ['video', 'pdf'];
  const rows = field
    ? resources.filter((r) => types.includes(r.type) && (!field.category || r.category === field.category))
    : resources;
  // The rows as they are now, for an upload that finishes long after it started.
  const latestRows = useRef(rows);
  useEffect(() => { latestRows.current = rows; });
  // row id -> upload percent, so each row can show its own progress.
  const [uploading, setUploading] = useState({});
  const fileInputRef = useRef(null);
  // The row a freshly opened file picker belongs to, plus whether that row was
  // created only for this upload (so a cancelled pick does not leave an empty row).
  const pendingRef = useRef(null);

  const openPicker = (rowId, type, createdForUpload = false) => {
    pendingRef.current = { rowId, type, createdForUpload };
    const input = fileInputRef.current;
    if (!input) return;
    input.value = '';
    input.accept = UPLOAD_ACCEPT[type] || '';
    input.click();
  };

  const handleFilePicked = async (e) => {
    const file = e.target.files?.[0];
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (!file || !pending) return;

    const { rowId, type, createdForUpload } = pending;
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      onError?.(`${file.name} is larger than ${MAX_UPLOAD_MB} MB.`);
      if (createdForUpload) onRemove(rowId);
      return;
    }

    setUploading((u) => ({ ...u, [rowId]: 0 }));
    onUploadStart?.();
    try {
      const res = await uploadResourceFile(file, type, (percent) =>
        setUploading((u) => ({ ...u, [rowId]: percent })));
      onChange(rowId, 'url', res.url);
      // Give the row a usable title straight away; the admin can still rename it.
      if (!latestRows.current.find((r) => r.id === rowId)?.title) {
        onChange(rowId, 'title', file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err) {
      onError?.(err?.response?.data?.message || err?.message || 'Upload failed.');
      if (createdForUpload) onRemove(rowId);
    } finally {
      onUploadEnd?.();
      setUploading((u) => {
        const next = { ...u };
        delete next[rowId];
        return next;
      });
    }
  };

  /** Add an empty row of `type`, then immediately ask for a file for it. */
  const addAndUpload = (type) => openPicker(onAdd(type, field?.category), type, true);

  return (
    <div
      role="group"
      aria-label={field ? field.label : 'Topic resources'}
      style={field
        ? { marginBottom: '8px', padding: '8px 10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border-light)', background: 'var(--color-surface)' }
        : { marginTop: '4px' }}
    >
      {field && (
        <div style={{ fontSize: '12px', fontWeight: '700', marginBottom: '6px' }}>
          {field.label}
          <span style={{ fontWeight: '500', fontSize: '11px', color: 'var(--color-text-tertiary)' }}> · {field.hint}</span>
        </div>
      )}
      {rows.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '6px' }}>
          {rows.map((r) => {
            const isVideo = r.type === 'video';
            // An un-embeddable video link still plays — the student view opens it
            // in a new tab — but the admin should know it will not play inline.
            const notEmbeddable = isVideo && r.url && !toEmbedUrl(r.url);
            return (
              <div key={r.id} style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <span
                  title={isVideo ? 'Video lecture' : 'PDF'}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                    padding: '3px 7px', borderRadius: '6px', fontSize: '10px', fontWeight: '700',
                    background: isVideo ? 'rgba(124,92,252,0.12)' : 'rgba(79,110,247,0.12)',
                    color: isVideo ? '#7C5CFC' : '#4F6EF7', whiteSpace: 'nowrap'
                  }}
                >
                  {isVideo ? <Video size={11} /> : <FileText size={11} />}
                  {isVideo ? 'VIDEO' : 'PDF'}
                </span>
                <input
                  type="text"
                  placeholder={isVideo ? 'Lecture title' : 'PDF title'}
                  value={r.title}
                  onChange={(e) => onChange(r.id, 'title', e.target.value)}
                  style={{ ...s.input, padding: '4px 8px', fontSize: '11px', flex: '1 1 130px', minWidth: '110px' }}
                />
                <input
                  type="url"
                  placeholder={isVideo ? 'YouTube / Vimeo link' : 'PDF link (https://...)'}
                  value={r.url}
                  onChange={(e) => onChange(r.id, 'url', e.target.value)}
                  style={{
                    ...s.input, padding: '4px 8px', fontSize: '11px', flex: '2 1 200px', minWidth: '150px',
                    borderColor: notEmbeddable ? '#F59E0B' : undefined
                  }}
                  title={notEmbeddable ? 'Not a YouTube/Vimeo link — it will open in a new tab instead of playing inline.' : ''}
                />
                <input
                  type="text"
                  placeholder={isVideo ? '12:30' : '8 pages'}
                  value={r.duration}
                  onChange={(e) => onChange(r.id, 'duration', e.target.value)}
                  style={{ ...s.input, padding: '4px 8px', fontSize: '11px', width: '70px' }}
                />
                {!field && !isVideo && (
                  <select
                    aria-label="Show this PDF to students under"
                    title="Which section students see this PDF in"
                    value={r.category}
                    onChange={(e) => onChange(r.id, 'category', e.target.value)}
                    style={{ ...s.input, padding: '4px 6px', fontSize: '11px' }}
                  >
                    <option value="chapter">Chapter</option>
                    <option value="question">Question</option>
                  </select>
                )}
                {uploading[r.id] === undefined ? (
                  <button
                    type="button"
                    onClick={() => openPicker(r.id, isVideo ? 'video' : 'pdf')}
                    title={isVideo ? `Upload a video file (max ${MAX_UPLOAD_MB} MB)` : `Upload a PDF file (max ${MAX_UPLOAD_MB} MB)`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '10px', fontWeight: '600',
                      padding: '4px 8px', borderRadius: '6px', cursor: 'pointer', whiteSpace: 'nowrap',
                      border: '1px solid var(--color-border-light)', background: 'var(--color-bg-secondary, #F7F8FC)',
                      color: isVideo ? '#7C5CFC' : '#4F6EF7'
                    }}
                  >
                    <Upload size={11} /> Upload
                  </button>
                ) : (
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '10px',
                    fontWeight: '600', color: 'var(--color-text-tertiary)', whiteSpace: 'nowrap'
                  }}>
                    <Loader size={11} className="spin" /> {uploading[r.id]}%
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onRemove(r.id)}
                  disabled={uploading[r.id] !== undefined}
                  aria-label="Remove resource"
                  style={{ background: 'none', border: 'none', color: '#999', cursor: 'pointer' }}
                >
                  <X size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
        {!field && (
          <span style={{ fontSize: '10px', color: 'var(--color-text-tertiary)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <Paperclip size={10} /> Attach to topic:
          </span>
        )}
        {types.map((type) => {
          const { name, color, Icon } = type === 'video'
            ? { name: 'Video', color: '#7C5CFC', Icon: Video }
            : { name: 'PDF', color: '#4F6EF7', Icon: FileText };
          const buttonStyle = { fontSize: '11px', color, background: 'none', border: 'none', cursor: 'pointer', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '3px' };
          return (
            <React.Fragment key={type}>
              <button
                type="button"
                onClick={() => addAndUpload(type)}
                title={`Upload a ${name === 'PDF' ? 'PDF' : 'video'} from this computer (max ${MAX_UPLOAD_MB} MB)`}
                style={buttonStyle}
              >
                <Upload size={12} /> Upload {name}
              </button>
              <button type="button" onClick={() => onAdd(type, field?.category)} style={buttonStyle}>
                <Icon size={12} /> Add {name} link
              </button>
            </React.Fragment>
          );
        })}
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFilePicked}
          style={{ display: 'none' }}
        />
      </div>
    </div>
  );
};

const SyllabusManagement = () => {
  const { selectedBoard, setSelectedBoard, selectedClass, setSelectedClass, refreshSubjects } = useSyllabusState();
  const { boards: managedBoards, refreshBoards } = useManagedBoards();
  const [syllabusList, setSyllabusList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    board: 'cbse',
    class: '10',
    subjectName: '',
    subjectCode: '',
    description: '',
    color: '#4F6EF7',
    status: 'Published',
    chapters: []
  });

  const toast = useToast();

  // PDF import: the analysis awaiting review, and the picker/progress state.
  const [importAnalysis, setImportAnalysis] = useState(null);
  const [importProgress, setImportProgress] = useState(null);
  const [importStatus, setImportStatus] = useState('');
  const [importChoiceOpen, setImportChoiceOpen] = useState(false);
  // Files still uploading. A row has no link until its upload ends, and a row without
  // a link is dropped on save, so saving has to wait for them.
  const activeUploadsRef = useRef(0);
  const importFolderRef = useRef(null);
  const importAbortRef = useRef(null);
  // Not every browser can pick a directory; offering a dead button is worse than
  // offering only the one that works.
  const canPickFolder = typeof document !== 'undefined'
    && 'webkitdirectory' in document.createElement('input');
  const importInputRef = useRef(null);
  // Bumped whenever the modal closes or switches subject, so an upload that resolves
  // afterwards is discarded instead of landing on the wrong subject.
  const importSessionRef = useRef(0);
  useEffect(() => { importSessionRef.current += 1; }, [editingId, isModalOpen]);

  // An admin account has no class of its own, so the shared context starts with none
  // chosen. The dropdown would still paint its first option ("Class 1") while the list
  // below was fetched unscoped — showing every class's subjects under a Class 1 label.
  // Pick the class the dropdown is already showing, so label and list agree from the
  // first paint.
  useEffect(() => {
    if (!selectedClass) setSelectedClass(String(CLASSES[0].id));
  }, [selectedClass, setSelectedClass]);

  const fetchSyllabusData = useCallback(async () => {
    // Without a class the API falls back to every class for this board. Wait for one
    // rather than show Class 10 subjects on a page headed Class 1.
    if (!selectedClass) return;
    setLoading(true);
    try {
      const res = await syllabusService.getAllSyllabus({
        board: selectedBoard,
        class: selectedClass
      });
      setSyllabusList(res.data || []);
    } catch (err) {
      console.error('Error fetching syllabus data for admin:', err);
      toast?.error?.('Failed to load syllabus items.');
    } finally {
      setLoading(false);
    }
  }, [selectedBoard, selectedClass, toast]);

  useEffect(() => {
    fetchSyllabusData();
  }, [fetchSyllabusData]);

  const openAddModal = () => {
    setEditingId(null);
    setImportAnalysis(null);
    setFormData({
      board: selectedBoard || 'cbse',
      class: selectedClass || '10',
      subjectName: '',
      subjectCode: '',
      description: '',
      color: '#4F6EF7',
      status: 'Published',
      // No starter chapter: students would see it as a real, empty one.
      chapters: []
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingId(item._id);
    setImportAnalysis(null);
    setFormData({
      board: item.board || 'cbse',
      class: item.class || '10',
      subjectName: item.subjectName || '',
      subjectCode: item.subjectCode || '',
      description: item.description || '',
      color: item.color || '#4F6EF7',
      status: item.status || 'Published',
      chapters: (item.chapters || []).map(toFormChapter)
    });
    setIsModalOpen(true);
  };

  const handleImportFolderChosen = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // so picking the same folder again re-runs the import
    setImportChoiceOpen(false);
    if (!files.length) return;

    // One oversized file is skipped like any other unreadable one: it must not
    // cost the admin the rest of the folder.
    const tooBig = files.filter((f) => f.size > MAX_UPLOAD_MB * 1024 * 1024);
    const usable = files.filter((f) => !tooBig.includes(f));
    if (tooBig.length) {
      toast?.error?.(`Skipped ${tooBig.length} file(s) over ${MAX_UPLOAD_MB} MB: ${tooBig.map((f) => f.name).join(', ')}`);
    }
    if (!usable.length) return;

    const session = importSessionRef.current;
    const controller = new AbortController();
    importAbortRef.current = controller;
    setImportProgress(0);
    try {
      const result = await analyzeFolder(usable, {
        signal: controller.signal,
        onFileStart: ({ name, done, total }) => {
          if (session !== importSessionRef.current) return;
          setImportStatus(`Reading ${done + 1} of ${total} — ${name}`);
          setImportProgress(total ? Math.round((done * 100) / total) : 0);
        }
      });
      if (session === importSessionRef.current) setImportAnalysis(result);
    } catch (err) {
      if (session === importSessionRef.current) toast?.error?.(err.message);
    } finally {
      importAbortRef.current = null;
      setImportProgress(null);
      setImportStatus('');
    }
  };

  const handleCancelImport = () => {
    importAbortRef.current?.abort();
    importAbortRef.current = null;
  };

  const handleImportFileChosen = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so choosing the same file again re-runs the import
    setImportChoiceOpen(false);
    if (!file) return;
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      toast?.error?.(`That PDF is larger than ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    const session = importSessionRef.current;
    setImportProgress(0);
    try {
      const result = await analyzePdf(file, setImportProgress);
      if (session === importSessionRef.current) setImportAnalysis(result);
    } catch (err) {
      if (session === importSessionRef.current) toast?.error?.(err.message);
    } finally {
      setImportProgress(null);
    }
  };

  // Writes the reviewed result into the form only. Nothing is persisted until the admin presses Save.
  const handleApplyImport = (mergedChapters) => {
    setFormData(prev => ({ ...prev, chapters: mergedChapters.map(toFormChapter) }));
    setImportAnalysis(null);
    toast?.success?.('Import applied to the form. Click Save to keep it.');
  };

  const handleAddChapter = () => {
    setFormData(prev => ({
      ...prev,
      chapters: [
        ...prev.chapters,
        {
          title: `Chapter ${prev.chapters.length + 1}: New Chapter`,
          description: '',
          progress: 0,
          resources: [],
          topics: []
        }
      ]
    }));
  };

  // An upload is delivered to its chapter and topic by position, so neither may shift under it.
  const blockedByUpload = () => {
    if (activeUploadsRef.current === 0) return false;
    toast?.error?.('A file is still uploading. Wait for it to finish, then remove this.');
    return true;
  };

  const handleRemoveChapter = (index) => {
    if (blockedByUpload()) return;
    setFormData(prev => ({
      ...prev,
      chapters: prev.chapters.filter((_, i) => i !== index)
    }));
  };

  const handleChapterChange = (index, field, value) => {
    setFormData(prev => {
      const updated = [...prev.chapters];
      updated[index][field] = value;
      return { ...prev, chapters: updated };
    });
  };

  const handleAddTopic = (chapterIndex) => {
    setFormData(prev => {
      const updated = [...prev.chapters];
      const chapter = updated[chapterIndex];
      updated[chapterIndex] = { ...chapter, topics: [...chapter.topics, { name: '', resources: [] }] };
      return { ...prev, chapters: updated };
    });
  };

  const handleTopicChange = (chapterIndex, topicIndex, value) => {
    setFormData(prev => {
      const updated = [...prev.chapters];
      updated[chapterIndex].topics[topicIndex].name = value;
      return { ...prev, chapters: updated };
    });
  };

  const handleRemoveTopic = (chapterIndex, topicIndex) => {
    if (blockedByUpload()) return;
    setFormData(prev => {
      const updated = [...prev.chapters];
      updated[chapterIndex].topics = updated[chapterIndex].topics.filter((_, i) => i !== topicIndex);
      return { ...prev, chapters: updated };
    });
  };

  /**
   * Resource edits for both levels. `topicIndex === null` targets the chapter's
   * own resources[]; otherwise the topic's. Chapters are cloned shallowly
   * elsewhere in this form, so clone down to the array being changed.
   */
  const withResources = (prev, chapterIndex, topicIndex, fn) => {
    const chapters = [...prev.chapters];
    const chapter = { ...chapters[chapterIndex] };
    if (topicIndex === null) {
      chapter.resources = fn(chapter.resources || []);
    } else {
      const topics = [...(chapter.topics || [])];
      const topic = { ...topics[topicIndex] };
      topic.resources = fn(topic.resources || []);
      topics[topicIndex] = topic;
      chapter.topics = topics;
    }
    chapters[chapterIndex] = chapter;
    return { ...prev, chapters };
  };

  const handleAddResource = (chapterIndex, topicIndex, type, category = 'chapter') => {
    const id = newRowId();
    setFormData(prev => withResources(prev, chapterIndex, topicIndex, (list) => [
      ...list,
      { id, title: '', type, category, url: '', provider: '', duration: '' }
    ]));
    return id;
  };

  const handleResourceChange = (chapterIndex, topicIndex, resourceId, field, value) => {
    setFormData(prev => withResources(prev, chapterIndex, topicIndex, (list) => list.map((row) => {
      if (row.id !== resourceId) return row;
      const item = { ...row, [field]: value };
      // Keep provider in step with the url so the student view knows how to play it.
      if (field === 'url' && item.type === 'video') item.provider = detectProvider(value);
      return item;
    })));
  };

  const handleRemoveResource = (chapterIndex, topicIndex, resourceId) => {
    setFormData(prev => withResources(prev, chapterIndex, topicIndex,
      (list) => list.filter((row) => row.id !== resourceId)));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.subjectName) {
      toast?.error?.('Subject Name is required.');
      return;
    }

    if (activeUploadsRef.current > 0 || importProgress !== null) {
      toast?.error?.('A file is still uploading. Wait for it to finish, then save.');
      return;
    }
    if (importAnalysis) {
      toast?.error?.('Your import is not applied yet. Click Apply (or Cancel) in the import panel, then save.');
      return;
    }

    const cleanedChapters = cleanChaptersForSave(formData.chapters);

    const payload = {
      ...formData,
      chapters: cleanedChapters
    };

    try {
      if (editingId) {
        await syllabusService.updateSyllabus(editingId, payload);
        toast?.success?.(`"${formData.subjectName}" updated successfully!`);
      } else {
        await syllabusService.createSyllabus(payload);
        toast?.success?.(`"${formData.subjectName}" added dynamically to backend!`);
      }
      setIsModalOpen(false);
      fetchSyllabusData();
      refreshSubjects();
    } catch (err) {
      console.error('Error saving syllabus:', err);
      toast?.error?.(err.response?.data?.message || 'Failed to save syllabus.');
    }
  };

  const handleDelete = async (id, subjectName) => {
    const isBuiltIn = String(id).startsWith('curated-');
    const warning = isBuiltIn
      ? `"${subjectName}" is a built-in subject for this board and class. Deleting it removes ` +
        `it for students too, along with any chapters you have added to it, and it cannot be ` +
        `restored from the admin panel. Delete it anyway?`
      : `Are you sure you want to delete "${subjectName}" syllabus from backend?`;

    if (window.confirm(warning)) {
      try {
        await syllabusService.deleteSyllabus(id);
        toast?.success?.(`"${subjectName}" deleted successfully.`);
        fetchSyllabusData();
        refreshSubjects();
      } catch (err) {
        console.error('Error deleting syllabus:', err);
        // The server explains why a delete was refused; a fixed string here hid that.
        toast?.error?.(err.response?.data?.message || 'Failed to delete syllabus item.');
      }
    }
  };

  const filteredList = syllabusList.filter(item => 
    item.subjectName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (item.subjectCode && item.subjectCode.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div>
      <div style={s.header}>
        <div>
          <h2 style={{ fontSize: 'var(--text-xl)', fontWeight: '800', fontFamily: 'var(--font-heading)' }}>
            Dynamic Syllabus Management
          </h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
            Add, edit, or remove subjects and chapters in real-time for student access.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <Button variant="outline" iconLeft={<RefreshCw size={16} />} onClick={fetchSyllabusData}>
            Refresh
          </Button>
          <Button variant="primary" iconLeft={<Plus size={18} />} onClick={openAddModal}>
            Add Subject & Syllabus
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div style={s.filterRow}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <BoardDropdownManager
            label="Select Board"
            boards={managedBoards}
            value={selectedBoard}
            onChange={(val) => setSelectedBoard(val)}
            onBoardsChanged={refreshBoards}
            selectStyle={s.select}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--color-text-tertiary)', fontWeight: '700' }}>Select Class</span>
            <select
              style={s.select}
              // '' not null for the render before a class is seeded: a null value makes
              // React drop the element back to uncontrolled and warn.
              value={selectedClass ?? ''}
              onChange={(e) => setSelectedClass(e.target.value)}
            >
              {CLASSES.map(c => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ flex: 1, minWidth: '200px', display: 'flex', alignItems: 'center', background: 'var(--color-bg)', padding: '6px 14px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)' }}>
          <Search size={16} color="var(--color-text-tertiary)" style={{ marginRight: '8px' }} />
          <input
            type="text"
            placeholder="Search subject by name or code..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '13px' }}
          />
        </div>
      </div>

      {/* Subjects Grid */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--color-text-secondary)' }}>
          Fetching syllabus data from database...
        </div>
      ) : filteredList.length > 0 ? (
        <div style={s.subjectGrid}>
          {filteredList.map(item => (
            <div key={item._id} style={s.subjectCard}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-lg)', background: `${item.color || '#4F6EF7'}18`, color: item.color || '#4F6EF7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <BookOpen size={20} />
                    </div>
                    <div>
                      <h4 style={{ fontWeight: '700', fontSize: '16px' }}>{item.subjectName}</h4>
                      <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>{item.subjectCode || 'No Code'}</span>
                    </div>
                  </div>
                  <Badge variant={item.status === 'Published' ? 'success' : 'neutral'} size="sm">
                    {item.status}
                  </Badge>
                </div>

                <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginBottom: '16px', lineHeight: '1.4' }}>
                  {item.description || 'No description provided.'}
                </p>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--color-text-tertiary)', marginBottom: '16px' }}>
                  <Layers size={14} />
                  <span>{item.chapters ? item.chapters.length : 0} Chapters configured</span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '12px', borderTop: '1px solid var(--color-border-light)' }}>
                <button
                  onClick={() => openEditModal(item)}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', fontSize: '12px', cursor: 'pointer', fontWeight: '600' }}
                >
                  <Edit2 size={14} /> Edit
                </button>
                <button
                  onClick={() => handleDelete(item._id, item.subjectName)}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 12px', borderRadius: 'var(--radius-md)', border: '1px solid #fee2e2', background: '#fef2f2', color: '#dc2626', fontSize: '12px', cursor: 'pointer', fontWeight: '600' }}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ textAlign: 'center', padding: '48px 24px', background: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px dashed var(--color-border)' }}>
          <AlertCircle size={36} color="var(--color-text-tertiary)" style={{ marginBottom: '12px' }} />
          <h4 style={{ fontWeight: '600', marginBottom: '4px' }}>No Subjects Found</h4>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
            There are no subjects configured for {selectedBoard.toUpperCase()} Class {selectedClass} yet.
          </p>
          <Button variant="primary" iconLeft={<Plus size={16} />} onClick={openAddModal}>
            Add First Subject
          </Button>
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div style={s.modalOverlay}>
          <div style={s.modalContent}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: '700' }}>
                {editingId ? 'Edit Subject & Syllabus' : 'Add New Subject & Syllabus'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div style={s.formGroup}>
                  <label style={{ fontSize: '12px', fontWeight: '700' }}>Education Board *</label>
                  <select
                    style={s.select}
                    value={formData.board}
                    onChange={(e) => setFormData({ ...formData, board: e.target.value })}
                  >
                    {managedBoards.length > 0 ? (
                      <BoardSelectOptions boards={managedBoards} />
                    ) : (
                      <>
                        <optgroup label="National & International">
                          {BOARDS.filter(b => b.id !== 'state').map(b => (
                            <option key={b.id} value={b.id}>{b.name}</option>
                          ))}
                        </optgroup>
                        <optgroup label="State Boards">
                          {STATE_BOARDS.map(sb => (
                            <option key={sb.id} value={sb.id}>{sb.name} ({sb.state})</option>
                          ))}
                        </optgroup>
                      </>
                    )}
                  </select>
                </div>

                <div style={s.formGroup}>
                  <label style={{ fontSize: '12px', fontWeight: '700' }}>Academic Class *</label>
                  <select
                    style={s.select}
                    value={formData.class}
                    onChange={(e) => setFormData({ ...formData, class: e.target.value })}
                  >
                    {CLASSES.map(c => (
                      <option key={c.id} value={String(c.id)}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                <div style={s.formGroup}>
                  <label style={{ fontSize: '12px', fontWeight: '700' }}>Subject Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Computer Applications"
                    style={s.input}
                    value={formData.subjectName}
                    onChange={(e) => setFormData({ ...formData, subjectName: e.target.value })}
                  />
                </div>

                <div style={s.formGroup}>
                  <label style={{ fontSize: '12px', fontWeight: '700' }}>Subject Code</label>
                  <input
                    type="text"
                    placeholder="e.g. CA-101"
                    style={s.input}
                    value={formData.subjectCode}
                    onChange={(e) => setFormData({ ...formData, subjectCode: e.target.value })}
                  />
                </div>
              </div>

              <div style={s.formGroup}>
                <label style={{ fontSize: '12px', fontWeight: '700' }}>Description</label>
                <textarea
                  rows={2}
                  placeholder="Brief overview of what students will learn in this subject..."
                  style={{ ...s.input, fontFamily: 'inherit' }}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: '700', display: 'block', marginBottom: '6px' }}>Badge Color</label>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {COLOR_OPTIONS.map(c => (
                      <div
                        key={c}
                        onClick={() => setFormData({ ...formData, color: c })}
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          backgroundColor: c,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: formData.color === c ? '2px solid black' : 'none'
                        }}
                      >
                        {formData.color === c && <Check size={12} color="white" />}
                      </div>
                    ))}
                  </div>
                </div>

                <div style={s.formGroup}>
                  <label style={{ fontSize: '12px', fontWeight: '700' }}>Status</label>
                  <select
                    style={s.select}
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  >
                    <option value="Published">Published (Visible to Students)</option>
                    <option value="Draft">Draft (Hidden)</option>
                  </select>
                </div>
              </div>

              {/* Chapters & Topics Section */}
              <div style={{ marginTop: '20px', borderTop: '1px solid var(--color-border-light)', paddingTop: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h4 style={{ fontSize: '14px', fontWeight: '700' }}>Chapters & Topics Builder</h4>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/pdf"
                    style={{ display: 'none' }}
                    onChange={handleImportFileChosen}
                  />
                  <input
                    ref={importFolderRef}
                    type="file"
                    webkitdirectory=""
                    directory=""
                    multiple
                    style={{ display: 'none' }}
                    onChange={handleImportFolderChosen}
                  />
                  <div style={{ position: 'relative', marginLeft: 'auto', marginRight: '12px' }}>
                    <button
                      type="button"
                      disabled={!editingId || importProgress !== null}
                      title={editingId ? 'Fill the chapters from a folder of PDFs, or one whole-subject PDF' : 'Save this subject first, then import chapters'}
                      onClick={() => (canPickFolder ? setImportChoiceOpen((open) => !open) : importInputRef.current?.click())}
                      style={{ fontSize: '12px', color: 'var(--color-primary)', fontWeight: '600', background: 'none', border: 'none', cursor: editingId ? 'pointer' : 'not-allowed', opacity: editingId ? 1 : 0.5, display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <Upload size={14} /> {importProgress !== null ? (importStatus || `Reading… ${importProgress}%`) : 'Import chapters'}
                    </button>
                    {importProgress !== null && (
                      <button
                        type="button"
                        onClick={handleCancelImport}
                        style={{ fontSize: '12px', color: 'var(--color-danger, #EF4444)', fontWeight: '600', background: 'none', border: 'none', cursor: 'pointer', marginLeft: '8px' }}
                      >
                        Cancel
                      </button>
                    )}
                    {importChoiceOpen && importProgress === null && (
                      <div style={{ position: 'absolute', top: '100%', right: 0, zIndex: 20, marginTop: '6px', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-lg)', padding: '6px', minWidth: '240px' }}>
                        <button
                          type="button"
                          onClick={() => importFolderRef.current?.click()}
                          style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', background: 'none', border: 'none', cursor: 'pointer', borderRadius: 'var(--radius-md)', fontSize: '12px' }}
                        >
                          <strong>Choose a folder</strong>
                          <div style={{ color: 'var(--color-text-secondary)' }}>one PDF per chapter</div>
                        </button>
                        <button
                          type="button"
                          onClick={() => importInputRef.current?.click()}
                          style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', background: 'none', border: 'none', cursor: 'pointer', borderRadius: 'var(--radius-md)', fontSize: '12px' }}
                        >
                          <strong>Choose a PDF</strong>
                          <div style={{ color: 'var(--color-text-secondary)' }}>one book, split into chapters</div>
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddChapter}
                    style={{ fontSize: '12px', color: 'var(--color-primary)', fontWeight: '600', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Plus size={14} /> Add Chapter
                  </button>
                </div>

                {importAnalysis && (
                  <ImportFromPdfPanel
                    key={importAnalysis.file?.fileHash || importAnalysis.folderName || 'import'}
                    syllabusId={editingId}
                    chapters={formData.chapters}
                    analysis={importAnalysis}
                    onApply={handleApplyImport}
                    onCancel={() => setImportAnalysis(null)}
                  />
                )}

                {formData.chapters.length === 0 && !importAnalysis && (
                  <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                    {editingId
                      ? 'No chapters yet. Use Add Chapter, or Import chapters to fill them from PDFs.'
                      : 'No chapters yet. Add one now, or save the subject first and then import chapters from PDFs.'}
                  </p>
                )}

                {formData.chapters.map((ch, chIdx) => (
                  <div key={chIdx} style={s.chapterBox}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                      <input
                        type="text"
                        placeholder="Chapter Title (e.g. Chapter 1: Algorithms)"
                        value={ch.title}
                        onChange={(e) => handleChapterChange(chIdx, 'title', e.target.value)}
                        style={{ ...s.input, width: '100%', fontWeight: '600' }}
                      />
                      <button
                        type="button"
                        aria-label="Remove chapter"
                        onClick={() => handleRemoveChapter(chIdx)}
                        style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer' }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    <input
                      type="text"
                      placeholder="Chapter Description"
                      value={ch.description}
                      onChange={(e) => handleChapterChange(chIdx, 'description', e.target.value)}
                      style={{ ...s.input, width: '100%', fontSize: '12px', marginBottom: '8px' }}
                    />

                    {/* Chapter-wide material, one box per kind */}
                    {CHAPTER_FIELDS.map((field) => (
                      <ResourceEditor
                        key={field.key}
                        field={field}
                        resources={ch.resources || []}
                        onAdd={(type, category) => handleAddResource(chIdx, null, type, category)}
                        onChange={(id, name, value) => handleResourceChange(chIdx, null, id, name, value)}
                        onRemove={(id) => handleRemoveResource(chIdx, null, id)}
                        onError={(msg) => toast?.error?.(msg)}
                        onUploadStart={() => { activeUploadsRef.current += 1; }}
                        onUploadEnd={() => { activeUploadsRef.current -= 1; }}
                      />
                    ))}

                    {/* Topics Sub-list */}
                    <div style={{ marginLeft: '12px' }}>
                      <span style={{ fontSize: '11px', fontWeight: '700', color: 'var(--color-text-tertiary)', textTransform: 'uppercase' }}>Topics:</span>
                      {ch.topics.map((t, tIdx) => (
                        <div key={tIdx} style={{ marginTop: '8px', paddingBottom: '8px', borderBottom: tIdx < ch.topics.length - 1 ? '1px dashed var(--color-border-light)' : 'none' }}>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <input
                              type="text"
                              placeholder="Topic name"
                              value={t.name}
                              onChange={(e) => handleTopicChange(chIdx, tIdx, e.target.value)}
                              style={{ ...s.input, padding: '4px 8px', fontSize: '12px', flex: 1 }}
                            />
                            <button
                              type="button"
                              aria-label="Remove topic"
                              onClick={() => handleRemoveTopic(chIdx, tIdx)}
                              style={{ background: 'none', border: 'none', color: '#999', cursor: 'pointer' }}
                            >
                              <X size={14} />
                            </button>
                          </div>
                          {/* What the student actually studies this topic from */}
                          <ResourceEditor
                            resources={t.resources || []}
                            onAdd={(type) => handleAddResource(chIdx, tIdx, type)}
                            onChange={(id, name, value) => handleResourceChange(chIdx, tIdx, id, name, value)}
                            onRemove={(id) => handleRemoveResource(chIdx, tIdx, id)}
                            onError={(msg) => toast?.error?.(msg)}
                            onUploadStart={() => { activeUploadsRef.current += 1; }}
                            onUploadEnd={() => { activeUploadsRef.current -= 1; }}
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => handleAddTopic(chIdx)}
                        style={{ fontSize: '11px', color: 'var(--color-primary)', background: 'none', border: 'none', cursor: 'pointer', marginTop: '6px', fontWeight: '600' }}
                      >
                        + Add Topic
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
                <Button variant="outline" type="button" onClick={() => setIsModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" type="submit">
                  {editingId ? 'Save Changes' : 'Publish Syllabus'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SyllabusManagement;
