import { useState, useEffect, useCallback } from 'react';
import {
  ClipboardList,
  Search,
  Eye,
  X,
  User,
  Building2,
  CalendarDays,
  MapPin,
  FileText,
  Clock,
  CheckCircle2,
  AlertCircle,
  Filter,
  History,
} from 'lucide-react';
import api from '../utils/api';
import { useAuth } from '../context/useAuth';
import {
  ADMIN_STATUS_LABELS as STATUS_LABELS,
  mapAdminComplaintRow,
} from '../utils/secondary-tabs-helpers.js';
import '../AllComplaints.css';

function AllComplaints({ globalSearchQuery = '' }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Administrator';

  const [complaints, setComplaints] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const activeSearchQuery = globalSearchQuery || searchQuery;

  // Load departments for filter dropdown
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    api.get('/departments')
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res?.data) ? res.data : res?.data?.departments || [];
        setDepartments(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const fetchComplaints = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      setComplaints([]);
      setError('Access denied. Administrator authorization is required to view all complaints.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '10',
      });
      if (activeSearchQuery.trim()) params.set('search', activeSearchQuery.trim());
      if (departmentFilter !== 'All') params.set('department_id', departmentFilter);
      if (statusFilter !== 'All') params.set('status', statusFilter);

      const res = await api.get(`/complaints?${params.toString()}`);
      const rows = Array.isArray(res?.data) ? res.data : [];
      setComplaints(rows.map(mapAdminComplaintRow).filter(Boolean));
      if (res?.pagination) {
        setPagination(res.pagination);
      } else {
        setPagination({
          total: rows.length,
          page,
          limit: 10,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: page > 1,
        });
      }
    } catch (err) {
      setError(err?.message || 'Failed to load complaints from backend.');
      setComplaints([]);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, page, activeSearchQuery, departmentFilter, statusFilter]);

  useEffect(() => {
    fetchComplaints();
  }, [fetchComplaints]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [activeSearchQuery, departmentFilter, statusFilter]);

  const handleViewDetails = async (complaint) => {
    setSelectedComplaint(complaint);
    if (!complaint?.numericId) return;
    setDetailLoading(true);
    try {
      const res = await api.get(`/complaints/${complaint.numericId}`);
      const full = res?.data?.complaint;
      if (full) {
        setSelectedComplaint(mapAdminComplaintRow(full));
      }
    } catch {
      // Keep summary data visible if detail fetch fails
    } finally {
      setDetailLoading(false);
    }
  };

  const filteredComplaints = complaints.filter((c) => {
    if (priorityFilter === 'All') return true;
    return c.priority === priorityFilter;
  });

  const totalCount = pagination.total || complaints.length;
  const pendingCount = complaints.filter((c) =>
    ['submitted', 'under_review'].includes(c.rawStatus)
  ).length;
  const progressCount = complaints.filter((c) =>
    ['assigned', 'in_progress', 'awaiting_verification', 'reopened'].includes(c.rawStatus)
  ).length;
  const resolvedCount = complaints.filter((c) =>
    ['resolved', 'closed'].includes(c.rawStatus)
  ).length;

  const getStatusClass = (rawStatus) => {
    switch (rawStatus) {
      case 'submitted':
      case 'under_review':
        return 'ac-status-pending';
      case 'assigned':
      case 'awaiting_verification':
        return 'ac-status-verified';
      case 'in_progress':
      case 'reopened':
        return 'ac-status-progress';
      case 'resolved':
      case 'closed':
        return 'ac-status-resolved';
      case 'rejected':
        return 'ac-status-rejected';
      default:
        return '';
    }
  };

  const getPriorityClass = (priority) => {
    switch (priority) {
      case 'High':
        return 'ac-priority-high';
      case 'Medium':
        return 'ac-priority-medium';
      case 'Low':
        return 'ac-priority-low';
      default:
        return '';
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('All');
    setPriorityFilter('All');
    setStatusFilter('All');
    setPage(1);
  };

  return (
    <div className="ac-page">
      {/* PAGE HEADER */}
      <section className="ac-page-header">
        <div>
          <h1>All Complaints</h1>
          <p>
            View and monitor all complaints submitted across
            different departments.
          </p>
        </div>
      </section>

      {/* SUMMARY CARDS */}
      <section className="ac-summary-grid">
        <div className="ac-summary-card">
          <div className="ac-summary-icon purple">
            <ClipboardList size={21} />
          </div>
          <p>Total Complaints</p>
          <h2>{totalCount}</h2>
          <span>Across all departments</span>
        </div>

        <div className="ac-summary-card">
          <div className="ac-summary-icon orange">
            <Clock size={21} />
          </div>
          <p>Pending Review</p>
          <h2>{pendingCount}</h2>
          <span>On current page</span>
        </div>

        <div className="ac-summary-card">
          <div className="ac-summary-icon blue">
            <AlertCircle size={21} />
          </div>
          <p>In Progress</p>
          <h2>{progressCount}</h2>
          <span>On current page</span>
        </div>

        <div className="ac-summary-card">
          <div className="ac-summary-icon green">
            <CheckCircle2 size={21} />
          </div>
          <p>Resolved / Closed</p>
          <h2>{resolvedCount}</h2>
          <span>On current page</span>
        </div>
      </section>

      {/* COMPLAINT LIST */}
      <section className="ac-list-section">
        <div className="ac-list-header">
          <div>
            <h2>Complaint Records</h2>
            <p>Complete complaint records from all user departments.</p>
          </div>

          <span className="ac-total-badge">
            {pagination.total} Total Records
          </span>
        </div>

        {/* FILTER SECTION */}
        <div className="ac-filter-section">
          <div className="ac-search">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search code, title or location..."
              value={activeSearchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="ac-filter-control">
            <Filter size={17} />
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              aria-label="Filter by department"
            >
              <option value="All">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.department_name}
                </option>
              ))}
            </select>
          </div>

          <select
            className="ac-select"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
          >
            <option value="All">All Priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <select
            className="ac-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="All">All Statuses</option>
            {Object.entries(STATUS_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="ac-reset-btn"
            onClick={resetFilters}
          >
            Reset
          </button>
        </div>

        {/* TABLE */}
        <div className="ac-table-wrapper">
          <table className="ac-table">
            <thead>
              <tr>
                <th>Complaint ID</th>
                <th>Complaint Details</th>
                <th>Student ID</th>
                <th>Department</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="ac-empty">
                    Loading complaints...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="7" className="ac-empty">
                    {error}{' '}
                    {isAdmin && (
                      <button
                        type="button"
                        className="ac-reset-btn"
                        onClick={fetchComplaints}
                        style={{ marginLeft: '10px' }}
                      >
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ) : filteredComplaints.length > 0 ? (
                filteredComplaints.map((complaint) => (
                  <tr key={complaint.numericId || complaint.id}>
                    <td className="ac-complaint-id">{complaint.id}</td>
                    <td>
                      <strong className="ac-title">{complaint.title}</strong>
                      <span className="ac-date">{complaint.date}</span>
                    </td>
                    <td>{complaint.usn}</td>
                    <td>
                      <span className="ac-department">{complaint.department}</span>
                    </td>
                    <td>
                      <span className={getPriorityClass(complaint.priority)}>
                        {complaint.priority}
                      </span>
                    </td>
                    <td>
                      <span className={getStatusClass(complaint.rawStatus)}>
                        {complaint.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ac-view-btn"
                        onClick={() => handleViewDetails(complaint)}
                      >
                        <Eye size={15} />
                        View
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" className="ac-empty">
                    No complaints match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION */}
        {!loading && !error && pagination.totalPages > 1 && (
          <div className="ac-list-header" style={{ marginTop: '14px' }}>
            <span>
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="ac-reset-btn"
                disabled={!pagination.hasPrevPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="ac-reset-btn"
                disabled={!pagination.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* COMPLAINT DETAILS MODAL */}
      {selectedComplaint && (
        <div
          className="ac-modal-overlay"
          onClick={() => setSelectedComplaint(null)}
        >
          <div className="ac-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ac-modal-header">
              <div>
                <span>COMPLAINT DETAILS</span>
                <h2>{selectedComplaint.id}</h2>
              </div>

              <button
                type="button"
                className="ac-close-btn"
                onClick={() => setSelectedComplaint(null)}
                aria-label="Close details"
              >
                <X size={21} />
              </button>
            </div>

            <div className="ac-modal-body">
              <h3>{selectedComplaint.title}</h3>

              <div className="ac-modal-badges">
                <span className={getPriorityClass(selectedComplaint.priority)}>
                  {selectedComplaint.priority} Priority
                </span>
                <span className={getStatusClass(selectedComplaint.rawStatus)}>
                  {selectedComplaint.status}
                </span>
              </div>

              <div className="ac-detail-section">
                <h4>Student Information</h4>
                <div className="ac-detail-grid">
                  <div>
                    <User size={17} />
                    <div>
                      <span>Student Name</span>
                      <strong>{selectedComplaint.student}</strong>
                    </div>
                  </div>
                  <div>
                    <FileText size={17} />
                    <div>
                      <span>Student ID</span>
                      <strong>{selectedComplaint.usn}</strong>
                    </div>
                  </div>
                  <div>
                    <Building2 size={17} />
                    <div>
                      <span>Department</span>
                      <strong>{selectedComplaint.department}</strong>
                    </div>
                  </div>
                  <div>
                    <CalendarDays size={17} />
                    <div>
                      <span>Submission Date</span>
                      <strong>{selectedComplaint.date}</strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className="ac-detail-section">
                <h4>Complaint Information</h4>
                <div className="ac-info-row">
                  <span>Category</span>
                  <strong>{selectedComplaint.category}</strong>
                </div>
                <div className="ac-info-row">
                  <span>Assigned Staff</span>
                  <strong>{selectedComplaint.assignedStaff}</strong>
                </div>
                <div className="ac-location">
                  <MapPin size={17} />
                  {selectedComplaint.location}
                </div>
                {detailLoading ? (
                  <p className="ac-description">Loading full complaint details...</p>
                ) : (
                  <p className="ac-description">
                    {selectedComplaint.description || 'No description provided.'}
                  </p>
                )}
              </div>

              <div className="ac-detail-section">
                <h4>
                  <History size={17} />
                  Complaint History
                </h4>
                <div className="ac-timeline">
                  {selectedComplaint.history.length > 0 ? (
                    selectedComplaint.history.map((step, index) => (
                      <div className="ac-timeline-item" key={index}>
                        <div className="ac-timeline-marker completed">
                          <CheckCircle2 size={17} />
                        </div>
                        <div className="ac-timeline-content">
                          <strong>{step.label}</strong>
                          <span>
                            {step.date}
                            {step.remarks ? ` — ${step.remarks}` : ''}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="ac-description">No status transitions recorded yet.</p>
                  )}
                </div>
              </div>
            </div>

            <div className="ac-modal-footer">
              <button
                type="button"
                className="ac-close-footer-btn"
                onClick={() => setSelectedComplaint(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AllComplaints;
