import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  FileText,
  Video,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  AlertCircle,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { resolveBoardInfo } from '../../../../config/constants';
import { ROUTES, generateRoute } from '../../../../config/routes';
import syllabusService from '../../../../models/services/syllabusService';
import { isSafeUrl, normalizeResources, resolveUploadUrl } from '../../../../utils/resourceUtils';
import Button from '../../../components/common/Button/Button';
import Badge from '../../../components/common/Badge/Badge';

const s = {
  page: { paddingTop: 'var(--space-12)' },
  back: {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--space-2)',
    padding: 'var(--space-4) var(--space-6)',
    color: 'var(--color-text-secondary)',
    fontSize: 'var(--text-sm)',
    fontWeight: '500',
    maxWidth: 'var(--max-width)',
    margin: '0 auto',
    textDecoration: 'none',
  },
  hero: { background: 'var(--gradient-surface)', padding: 'var(--space-8) 0 var(--space-12)' },
  container: { maxWidth: 'var(--max-width)', margin: '0 auto', padding: '0 var(--space-6)' },
  title: { fontSize: 'var(--text-4xl)', fontWeight: '800', marginBottom: 'var(--space-4)', fontFamily: 'var(--font-heading)' },
  meta: { display: 'flex', gap: 'var(--space-4)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' },
  metaItem: { display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' },
  desc: { fontSize: 'var(--text-lg)', color: 'var(--color-text-secondary)', lineHeight: '1.6', maxWidth: '680px' },
  chaptersSection: { padding: 'var(--space-12) 0 var(--space-20)' },
  sectionTitle: { fontSize: 'var(--text-2xl)', fontWeight: '700', marginBottom: 'var(--space-6)', fontFamily: 'var(--font-heading)' },
  chapterCard: {
    background: 'var(--color-surface)',
    borderRadius: 'var(--radius-lg)',
    border: '1px solid var(--color-border-light)',
    marginBottom: 'var(--space-3)',
    overflow: 'hidden',
  },
  chapterHeader: {
    padding: 'var(--space-5) var(--space-6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    cursor: 'pointer',
    gap: 'var(--space-4)',
  },
  chapterLeft: { display: 'flex', alignItems: 'center', gap: 'var(--space-4)' },
  chapterNum: {
    width: '36px',
    height: '36px',
    borderRadius: 'var(--radius-md)',
    background: 'var(--color-bg)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: '700',
    color: 'var(--color-primary)',
    fontSize: 'var(--text-sm)',
    flexShrink: 0,
  },
  chapterInfo: { display: 'flex', flexDirection: 'column', gap: '2px' },
  chapterTitle: { fontWeight: '600', fontSize: 'var(--text-base)' },
  chapterMeta: { display: 'flex', gap: 'var(--space-3)', fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', flexWrap: 'wrap' },
  chapterRight: { display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 },
  chapterBody: {
    padding: '0 var(--space-6) var(--space-5)',
    borderTop: '1px solid var(--color-border-light)',
    background: 'var(--color-bg)',
  },
  topicItem: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 'var(--space-3)',
    padding: 'var(--space-3) 0',
    borderBottom: '1px dashed var(--color-border-light)',
    fontSize: 'var(--text-sm)',
  },
  materialCard: {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 'var(--radius-lg)',
    padding: 'var(--space-4) var(--space-5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 'var(--space-4)',
  },
};

const CourseDetail = () => {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [expandedIndex, setExpandedIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    syllabusService
      .getSyllabusById(courseId)
      .then((res) => {
        if (!cancelled) setCourse(res.data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err?.response?.status === 404
              ? 'This course is no longer available or is currently in draft.'
              : 'Could not load course details. Please try again.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [courseId]);

  if (loading) {
    return (
      <div style={s.page}>
        <Link to={ROUTES.COURSES} style={s.back}>
          <ArrowLeft size={16} /> Back to Courses
        </Link>
        <div style={{ ...s.container, padding: 'var(--space-12) var(--space-6)', color: 'var(--color-text-secondary)' }}>
          Loading course curriculum...
        </div>
      </div>
    );
  }

  if (error || !course) {
    return (
      <div style={s.page}>
        <Link to={ROUTES.COURSES} style={s.back}>
          <ArrowLeft size={16} /> Back to Courses
        </Link>
        <div style={{ ...s.container, padding: 'var(--space-12) var(--space-6)' }}>
          <div style={{ padding: 'var(--space-8)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', border: '1px solid var(--color-border-light)', textAlign: 'center' }}>
            <AlertCircle size={32} color="var(--color-text-tertiary)" style={{ marginBottom: '12px' }} />
            <h2 style={{ fontSize: 'var(--text-xl)', fontWeight: '700', marginBottom: '8px' }}>Course Not Found</h2>
            <p style={{ color: 'var(--color-text-secondary)', marginBottom: '20px' }}>{error}</p>
            <Button variant="primary" onClick={() => navigate(ROUTES.COURSES)}>
              Browse All Courses
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const boardInfo = resolveBoardInfo(course.board);
  const classLabel = String(course.class || '').match(/\d+/)?.[0]
    ? `Class ${String(course.class).match(/\d+/)[0]}`
    : course.class || 'All Classes';
  const chapters = Array.isArray(course.chapters) ? course.chapters : [];
  const materials = Array.isArray(course.materials) ? course.materials : [];
  const totalTopics = chapters.reduce((sum, ch) => sum + (ch.topics?.length || 0), 0);

  return (
    <div style={s.page}>
      <Link to={ROUTES.COURSES} style={s.back}>
        <ArrowLeft size={16} /> Back to Courses
      </Link>

      <section style={s.hero}>
        <div style={s.container}>
          <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'center' }}>
            <Badge variant="primary">{boardInfo.name}</Badge>
            <Badge variant="neutral">{classLabel}</Badge>
            {course.subjectCode && <Badge variant="neutral">{course.subjectCode}</Badge>}
            {Number(course.price) > 0 && <Badge variant="success">₹{course.price}/mo</Badge>}
          </div>

          <h1 style={s.title}>{course.subjectName}</h1>

          <div style={s.meta}>
            <span style={s.metaItem}>
              <BookOpen size={16} /> {chapters.length} {chapters.length === 1 ? 'Chapter' : 'Chapters'}
            </span>
            {totalTopics > 0 && (
              <span style={s.metaItem}>
                <CheckCircle2 size={16} /> {totalTopics} {totalTopics === 1 ? 'Topic' : 'Topics'}
              </span>
            )}
            <span style={s.metaItem}><FileText size={16} /> Notes & PDFs</span>
            <span style={s.metaItem}><Video size={16} /> Video Lessons</span>
          </div>

          <p style={s.desc}>
            {course.description || `Comprehensive ${course.subjectName} course aligned with the ${boardInfo.name} ${classLabel} syllabus.`}
          </p>

          <div style={{ marginTop: 'var(--space-6)', display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
            <Button
              variant="primary"
              iconLeft={<Sparkles size={16} />}
              onClick={() => navigate(generateRoute(ROUTES.SUBJECT_DETAIL, { subjectId: course._id }))}
            >
              Open in Student Portal
            </Button>
          </div>
        </div>
      </section>

      <section style={s.chaptersSection}>
        <div style={s.container}>
          <h2 style={s.sectionTitle}>Chapters ({chapters.length})</h2>
          {chapters.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)' }}>No chapters published yet for this subject.</p>
          ) : (
            chapters.map((ch, idx) => {
              const chResources = normalizeResources(ch.resources);
              const topics = Array.isArray(ch.topics) ? ch.topics : [];
              const hasVideo = chResources.some((r) => r.type === 'video') ||
                topics.some((t) => normalizeResources(t.resources).some((r) => r.type === 'video'));
              const hasNotes = chResources.some((r) => r.type !== 'video') ||
                topics.some((t) => normalizeResources(t.resources).some((r) => r.type !== 'video'));
              const isOpen = expandedIndex === idx;

              return (
                <div key={ch._id || idx} style={s.chapterCard}>
                  <div
                    style={s.chapterHeader}
                    onClick={() => setExpandedIndex(isOpen ? -1 : idx)}
                  >
                    <div style={s.chapterLeft}>
                      <div style={s.chapterNum}>{idx + 1}</div>
                      <div style={s.chapterInfo}>
                        <span style={s.chapterTitle}>{ch.title || ch.chapterName}</span>
                        <div style={s.chapterMeta}>
                          {topics.length > 0 && <span>{topics.length} {topics.length === 1 ? 'Topic' : 'Topics'}</span>}
                          {ch.estimatedStudyTime && <span>• {ch.estimatedStudyTime}</span>}
                          {ch.description && <span>• {ch.description}</span>}
                        </div>
                      </div>
                    </div>
                    <div style={s.chapterRight}>
                      {hasVideo && <Badge variant="primary" size="sm">Video</Badge>}
                      {hasNotes && <Badge variant="success" size="sm">Notes</Badge>}
                      {isOpen ? (
                        <ChevronDown size={18} color="var(--color-text-tertiary)" />
                      ) : (
                        <ChevronRight size={18} color="var(--color-text-tertiary)" />
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div style={s.chapterBody}>
                      {topics.length > 0 ? (
                        topics.map((topic, tIdx) => {
                          const tRes = normalizeResources(topic.resources);
                          return (
                            <div key={topic._id || tIdx} style={s.topicItem}>
                              <span>{tIdx + 1}. {topic.name || topic.title}</span>
                              {tRes.length > 0 && (
                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                  {tRes.map((r) => (
                                    isSafeUrl(r.url) ? (
                                      <a
                                        key={r.id}
                                        href={resolveUploadUrl(r.url)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{ fontSize: 'var(--text-xs)', fontWeight: '600', color: 'var(--color-primary)', display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none' }}
                                      >
                                        {r.type === 'video' ? <Video size={12} /> : <FileText size={12} />}
                                        {r.title}
                                      </a>
                                    ) : null
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', paddingTop: 'var(--space-3)' }}>
                          {ch.learningObjectives || ch.description || 'Core syllabus module.'}
                        </p>
                      )}

                      {chResources.length > 0 && (
                        <div style={{ marginTop: 'var(--space-3)', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                          {chResources.map((r) => (
                            isSafeUrl(r.url) ? (
                              <a
                                key={r.id}
                                href={resolveUploadUrl(r.url)}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ fontSize: 'var(--text-xs)', fontWeight: '600', color: 'var(--color-accent)', display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none' }}
                              >
                                {r.type === 'video' ? <Video size={13} /> : <FileText size={13} />}
                                {r.title} <ExternalLink size={11} />
                              </a>
                            ) : null
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {materials.length > 0 && (
            <div style={{ marginTop: 'var(--space-10)' }}>
              <h2 style={s.sectionTitle}>Published Study Materials ({materials.length})</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                {materials.map((mat) => (
                  <div key={mat._id} style={s.materialCard}>
                    <div>
                      <div style={{ fontWeight: '600', fontSize: 'var(--text-base)' }}>{mat.title}</div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
                        {mat.materialType || 'Material'} {mat.duration ? `• ${mat.duration}` : ''} {mat.version ? `• ${mat.version}` : ''}
                      </div>
                    </div>
                    {isSafeUrl(mat.url) && (
                      <a
                        href={resolveUploadUrl(mat.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--color-primary)', fontWeight: '600', fontSize: 'var(--text-sm)', textDecoration: 'none' }}
                      >
                        Open <ExternalLink size={14} />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default CourseDetail;
