import { useState } from 'react';
import {
  Search,
  Filter,
  FileText,
  Clock,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';

import IssueCard from '../components/issues/IssueCard';
import { useComplaints } from '../context/useComplaints';

import './MyComplaints.css';

function MyComplaints({ onViewDetails, initialSearchTerm = '' }) {
  const { complaints = [], loading, error, fetchComplaints } = useComplaints();
  const [searchTerm, setSearchTerm] = useState(initialSearchTerm);
  const [statusFilter, setStatusFilter] = useState('All');

  // Dynamic summary counts based on real complaint records
  const pendingCount = complaints.filter(
    (complaint) =>
      complaint.status === 'Pending' ||
      complaint.rawStatus === 'submitted' ||
      complaint.rawStatus === 'under_review'
  ).length;

  const progressCount = complaints.filter(
    (complaint) =>
      complaint.status === 'In Progress' ||
      ['assigned', 'in_progress', 'awaiting_verification', 'reopened'].includes(complaint.rawStatus)
  ).length;

  const resolvedCount = complaints.filter(
    (complaint) =>
      complaint.status === 'Resolved' ||
      ['resolved', 'closed'].includes(complaint.rawStatus)
  ).length;

  // Search and filter across real database fields
  const filteredComplaints = complaints.filter((complaint) => {
    const search = searchTerm.toLowerCase().trim();
    const matchesSearch =
      !search ||
      (complaint.title || '').toLowerCase().includes(search) ||
      (complaint.id || '').toLowerCase().includes(search) ||
      (complaint.category || '').toLowerCase().includes(search) ||
      (complaint.location || '').toLowerCase().includes(search);

    let matchesStatus = true;
    if (statusFilter === 'Pending') {
      matchesStatus =
        complaint.status === 'Pending' ||
        complaint.rawStatus === 'submitted' ||
        complaint.rawStatus === 'under_review';
    } else if (statusFilter === 'In Progress') {
      matchesStatus =
        complaint.status === 'In Progress' ||
        ['assigned', 'in_progress', 'awaiting_verification', 'reopened'].includes(complaint.rawStatus);
    } else if (statusFilter === 'Resolved') {
      matchesStatus =
        complaint.status === 'Resolved' ||
        ['resolved', 'closed'].includes(complaint.rawStatus);
    }

    return matchesSearch && matchesStatus;
  });

  return (
    <div className="my-complaints-page">

      {/* Page Introduction */}
      <div className="my-complaints-intro">
        <div>
          <h1>My Issues</h1>
          <p>Track and manage all the issues you have reported.</p>
        </div>

        <div className="my-complaints-total">
          <FileText size={22} />

          <div>
            <strong>
              {complaints.length.toString().padStart(2, '0')}
            </strong>
            <span>Total Issues</span>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="my-complaints-stats">

        <div className="my-complaint-stat-card">
          <div className="my-stat-icon total-stat">
            <FileText size={21} />
          </div>

          <div>
            <h2>{complaints.length.toString().padStart(2, '0')}</h2>
            <span>Total Issues</span>
          </div>
        </div>

        <div className="my-complaint-stat-card">
          <div className="my-stat-icon pending-stat">
            <Clock size={21} />
          </div>

          <div>
            <h2>{pendingCount.toString().padStart(2, '0')}</h2>
            <span>Pending</span>
          </div>
        </div>

        <div className="my-complaint-stat-card">
          <div className="my-stat-icon progress-stat">
            <AlertCircle size={21} />
          </div>

          <div>
            <h2>{progressCount.toString().padStart(2, '0')}</h2>
            <span>In Progress</span>
          </div>
        </div>

        <div className="my-complaint-stat-card">
          <div className="my-stat-icon resolved-stat">
            <CheckCircle size={21} />
          </div>

          <div>
            <h2>{resolvedCount.toString().padStart(2, '0')}</h2>
            <span>Resolved</span>
          </div>
        </div>

      </div>

      {/* Search and Filter */}
      <div className="my-complaints-toolbar">

        <div className="my-complaints-search">
          <Search size={18} />

          <input
            type="text"
            placeholder="Search by issue title, ID or category..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="my-complaints-filter">
          <Filter size={17} />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Status</option>
            <option value="Pending">Pending</option>
            <option value="In Progress">In Progress</option>
            <option value="Resolved">Resolved</option>
          </select>
        </div>

      </div>

      {/* Issue List */}
      <div className="my-complaints-list">

        <div className="my-complaints-list-heading">
          <h2>Issue Records</h2>
          <span>{filteredComplaints.length} issues found</span>
        </div>

        {loading && complaints.length === 0 ? (
          <div className="my-complaints-empty">
            <FileText size={35} />
            <h3>Loading your issues...</h3>
            <p>Retrieving real-time complaint records from campus ledger.</p>
          </div>
        ) : error && complaints.length === 0 ? (
          <div className="my-complaints-empty">
            <AlertCircle size={35} style={{ color: '#dc2626' }} />
            <h3 style={{ color: '#dc2626' }}>Failed to load complaints</h3>
            <p>{error}</p>
            <button
              type="button"
              className="view-all-btn"
              onClick={() => fetchComplaints()}
              style={{ marginTop: '12px' }}
            >
              Retry Connection
            </button>
          </div>
        ) : filteredComplaints.length > 0 ? (

          filteredComplaints.map((complaint) => (
            <IssueCard
              key={complaint.id}
              issue={complaint}
              onViewDetails={onViewDetails}
            />
          ))

        ) : (

          <div className="my-complaints-empty">
            <FileText size={35} />
            <h3>No issues found</h3>
            <p>
              {complaints.length === 0
                ? 'You have not submitted any complaints yet.'
                : 'Try changing your search or status filter.'}
            </p>
          </div>

        )}

      </div>

    </div>
  );
}

export default MyComplaints;