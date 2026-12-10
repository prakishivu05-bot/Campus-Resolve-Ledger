import { useEffect, useMemo, useState } from 'react';
import api from '../utils/api';
import { UnifiedReportingPanel, RepeatedClustersWidget } from '../components/common/Phase2Panels';

import {
  TrendingUp,
  ClipboardList,
  Clock,
  CheckCircle2,
  AlertCircle,
  Download,
  Printer,
  Search,
  Building2,
  CalendarDays,
  FileText,
  Users,
  Activity,
} from 'lucide-react';

import '../ReportsAnalytics.css';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLabel(ym) {
  const parts = String(ym || '').split('-');
  if (parts.length !== 2) return ym;
  const idx = Number(parts[1]) - 1;
  const mon = MONTH_NAMES[idx] || ym;
  return `${mon} '${parts[0].slice(-2)}`;
}

function ReportsAnalytics() {
  const [departmentFilter, setDepartmentFilter] =
    useState('All Departments');

  const [periodFilter, setPeriodFilter] = useState('All Time');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        setLoading(true);
        setError(null);
      }
    });

    let endpoint = '/analytics/admin';
    if (periodFilter !== 'All Time') {
      const months = Number(periodFilter);
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth() - months, now.getDate());
      const dateFrom = from.toISOString().slice(0, 10);
      const dateTo = now.toISOString().slice(0, 10);
      endpoint = `/analytics/admin?date_from=${encodeURIComponent(dateFrom)}&date_to=${encodeURIComponent(dateTo)}`;
    }

    api.get(endpoint)
      .then((res) => {
        if (!cancelled) setAnalytics(res?.data || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setAnalytics(null);
          setError(err.message || 'Failed to load analytics.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [periodFilter, reloadKey]);

  const departments = useMemo(() => {
    const deptNames = (analytics?.department_breakdown || []).map((d) => d.department_name);
    return ['All Departments', ...deptNames];
  }, [analytics]);

  // =====================================
  // SUMMARY COUNTS (live from /analytics/admin)
  // =====================================

  const ct = analytics?.complaint_totals || {};
  const byStatus = ct.by_status || {};
  const bySeverity = ct.by_severity || {};

  const selectedDeptRow = useMemo(() => {
    if (departmentFilter === 'All Departments') return null;
    return (analytics?.department_breakdown || []).find(
      (d) => d.department_name === departmentFilter
    ) || null;
  }, [analytics, departmentFilter]);

  const totalComplaints = selectedDeptRow
    ? Number(selectedDeptRow.total) || 0
    : Number(ct.total) || 0;

  const pendingCount = selectedDeptRow
    ? Number(selectedDeptRow.pending) || 0
    : (Number(byStatus.submitted) || 0) + (Number(byStatus.under_review) || 0);

  const resolvedCount = selectedDeptRow
    ? Number(selectedDeptRow.resolved_or_closed) || 0
    : Number(ct.resolved_or_closed) || 0;

  const progressCount = selectedDeptRow
    ? Math.max(0, totalComplaints - pendingCount - resolvedCount)
    : (Number(byStatus.assigned) || 0) +
      (Number(byStatus.in_progress) || 0) +
      (Number(byStatus.awaiting_verification) || 0) +
      (Number(byStatus.reopened) || 0);

  const highPriorityCount = selectedDeptRow
    ? Number(selectedDeptRow.high_severity) || 0
    : Number(bySeverity.high) || 0;

  const resolutionRate =
    totalComplaints > 0
      ? Math.round((resolvedCount / totalComplaints) * 100)
      : 0;

  // =====================================
  // DEPARTMENT ANALYSIS
  // =====================================

  const departmentStats = useMemo(() => {
    const rows = (analytics?.department_breakdown || []).map((d) => {
      const total = Number(d.total) || 0;
      const resolved = Number(d.resolved_or_closed) || 0;
      const unresolved = d.unresolved !== undefined ? Number(d.unresolved) || 0 : Math.max(0, total - resolved);
      return {
        name: d.department_name,
        total,
        resolved,
        unresolved,
        pending: Number(d.pending) || 0,
      };
    });
    if (departmentFilter !== 'All Departments') {
      return rows.filter((r) => r.name === departmentFilter);
    }
    return rows;
  }, [analytics, departmentFilter]);

  const maxDepartmentCount = Math.max(
    1,
    ...departmentStats.map((item) => item.total)
  );

  // =====================================
  // PRIORITY ANALYSIS
  // =====================================

  const priorityStats = [
    {
      name: 'High',
      count: highPriorityCount,
      className: 'ra-high',
    },
    {
      name: 'Medium',
      count: selectedDeptRow ? '—' : Number(bySeverity.medium) || 0,
      className: 'ra-medium',
    },
    {
      name: 'Low',
      count: selectedDeptRow ? '—' : Number(bySeverity.low) || 0,
      className: 'ra-low',
    },
  ];

  // =====================================
  // STATUS ANALYSIS
  // =====================================

  const awaitingConfCount = selectedDeptRow
    ? 0
    : Number(byStatus.awaiting_verification) || 0;
  const rejectedCount = selectedDeptRow
    ? 0
    : Number(byStatus.rejected) || 0;

  const statusStats = [
    {
      name: 'Pending Verification',
      count: pendingCount,
      color: '#f59e0b',
      className: 'ra-status-pending',
    },
    {
      name: 'In Progress / Investigation',
      count: Math.max(0, progressCount - awaitingConfCount),
      color: '#3b82f6',
      className: 'ra-status-progress',
    },
    {
      name: 'Awaiting Confirmation',
      count: awaitingConfCount,
      color: '#8b5cf6',
      className: 'ra-status-progress',
    },
    {
      name: 'Resolved / Closed',
      count: resolvedCount,
      color: '#10b981',
      className: 'ra-status-resolved',
    },
    {
      name: 'Rejected',
      count: rejectedCount,
      color: '#ef4444',
      className: 'ra-status-pending',
    },
  ];

  // =====================================
  // MONTHLY TREND (Submitted vs Resolved)
  // =====================================

  const monthlyStats = useMemo(() => {
    return (analytics?.monthly_trend || []).map((item) => ({
      month: formatMonthLabel(item.month),
      key: item.month,
      total: Number(item.count) || 0,
      resolved: Number(item.resolved) || 0,
    }));
  }, [analytics]);

  const maxMonthlyCount = Math.max(
    1,
    ...monthlyStats.map((item) => Math.max(item.total, item.resolved))
  );

  // =====================================
  // SIX-ROLE USER DISTRIBUTION
  // =====================================

  const roleStats = useMemo(() => {
    const byRole = analytics?.user_counts?.by_role || {};
    const roles = ['Student', 'Faculty', 'Faculty Admin', 'HOD', 'Management', 'System Admin'];
    return roles.map((name) => ({
      name,
      count: Number(byRole[name]) || 0,
    }));
  }, [analytics]);

  const maxRoleCount = Math.max(1, ...roleStats.map((r) => r.count));

  // =====================================
  // EXPORT CSV
  // =====================================

  const exportReport = () => {
    if (departmentStats.length === 0) {
      alert('There is no report data to export.');
      return;
    }

    const headers = [
      'Department',
      'Total Complaints',
      'Pending',
      'Resolved',
    ];

    const rows = departmentStats.map((item) => [
      item.name,
      item.total,
      item.pending,
      item.resolved,
    ]);

    const csvContent = [
      headers,
      ...rows,
    ]
      .map((row) =>
        row
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');

    const blob = new Blob(
      ['\uFEFF' + csvContent],
      { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');

    link.href = url;
    link.download = 'Campus_Resolve_Report.csv';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  };

  // =====================================
  // PRINT REPORT
  // =====================================

  const printReport = () => {
    window.print();
  };

  // =====================================
  // RESET FILTERS
  // =====================================

  const resetFilters = () => {
    setDepartmentFilter('All Departments');
    setPeriodFilter('All Time');
  };

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="ra-page">

      {/* PAGE HEADER */}

      <section className="ra-page-header">

        <div>
          <h1>Reports & Analytics</h1>

          <p>
            Monitor complaint performance and analyse
            department-wise statistics.
          </p>
        </div>

        <div className="ra-header-actions">

          <button
            type="button"
            className="ra-export-btn"
            onClick={exportReport}
          >
            <Download size={16} />
            Export CSV
          </button>

          <button
            type="button"
            className="ra-print-btn"
            onClick={printReport}
          >
            <Printer size={16} />
            Print Report
          </button>

        </div>

      </section>

      <div style={{ display: 'grid', gap: '16px', marginBottom: '20px' }}>
        <UnifiedReportingPanel />
        <RepeatedClustersWidget />
      </div>

      {/* FILTERS */}

      <section className="ra-filter-card">

        <div className="ra-filter-title">
          <Search size={18} />
          <span>Filter Reports</span>
        </div>

        <div className="ra-filter-controls">

          <div className="ra-filter-group">

            <label>Department</label>

            <select
              value={departmentFilter}
              onChange={(e) =>
                setDepartmentFilter(e.target.value)
              }
            >
              {departments.map((department) => (
                <option
                  key={department}
                  value={department}
                >
                  {department}
                </option>
              ))}
            </select>

          </div>

          <div className="ra-filter-group">

            <label>Time Period</label>

            <select
              value={periodFilter}
              onChange={(e) =>
                setPeriodFilter(e.target.value)
              }
            >
              <option value="All Time">All Time</option>
              <option value="3">Last 3 Months</option>
              <option value="6">Last 6 Months</option>
            </select>

          </div>

          <button
            type="button"
            className="ra-reset-btn"
            onClick={resetFilters}
          >
            Reset Filters
          </button>

        </div>

      </section>

      {/* SUMMARY CARDS */}

      {error && (
        <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <span>{error}</span>
          <button
            type="button"
            className="ra-reset-btn"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Retry
          </button>
        </div>
      )}

      <section className="ra-summary-grid">

        <div className="ra-summary-card">

          <div className="ra-summary-icon purple">
            <ClipboardList size={21} />
          </div>

          <p>Total Complaints</p>

          <h2>{loading ? '…' : error ? '—' : totalComplaints}</h2>

          <span>Complaints in selected period</span>

        </div>

        <div className="ra-summary-card">

          <div className="ra-summary-icon orange">
            <Clock size={21} />
          </div>

          <p>Pending Verification</p>

          <h2>{loading ? '…' : error ? '—' : pendingCount}</h2>

          <span>Awaiting admin review</span>

        </div>

        <div className="ra-summary-card">

          <div className="ra-summary-icon blue">
            <Activity size={21} />
          </div>

          <p>In Progress</p>

          <h2>{loading ? '…' : error ? '—' : progressCount}</h2>

          <span>Currently being resolved</span>

        </div>

        <div className="ra-summary-card">

          <div className="ra-summary-icon green">
            <CheckCircle2 size={21} />
          </div>

          <p>Resolved Complaints</p>

          <h2>{loading ? '…' : error ? '—' : resolvedCount}</h2>

          <span>Successfully completed</span>

        </div>

      </section>

      {/* PERFORMANCE OVERVIEW */}

      <section className="ra-performance-card">

        <div className="ra-performance-header">

          <div>
            <h2>Complaint Performance</h2>

            <p>
              Overview of complaint resolution performance.
            </p>
          </div>

          <div className="ra-performance-icon">
            <TrendingUp size={22} />
          </div>

        </div>

        <div className="ra-performance-content">

          <div className="ra-resolution-rate">

            <div
              className="ra-rate-circle"
              style={{ '--resolution-rate': `${resolutionRate}%` }}
              role="img"
              aria-label={`Resolution rate: ${resolutionRate}%`}
            >
              <div>
                <strong>{resolutionRate}%</strong>
                <span>Resolved</span>
              </div>
            </div>

            <div>
              <h3>Resolution Rate</h3>

              <p>
                Percentage of complaints successfully resolved.
              </p>
            </div>

          </div>

          <div className="ra-performance-stats">

            <div>
              <span>High Priority Complaints</span>
              <strong>{highPriorityCount}</strong>
            </div>

            <div>
              <span>Pending Complaints</span>
              <strong>{pendingCount}</strong>
            </div>

            <div>
              <span>Resolved Complaints</span>
              <strong>{resolvedCount}</strong>
            </div>

          </div>

        </div>

      </section>

      {/* CHARTS */}

      <section className="ra-charts-grid">

        {/* DEPARTMENT-WISE ANALYSIS */}

        <div className="ra-chart-card">

          <div className="ra-chart-header">

            <div>
              <h2>Department-wise Complaints</h2>

              <p>
                Complaint distribution across departments.
              </p>
            </div>

            <Building2 size={20} />

          </div>

          <div className="ra-department-chart">
            <div style={{ display: 'flex', gap: '14px', fontSize: '12px', color: '#475569', marginBottom: '10px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: '#10b981', display: 'inline-block' }} />
                Resolved / Closed
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: '#3b82f6', display: 'inline-block' }} />
                Unresolved / Open
              </span>
            </div>

            {departmentStats.length > 0 ? (
              departmentStats.map((department) => {
                const resPct = (department.resolved / maxDepartmentCount) * 100;
                const unresPct = (department.unresolved / maxDepartmentCount) * 100;
                return (
                  <div
                    className="ra-department-row"
                    key={department.name}
                    title={`${department.name}: ${department.total} total (${department.resolved} resolved, ${department.unresolved} unresolved)`}
                  >
                    <div className="ra-department-label">
                      <strong>{department.name}</strong>
                      <span>{department.resolved} res · {department.unresolved} open ({department.total})</span>
                    </div>

                    <div className="ra-bar-background" style={{ display: 'flex', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${resPct}%`,
                          height: '100%',
                          background: '#10b981',
                        }}
                      />
                      <div
                        style={{
                          width: `${unresPct}%`,
                          height: '100%',
                          background: '#3b82f6',
                        }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="ra-no-data">
                No department data available.
              </div>
            )}

          </div>

        </div>

        {/* STATUS DISTRIBUTION */}

        <div className="ra-chart-card">

          <div className="ra-chart-header">

            <div>
              <h2>Complaint Status</h2>

              <p>
                Distribution by current complaint status.
              </p>
            </div>

            <Activity size={20} />

          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
            {(() => {
              const totalStatus = Math.max(1, statusStats.reduce((sum, s) => sum + s.count, 0));
              let acc = 0;
              const segments = statusStats.map((s) => {
                const start = (acc / totalStatus) * 360;
                acc += s.count;
                const end = (acc / totalStatus) * 360;
                return `${s.color} ${start}deg ${end}deg`;
              });
              const gradient = statusStats.some((s) => s.count > 0)
                ? `conic-gradient(${segments.join(', ')})`
                : '#e2e8f0';
              return (
                <div
                  role="img"
                  aria-label="Complaint Status Distribution Donut Chart"
                  style={{
                    width: '132px',
                    height: '132px',
                    borderRadius: '50%',
                    background: gradient,
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      width: '84px',
                      height: '84px',
                      borderRadius: '50%',
                      background: 'var(--surface, #ffffff)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <strong style={{ fontSize: '18px' }}>{totalComplaints}</strong>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Total</span>
                  </div>
                </div>
              );
            })()}

            <div className="ra-status-chart" style={{ flex: 1, minWidth: '210px' }}>
              {statusStats.map((status) => {
                const percentage =
                  totalComplaints > 0
                    ? Math.round((status.count / totalComplaints) * 100)
                    : 0;

                return (
                  <div className="ra-status-item" key={status.name}>
                    <div className="ra-status-info">
                      <span
                        className="ra-status-dot"
                        style={{ background: status.color }}
                      />
                      <span>{status.name}</span>
                      <strong>{status.count} ({percentage}%)</strong>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="ra-status-total">
            <span>Total Complaints</span>
            <strong>{totalComplaints}</strong>
          </div>

        </div>

      </section>

      {/* MONTHLY TREND */}

      <section className="ra-chart-card ra-monthly-card">

        <div className="ra-chart-header">
          <div>
            <h2>Monthly Complaint Trends (Submitted vs Resolved)</h2>
            <p>
              Monthly submitted volume compared with resolved/closed complaints.
            </p>
          </div>
          <CalendarDays size={20} />
        </div>

        <div style={{ display: 'flex', gap: '14px', fontSize: '12px', color: '#475569', marginBottom: '12px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: '#2563eb', display: 'inline-block' }} />
            Submitted
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: '#10b981', display: 'inline-block' }} />
            Resolved / Closed
          </span>
        </div>

        <div className="ra-monthly-chart">
          {monthlyStats.length > 0 ? (
            monthlyStats.map((month) => (
              <div
                className="ra-month-column"
                key={month.key}
                title={`${month.month}: ${month.total} submitted, ${month.resolved} resolved`}
              >
                <span className="ra-month-value">
                  {month.total}/{month.resolved}
                </span>

                <div className="ra-month-bar-area" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: '4px' }}>
                  <div
                    className="ra-month-bar"
                    style={{
                      width: '14px',
                      background: '#2563eb',
                      height: `${month.total === 0 ? 0 : (month.total / maxMonthlyCount) * 100}%`,
                    }}
                  />
                  <div
                    className="ra-month-bar"
                    style={{
                      width: '14px',
                      background: '#10b981',
                      height: `${month.resolved === 0 ? 0 : (month.resolved / maxMonthlyCount) * 100}%`,
                    }}
                  />
                </div>

                <span className="ra-month-label">{month.month}</span>
              </div>
            ))
          ) : (
            <div className="ra-no-data">No monthly trend data in selected period.</div>
          )}
        </div>

      </section>

      {/* SIX-ROLE USER DISTRIBUTION */}
      <section className="ra-chart-card ra-monthly-card">
        <div className="ra-chart-header">
          <div>
            <h2>Six-Role User Distribution</h2>
            <p>Registered accounts grouped across all six canonical platform roles.</p>
          </div>
          <Users size={20} />
        </div>
        <div className="ra-department-chart">
          {roleStats.map((role) => (
            <div className="ra-department-row" key={role.name}>
              <div className="ra-department-label">
                <strong>{role.name}</strong>
                <span>{role.count}</span>
              </div>
              <div className="ra-bar-background">
                <div
                  className="ra-bar-fill"
                  style={{ width: `${(role.count / maxRoleCount) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* PRIORITY ANALYSIS */}

      <section className="ra-chart-card ra-priority-card">

        <div className="ra-chart-header">

          <div>
            <h2>Priority-wise Analysis</h2>

            <p>
              Distribution of complaints according to priority.
            </p>
          </div>

          <AlertCircle size={20} />

        </div>

        <div className="ra-priority-grid">

          {priorityStats.map((priority) => (

            <div
              className="ra-priority-item"
              key={priority.name}
            >

              <div className={`ra-priority-icon ${priority.className}`}>
                <AlertCircle size={20} />
              </div>

              <div>
                <span>{priority.name} Priority</span>
                <strong>{priority.count}</strong>
              </div>

            </div>

          ))}

        </div>

      </section>

      {/* DEPARTMENT TABLE */}

      <section className="ra-table-card">

        <div className="ra-chart-header">

          <div>
            <h2>Department Performance Report</h2>

            <p>
              Detailed complaint statistics for each department.
            </p>
          </div>

          <FileText size={20} />

        </div>

        <div className="ra-table-wrapper">

          <table className="ra-table">

            <thead>
              <tr>
                <th>Department</th>
                <th>Total Complaints</th>
                <th>Pending</th>
                <th>Resolved</th>
                <th>Resolution Rate</th>
              </tr>
            </thead>

            <tbody>

              {departmentStats.length > 0 ? (
                departmentStats.map((department) => {

                  const rate =
                    department.total > 0
                      ? Math.round(
                          (department.resolved / department.total) * 100
                        )
                      : 0;

                  return (

                    <tr key={department.name}>

                      <td>
                        <strong className="ra-dept-code">
                          {department.name}
                        </strong>
                      </td>

                      <td>{department.total}</td>

                      <td>
                        <span className="ra-table-pending">
                          {department.pending}
                        </span>
                      </td>

                      <td>
                        <span className="ra-table-resolved">
                          {department.resolved}
                        </span>
                      </td>

                      <td>

                        <div className="ra-table-rate">

                          <div className="ra-table-rate-track">
                            <div
                              style={{ width: `${rate}%` }}
                            />
                          </div>

                          <strong>{rate}%</strong>

                        </div>

                      </td>

                    </tr>

                  );
                })
              ) : (

                <tr>
                  <td colSpan="5" className="ra-no-data">
                    No department data available.
                  </td>
                </tr>

              )}

            </tbody>

          </table>

        </div>

      </section>

      <div className="ra-report-note">
        <Users size={16} />

        <span>
          All analytics figures, department comparisons, trends, and six-role counts are
          queried live from the MySQL database via /api/analytics/admin.
        </span>
      </div>

    </div>
  );
}

export default ReportsAnalytics;