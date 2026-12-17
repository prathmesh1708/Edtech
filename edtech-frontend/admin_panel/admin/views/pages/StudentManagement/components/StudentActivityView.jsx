import React from 'react';
import {
  ArrowLeft, Clock, Monitor, Download,
  CheckCircle, Activity, CheckSquare, Inbox
} from 'lucide-react';
import {
  BarChart, Bar, LineChart, Line, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';
import styles from '../StudentManagement.module.css';

const EmptyState = ({ message }) => (
  <div className={styles.emptyStateContainer} style={{ padding: 'var(--space-6)' }}>
    <Inbox size={28} className={styles.emptyIcon} />
    <p className={styles.subtitle}>{message}</p>
  </div>
);

const EmptyRow = ({ colSpan, message }) => (
  <tr>
    <td colSpan={colSpan} style={{ textAlign: 'center', padding: 'var(--space-5)' }}>
      <span className={styles.subtitle}>{message}</span>
    </td>
  </tr>
);

const StudentActivityView = ({ student, onBack }) => {
  if (!student) return null;

  // Activity records come from the student record returned by the API.
  // The platform does not expose per-student activity history yet, so anything
  // the API does not send stays empty rather than being filled with sample rows.
  const dailyData = student.dailyActivity || [];
  const weeklyData = student.weeklyActivity || [];
  const monthlyEngagementData = student.monthlyEngagement || [];
  const loginHistory = student.loginHistory || [];
  const quizAttempts = student.quizAttempts || [];
  const downloadHistory = student.downloadHistory || [];
  const timeline = student.activityTimeline || [];

  const formatDateTime = (value) => {
    if (!value) return '—';
    const d = new Date(value);
    return isNaN(d.getTime()) ? value : d.toLocaleString('en-GB');
  };

  const studyHours = student.studyHours;
  const lastLogin = student.lastLogin || student.lastActiveAt;
  const lessonsCompleted = student.lessonsCompleted ?? student.coursesCompleted;
  const downloadsCount = student.downloadsCount;

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.profileHeaderNav}>
          <button className={styles.backButton} onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Back to Profile</span>
          </button>
        </div>
        <div>
          <h1 className={styles.title}>Activity & Engagement Monitoring</h1>
          <p className={styles.subtitle}>Tracking study hours, login audit logs, course progress & download history for {student.name}</p>
        </div>
      </header>

      {/* Summary KPI Banner */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(79, 110, 247, 0.1)', color: '#4F6EF7' }}>
            <Clock size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>{studyHours != null ? `${studyHours} hrs` : '—'}</div>
            <div className={styles.kpiLabel}>Total Study Time</div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(34, 197, 94, 0.1)', color: '#22C55E' }}>
            <Monitor size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>{lastLogin ? formatDateTime(lastLogin) : '—'}</div>
            <div className={styles.kpiLabel}>Last Active Login</div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(168, 85, 247, 0.1)', color: '#A855F7' }}>
            <CheckCircle size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>{lessonsCompleted != null ? `${lessonsCompleted} Lessons` : '—'}</div>
            <div className={styles.kpiLabel}>Completed Lessons</div>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiIconBox} style={{ background: 'rgba(234, 179, 8, 0.1)', color: '#EAB308' }}>
            <Download size={20} />
          </div>
          <div>
            <div className={styles.kpiValue}>{downloadsCount != null ? `${downloadsCount} Downloads` : '—'}</div>
            <div className={styles.kpiLabel}>Materials Downloaded</div>
          </div>
        </div>
      </div>

      {/* Charts Section */}
      <div className={styles.chartsGrid}>
        {/* Daily Activity Chart */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <h3>Daily Learning Activity (Hours Spent)</h3>
          </div>
          {dailyData.length === 0 ? (
            <EmptyState message="No daily activity recorded for this student yet." />
          ) : (
            <div style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="day" stroke="#64748B" fontSize={12} />
                  <YAxis stroke="#64748B" fontSize={12} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#1E293B', color: '#FFF', borderRadius: '8px', border: 'none' }}
                  />
                  <Bar dataKey="hours" name="Study Hours" fill="#1A73E8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Weekly Learning Chart */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <h3>Weekly Learning Progress</h3>
          </div>
          {weeklyData.length === 0 ? (
            <EmptyState message="No weekly progress recorded for this student yet." />
          ) : (
            <div style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={weeklyData}>
                  <defs>
                    <linearGradient id="colorHours" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4F6EF7" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#4F6EF7" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="week" stroke="#64748B" fontSize={12} />
                  <YAxis stroke="#64748B" fontSize={12} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#1E293B', color: '#FFF', borderRadius: '8px', border: 'none' }}
                  />
                  <Area type="monotone" dataKey="studyHours" name="Study Hours" stroke="#4F6EF7" fillOpacity={1} fill="url(#colorHours)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Monthly Engagement Chart */}
        <div className={`${styles.chartCard} ${styles.fullWidthChart}`}>
          <div className={styles.chartHeader}>
            <h3>Monthly Engagement & Test Passing Trend</h3>
          </div>
          {monthlyEngagementData.length === 0 ? (
            <EmptyState message="No monthly engagement recorded for this student yet." />
          ) : (
            <div style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyEngagementData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="month" stroke="#64748B" fontSize={12} />
                  <YAxis stroke="#64748B" fontSize={12} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#1E293B', color: '#FFF', borderRadius: '8px', border: 'none' }}
                  />
                  <Legend />
                  <Line type="monotone" dataKey="engagement" name="Engagement Score (%)" stroke="#22C55E" strokeWidth={3} dot={{ r: 4 }} />
                  <Line type="monotone" dataKey="testsPassed" name="Quizzes Passed" stroke="#A855F7" strokeWidth={3} dot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Login History & Activity Logs */}
      <div className={styles.detailsGrid}>
        {/* Login History Card */}
        <div className={`${styles.detailCard} ${styles.colSpan2}`}>
          <div className={styles.detailCardHeader}>
            <Monitor size={18} className={styles.detailIcon} />
            <h2>Login History & Device Audit</h2>
          </div>
          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Device / OS</th>
                  <th>Browser</th>
                  <th>IP Address</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {loginHistory.length === 0 ? (
                  <EmptyRow colSpan={5} message="No login activity recorded for this student yet." />
                ) : loginHistory.map((log, idx) => (
                  <tr key={log.id || idx}>
                    <td className={styles.cellName}>{formatDateTime(log.time)}</td>
                    <td>{log.device || '—'}</td>
                    <td>{log.browser || '—'}</td>
                    <td>{log.ip || '—'}</td>
                    <td>
                      <span className={`${styles.statusBadge} ${styles.active}`}>
                        {log.status || '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Activity Timeline Feed */}
        <div className={styles.detailCard}>
          <div className={styles.detailCardHeader}>
            <Activity size={18} className={styles.detailIcon} />
            <h2>Real-time Activity Timeline</h2>
          </div>
          {timeline.length === 0 ? (
            <EmptyState message="No recent activity to show." />
          ) : (
            <div className={styles.timelineList}>
              {timeline.map((item, idx) => (
                <div key={item.id || idx} className={styles.timelineItem}>
                  <div className={styles.timelineDot} />
                  <div className={styles.timelineContent}>
                    <p className={styles.timelineText}>{item.text}</p>
                    <span className={styles.timelineTime}>{item.time}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quiz Attempts & Submissions */}
      <div className={styles.detailsGrid}>
        {/* Quiz Attempts */}
        <div className={styles.detailCard}>
          <div className={styles.detailCardHeader}>
            <CheckSquare size={18} className={styles.detailIcon} />
            <h2>Recent Quiz Attempts</h2>
          </div>
          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Quiz Title</th>
                  <th>Subject</th>
                  <th>Score</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {quizAttempts.length === 0 ? (
                  <EmptyRow colSpan={4} message="No quiz attempts recorded yet." />
                ) : quizAttempts.map((quiz, idx) => (
                  <tr key={quiz.id || idx}>
                    <td className={styles.cellName}>{quiz.quiz}</td>
                    <td>{quiz.subject || '—'}</td>
                    <td style={{ fontWeight: 'bold', color: '#22C55E' }}>{quiz.score}</td>
                    <td>{quiz.date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Downloads History */}
        <div className={styles.detailCard}>
          <div className={styles.detailCardHeader}>
            <Download size={18} className={styles.detailIcon} />
            <h2>Resource Download History</h2>
          </div>
          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Category</th>
                  <th>Size</th>
                  <th>Downloaded</th>
                </tr>
              </thead>
              <tbody>
                {downloadHistory.length === 0 ? (
                  <EmptyRow colSpan={4} message="No downloads recorded yet." />
                ) : downloadHistory.map((dl, idx) => (
                  <tr key={dl.id || idx}>
                    <td className={styles.cellName}>{dl.file}</td>
                    <td>{dl.category || '—'}</td>
                    <td>{dl.size || '—'}</td>
                    <td>{dl.date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudentActivityView;
