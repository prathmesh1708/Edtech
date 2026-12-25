import React from 'react';
import {
  ArrowLeft, Award, CheckCircle, FileText, Download,
  Printer, TrendingUp, Star, CheckSquare, Inbox
} from 'lucide-react';
import {
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar,
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip
} from 'recharts';
import styles from '../StudentManagement.module.css';

const EmptyState = ({ message }) => (
  <div className={styles.emptyStateContainer} style={{ padding: 'var(--space-6)' }}>
    <Inbox size={28} className={styles.emptyIcon} />
    <p className={styles.subtitle}>{message}</p>
  </div>
);

const StudentAcademicView = ({ student, onBack }) => {
  if (!student) return null;

  // Marksheets and certificates come from the student record returned by the API.
  // The platform does not expose per-subject marks yet, so these stay empty
  // instead of showing sample grades.
  const subjectRecords = student.subjectRecords || [];
  const certificates = student.certificates || [];

  const radarData = subjectRecords.map(item => ({
    subject: item.subject,
    score: item.total,
    fullMark: 100
  }));

  const overall = subjectRecords.length > 0
    ? (subjectRecords.reduce((acc, curr) => acc + (curr.total || 0), 0) / subjectRecords.length)
    : null;

  const averageScore = overall != null ? overall.toFixed(1) : (student.averageScore || null);
  const gpa = overall != null ? (overall / 20 - 1).toFixed(2) : null;

  const handlePrintReport = () => {
    window.print();
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.profileHeaderNav}>
          <button className={styles.backButton} onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Back to Profile</span>
          </button>
        </div>
        <div className={styles.headerTitleRow}>
          <div>
            <h1 className={styles.title}>Academic Records & Grade Summary</h1>
            <p className={styles.subtitle}>Detailed marksheets, subject performance, attendance metrics, and certificates for {student.name}</p>
          </div>
          <button className={styles.primaryButton} onClick={handlePrintReport}>
            <Printer size={16} />
            <span>Print Progress Report</span>
          </button>
        </div>
      </header>

      {/* Grade Summary Cards */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(34, 197, 94, 0.1)', color: '#22C55E' }}>
            <Award size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>
              {averageScore != null ? `${averageScore}%${gpa != null ? ` (${gpa} GPA)` : ''}` : '—'}
            </div>
            <div className={styles.kpiLabel}>Overall Percentage & GPA</div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(79, 110, 247, 0.1)', color: '#4F6EF7' }}>
            <Star size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>{student.gradeBand || '—'}</div>
            <div className={styles.kpiLabel}>Academic Grade Band</div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(168, 85, 247, 0.1)', color: '#A855F7' }}>
            <TrendingUp size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>
              {student.classRank != null ? `Rank #${student.classRank}` : '—'}
            </div>
            <div className={styles.kpiLabel}>
              {student.classSize != null ? `Class Rank (Out of ${student.classSize})` : 'Class Rank'}
            </div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(14, 165, 233, 0.1)', color: '#0EA5E9' }}>
            <CheckCircle size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>
              {student.attendancePct ? `${student.attendancePct}%` : '—'}
            </div>
            <div className={styles.kpiLabel}>Overall Attendance Rate</div>
          </div>
        </div>
      </div>

      {/* Charts & Marks Overview */}
      <div className={styles.chartsGrid}>
        {/* Subject-Wise Performance Radar */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <h3>Subject Competency Radar</h3>
          </div>
          {radarData.length === 0 ? (
            <EmptyState message="No subject scores recorded for this student yet." />
          ) : (
            <div style={{ width: '100%', height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart cx="50%" cy="50%" outerRadius="75%" data={radarData}>
                  <PolarGrid stroke="#CBD5E1" />
                  <PolarAngleAxis dataKey="subject" stroke="#475569" fontSize={12} />
                  <PolarRadiusAxis angle={30} domain={[0, 100]} stroke="#94A3B8" />
                  <Radar name="Total Score" dataKey="score" stroke="#1A73E8" fill="#1A73E8" fillOpacity={0.4} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Subject Scores Bar Chart */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <h3>Subject Marks Breakdown (Out of 100)</h3>
          </div>
          {subjectRecords.length === 0 ? (
            <EmptyState message="No subject marks recorded for this student yet." />
          ) : (
            <div style={{ width: '100%', height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjectRecords}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="subject" stroke="#64748B" fontSize={11} interval={0} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={12} />
                  <Tooltip contentStyle={{ backgroundColor: '#1E293B', color: '#FFF', borderRadius: '8px', border: 'none' }} />
                  <Bar dataKey="total" name="Total Marks" fill="#4F6EF7" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Subject-Wise Marks Table & Attendance */}
      <div className={styles.detailsGrid}>
        <div className={`${styles.detailCard} ${styles.colSpan2}`}>
          <div className={styles.detailCardHeader}>
            <FileText size={18} className={styles.detailIcon} />
            <h2>Subject-wise Marks & Grades</h2>
          </div>
          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Subject Name</th>
                  <th>Code</th>
                  <th>Internal (30)</th>
                  <th>Term Exam (70)</th>
                  <th>Total (100)</th>
                  <th>Grade</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {subjectRecords.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 'var(--space-5)' }}>
                      <span className={styles.subtitle}>No marks have been recorded for this student yet.</span>
                    </td>
                  </tr>
                ) : subjectRecords.map((item, idx) => (
                  <tr key={idx}>
                    <td className={styles.cellName}>{item.subject}</td>
                    <td>{item.code || '—'}</td>
                    <td>{item.internal ?? '—'}</td>
                    <td>{item.termExam ?? '—'}</td>
                    <td style={{ fontWeight: 'bold', color: '#1A73E8' }}>{item.total ?? '—'}</td>
                    <td>
                      <span className={styles.gradeTag}>{item.grade || '—'}</span>
                    </td>
                    <td>
                      <span className={`${styles.statusBadge} ${styles.active}`}>
                        {item.status || '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Subject-Wise Attendance Progress */}
        <div className={styles.detailCard}>
          <div className={styles.detailCardHeader}>
            <CheckSquare size={18} className={styles.detailIcon} />
            <h2>Subject Attendance Breakdown</h2>
          </div>
          {subjectRecords.length === 0 ? (
            <EmptyState message="No attendance recorded per subject yet." />
          ) : (
            <div className={styles.attendanceList}>
              {subjectRecords.map((sub, idx) => (
                <div key={idx} className={styles.attendanceItem}>
                  <div className={styles.attendanceLabelRow}>
                    <span className={styles.attendanceSubName}>{sub.subject}</span>
                    <span className={styles.attendancePctVal}>{sub.attendance ?? 0}%</span>
                  </div>
                  <div className={styles.progressBarTrack}>
                    <div
                      className={styles.progressBarFill}
                      style={{
                        width: `${sub.attendance ?? 0}%`,
                        backgroundColor: (sub.attendance ?? 0) >= 90 ? '#22C55E' : (sub.attendance ?? 0) >= 75 ? '#F59E0B' : '#EF4444'
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Earned Certificates List */}
      <div className={styles.detailCard} style={{ marginTop: '1.5rem' }}>
        <div className={styles.detailCardHeader}>
          <Award size={18} className={styles.detailIcon} />
          <h2>Earned Certificates & Badges</h2>
        </div>
        <div className={styles.tableContainer}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Certificate Title</th>
                <th>Verification Code</th>
                <th>Issue Date</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {certificates.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', padding: 'var(--space-5)' }}>
                    <span className={styles.subtitle}>This student has not earned any certificates yet.</span>
                  </td>
                </tr>
              ) : certificates.map((cert, idx) => (
                <tr key={cert.id || idx}>
                  <td className={styles.cellName}>{cert.title}</td>
                  <td><code>{cert.code}</code></td>
                  <td>{cert.issued}</td>
                  <td>
                    {cert.fileUrl ? (
                      <a
                        className={styles.iconButton}
                        title="Download Certificate PDF"
                        href={cert.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Download size={14} />
                      </a>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default StudentAcademicView;
