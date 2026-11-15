import { useMemo, useState } from 'react';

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

// Static sample data is kept outside the component so its reference
// remains stable and does not need to be listed as a useMemo dependency.

// =====================================
// SAMPLE REPORT DATA
// =====================================

const reportData = [
  {
    id: 'CLR-0041',
    department: 'CSE',
    priority: 'High',
    status: 'Pending Verification',
    month: '2026-06',
  },
  {
    id: 'CLR-0042',
    department: 'ECE',
    priority: 'Medium',
    status: 'In Progress',
    month: '2026-06',
  },
  {
    id: 'CLR-0043',
    department: 'ISE',
    priority: 'High',
    status: 'Resolved',
    month: '2026-07',
  },
  {
    id: 'CLR-0044',
    department: 'EEE',
    priority: 'Low',
    status: 'Resolved',
    month: '2026-07',
  },
  {
    id: 'CLR-0045',
    department: 'ME',
    priority: 'Medium',
    status: 'In Progress',
    month: '2026-08',
  },
  {
    id: 'CLR-0046',
    department: 'CSE',
    priority: 'High',
    status: 'Pending Verification',
    month: '2026-08',
  },
  {
    id: 'CLR-0047',
    department: 'ECE',
    priority: 'Low',
    status: 'Resolved',
    month: '2026-09',
  },
  {
    id: 'CLR-0048',
    department: 'ISE',
    priority: 'Medium',
    status: 'In Progress',
    month: '2026-09',
  },
  {
    id: 'CLR-0049',
    department: 'CIVIL',
    priority: 'High',
    status: 'Pending Verification',
    month: '2026-10',
  },
  {
    id: 'CLR-0050',
    department: 'CSE',
    priority: 'Medium',
    status: 'Resolved',
    month: '2026-10',
  },
  {
    id: 'CLR-0051',
    department: 'EEE',
    priority: 'Low',
    status: 'In Progress',
    month: '2026-11',
  },
  {
    id: 'CLR-0052',
    department: 'ECE',
    priority: 'High',
    status: 'Resolved',
    month: '2026-11',
  },
];

const departments = [
  'All Departments',
  'CSE',
  'ISE',
  'ECE',
  'EEE',
  'ME',
  'CIVIL',
];

function ReportsAnalytics() {


  const [departmentFilter, setDepartmentFilter] =
    useState('All Departments');

  const [periodFilter, setPeriodFilter] = useState('All Time');

  // =====================================
  // FILTER REPORT DATA
  // =====================================

  const filteredData = useMemo(() => {
    let data = reportData;

    if (departmentFilter !== 'All Departments') {
      data = data.filter(
        (item) => item.department === departmentFilter
      );
    }

    if (periodFilter !== 'All Time') {
      const months = Number(periodFilter);

      const filteredMonths = reportData
        .map((item) => item.month)
        .filter((month, index, array) => array.indexOf(month) === index)
        .sort()
        .slice(-months);

      data = data.filter((item) =>
        filteredMonths.includes(item.month)
      );
    }

    return data;
  }, [departmentFilter, periodFilter]);

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const totalComplaints = filteredData.length;

  const pendingCount = filteredData.filter(
    (item) => item.status === 'Pending Verification'
  ).length;

  const progressCount = filteredData.filter(
    (item) => item.status === 'In Progress'
  ).length;

  const resolvedCount = filteredData.filter(
    (item) => item.status === 'Resolved'
  ).length;

  const highPriorityCount = filteredData.filter(
    (item) => item.priority === 'High'
  ).length;

  const resolutionRate =
    totalComplaints > 0
      ? Math.round((resolvedCount / totalComplaints) * 100)
      : 0;

  // =====================================
  // DEPARTMENT ANALYSIS
  // =====================================

  const departmentStats = departments
    .filter((department) => department !== 'All Departments')
    .map((department) => {
      const complaints = filteredData.filter(
        (item) => item.department === department
      );

      return {
        name: department,
        total: complaints.length,
        resolved: complaints.filter(
          (item) => item.status === 'Resolved'
        ).length,
        pending: complaints.filter(
          (item) => item.status === 'Pending Verification'
        ).length,
      };
    })
    .filter((item) => item.total > 0);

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
      count: filteredData.filter(
        (item) => item.priority === 'High'
      ).length,
      className: 'ra-high',
    },
    {
      name: 'Medium',
      count: filteredData.filter(
        (item) => item.priority === 'Medium'
      ).length,
      className: 'ra-medium',
    },
    {
      name: 'Low',
      count: filteredData.filter(
        (item) => item.priority === 'Low'
      ).length,
      className: 'ra-low',
    },
  ];

  // =====================================
  // STATUS ANALYSIS
  // =====================================

  const statusStats = [
    {
      name: 'Pending Verification',
      count: pendingCount,
      className: 'ra-status-pending',
    },
    {
      name: 'In Progress',
      count: progressCount,
      className: 'ra-status-progress',
    },
    {
      name: 'Resolved',
      count: resolvedCount,
      className: 'ra-status-resolved',
    },
  ];

  // =====================================
  // MONTHLY TREND
  // =====================================

  const monthlyStats = [
    { month: 'Jun', key: '2026-06' },
    { month: 'Jul', key: '2026-07' },
    { month: 'Aug', key: '2026-08' },
    { month: 'Sep', key: '2026-09' },
    { month: 'Oct', key: '2026-10' },
    { month: 'Nov', key: '2026-11' },
  ].map((item) => ({
    ...item,
    total: filteredData.filter(
      (complaint) => complaint.month === item.key
    ).length,
  }));

  const maxMonthlyCount = Math.max(
    1,
    ...monthlyStats.map((item) => item.total)
  );

  // =====================================
  // EXPORT CSV
  // =====================================

  const exportReport = () => {
    if (filteredData.length === 0) {
      alert('There is no report data to export.');
      return;
    }

    const headers = [
      'Complaint ID',
      'Department',
      'Priority',
      'Status',
      'Month',
    ];

    const rows = filteredData.map((item) => [
      item.id,
      item.department,
      item.priority,
      item.status,
      item.month,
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

      <section className="ra-summary-grid">

        <div className="ra-summary-card">

          <div className="ra-summary-icon purple">
            <ClipboardList size={21} />
          </div>

          <p>Total Complaints</p>

          <h2>{totalComplaints}</h2>

          <span>Complaints in selected period</span>

        </div>

        <div className="ra-summary-card">

          <div className="ra-summary-icon orange">
            <Clock size={21} />
          </div>

          <p>Pending Verification</p>

          <h2>{pendingCount}</h2>

          <span>Awaiting admin review</span>

        </div>

        <div className="ra-summary-card">

          <div className="ra-summary-icon blue">
            <Activity size={21} />
          </div>

          <p>In Progress</p>

          <h2>{progressCount}</h2>

          <span>Currently being resolved</span>

        </div>

        <div className="ra-summary-card">

          <div className="ra-summary-icon green">
            <CheckCircle2 size={21} />
          </div>

          <p>Resolved Complaints</p>

          <h2>{resolvedCount}</h2>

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

            {departmentStats.length > 0 ? (
              departmentStats.map((department) => (

                <div
                  className="ra-department-row"
                  key={department.name}
                >

                  <div className="ra-department-label">
                    <strong>{department.name}</strong>

                    <span>{department.total}</span>
                  </div>

                  <div className="ra-bar-background">

                    <div
                      className="ra-bar-fill"
                      style={{
                        width: `${
                          (department.total / maxDepartmentCount) * 100
                        }%`,
                      }}
                    />

                  </div>

                </div>

              ))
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

          <div className="ra-status-chart">

            {statusStats.map((status) => {

              const percentage =
                totalComplaints > 0
                  ? (status.count / totalComplaints) * 100
                  : 0;

              return (

                <div
                  className="ra-status-item"
                  key={status.name}
                >

                  <div className="ra-status-info">

                    <span className={`ra-status-dot ${status.className}`} />

                    <span>{status.name}</span>

                    <strong>{status.count}</strong>

                  </div>

                  <div className="ra-status-track">

                    <div
                      className={`ra-status-fill ${status.className}`}
                      style={{
                        width: `${percentage}%`,
                      }}
                    />

                  </div>

                </div>

              );
            })}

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
            <h2>Monthly Complaint Trends</h2>

            <p>
              Number of complaints submitted each month.
            </p>
          </div>

          <CalendarDays size={20} />

        </div>

        <div className="ra-monthly-chart">

          {monthlyStats.map((month) => (

            <div
              className="ra-month-column"
              key={month.key}
            >

              <span className="ra-month-value">
                {month.total}
              </span>

              <div className="ra-month-bar-area">

                <div
                  className="ra-month-bar"
                  style={{
                    height: `${
                      month.total === 0
                        ? 0
                        : (month.total / maxMonthlyCount) * 100
                    }%`,
                  }}
                />

              </div>

              <span className="ra-month-label">
                {month.month}
              </span>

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
          Report figures are based on sample frontend data.
          Live reports will be generated from the database
          after backend integration.
        </span>
      </div>

    </div>
  );
}

export default ReportsAnalytics;