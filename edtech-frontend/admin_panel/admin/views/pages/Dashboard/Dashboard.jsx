import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, BookOpen, Clock, Activity, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { 
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend
} from 'recharts';
import analyticsService from '../../../../../src/models/services/analyticsService';
import styles from './Dashboard.module.css';

const StatCard = ({ title, value, icon: Icon, trend, loading, onClick }) => (
  <div
    className={styles.statCard}
    onClick={loading ? undefined : onClick}
    style={{ cursor: onClick && !loading ? 'pointer' : 'default' }}
    role="button"
    tabIndex={0}
  >
    <div className={styles.statHeader}>
      <h3 className={styles.statTitle}>{title}</h3>
      <div className={styles.iconWrapper}>
        <Icon size={20} className={styles.statIcon} />
      </div>
    </div>
    {loading ? (
      <div className={styles.skeletonValue} />
    ) : (
      <div className={styles.statValue}>{value}</div>
    )}
    {!loading && typeof trend === 'number' && (
      <div className={styles.statTrend}>
        <span className={trend >= 0 ? styles.positive : styles.negative}>
          {trend >= 0 ? '+' : ''}{trend}%
        </span>
        <span className={styles.trendLabel}> from last month</span>
      </div>
    )}
  </div>
);

const Dashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dashboardData, setDashboardData] = useState({
    kpis: null,
    userGrowthData: [],
    subjectData: []
  });

  useEffect(() => {
    fetchDashboardOverview();
  }, []);

  const fetchDashboardOverview = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await analyticsService.getAnalyticsData({ timeRange: '30d' });
      if (res.data && res.data.success) {
        setDashboardData({
          kpis: res.data.kpis || null,
          userGrowthData: res.data.userGrowthData || [],
          subjectData: res.data.subjectData || []
        });
      } else {
        // A 200 that isn't success leaves every card on '—' with nothing to explain it.
        setError('The analytics service returned no data for this period.');
      }
    } catch (err) {
      // An aborted request has no response, so error.response is undefined and only
      // err.message ('timeout of Nms exceeded') says what happened. Report it either way.
      const status = err.response?.status;
      const detail = err.response?.data?.message || err.message;
      console.error('Could not fetch dashboard overview stats:', status ?? '(no response)', detail);
      setError(
        err.code === 'ECONNABORTED'
          ? 'Timed out loading dashboard stats. The analytics service is taking longer than usual.'
          : `Could not load dashboard stats${status ? ` (${status})` : ''}. ${detail}`
      );
    } finally {
      setLoading(false);
    }
  };

  const { kpis, userGrowthData, subjectData } = dashboardData;

  const formattedCategoryData = (subjectData || []).map((item, idx) => ({
    name: item.name,
    value: item.value,
    color: item.color || ['#1A73E8', '#22C55E', '#F59E0B', '#8B5CF6', '#EC4899'][idx % 5]
  }));

  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>Dashboard Overview</h1>
          <p className={styles.pageSubtitle}>Welcome back, here's what's happening today in real time.</p>
        </div>

        {loading && (
          <div className={styles.loadingBadge}>
            <Loader2 size={16} className={styles.spinner} />
            <span>Syncing Real-Time Stats...</span>
          </div>
        )}
      </header>

      {!loading && error && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} className={styles.errorIcon} />
          <span className={styles.errorText}>{error}</span>
          <button
            type="button"
            className={styles.retryButton}
            onClick={fetchDashboardOverview}
          >
            <RefreshCw size={14} />
            Retry
          </button>
        </div>
      )}

      <div className={styles.statsGrid}>
        <StatCard 
          title="Total Students" 
          value={kpis?.totalActiveLearners ?? '—'}
          icon={Users}
          trend={kpis?.totalActiveLearnersTrend}
          loading={loading}
          onClick={() => navigate('/admin/students')}
        />
        <StatCard 
          title="Active Courses" 
          value={kpis?.totalSyllabuses ?? '—'}
          icon={BookOpen}
          trend={kpis?.totalSyllabusesTrend}
          loading={loading}
          onClick={() => navigate('/admin/syllabus/subjects')}
        />
        <StatCard 
          title="Avg. Study Time" 
          value={kpis?.avgStudyTime ?? '—'}
          icon={Clock}
          trend={kpis?.avgStudyTimeTrend}
          loading={loading}
          onClick={() => navigate('/admin/educational-insights')}
        />
        <StatCard 
          title="Platform Engagement" 
          value={kpis?.quizCompletionRate ?? '—'}
          icon={Activity}
          trend={kpis?.quizCompletionRateTrend}
          loading={loading}
          onClick={() => navigate('/admin/analytics')}
        />
      </div>

      <div className={styles.contentGrid}>
        <div className={styles.chartSection}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Engagement Analytics</h2>
            <p className={styles.sectionSubtitle}>Monthly active users trends</p>
          </div>
          <div className={styles.chartContainer}>
            {loading ? (
              <div className={styles.skeletonBlock} />
            ) : userGrowthData.length === 0 ? (
              <div className={styles.emptyState}>No engagement data available yet.</div>
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={userGrowthData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1A73E8" stopOpacity={0.15}/>
                    <stop offset="95%" stopColor="#1A73E8" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', borderRadius: '12px', border: '1px solid var(--color-border)', boxShadow: 'var(--shadow-lg)' }}
                  labelStyle={{ fontWeight: 'bold', color: 'var(--color-text-primary)' }}
                />
                <Area type="monotone" dataKey="activeUsers" stroke="#38BDF8" strokeWidth={3} fillOpacity={1} fill="url(#colorValue)" name="Active Learners" />
              </AreaChart>
            </ResponsiveContainer>
            )}
          </div>
        </div>
        
        <div className={styles.pieSection}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Top Categories</h2>
            <p className={styles.sectionSubtitle}>Course breakdown by subject</p>
          </div>
          <div className={styles.pieContainer}>
            {loading ? (
              <div className={styles.skeletonBlock} />
            ) : formattedCategoryData.length === 0 ? (
              <div className={styles.emptyState}>No course category data available yet.</div>
            ) : (
            <>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={formattedCategoryData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                  stroke="none"
                >
                  {formattedCategoryData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', borderRadius: '12px', border: '1px solid var(--color-border)', boxShadow: 'var(--shadow-lg)' }}
                />
              </PieChart>
            </ResponsiveContainer>
            
            {/* Custom Legend */}
            <div className={styles.customLegend}>
              {formattedCategoryData.map((item, index) => (
                <div key={index} className={styles.legendItem}>
                  <div className={styles.legendColor} style={{ backgroundColor: item.color }}></div>
                  <span className={styles.legendName}>{item.name}</span>
                  <span className={styles.legendValue}>{item.value}%</span>
                </div>
              ))}
            </div>
            </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
