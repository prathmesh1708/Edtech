import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Plus, 
  Trash2, 
  FileText, 
  BookOpen, 
  Video, 
  Download, 
  Search, 
  Play, 
  X, 
  ChevronDown, 
  ChevronUp, 
  Sparkles,
  FileDown,
  Info,
  Clock,
  Filter,
  Check
} from 'lucide-react';
import { useAuth } from '../../../../models/context/AuthContext';
import { resolveBoardInfo } from '../../../../config/constants';
import useContentController from '../../../../controllers/useContentController';
import syllabusManagementService from '../../../../models/services/syllabusManagementService';
import syllabusService from '../../../../models/services/syllabusService';
import { collectSyllabusResources, DOWNLOADABLE_MATERIAL_TYPES } from '../../../../utils/syllabusResourceUtils';
import Button from '../../../components/common/Button/Button';
import Input from '../../../components/common/Input/Input';
import Card from '../../../components/common/Card/Card';
import Badge from '../../../components/common/Badge/Badge';
import { downloadPDF } from '../../../../utils/pdfGenerator';
import { resolveUploadUrl } from '../../../../utils/resourceUtils';
import styles from './Notes.module.css';

// Helper function to extract numeric class digit (e.g. "Class 7th", "7th", "7" -> "7")
const normalizeClass = (val) => {
  if (!val) return '';
  const digits = String(val).replace(/\D/g, '');
  return digits || String(val).trim().toLowerCase();
};

// Helper to normalize subject names to clean title format (e.g. "math" -> "Mathematics", "sanshkirit" -> "Sanskrit")
const getNormalizedSubjectName = (name) => {
  if (!name) return '';
  const clean = String(name).trim().toLowerCase();
  if (clean === 'math' || clean === 'maths' || clean === 'mathematics') return 'Mathematics';
  if (clean === 'sci' || clean === 'science') return 'Science';
  if (clean === 'phy' || clean === 'physics') return 'Physics';
  if (clean === 'chem' || clean === 'chemistry') return 'Chemistry';
  if (clean === 'bio' || clean === 'biology') return 'Biology';
  if (clean === 'eng' || clean === 'english' || clean === 'english literature') return 'English';
  if (clean === 'hin' || clean === 'hindi') return 'Hindi';
  if (clean === 'san' || clean === 'sanskrit' || clean === 'sanshkirit') return 'Sanskrit';
  if (clean === 'sst' || clean === 'social' || clean === 'social studies' || clean === 'social science') return 'Social Studies';
  if (clean === 'cs' || clean === 'computer' || clean === 'computer science' || clean === 'it') return 'Computer Science';
  return name.charAt(0).toUpperCase() + name.slice(1);
};

// Helper function to resolve canonical subject keys
const getCanonicalSubjectKey = (name) => {
  if (!name) return 'other';
  const clean = String(name).toLowerCase().replace(/[^a-z]/g, '');
  if (clean === 'math' || clean === 'maths' || clean === 'mathematics') return 'math';
  if (clean === 'physics') return 'physics';
  if (clean === 'chemistry') return 'chemistry';
  if (clean === 'biology') return 'biology';
  if (clean.includes('sci')) return 'science';
  if (clean.includes('eng')) return 'english';
  if (clean.includes('soc') || clean.includes('hist') || clean.includes('geog') || clean.includes('civ')) return 'social';
  if (clean.includes('comp') || clean.includes('it') || clean.includes('code') || clean.includes('tech')) return 'computer';
  if (clean.includes('hin')) return 'hindi';
  if (clean.includes('san') || clean.includes('sanskrit') || clean.includes('sanshkirit')) return 'sanskrit';
  return clean || 'other';
};

// Neutral accent used only when a subject record carries no colour of its own
const DEFAULT_SUBJECT_COLOR = '#6366F1';

const Notes = () => {
  const { user } = useAuth();
  const { notes, addNote, deleteNote } = useContentController();

  // Extract student profile class & board
  const studentClassRaw = user?.classId || user?.grade || '';
  const studentClassNum = normalizeClass(studentClassRaw);
  const studentBoardStr = user?.board || '';
  const classLabel = studentClassNum ? `Class ${studentClassNum}` : 'your class';
  const curriculumLabel = [studentBoardStr, studentClassNum ? `Class ${studentClassNum}` : null]
    .filter(Boolean)
    .join(' ') || 'your curriculum';
  
  // Custom interface states
  const [selectedSubjects, setSelectedSubjects] = useState([]);
  const [adminSubjects, setAdminSubjects] = useState([]);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  const [primaryTab, setPrimaryTab] = useState('materials');
  const [subTab, setSubTab] = useState('chapters');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedChapters, setExpandedChapters] = useState({});
  const [playingVideo, setPlayingVideo] = useState(null);
  const [activeTopicModal, setActiveTopicModal] = useState(null);
  
  // Download progress states
  const [downloadingFile, setDownloadingFile] = useState(null);
  const [downloadProgress, setDownloadProgress] = useState(0);

  // Personal Note inputs
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const [liveMaterials, setLiveMaterials] = useState([]);
  const [syllabusRows, setSyllabusRows] = useState([]);
  const [isLoadingMaterials, setIsLoadingMaterials] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch subjects, Educational Materials and the curated syllabus from the Admin backend.
  // Both sources matter: an admin can publish a file through Educational Material
  // Organization, or attach it to a chapter/topic in Syllabus Management. Reading only
  // the first used to leave chapter attachments invisible on this page.
  useEffect(() => {
    const fetchAdminData = async () => {
      setIsLoadingMaterials(true);
      setLoadError('');
      try {
        const [subjRes, matRes, sylRes] = await Promise.all([
          syllabusManagementService.getSubjects(),
          syllabusManagementService.getEducationalMaterials(),
          syllabusService.getAllSyllabus({
            ...(studentBoardStr ? { board: studentBoardStr } : {}),
            ...(studentClassNum ? { class: studentClassNum } : {})
          })
        ]);

        setAdminSubjects(Array.isArray(subjRes?.data) ? subjRes.data : []);
        setLiveMaterials(Array.isArray(matRes?.data) ? matRes.data : []);
        setSyllabusRows(Array.isArray(sylRes?.data) ? sylRes.data : []);
      } catch (err) {
        console.error('Failed to load study materials:', err);
        setAdminSubjects([]);
        setLiveMaterials([]);
        setSyllabusRows([]);
        setLoadError('Could not load study materials. Please try again later.');
      } finally {
        setIsLoadingMaterials(false);
      }
    };
    fetchAdminData();
  }, [studentBoardStr, studentClassNum]);

  // Does an admin record belong to this student's class & board?
  const matchesStudentScope = useMemo(() => (record) => {
    if (!record || record.isDeleted) return false;

    if (studentClassNum && record.classId && String(record.classId).toLowerCase() !== 'all') {
      const recClass = normalizeClass(record.classId);
      if (recClass && recClass !== studentClassNum) return false;
    }

    if (studentBoardStr && record.board && String(record.board).toLowerCase() !== 'all') {
      const recBoard = resolveBoardInfo(record.board);
      const stuBoard = resolveBoardInfo(studentBoardStr);
      if (recBoard.id !== stuBoard.id && String(record.board).toLowerCase() !== studentBoardStr.toLowerCase()) {
        return false;
      }
    }

    if (record.status && String(record.status).toLowerCase() === 'inactive') return false;

    return true;
  }, [studentClassNum, studentBoardStr]);

  // Subject list derived from admin-published subjects and materials for this student only
  const availableSubjectsList = useMemo(() => {
    const list = [];
    const seenKeys = new Set();

    const addSubject = (rawName, color) => {
      if (!rawName) return;
      const formattedName = getNormalizedSubjectName(rawName);
      const idKey = getCanonicalSubjectKey(formattedName);
      if (!idKey || seenKeys.has(idKey)) return;
      seenKeys.add(idKey);
      list.push({ id: idKey, name: formattedName, color: color || DEFAULT_SUBJECT_COLOR });
    };

    adminSubjects
      .filter(matchesStudentScope)
      .forEach(sItem => addSubject(sItem.subjectName || sItem.name, sItem.color));

    liveMaterials
      .filter(matchesStudentScope)
      .forEach(m => addSubject(m.subject));

    // Subjects that only exist as curated syllabus rows still need a filter chip,
    // otherwise their chapter attachments are filtered out before they can render.
    syllabusRows
      .filter(row => row && row.isDeleted !== true && String(row.status || 'Published') !== 'Draft')
      .forEach(row => addSubject(row.subjectName, row.color));

    return list;
  }, [adminSubjects, liveMaterials, syllabusRows, matchesStudentScope]);

  // Colour lookup backed by the real subject records
  const subjectColorOf = useMemo(() => {
    const map = {};
    availableSubjectsList.forEach(s => { map[s.id] = s.color; });
    return (key) => map[key] || DEFAULT_SUBJECT_COLOR;
  }, [availableSubjectsList]);

  // Select every available subject once the real subject list arrives
  useEffect(() => {
    setSelectedSubjects(prev => {
      const validIds = availableSubjectsList.map(s => s.id);
      const stillValid = prev.filter(id => validIds.includes(id));
      if (stillValid.length > 0) return stillValid;
      return validIds;
    });
  }, [availableSubjectsList]);

  // Handle multi-subject toggle
  const toggleSubjectSelect = (subjId) => {
    setSelectedSubjects(prev => {
      if (prev.includes(subjId)) {
        if (prev.length === 1) return prev;
        return prev.filter(id => id !== subjId);
      } else {
        return [...prev, subjId];
      }
    });
  };

  const selectAllSubjects = () => {
    setSelectedSubjects(availableSubjectsList.map(s => s.id));
  };

  const clearSubjectSelection = () => {
    if (availableSubjectsList.length > 0) {
      setSelectedSubjects([availableSubjectsList[0].id]);
    }
  };

  // Aggregate chapters, videos, downloads strictly matching student's class and board
  const aggregatedData = useMemo(() => {
    let chapters = [];
    let videos = [];
    let downloads = [];

    // Filter admin-published materials matching the student's class, board & selected subjects
    if (liveMaterials && liveMaterials.length > 0) {
      const relevantLiveItems = liveMaterials.filter(m => {
        if (m.isDeleted) return false;

        // Strict Class Filter: match student class or 'all'
        if (studentClassNum && m.classId && String(m.classId).toLowerCase() !== 'all') {
          const matClassNorm = normalizeClass(m.classId);
          if (matClassNorm && matClassNorm !== studentClassNum) {
            return false;
          }
        }

        // Normalized Board Filter: match student board ('state-mp' == 'MP Board') or 'all'
        if (studentBoardStr && m.board && String(m.board).toLowerCase() !== 'all') {
          const matBoard = resolveBoardInfo(m.board);
          const stuBoard = resolveBoardInfo(studentBoardStr);
          if (matBoard.id !== stuBoard.id && String(m.board).toLowerCase() !== studentBoardStr.toLowerCase()) {
            return false;
          }
        }

        // Subject filter
        if (m.subject && selectedSubjects.length > 0) {
          const mKey = getCanonicalSubjectKey(m.subject);
          if (!selectedSubjects.includes(mKey)) {
            return false;
          }
        }

        return true;
      });

      const liveChapters = relevantLiveItems
        .filter(m => ['PDF Notes', 'Documents', 'PPT', 'Assignments'].includes(m.materialType))
        .map(m => ({
          id: m._id || m.id,
          subjectName: getNormalizedSubjectName(m.subject) || 'Study Material',
          subjectColor: subjectColorOf(getCanonicalSubjectKey(m.subject)),
          title: m.materialTitle,
          fileUrl: resolveUploadUrl(m.fileUrl),
          description: [m.chapter, m.board, m.classId ? `Class ${m.classId}` : null].filter(Boolean).join(' • '),
          digitalMaterial: m.description || '',
          topics: [
            {
              title: m.materialTitle,
              content: [
                m.materialType ? `Format: ${m.materialType}` : null,
                m.fileSize ? `File Size: ${m.fileSize}` : null,
                m.language ? `Language: ${m.language}` : null
              ].filter(Boolean).join('\n')
            }
          ]
        }));

      const liveVideos = relevantLiveItems
        .filter(m => m.materialType === 'Videos' || m.materialType === 'External Links')
        .map(m => ({
          id: m._id || m.id,
          subjectName: getNormalizedSubjectName(m.subject) || 'Tutorial',
          title: m.materialTitle,
          duration: m.duration || '',
          level: [m.board, m.classId ? `Class ${m.classId}` : null].filter(Boolean).join(' '),
          thumbnail: m.thumbnailUrl || m.thumbnail || '',
          videoUrl: resolveUploadUrl(m.fileUrl),
          views: [m.board, m.classId ? `Class ${m.classId}` : null].filter(Boolean).join(' '),
          author: m.author || m.uploadedBy || ''
        }));

      const liveDownloads = relevantLiveItems
        .filter(m => DOWNLOADABLE_MATERIAL_TYPES.includes(m.materialType))
        .map(m => ({
          id: m._id || m.id,
          subjectName: getNormalizedSubjectName(m.subject) || m.materialType,
          title: m.materialTitle,
          fileUrl: resolveUploadUrl(m.fileUrl),
          description: m.description || '',
          fileSize: m.fileSize || '',
          fileType: m.materialType,
          downloadsCount: m.downloadsCount ?? null
        }));

      chapters = liveChapters;
      videos = liveVideos;
      downloads = liveDownloads;
    }

    // Second source: files an admin attached to a chapter or topic in Syllabus
    // Management. getAllSyllabus is already scoped to this student's board and class,
    // so only the subject filter still has to be applied here.
    const fromSyllabus = collectSyllabusResources(syllabusRows);
    const inSelectedSubject = (item) =>
      selectedSubjects.length === 0 ||
      selectedSubjects.includes(getCanonicalSubjectKey(item.subjectName));

    const seenUrls = new Set([...videos, ...downloads].map(x => x.fileUrl || x.videoUrl).filter(Boolean));
    const isNew = (item) => {
      const url = item.fileUrl || item.videoUrl;
      if (url && seenUrls.has(url)) return false;
      if (url) seenUrls.add(url);
      return true;
    };

    videos = [...videos, ...fromSyllabus.videos.filter(v => inSelectedSubject(v) && isNew(v))];
    downloads = [...downloads, ...fromSyllabus.downloads.filter(d => inSelectedSubject(d) && isNew(d))];

    return { chapters, videos, downloads };
  }, [selectedSubjects, liveMaterials, syllabusRows, studentClassNum, studentBoardStr, subjectColorOf]);

  // Filters items depending on search query
  const query = searchQuery.trim().toLowerCase();
  const matches = (...values) =>
    !query || values.some(v => v && String(v).toLowerCase().includes(query));

  const filteredChapters = aggregatedData.chapters.filter(ch =>
    matches(ch.title, ch.description, ch.subjectName, ...(ch.topics || []).map(t => t.title))
  );

  const filteredVideos = aggregatedData.videos.filter(v =>
    matches(v.title, v.author, v.subjectName)
  );

  const filteredDownloads = aggregatedData.downloads.filter(d =>
    matches(d.title, d.description, d.subjectName)
  );

  // Handle personal notes addition
  const handleAdd = (e) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    addNote(title, content);
    setTitle('');
    setContent('');
  };

  // Toggle chapter collapse
  const toggleChapter = (chId) => {
    setExpandedChapters(prev => ({
      ...prev,
      [chId]: !prev[chId]
    }));
  };

  // Download PDF / file asset with real valid PDF 1.4 binary browser download
  const startDownload = (file) => {
    if (file?.fileUrl && file.fileUrl.startsWith('http')) {
      window.open(file.fileUrl, '_blank');
      return;
    }
    if (downloadingFile) return;
    setDownloadingFile(file.id);
    setDownloadProgress(0);
    
    const interval = setInterval(() => {
      setDownloadProgress(prev => {
        if (prev >= 100) {
          clearInterval(interval);
          setTimeout(() => {
            const fileName = file.title || 'Study_Resource';
            downloadPDF(
              fileName,
              file.title || 'Study Material',
              file.subjectName || '',
              curriculumLabel,
              file.description || '',
              file.topics || []
            );

            setDownloadingFile(null);
            setDownloadProgress(0);
          }, 300);
          return 100;
        }
        return prev + 25;
      });
    }, 100);
  };

  // Helper for YouTube embed links
  const getEmbedUrl = (url) => {
    if (!url) return '';
    if (url.includes('youtube.com/watch?v=')) {
      return url.replace('watch?v=', 'embed/').split('&')[0];
    }
    if (url.includes('youtu.be/')) {
      const id = url.split('youtu.be/')[1]?.split('?')[0];
      return `https://www.youtube.com/embed/${id}`;
    }
    return url;
  };

  return (
    <div className={styles.container}>
      {/* Immersive Header Banner with Multi-Subject Selection Dropdown */}
      <div className={styles.headerBanner}>
        <div className={styles.glowEffect} />
        <div className={styles.bannerInfo}>
          <div className={styles.bannerTitleRow}>
            <h2 className={styles.bannerTitle}>
              <Sparkles size={24} color="var(--color-accent)" /> Notes & Study Hub
            </h2>
            <Badge variant="primary" style={{ background: 'rgba(56, 189, 248, 0.12)', color: 'var(--color-accent)', border: '1px solid rgba(56, 189, 248, 0.3)', width: 'fit-content' }}>
              📚 Curated for {curriculumLabel}
            </Badge>
          </div>
          <p className={styles.bannerSubtitle}>
            Access curated syllabus notes, topic highlights, digital study materials, video walkthroughs, and downloads for {curriculumLabel}.
          </p>
        </div>

        {/* Multi-Select Subject Dropdown Component */}
        <div className={styles.dropdownWrapper} ref={dropdownRef}>
          <button 
            type="button"
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            className={styles.dropdownButton}
          >
            <Filter size={16} color="var(--color-accent)" />
            <span>
              {availableSubjectsList.length === 0
                ? 'No Subjects Available'
                : selectedSubjects.length === availableSubjectsList.length
                ? 'All Subjects Selected'
                : selectedSubjects.length === 1
                ? (availableSubjectsList.find(s => s.id === selectedSubjects[0])?.name || '1 Subject Selected')
                : `${selectedSubjects.length} Subjects Selected`}
            </span>
            <ChevronDown size={16} className={`${styles.dropdownChevron} ${isDropdownOpen ? styles.dropdownChevronOpen : ''}`} />
          </button>

          {/* Floating Dropdown Menu */}
          {isDropdownOpen && (
            <div className={styles.dropdownMenu}>
              <div className={styles.dropdownMenuHeader}>
                <span className={styles.dropdownMenuTitle}>
                  Filter Subjects
                </span>
                <div className={styles.dropdownActions}>
                  <button 
                    type="button"
                    onClick={selectAllSubjects}
                    className={styles.dropdownActionBtn}
                    style={{ color: 'var(--color-accent)' }}
                  >
                    Select All
                  </button>
                  <span style={{ color: 'var(--color-border-light)' }}>|</span>
                  <button 
                    type="button"
                    onClick={clearSubjectSelection}
                    className={styles.dropdownActionBtn}
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    Reset
                  </button>
                </div>
              </div>

              {/* Subject Checkbox Options */}
              <div className={styles.dropdownSubjectList}>
                {availableSubjectsList.length === 0 && (
                  <div style={{ padding: 'var(--space-3)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                    No subjects have been published yet.
                  </div>
                )}
                {availableSubjectsList.map(subj => {
                  const isChecked = selectedSubjects.includes(subj.id);
                  return (
                    <div 
                      key={subj.id}
                      onClick={() => toggleSubjectSelect(subj.id)}
                      className={`${styles.dropdownSubjectItem} ${isChecked ? styles.dropdownSubjectActive : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '4px',
                          border: `2px solid ${isChecked ? subj.color : 'var(--color-border-light)'}`,
                          background: isChecked ? subj.color : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#fff',
                          transition: 'all 0.15s'
                        }}>
                          {isChecked && <Check size={12} strokeWidth={3} />}
                        </div>
                        <span style={{ fontSize: 'var(--text-sm)', fontWeight: isChecked ? '700' : '500', color: 'var(--color-text-primary)' }}>
                          {subj.name}
                        </span>
                      </div>
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: subj.color }} />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Selected Subjects Chips bar */}
      {selectedSubjects.length > 0 && (
      <div className={styles.chipsBar}>
        <span className={styles.chipsLabel}>Active Filters:</span>
        {selectedSubjects.map(key => {
          const sObj = availableSubjectsList.find(s => s.id === key);
          if (!sObj) return null;
          return (
            <div 
              key={sObj.id}
              className={styles.chipItem}
              style={{
                background: `${sObj.color}15`,
                color: sObj.color,
                border: `1px solid ${sObj.color}30`
              }}
            >
              <span>{sObj.name}</span>
              {selectedSubjects.length > 1 && (
                <X size={12} style={{ cursor: 'pointer' }} onClick={() => toggleSubjectSelect(sObj.id)} />
              )}
            </div>
          );
        })}
      </div>
      )}

      {/* Primary Tab Navigation */}
      <div className={styles.primaryTabs}>
        <button 
          className={`${styles.tabButton} ${primaryTab === 'materials' ? styles.tabButtonActive : ''}`}
          onClick={() => setPrimaryTab('materials')}
        >
          <BookOpen size={18} />
          <span>Study Materials</span>
          {studentClassNum && <Badge variant="primary">Class {studentClassNum}</Badge>}
        </button>
        <button 
          className={`${styles.tabButton} ${primaryTab === 'personal' ? styles.tabButtonActive : ''}`}
          onClick={() => setPrimaryTab('personal')}
        >
          <FileText size={18} />
          <span>My Personal Notes</span>
          <Badge variant="neutral">{notes.length}</Badge>
        </button>
      </div>

      {/* TAB 1: CURATED STUDY MATERIALS HUB */}
      {primaryTab === 'materials' && (
        <div>
          {/* Sub Tab selection & Search bar */}
          <div className={styles.subTabsControls}>
            <div className={styles.subTabs}>
              <button 
                className={`${styles.subTabBtn} ${subTab === 'chapters' ? styles.subTabBtnActive : ''}`}
                onClick={() => setSubTab('chapters')}
              >
                <BookOpen size={14} />
                <span>Chapter & Topic Notes</span>
              </button>
              <button 
                className={`${styles.subTabBtn} ${subTab === 'videos' ? styles.subTabBtnActive : ''}`}
                onClick={() => setSubTab('videos')}
              >
                <Video size={14} />
                <span>Video Tutorials</span>
              </button>
              <button 
                className={`${styles.subTabBtn} ${subTab === 'downloads' ? styles.subTabBtnActive : ''}`}
                onClick={() => setSubTab('downloads')}
              >
                <Download size={14} />
                <span>Educational PDFs & Resources</span>
              </button>
            </div>

            <div className={styles.searchWrapper}>
              <Input 
                placeholder="Search notes, topics, videos..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                iconLeft={<Search size={16} />}
              />
            </div>
          </div>

          {/* SECTION A: CHAPTER & TOPIC NOTES */}
          {subTab === 'chapters' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {isLoadingMaterials ? (
                <Card style={{ textAlign: 'center', padding: 'var(--space-8)' }}>
                  <Clock size={40} color="var(--color-text-tertiary)" style={{ marginBottom: 'var(--space-2)' }} />
                  <h4>Loading chapter notes...</h4>
                </Card>
              ) : filteredChapters.length === 0 ? (
                <Card style={{ textAlign: 'center', padding: 'var(--space-8)' }}>
                  <BookOpen size={40} color="var(--color-text-tertiary)" style={{ marginBottom: 'var(--space-2)' }} />
                  <h4>No chapter notes found for {classLabel}</h4>
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
                    {loadError || 'No study materials have been published for your class yet.'}
                  </p>
                </Card>
              ) : (
                filteredChapters.map(ch => {
                  const isExpanded = expandedChapters[ch.id];
                  return (
                    <div key={ch.id} className={styles.chapterCard}>
                      <div className={styles.chapterHeader}>
                        <div className={styles.chapterInfo}>
                          <div className={styles.chapterMetaRow}>
                            <Badge variant="primary" style={{ background: `${ch.subjectColor || 'var(--color-accent)'}20`, color: ch.subjectColor || 'var(--color-accent)', border: `1px solid ${ch.subjectColor || 'var(--color-accent)'}40` }}>
                              {ch.subjectName || 'Syllabus Note'}
                            </Badge>
                            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', fontWeight: '600' }}>{(ch.topics || []).length} Topic Highlights</span>
                          </div>
                          <h3 
                            onClick={() => setActiveTopicModal({ chapter: ch, topic: ch.topics[0] })}
                            className={styles.chapterTitle}
                          >
                            {ch.title}
                          </h3>
                          {ch.description && (
                            <p className={styles.chapterDesc}>
                              {ch.description}
                            </p>
                          )}
                        </div>
                        <Button 
                          variant="ghost" 
                          size="sm"
                          onClick={() => toggleChapter(ch.id)}
                          iconRight={isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        >
                          {isExpanded ? 'Collapse' : 'Explore Topics'}
                        </Button>
                      </div>

                      {/* Expandable Topic Highlights */}
                      {isExpanded && (
                        <div style={{ marginTop: 'var(--space-2)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                          {ch.digitalMaterial && (
                            <div style={{ padding: 'var(--space-4)', background: 'var(--color-surface-hover)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border-light)' }}>
                              <span style={{ fontSize: 'var(--text-xs)', fontWeight: '700', color: 'var(--color-accent)', textTransform: 'uppercase' }}>Digital Study Summary:</span>
                              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)', marginTop: '4px', lineHeight: '1.6' }}>
                                {ch.digitalMaterial}
                              </p>
                            </div>
                          )}

                          <span style={{ fontSize: 'var(--text-xs)', fontWeight: '700', color: 'var(--color-text-tertiary)', textTransform: 'uppercase', marginTop: 'var(--space-2)' }}>Key Topic Explanations:</span>
                          {(ch.topics || []).map((t, idx) => (
                            <div 
                              key={idx} 
                              className={styles.topicRow}
                              onClick={() => setActiveTopicModal({ chapter: ch, topic: t })}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: 0 }}>
                                <span style={{ fontWeight: '700', fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)', wordBreak: 'break-word' }}>{t.title}</span>
                                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: '1.5', whiteSpace: 'pre-line', wordBreak: 'break-word', margin: 0 }}>{t.content}</p>
                              </div>
                              <div className={styles.topicAction}>
                                <span>Read Full Topic</span>
                                <Sparkles size={14} />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* SECTION B: VIDEO TUTORIALS */}
          {subTab === 'videos' && (
            <div className={styles.cardsGrid}>
              {isLoadingMaterials ? (
                <Card style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 'var(--space-8)' }}>
                  <Clock size={40} color="var(--color-text-tertiary)" style={{ marginBottom: 'var(--space-2)' }} />
                  <h4>Loading video tutorials...</h4>
                </Card>
              ) : filteredVideos.length === 0 ? (
                <Card style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 'var(--space-8)' }}>
                  <Video size={40} color="var(--color-text-tertiary)" style={{ marginBottom: 'var(--space-2)' }} />
                  <h4>No video tutorials found for {classLabel}</h4>
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
                    {loadError || 'No videos have been published for your class yet.'}
                  </p>
                </Card>
              ) : (
                filteredVideos.map(vid => (
                  <div key={vid.id} className={styles.videoCard}>
                    <div className={styles.videoThumbnailWrap}>
                      {vid.thumbnail ? (
                        <img src={vid.thumbnail} alt={vid.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: '100%', height: '100%', background: 'var(--color-surface-hover)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Video size={32} color="var(--color-text-tertiary)" />
                        </div>
                      )}
                      <div style={{ position: 'absolute', inset: 0, background: 'rgba(15, 23, 42, 0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <button 
                          onClick={() => setPlayingVideo(vid)}
                          style={{ width: '54px', height: '54px', borderRadius: '50%', background: 'var(--color-accent)', border: 'none', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: 'var(--shadow-lg)', transition: 'transform 0.2s' }}
                        >
                          <Play size={24} fill="white" style={{ marginLeft: '4px' }} />
                        </button>
                      </div>
                      {vid.duration && (
                        <span style={{ position: 'absolute', bottom: '10px', right: '10px', background: 'rgba(0, 0, 0, 0.75)', color: 'white', fontSize: '11px', fontWeight: '700', padding: '2px 8px', borderRadius: '4px' }}>
                          {vid.duration}
                        </span>
                      )}
                    </div>

                    <div style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Badge variant="secondary">{vid.subjectName || 'Tutorial'}</Badge>
                        <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>{vid.views}</span>
                      </div>
                      <h4 style={{ fontSize: 'var(--text-base)', fontWeight: '700', color: 'var(--color-text-primary)', lineHeight: '1.4', margin: 0 }}>
                        {vid.title}
                      </h4>
                      {vid.author && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                          <Info size={14} />
                          <span>Instructor: {vid.author}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* SECTION C: EDUCATIONAL PDFS & DOWNLOADS */}
          {subTab === 'downloads' && (
            <div className={styles.cardsGrid}>
              {isLoadingMaterials ? (
                <Card style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 'var(--space-8)' }}>
                  <Clock size={40} color="var(--color-text-tertiary)" style={{ marginBottom: 'var(--space-2)' }} />
                  <h4>Loading resources...</h4>
                </Card>
              ) : filteredDownloads.length === 0 ? (
                <Card style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 'var(--space-8)' }}>
                  <Download size={40} color="var(--color-text-tertiary)" style={{ marginBottom: 'var(--space-2)' }} />
                  <h4>No downloadable PDFs found for {classLabel}</h4>
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
                    {loadError || 'No resources have been published for your class yet.'}
                  </p>
                </Card>
              ) : (
                filteredDownloads.map(dl => {
                  const isDownloading = downloadingFile === dl.id;
                  return (
                    <div 
                      key={dl.id} 
                      className={styles.downloadCard}
                      onClick={() => startDownload(dl)}
                    >
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
                          <Badge variant="primary">{dl.subjectName || dl.fileType}</Badge>
                          {dl.fileSize && <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', fontWeight: '600' }}>{dl.fileSize}</span>}
                        </div>
                        <h4 style={{ fontSize: 'var(--text-base)', fontWeight: '700', color: 'var(--color-text-primary)', marginBottom: '4px' }}>
                          {dl.title}
                        </h4>
                        {dl.description && (
                          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: '1.5', margin: 0 }}>
                            {dl.description}
                          </p>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {isDownloading && (
                          <div style={{ width: '100%', background: 'var(--color-bg-alt)', height: '6px', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{ width: `${downloadProgress}%`, background: 'var(--color-accent)', height: '100%', transition: 'width 0.15s ease-out' }} />
                          </div>
                        )}

                        <Button 
                          variant="secondary"
                          size="sm"
                          fullWidth
                          loading={isDownloading}
                          onClick={(e) => {
                            e.stopPropagation();
                            startDownload(dl);
                          }}
                          iconLeft={<FileDown size={16} />}
                        >
                          {isDownloading ? `Downloading (${downloadProgress}%)...` : `Download Resource PDF`}
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MY PERSONAL NOTES */}
      {primaryTab === 'personal' && (
        <div className={styles.personalNotesGrid}>
          {/* Note Editor */}
          <Card style={{ height: 'fit-content' }}>
            <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: '700', marginBottom: 'var(--space-4)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Plus size={18} color="var(--color-accent)" /> Create Personal Note
            </h3>
            <form onSubmit={handleAdd} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <Input
                label="Note Title"
                placeholder="e.g. Science Revision Formulas"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
              <div>
                <label style={{ fontSize: 'var(--text-xs)', fontWeight: '600', color: 'var(--color-text-secondary)', marginBottom: '4px', display: 'block' }}>
                  Note Contents
                </label>
                <textarea
                  placeholder="Write your study takeaways, key formulas, or questions..."
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  required
                  rows={6}
                  style={{
                    width: '100%',
                    padding: 'var(--space-3)',
                    borderRadius: 'var(--radius-lg)',
                    border: '1px solid var(--color-border-light)',
                    background: 'var(--color-surface)',
                    color: 'var(--color-text-primary)',
                    fontFamily: 'inherit',
                    fontSize: 'var(--text-sm)',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
              <Button variant="primary" fullWidth type="submit" iconLeft={<Plus size={16} />}>
                Save Note
              </Button>
            </form>
          </Card>

          {/* Personal Notes List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {notes.length === 0 ? (
              <Card style={{ textAlign: 'center', padding: 'var(--space-8)' }}>
                <FileText size={40} color="var(--color-text-tertiary)" style={{ marginBottom: 'var(--space-2)' }} />
                <h4>No personal notes created yet</h4>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>Create your first personal study note using the form on the left.</p>
              </Card>
            ) : (
              notes.map((note) => (
                <div key={note.id} className={styles.noteCard}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h4 style={{ fontSize: 'var(--text-base)', fontWeight: '700', color: 'var(--color-text-primary)', margin: 0, wordBreak: 'break-word' }}>{note.title}</h4>
                      <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                        <Clock size={12} /> {note.createdAt || 'Just now'}
                      </span>
                    </div>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      onClick={() => deleteNote(note.id)}
                      style={{ color: 'var(--color-error)', flexShrink: 0 }}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                  <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', lineHeight: '1.5', whitespace: 'pre-line', margin: 0, wordBreak: 'break-word' }}>
                    {note.content}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Interactive Topic Notes Reader Modal */}
      {activeTopicModal && (
        <div className={styles.modalOverlay} onClick={() => setActiveTopicModal(null)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <Badge variant="primary">{activeTopicModal.chapter?.subjectName || 'Syllabus Notes'}</Badge>
                <span style={{ fontSize: 'var(--text-xs)', fontWeight: '700', color: 'var(--color-text-tertiary)' }}>
                  {studentBoardStr} Class {studentClassNum}
                </span>
              </div>
              <button 
                onClick={() => setActiveTopicModal(null)} 
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div className={styles.modalBody}>
              <div>
                <span style={{ fontSize: 'var(--text-xs)', fontWeight: '700', color: 'var(--color-accent)', textTransform: 'uppercase' }}>
                  {activeTopicModal.chapter?.title}
                </span>
                <h3 style={{ fontSize: 'var(--text-xl)', fontWeight: '900', color: 'var(--color-text-primary)', marginTop: '4px', fontFamily: 'var(--font-heading)', wordBreak: 'break-word' }}>
                  {activeTopicModal.topic?.title || activeTopicModal.chapter?.title}
                </h3>
              </div>

              <div style={{ padding: 'var(--space-4)', background: 'var(--color-surface-hover)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border-light)' }}>
                <h4 style={{ fontSize: 'var(--text-xs)', fontWeight: '700', color: 'var(--color-text-primary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  📖 Chapter Overview & Syllabus Context
                </h4>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', lineHeight: '1.6', margin: 0 }}>
                  {activeTopicModal.chapter?.digitalMaterial || activeTopicModal.chapter?.description}
                </p>
              </div>

              <div style={{ padding: 'var(--space-5)', background: 'rgba(56, 189, 248, 0.08)', borderRadius: 'var(--radius-xl)', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
                <h4 style={{ fontSize: 'var(--text-sm)', fontWeight: '800', color: 'var(--color-text-primary)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Sparkles size={16} color="var(--color-accent)" /> Detailed Concept & Solution Breakdown
                </h4>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)', lineHeight: '1.7', whiteSpace: 'pre-line', margin: 0 }}>
                  {activeTopicModal.topic?.content}
                </p>
              </div>

              <div style={{ padding: 'var(--space-4)', background: 'var(--color-bg)', borderRadius: 'var(--radius-xl)', borderLeft: '4px solid var(--color-success)' }}>
                <h4 style={{ fontSize: 'var(--text-xs)', fontWeight: '700', color: 'var(--color-text-primary)', textTransform: 'uppercase', marginBottom: '4px' }}>
                  💡 Exam Strategy & Formula Reminder
                </h4>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: '1.5', margin: 0 }}>
                  Revise definitions, solve textbook exercises, and memorize key theorems for your {studentBoardStr} Class {studentClassNum} examinations.
                </p>
              </div>

              <div className={styles.modalFooter}>
                <Button 
                  variant="secondary" 
                  size="sm"
                  iconLeft={<Download size={16} />}
                  onClick={() => startDownload({ title: `${activeTopicModal.topic?.title || 'Topic'}_Notes`, fileSize: '1.8 MB', fileType: 'PDF Document', subjectName: activeTopicModal.chapter?.subjectName })}
                >
                  Download Topic PDF
                </Button>
                <Button 
                  variant="primary" 
                  size="sm"
                  onClick={() => setActiveTopicModal(null)}
                >
                  Done Reading
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Video Modal Player */}
      {playingVideo && (
        <div className={styles.modalOverlay} onClick={() => setPlayingVideo(null)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h4 style={{ fontSize: 'var(--text-base)', fontWeight: '700', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{playingVideo.title}</h4>
              <button onClick={() => setPlayingVideo(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)', padding: '4px' }}>
                <X size={20} />
              </button>
            </div>
            
            <div className={styles.videoContainer}>
              {playingVideo.videoUrl && (playingVideo.videoUrl.includes('youtube') || playingVideo.videoUrl.includes('youtu.be') || playingVideo.videoUrl.includes('embed')) ? (
                <iframe
                  key={playingVideo.id}
                  src={getEmbedUrl(playingVideo.videoUrl)}
                  title={playingVideo.title}
                  style={{ width: '100%', height: '100%', border: 'none' }}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <video 
                  key={playingVideo.id}
                  src={playingVideo.videoUrl}
                  controls 
                  autoPlay
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />
              )}
            </div>
            
            <div style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Badge variant="primary">{playingVideo.level || `${studentBoardStr} Class ${studentClassNum}`}</Badge>
                  <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>Duration: {playingVideo.duration || '10:00'} • {playingVideo.views || 'Standard'}</span>
                </div>
                {playingVideo.videoUrl && (
                  <Button variant="outline" size="xs" onClick={() => window.open(playingVideo.videoUrl, '_blank')}>
                    Open Link ↗
                  </Button>
                )}
              </div>
              <h3 style={{ fontSize: 'var(--text-base)', fontWeight: '800', color: 'var(--color-text-primary)', margin: 0 }}>{playingVideo.title}</h3>
              <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: '1.5', margin: 0 }}>
                This educational video explains fundamental concepts for {studentBoardStr} Class {studentClassNum} led by <b>{playingVideo.author || 'Instructor'}</b>.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Notes;
