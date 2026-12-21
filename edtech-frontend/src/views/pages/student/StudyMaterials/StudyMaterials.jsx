import React, { useState, useEffect, useMemo } from 'react';
import { Search, RotateCcw, X, FileText, Video, ExternalLink } from 'lucide-react';
import { BOARDS, STATE_BOARDS, CLASSES, resolveBoardInfo } from '../../../../config/constants';
import { ROUTES, generateRoute } from '../../../../config/routes';
import { useAuth } from '../../../../models/context/AuthContext';
import { useSyllabusState } from '../../../../models/context/SyllabusContext';
import useDikshaController, { useDikshaFilters } from '../../../../controllers/useDikshaController';
import syllabusManagementService from '../../../../models/services/syllabusManagementService';
import { isSafeUrl, resolveUploadUrl } from '../../../../utils/resourceUtils';
import CustomSelect from '../../../components/common/CustomSelect/CustomSelect';
import Input from '../../../components/common/Input/Input';
import Badge from '../../../components/common/Badge/Badge';
import DikshaFilters from '../../../components/diksha/DikshaFilters/DikshaFilters';
import DikshaResourceGrid from '../../../components/diksha/DikshaResourceGrid/DikshaResourceGrid';
import styles from './StudyMaterials.module.css';

const BOARD_OPTIONS = [
  ...BOARDS.filter((b) => b.id !== 'state').map((b) => ({ id: b.id, name: b.name, subtitle: b.fullName })),
  ...STATE_BOARDS.map((sb) => ({ id: sb.id, name: sb.name, state: sb.state, code: sb.code })),
];

const CLASS_OPTIONS = CLASSES.map((c) => ({ id: String(c.id), name: c.name }));

/**
 * Maps the stored profile board ('CBSE', 'state-mp', 'MP Board', 'State Board'...) to a
 * board option id. A generic "State Board" falls back to the state picked in SyllabusContext.
 */
const resolveUserBoard = (userBoard, fallbackStateBoard) => {
  const v = String(userBoard || '').trim().toLowerCase();
  if (BOARD_OPTIONS.some((o) => o.id === v)) return v;
  const state = STATE_BOARDS.find(
    (sb) => v === sb.name.toLowerCase() || v === sb.code.toLowerCase() || (v && v.includes(sb.state.toLowerCase()))
  );
  if (state) return state.id;
  if (v.startsWith('state')) return fallbackStateBoard || 'state-mp';
  return 'cbse';
};

// Returns null when the class is unknown. It must not fall back to '10': showing Class 10
// material to a student of another class is the defect this page shares with the syllabus.
const resolveUserClass = (classId, fallbackClass) => {
  const n = String(classId || '').match(/\d+/)?.[0];
  if (n && CLASS_OPTIONS.some((c) => c.id === String(Number(n)))) return String(Number(n));
  const f = String(fallbackClass || '').match(/\d+/)?.[0];
  return f && CLASS_OPTIONS.some((c) => c.id === String(Number(f))) ? String(Number(f)) : null;
};

const StudyMaterials = () => {
  const { user } = useAuth();
  const { selectedStateBoard, selectedClass } = useSyllabusState();

  const [initial] = useState(() => ({
    board: resolveUserBoard(user?.board, selectedStateBoard),
    grade: resolveUserClass(user?.classId, selectedClass),
  }));

  // Results always use exactly the board + class shown in the selectors (strict on the server).
  const [board, setBoard] = useState(initial.board);
  const [grade, setGrade] = useState(initial.grade);
  const [subject, setSubject] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [adminMaterials, setAdminMaterials] = useState([]);

  useEffect(() => {
    let cancelled = false;
    syllabusManagementService
      .getEducationalMaterials()
      .then((res) => {
        if (!cancelled && Array.isArray(res?.data)) setAdminMaterials(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const hasScope = Boolean(board && grade);
  const filters = useDikshaFilters({ board, grade, enabled: hasScope });
  const list = useDikshaController({ board, grade, subject, type, q, page, enabled: hasScope });

  const matchedAdminMaterials = useMemo(() => {
    if (!hasScope || !adminMaterials.length) return [];
    const targetBoard = resolveBoardInfo(board);
    const qLower = q.trim().toLowerCase();

    return adminMaterials.filter((m) => {
      if (m.isDeleted) return false;

      const mBoard = String(m.board || '').trim().toLowerCase();
      if (mBoard && mBoard !== 'all') {
        const mBoardInfo = resolveBoardInfo(m.board);
        if (mBoardInfo.id !== targetBoard.id && mBoard !== String(board).toLowerCase()) {
          return false;
        }
      }

      const mClass = String(m.classId || '').trim().toLowerCase();
      if (mClass && mClass !== 'all') {
        const mDigits = mClass.match(/\d+/)?.[0];
        if (mDigits && String(Number(mDigits)) !== String(grade)) return false;
      }

      if (subject && m.subject && String(m.subject).toLowerCase() !== subject.toLowerCase()) {
        return false;
      }

      if (type && m.materialType && !String(m.materialType).toLowerCase().includes(type.toLowerCase())) {
        return false;
      }

      if (qLower) {
        const hay = `${m.materialTitle || ''} ${m.subject || ''} ${m.chapter || ''} ${m.description || ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }

      return true;
    });
  }, [adminMaterials, board, grade, subject, type, q, hasScope]);

  const boardName = BOARD_OPTIONS.find((o) => o.id === board)?.name || board;
  const isDefaultScope = board === initial.board && grade === initial.grade;

  const changeScope = (nextBoard, nextGrade) => {
    setBoard(nextBoard);
    setGrade(nextGrade);
    setSubject('');
    setType('');
    setPage(1);
  };

  const getLink = (item) => generateRoute(ROUTES.STUDY_MATERIAL_DETAIL, { contentId: item.id });

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <div>
            <h1 className={styles.headerTitle}>Study Materials</h1>
            <p className={styles.headerSubtitle}>
              {hasScope
                ? <>Free, openly licensed resources from DIKSHA for <strong>{boardName}</strong> · <strong>Class {grade}</strong> only</>
                : 'Choose your class to see DIKSHA resources for it.'}
            </p>
          </div>
          {!isDefaultScope && (
            <button type="button" className={styles.resetButton} onClick={() => changeScope(initial.board, initial.grade)}>
              <RotateCcw size={14} /> My board &amp; class
            </button>
          )}
        </div>

        <div className={styles.controls}>
          <CustomSelect
            label="Board"
            value={board}
            options={BOARD_OPTIONS}
            onChange={(id) => changeScope(id, grade)}
            searchable
            className={styles.select}
          />
          <CustomSelect
            label="Class"
            value={grade}
            options={CLASS_OPTIONS}
            onChange={(id) => changeScope(board, id)}
            className={styles.select}
          />
          <Input
            label="Search"
            name="diksha-search"
            placeholder="Search DIKSHA (e.g. polynomials, photosynthesis)"
            value={q}
            maxLength={100}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            iconLeft={<Search size={16} />}
            iconRight={
              q ? (
                <button type="button" className={styles.clearSearch} aria-label="Clear search" onClick={() => setQ('')}>
                  <X size={14} />
                </button>
              ) : null
            }
            className={styles.search}
          />
        </div>

        {filters.available && !filters.error && (
          <DikshaFilters
            types={filters.types}
            subjects={filters.subjects}
            activeType={type}
            activeSubject={subject}
            onTypeChange={(t) => {
              setType(t);
              setPage(1);
            }}
            onSubjectChange={(s) => {
              setSubject(s);
              setPage(1);
            }}
          />
        )}
      </header>

      {!hasScope ? (
        <p className={styles.headerSubtitle} style={{ padding: 'var(--space-6) 0' }}>
          Select a class above to load study materials.
        </p>
      ) : (
        <>
          {matchedAdminMaterials.length > 0 && (
            <section style={{ marginBottom: 'var(--space-8)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
                <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: '700', fontFamily: 'var(--font-heading)', margin: 0 }}>
                  Curated Platform Materials ({matchedAdminMaterials.length})
                </h2>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
                  Uploaded by Admin for {boardName} · Class {grade}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 'var(--space-4)' }}>
                {matchedAdminMaterials.map((mat) => {
                  const isVideo = mat.materialType === 'Videos';
                  return (
                    <div
                      key={mat._id}
                      style={{
                        background: 'var(--color-surface)',
                        border: '1px solid var(--color-border-light)',
                        borderRadius: 'var(--radius-xl)',
                        padding: 'var(--space-5)',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 'var(--space-3)',
                        boxShadow: 'var(--shadow-sm)',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                          <Badge variant={isVideo ? 'secondary' : 'primary'} size="sm">
                            {mat.materialType || 'PDF Notes'}
                          </Badge>
                          {mat.version && (
                            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', fontWeight: '600' }}>
                              {mat.version}
                            </span>
                          )}
                        </div>
                        <h3 style={{ fontSize: 'var(--text-base)', fontWeight: '700', margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {isVideo ? <Video size={16} color="#7C5CFC" /> : <FileText size={16} color="var(--color-primary)" />}
                          <span>{mat.materialTitle}</span>
                        </h3>
                        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', margin: '0 0 6px 0' }}>
                          {mat.subject}{mat.chapter ? ` • ${mat.chapter}` : ''}
                        </p>
                        {mat.description && (
                          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', margin: 0 }}>
                            {mat.description}
                          </p>
                        )}
                      </div>
                      {isSafeUrl(mat.fileUrl) && (
                        <a
                          href={resolveUploadUrl(mat.fileUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--color-primary)', fontWeight: '600', fontSize: 'var(--text-xs)', textDecoration: 'none' }}
                        >
                          Open Resource <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <DikshaResourceGrid
            items={list.items}
            loading={list.loading}
            error={list.error}
            onRetry={list.retry}
            available={list.available}
            unavailableText={`DIKSHA doesn't have resources for ${boardName} · Class ${grade}. Try CBSE or a state board.`}
            emptyText={q ? `No DIKSHA resources match "${q.trim()}".` : 'No DIKSHA resources match these filters.'}
            pagination={list.pagination}
            onPageChange={(p) => {
              setPage(p);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            getLink={getLink}
          />
        </>
      )}
    </div>
  );
};

export default StudyMaterials;
