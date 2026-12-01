import './ComplaintHistory.css';
import { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Filter,
  History,
  CheckCircle2,
  XCircle,
  FileText,
  CalendarDays,
  MapPin,
  Eye,
  AlertCircle,
} from 'lucide-react';
import api from '../utils/api';
import { useAuth } from '../context/useAuth';
import { filterHistoricalComplaints } from '../utils/secondary-tabs-helpers.js';

function ComplaintHistory({ onViewDetails }) {
  const { user } = useAuth();
  const [historyComplaints, setHistoryComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const isStudent = user?.role === 'Student';

  const loadHistory = useCallback(async () => {
    if (!isStudent) {
      setLoading(false);
      setHistoryComplaints([]);
      setError('Access denied. Complaint history is only available to authenticated students.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/complaints?page=1&limit=50');
      const rows = Array.isArray(res?.data) ? res.data : [];
      setHistoryComplaints(filterHistoricalComplaints(rows));
    } catch (err) {
      setError(err?.message || 'Failed to load complaint history.');
      setHistoryComplaints([]);
    } finally {
      setLoading(false);
    }
  }, [isStudent]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const filteredComplaints = historyComplaints.filter((complaint) => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      complaint.id.toLowerCase().includes(q) ||
      complaint.title.toLowerCase().includes(q) ||
      complaint.category.toLowerCase().includes(q) ||
      complaint.location.toLowerCase().includes(q);

    const matchesStatus =
      statusFilter === 'All' ||
      complaint.rawStatus === statusFilter.toLowerCase();

    return matchesSearch && matchesStatus;
  });

  const resolvedCount = historyComplaints.filter((c) => c.rawStatus === 'resolved').length;
  const closedCount = historyComplaints.filter((c) => c.rawStatus === 'closed').length;
  const rejectedCount = historyComplaints.filter((c) => c.rawStatus === 'rejected').length;

  const getStatusLabel = (rawStatus) => {
    if (rawStatus === 'resolved') return 'Resolved';
    if (rawStatus === 'closed') return 'Closed';
    if (rawStatus === 'rejected') return 'Rejected';
    return rawStatus;
  };

  const getStatusClass = (rawStatus) => {
    switch (rawStatus) {
      case 'resolved':
        return 'history-status-resolved';
      case 'closed':
        return 'history-status-closed';
      case 'rejected':
        return 'history-status-rejected';
      default:
        return '';
    }
  };

  const getPriorityClass = (priority) => {
    return `history-priority-${(priority || 'medium').toLowerCase()}`;
  };

  return (
    <div className="complaint-history-page">
      {/* Page Introduction */}
      <div className="history-intro">
        <div>
          <h1>Complaint History</h1>
          <p>
            Review your previously submitted complaints and their final outcomes.
          </p>
        </div>

        <div className="history-total">
          <History size={22} />
          <div>
            <strong>{historyComplaints.length.toString().padStart(2, '0')}</strong>
            <span>Historical Records</span>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="history-stats">
        <div className="history-stat-card">
          <div className="history-stat-icon history-total-icon">
            <FileText size={21} />
          </div>
          <div>
            <h2>{historyComplaints.length.toString().padStart(2, '0')}</h2>
            <span>Total Records</span>
          </div>
        </div>

        <div className="history-stat-card">
          <div className="history-stat-icon history-resolved-icon">
            <CheckCircle2 size={21} />
          </div>
          <div>
            <h2>{resolvedCount.toString().padStart(2, '0')}</h2>
            <span>Resolved</span>
          </div>
        </div>

        <div className="history-stat-card">
          <div className="history-stat-icon history-closed-icon">
            <History size={21} />
          </div>
          <div>
            <h2>{closedCount.toString().padStart(2, '0')}</h2>
            <span>Closed</span>
          </div>
        </div>

        <div className="history-stat-card">
          <div className="history-stat-icon history-rejected-icon">
            <XCircle size={21} />
          </div>
          <div>
            <h2>{rejectedCount.toString().padStart(2, '0')}</h2>
            <span>Rejected</span>
          </div>
        </div>
      </div>

      {/* Search and Filter */}
      <div className="history-toolbar">
        <div className="history-search">
          <Search size={18} />
          <input
            type="text"
            placeholder="Search by complaint ID, title or category..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="history-filter">
          <Filter size={17} />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Status</option>
            <option value="Resolved">Resolved</option>
            <option value="Closed">Closed</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* History Records */}
      <div className="history-records">
        <div className="history-list-heading">
          <h2>Historical Records</h2>
          <span>{filteredComplaints.length} records found</span>
        </div>

        {loading ? (
          <div className="history-empty">
            <History size={35} />
            <h3>Loading complaint history...</h3>
            <p>Fetching your historical records from the ledger.</p>
          </div>
        ) : error ? (
          <div className="history-empty">
            <AlertCircle size={35} />
            <h3>Unable to load complaint history</h3>
            <p>{error}</p>
            {isStudent && (
              <button
                type="button"
                className="history-view-button"
                onClick={loadHistory}
              >
                Retry
              </button>
            )}
          </div>
        ) : filteredComplaints.length > 0 ? (
          filteredComplaints.map((complaint) => (
            <div className="history-card" key={complaint.numericId || complaint.id}>
              <div className="history-card-top">
                <div className="history-main-info">
                  <span className="history-complaint-id">{complaint.id}</span>
                  <h3>{complaint.title}</h3>
                  <span className="history-category">{complaint.category}</span>
                </div>

                <div className="history-badges">
                  <span className={`history-status ${getStatusClass(complaint.rawStatus)}`}>
                    {getStatusLabel(complaint.rawStatus)}
                  </span>

                  <span className={`history-priority ${getPriorityClass(complaint.priority)}`}>
                    {complaint.priority} Priority
                  </span>
                </div>
              </div>

              <div className="history-details">
                <div>
                  <MapPin size={16} />
                  <span>{complaint.location}</span>
                </div>

                <div>
                  <CalendarDays size={16} />
                  <span>Submitted: {complaint.date}</span>
                </div>
              </div>

              <div className="history-card-bottom">
                <span className="history-outcome">
                  {complaint.rawStatus === 'resolved'
                    ? 'Complaint successfully resolved'
                    : complaint.rawStatus === 'closed'
                      ? 'Complaint formally closed'
                      : 'Complaint was rejected'}
                </span>

                <button
                  type="button"
                  className="history-view-button"
                  onClick={() => onViewDetails?.(complaint)}
                >
                  <Eye size={16} />
                  View Details
                </button>
              </div>
            </div>
          ))
        ) : (
          <div className="history-empty">
            <History size={35} />
            <h3>No historical records found</h3>
            <p>
              {historyComplaints.length === 0
                ? 'You have no resolved, closed, or rejected complaints yet.'
                : 'Try changing your search or status filter.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default ComplaintHistory;
