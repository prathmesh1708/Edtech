import React, { useState, useEffect } from 'react';
import { 
  Users, 
  Clock, 
  TrendingUp, 
  DollarSign, 
  Award, 
  Download, 
  Calendar, 
  Filter, 
  BookOpen, 
  CheckCircle,
  ArrowUpRight,
  ArrowDownRight,
  Loader2
} from 'lucide-react';
import { 
  AreaChart, Area, PieChart, Pie, Cell, 
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import analyticsService from '../../../../../src/models/services/analyticsService';
import AITutorInsights from './AITutorInsights';
import styles from './Analytics.module.css';

const Analytics = () => {
  const [timeRange, setTimeRange] = useState('30d');
  const [boardFilter, setBoardFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  
  const [analyticsData, setAnalyticsData] = useState({
    kpis: null,
    userGrowthData: [],
    revenueData: [],
    subjectData: [],
    gradeData: [],
    peakHoursData: [],
    topCourses: [],
  });

  useEffect(() => {
    fetchDynamicAnalytics();
  }, [timeRange, boardFilter]);

  const fetchDynamicAnalytics = async () => {
    try {
      setLoading(true);
      const res = await analyticsService.getAnalyticsData({ timeRange, board: boardFilter });
      if (res.data && res.data.success) {
        setAnalyticsData({
          kpis: res.data.kpis || null,
          userGrowthData: res.data.userGrowthData || [],
          revenueData: res.data.revenueData || [],
          subjectData: res.data.subjectData || [],
          gradeData: res.data.gradeData || [],
          peakHoursData: res.data.peakHoursData || [],
          topCourses: res.data.topCourses || [],
        });
      }
    } catch (error) {
      console.error('Could not fetch backend analytics:', error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleExportReport = () => {
    const timeRangeLabels = {
      '7d': 'Last 7 Days',
      '30d': 'Last 30 Days',
      '90d': 'Last 90 Days',
      'ytd': 'Year to Date'
    };

    const boardLabels = {
      'all': 'All Boards',
      'cbse': 'CBSE Board',
      'icse': 'ICSE Board',
      'state': 'State Boards'
    };

    const header = [
      '"Platform Analytics & Insights"',
      '"Real-time performance metrics, learning patterns, and growth trends."',
      `"Time Range: ${timeRangeLabels[timeRange] || timeRange}"`,
      `"Board: ${boardLabels[boardFilter] || boardFilter}"`,
      `"Exported On: ${new Date().toLocaleString()}"`,
      ''
    ].join('\n');

    const kpisSection = [
      'KPIs',
      `"Total Active Learners","${kpis?.totalActiveLearners || ''}"`,
      `"Avg. Daily Study Time","${kpis?.avgStudyTime || ''}"`,
      `"Quiz Completion Rate","${kpis?.quizCompletionRate || ''}"`,
      `"Monthly Revenue","${kpis?.monthlyRevenue || ''}"`,
      ''
    ].join('\n');

    const growthRows = [
      'Student Growth & Active Trend',
      'Date,Active Users,New Signups',
      ...(userGrowthData || []).map(d => `"${d.date || ''}",${d.activeUsers || 0},${d.newSignups || 0}`),
      ''
    ].join('\n');

    const subjectRows = [
      'Subject Distribution',
      'Subject Name,Hours,Share (%)',
      ...(subjectData || []).map(d => `"${d.name || ''}",${d.hours || 0},${d.value || 0}`),
      ''
    ].join('\n');

    const gradeRows = [
      'Grade Demographics',
      'Grade,Student Count',
      ...(gradeData || []).map(d => `"${d.grade || ''}",${d.students || 0}`),
      ''
    ].join('\n');

    const revenueRows = [
      'Subscription Revenue & Tiers',
      'Month,Free Users,Basic Plan,Pro Plan,ARPU',
      ...(revenueData || []).map(d => `"${d.month || ''}",${d.freeUsers || 0},${d.basicPlan || 0},${d.proPlan || 0},${d.arpu || 0}`),
      ''
    ].join('\n');

    const topCourseRows = [
      'Top Performing Content / Courses',
      'Course Title,Student Count,Completion Rate,Avg Score',
      ...(topCourses || []).map(d => `"${d.title || ''}",${d.students || 0},"${d.completion || 0}%","${d.avgScore || ''}"`),
      ''
    ].join('\n');

    const csvContent = [
      header,
      kpisSection,
      growthRows,
      subjectRows,
      gradeRows,
      revenueRows,
      topCourseRows
    ].join('\n');

    // ponytail: simple client-side csv generation, opens natively in Excel
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const formattedRange = (timeRangeLabels[timeRange] || timeRange).replace(/\s+/g, '_');
    const formattedBoard = (boardLabels[boardFilter] || boardFilter).replace(/\s+/g, '_');
    link.href = url;
    link.setAttribute('download', `Platform_Analytics_Report_${formattedRange}_${formattedBoard}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    alert('Analytics report exported successfully!');
  };

  const { kpis, userGrowthData, subjectData, revenueData, gradeData, peakHoursData, topCourses } = analyticsData;

  return (
    <div className={styles.container}>
      {/* Header & Controls */}
      <header className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>Platform Analytics & Insights</h1>
          <p className={styles.pageSubtitle}>Real-time performance metrics, learning patterns, and growth trends.</p>
        </div>

        <div className={styles.controlsGroup}>
          {loading && (
            <div className={styles.loadingBadge}>
              <Loader2 size={16} className={styles.spinner} />
              <span>Syncing Live Data...</span>
            </div>
          )}

          <div className={styles.selectWrapper}>
            <Calendar size={16} className={styles.controlIcon} />
            <select 
              value={timeRange} 
              onChange={(e) => setTimeRange(e.target.value)}
              className={styles.selectInput}
            >
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="ytd">Year to Date</option>
            </select>
          </div>

          <div className={styles.selectWrapper}>
            <Filter size={16} className={styles.controlIcon} />
            <select 
              value={boardFilter} 
              onChange={(e) => setBoardFilter(e.target.value)}
              className={styles.selectInput}
            >
              <option value="all">All Boards</option>
              <option value="cbse">CBSE Board</option>
              <option value="icse">ICSE Board</option>
              <option value="state">State Boards</option>
            </select>
          </div>

          <button className={styles.exportBtn} onClick={handleExportReport}>
            <Download size={16} />
            <span>Export Report</span>
          </button>
        </div>
      </header>

      {/* KPI Cards Row */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiTitle}>Total Active Learners</span>
            <div className={`${styles.iconBadge} ${styles.blueBg}`}>
              <Users size={20} className={styles.blueIcon} />
            </div>
          </div>
          {loading ? (
            <div className={styles.skeletonValue} />
          ) : (
            <div className={styles.kpiValue}>{kpis?.totalActiveLearners ?? '—'}</div>
          )}
          <div className={styles.kpiTrend}>
            <span className={styles.trendPeriod}>vs previous month</span>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiTitle}>Avg. Daily Study Time</span>
            <div className={`${styles.iconBadge} ${styles.greenBg}`}>
              <Clock size={20} className={styles.greenIcon} />
            </div>
          </div>
          {loading ? (
            <div className={styles.skeletonValue} />
          ) : (
            <div className={styles.kpiValue}>{kpis?.avgStudyTime ?? '—'}</div>
          )}
          <div className={styles.kpiTrend}>
            <span className={styles.trendPeriod}>per student daily</span>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiTitle}>Quiz Completion Rate</span>
            <div className={`${styles.iconBadge} ${styles.amberBg}`}>
              <Award size={20} className={styles.amberIcon} />
            </div>
          </div>
          {loading ? (
            <div className={styles.skeletonValue} />
          ) : (
            <div className={styles.kpiValue}>{kpis?.quizCompletionRate ?? '—'}</div>
          )}
          <div className={styles.kpiTrend}>
            <span className={styles.trendPeriod}>completion accuracy</span>
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiTitle}>Monthly Revenue</span>
            <div className={`${styles.iconBadge} ${styles.purpleBg}`}>
              <DollarSign size={20} className={styles.purpleIcon} />
            </div>
          </div>
          {loading ? (
            <div className={styles.skeletonValue} />
          ) : (
            <div className={styles.kpiValue}>{kpis?.monthlyRevenue ?? '—'}</div>
          )}
          <div className={styles.kpiTrend}>
            <span className={styles.trendPeriod}>m-o-m growth</span>
          </div>
        </div>
      </div>

      {/* Main Charts Row 1: User Growth & Subject Breakdown */}
      <div className={styles.chartsGridTwo}>
        {/* User Growth Area Chart */}
        <div className={styles.chartCard}>
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>Student Growth & Daily Active Trend</h2>
              <p className={styles.cardSubtitle}>Active learners vs new registrations</p>
            </div>
            <div className={styles.legendIndicator}>
              <span className={styles.dotActive}></span> Active Users
              <span className={styles.dotNew}></span> New Signups
            </div>
          </div>

          <div className={styles.chartWrapper}>
            {loading ? (
              <div className={styles.skeletonBlock} style={{ height: 300 }} />
            ) : userGrowthData.length === 0 ? (
              <div className={styles.emptyState} style={{ height: 300 }}>No analytics data available yet.</div>
            ) : (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={userGrowthData} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="activeGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1A73E8" stopOpacity={0.25}/>
                    <stop offset="95%" stopColor="#1A73E8" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="newGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22C55E" stopOpacity={0.25}/>
                    <stop offset="95%" stopColor="#22C55E" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: 'var(--color-text-secondary)', fontSize: 12 }} dy={8} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--color-text-secondary)', fontSize: 12 }} />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', borderRadius: '12px', boxShadow: 'var(--shadow-lg)', border: '1px solid var(--color-border)' }}
                />
                <Area type="monotone" dataKey="activeUsers" stroke="#38BDF8" strokeWidth={3} fillOpacity={1} fill="url(#activeGradient)" name="Active Users" />
                <Area type="monotone" dataKey="newSignups" stroke="#22C55E" strokeWidth={3} fillOpacity={1} fill="url(#newGradient)" name="New Signups" />
              </AreaChart>
            </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Subject Share Donut Chart */}
        <div className={styles.chartCard}>
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>Subject Engagement Share</h2>
              <p className={styles.cardSubtitle}>Distribution of study hours by subject</p>
            </div>
          </div>

          <div className={styles.pieContainer}>
            {loading ? (
              <div className={styles.skeletonBlock} style={{ height: 220 }} />
            ) : subjectData.length === 0 ? (
              <div className={styles.emptyState} style={{ height: 220 }}>No subject data available yet.</div>
            ) : (
            <>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={subjectData}
                  cx="50%"
                  cy="50%"
                  innerRadius={65}
                  outerRadius={90}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {subjectData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color || '#38BDF8'} />
                  ))}
                </Pie>
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', borderRadius: '10px', boxShadow: 'var(--shadow-md)', border: '1px solid var(--color-border)' }}
                  formatter={(val) => [`${val}% of total study hours`, 'Share']}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className={styles.pieLegend}>
              {subjectData.map((item, idx) => (
                <div key={idx} className={styles.pieLegendItem}>
                  <div className={styles.legendColorBox} style={{ backgroundColor: item.color || '#38BDF8' }}></div>
                  <span className={styles.legendLabel}>{item.name}</span>
                  <span className={styles.legendValue}>{item.value}%{item.hours != null ? ` (${item.hours} hrs)` : ''}</span>
                </div>
              ))}
            </div>
            </>
            )}
          </div>
        </div>
      </div>

      <AITutorInsights timeRange={timeRange} />
    </div>
  );
};

export default Analytics;
