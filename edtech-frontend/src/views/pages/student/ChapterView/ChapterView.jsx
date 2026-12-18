import React, { useState, useEffect } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Circle, FileDown, Sparkles, Play, FileText, X, ExternalLink } from 'lucide-react';
import { ROUTES } from '../../../../config/routes';
import AskAIButton from '../../../components/common/AskAIButton/AskAIButton';
import Card from '../../../components/common/Card/Card';
import Badge from '../../../components/common/Badge/Badge';
import { downloadPDF } from '../../../../utils/pdfGenerator';
import { normalizeResources, toEmbedUrl, isSafeUrl } from '../../../../utils/resourceUtils';
import { resourceOpenUrl } from '../../../../utils/resourceLinks';
import syllabusManagementService from '../../../../models/services/syllabusManagementService';
import { useSyllabusState } from '../../../../models/context/SyllabusContext';

const s = {
  grid: {
    width: '100%'
  },
  header: {
    background: 'var(--color-surface)',
    borderRadius: 'var(--radius-2xl)',
    padding: 'var(--space-6)',
    boxShadow: 'var(--shadow-sm)',
    border: '1px solid var(--color-border-light)',
    marginBottom: 'var(--space-8)'
  },
  topicRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 'var(--space-4)',
    borderBottom: '1px solid var(--color-border-light)',
    cursor: 'pointer'
  },
  resourceChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '4px 10px',
    borderRadius: 'var(--radius-full, 999px)',
    border: '1px solid var(--color-border)',
    background: 'var(--color-surface)',
    fontSize: 'var(--text-xs)',
    fontWeight: '600',
    cursor: 'pointer',
    maxWidth: '100%'
  },
  playerOverlay: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(15, 23, 42, 0.78)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 'var(--space-4)',
    zIndex: 1200
  },
  sidebarCard: {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 'var(--radius-xl)',
    padding: 'var(--space-6)',
    marginBottom: 'var(--space-6)',
    boxShadow: 'var(--shadow-sm)'
  },
  resourceBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    padding: 'var(--space-3) var(--space-4)',
    borderRadius: 'var(--radius-lg)',
    border: '1.5px solid var(--color-border)',
    fontSize: 'var(--text-sm)',
    fontWeight: '600',
    background: 'var(--color-surface)',
    cursor: 'pointer',
    transition: 'all 0.2s',
    marginBottom: 'var(--space-3)'
  }
};

/**
 * One attachment on a topic or on the chapter. Videos open in an inline player
 * when the link is embeddable (YouTube/Vimeo); everything else, including PDFs
 * and non-embeddable video links, opens in a new tab.
 */
const ResourceChip = ({ resource, onPlay }) => {
  const isVideo = resource.type === 'video';
  const accent = isVideo ? '#7C5CFC' : 'var(--color-accent)';

  const handleClick = (e) => {
    e.stopPropagation();
    if (!isSafeUrl(resource.url)) return;
    if (isVideo && toEmbedUrl(resource.url)) {
      onPlay(resource);
      return;
    }
    window.open(resourceOpenUrl(resource), '_blank', 'noopener,noreferrer');
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      style={{ ...s.resourceChip, color: accent, borderColor: accent }}
      title={resource.title}
      aria-label={`${isVideo ? 'Play video' : 'Open PDF'}: ${resource.title}`}
    >
      {isVideo ? <Play size={12} /> : <FileText size={12} />}
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '180px' }}>
        {resource.title}
      </span>
      {resource.duration && (
        <span style={{ color: 'var(--color-text-tertiary)', fontWeight: '500' }}>{resource.duration}</span>
      )}
    </button>
  );
};

const SkeletonLine = ({ width = '100%', height = 14 }) => (
  <div style={{
    width,
    height,
    borderRadius: '6px',
    background: 'var(--color-bg-alt, #eef1f5)',
    animation: 'skeleton-pulse 1.4s ease-in-out infinite'
  }} />
);

const ChapterView = () => {
  const { chapterId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { userSubscriptionStatus } = useSyllabusState();
  const [chapter, setChapter] = useState(null);
  const [loading, setLoading] = useState(true);
  const [topics, setTopics] = useState([]);
  const [chapterResources, setChapterResources] = useState([]);
  const [activeVideo, setActiveVideo] = useState(null);

  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    if (userSubscriptionStatus !== 'ACTIVE') {
      alert('Subscription plan required to access course content! Redirecting to Subscription Plans...');
      navigate(ROUTES.MY_SYLLABUS);
      return;
    }

    const fetchChapterData = async () => {
      setLoading(true);
      try {
        if (chapterId) {
          const res = await syllabusManagementService.getChapterById(chapterId);
          if (res.data) {
            setChapter(res.data);
            setTopics((res.data.topics || []).map((t, idx) => ({
              id: t.id || t._id || `t-${idx}`,
              name: t.name || t.title || `Topic ${idx + 1}`,
              completed: !!t.completed,
              resources: normalizeResources(t.resources)
            })));
            setChapterResources(normalizeResources(res.data.resources));
          }
        }
      } catch (err) {
        console.warn('Could not fetch chapter by ID, using default chapter view:', err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchChapterData();
  }, [chapterId]);

  const toggleTopic = (id) => {
    setTopics(prev => prev.map(t => t.id === id ? { ...t, completed: !t.completed } : t));
  };

  const activeTitle = chapter?.chapterName || location.state?.chapterName || 'Chapter Study & Practice Notes';
  const activeDesc = chapter?.description || 'Explore core concepts, step-by-step solved examples, and practice sheets.';
  const activeSubject = chapter?.subject || location.state?.subjectName || 'General Syllabus';

  const startDownload = () => {
    if (isDownloading || loading) return;
    setIsDownloading(true);
    try {
      downloadPDF(
        activeTitle.replace(/[^a-zA-Z0-9]/g, '_'),
        activeTitle,
        activeSubject,
        chapter?.classId || '',
        activeDesc,
        topics.map(t => ({ title: t.name, content: '' }))
      );
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div>
      <Link to={ROUTES.MY_SYLLABUS} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--color-text-secondary)', marginBottom: 'var(--space-4)', fontSize: 'var(--text-sm)', textDecoration: 'none' }}>
        <ArrowLeft size={16} /> Back to Subject
      </Link>

      <div style={s.header}>
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <SkeletonLine width="110px" height={22} />
            <SkeletonLine width="55%" height={28} />
            <SkeletonLine width="35%" />
          </div>
        ) : (
          <>
            <Badge variant="primary" style={{ marginBottom: 'var(--space-2)' }}>
              {chapter?.chapterNumber ? `Chapter ${chapter.chapterNumber}` : 'Official Notes'}
            </Badge>
            <h2 style={{ fontSize: 'var(--text-2xl)', fontWeight: '800', fontFamily: 'var(--font-heading)', marginBottom: 'var(--space-2)' }}>
              {activeTitle}
            </h2>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
              {activeDesc}
            </p>
          </>
        )}
        {!loading && (
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginTop: 'var(--space-3)' }}>
            <AskAIButton subject={activeSubject} context={{ chapterId, chapterName: activeTitle }}>
              Ask AI about this chapter
            </AskAIButton>
            <AskAIButton practice subject={activeSubject} context={{ chapterId, chapterName: activeTitle }}>
              Practice quiz
            </AskAIButton>
          </div>
        )}
      </div>

      <div style={s.grid} className="responsive-grid-2-1">
        {/* Left Side: Topic Flow */}
        <Card style={{ padding: 0 }}>
          <div style={{ padding: 'var(--space-5) var(--space-6)', borderBottom: '1px solid var(--color-border-light)' }}>
            <h3 style={{ fontSize: 'var(--text-base)', fontWeight: '700' }}>Topic-wise Learning Flow</h3>
          </div>
          <div>
            {loading && [0, 1, 2, 3].map((i) => (
              <div key={`sk-${i}`} style={{ ...s.topicRow, cursor: 'default' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', width: '100%' }}>
                  <SkeletonLine width="20px" height={20} />
                  <SkeletonLine width={`${55 + i * 7}%`} />
                </div>
              </div>
            ))}
            {!loading && topics.length === 0 && (
              <div style={{ padding: 'var(--space-6)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                No topics have been added to this chapter yet.
              </div>
            )}
            {!loading && topics.map((topic, index) => (
              <div
                key={topic.id}
                style={{ ...s.topicRow, alignItems: 'flex-start', flexDirection: 'column', gap: 'var(--space-2)' }}
                onClick={() => toggleTopic(topic.id)}
                className="subject-card-hover"
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 'var(--space-3)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    {topic.completed ? (
                      <CheckCircle2 size={20} color="var(--color-success)" />
                    ) : (
                      <Circle size={20} color="var(--color-text-tertiary)" />
                    )}
                    <span style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: '500',
                      color: topic.completed ? 'var(--color-text-tertiary)' : 'var(--color-text-primary)',
                      textDecoration: topic.completed ? 'line-through' : 'none'
                    }}>
                      {index + 1}. {topic.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(ROUTES.AI_CHAT, {
                        state: {
                          subject: activeSubject,
                          context: { chapterId, chapterName: activeTitle, topic: topic.name },
                          prefill: `Explain "${topic.name}" step by step`,
                        },
                      });
                    }}
                    title={`Ask AI about ${topic.name}`}
                    aria-label={`Ask AI about ${topic.name}`}
                    style={{ display: 'flex', alignItems: 'center', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-accent)', padding: '4px' }}
                  >
                    <Sparkles size={16} />
                  </button>
                </div>

                {/* Study material attached to this topic */}
                {topic.resources.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', paddingLeft: '36px' }}>
                    {topic.resources.map((r) => (
                      <ResourceChip key={r.id} resource={r} onPlay={setActiveVideo} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* Right Side: Chapter Study Resources */}
        <div>
          {chapterResources.length > 0 && (
            <div style={s.sidebarCard}>
              <h3 style={{ fontSize: 'var(--text-base)', fontWeight: '700', marginBottom: 'var(--space-4)' }}>Chapter Resources</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
                {chapterResources.map((r) => (
                  <ResourceChip key={r.id} resource={r} onPlay={setActiveVideo} />
                ))}
              </div>
            </div>
          )}

          <div style={s.sidebarCard}>
            <h3 style={{ fontSize: 'var(--text-base)', fontWeight: '700', marginBottom: 'var(--space-4)' }}>Downloadable Resources</h3>
            <button
              style={s.resourceBtn}
              className="subject-card-hover"
              onClick={startDownload}
              disabled={isDownloading || loading}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileDown size={16} color="var(--color-accent)" />
                <span>{isDownloading ? 'Preparing PDF...' : 'Chapter Notes (PDF)'}</span>
              </div>
            </button>
          </div>
        </div>
      </div>

      {activeVideo && (
        <div
          style={s.playerOverlay}
          onClick={() => setActiveVideo(null)}
          role="dialog"
          aria-modal="true"
          aria-label={activeVideo.title}
        >
          <div
            style={{ width: 'min(900px, 100%)', background: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', overflow: 'hidden' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', padding: 'var(--space-4)' }}>
              <h3 style={{ fontSize: 'var(--text-base)', fontWeight: '700' }}>{activeVideo.title}</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <a
                  href={activeVideo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open in a new tab"
                  style={{ display: 'flex', color: 'var(--color-text-secondary)' }}
                >
                  <ExternalLink size={16} />
                </a>
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  aria-label="Close video"
                  style={{ display: 'flex', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)' }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <div style={{ position: 'relative', width: '100%', paddingTop: '56.25%', background: '#000' }}>
              <iframe
                src={toEmbedUrl(activeVideo.url)}
                title={activeVideo.title}
                allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 'none' }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChapterView;
