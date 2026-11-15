import './ComplaintHistory.css';
import { useState } from 'react';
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
} from 'lucide-react';

function ComplaintHistory({ onViewDetails }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  // Sample historical complaint records for frontend demonstration
  const historyComplaints = [
    {
      id: 'CLR-0010',
      title: 'Library Wi-Fi connectivity issue',
      category: 'IT Support',
      location: 'Central Library',
      date: '02 Nov 2026',
      status: 'Resolved',
      priority: 'Medium',
    },
    {
      id: 'CLR-0009',
      title: 'Broken classroom furniture',
      category: 'Infrastructure',
      location: 'Block B Room 105',
      date: '30 Oct 2026',
      status: 'Resolved',
      priority: 'Low',
    },
    {
      id: 'CLR-0007',
      title: 'Laboratory equipment maintenance',
      category: 'Academics',
      location: 'Computer Laboratory',
      date: '22 Oct 2026',
      status: 'Resolved',
      priority: 'Medium',
    },
    {
      id: 'CLR-0006',
      title: 'Classroom lighting issue',
      category: 'Infrastructure',
      location: 'Block A Room 102',
      date: '18 Oct 2026',
      status: 'Closed',
      priority: 'Low',
    },
    {
      id: 'CLR-0005',
      title: 'Library seating arrangement',
      category: 'Library',
      location: 'Central Library',
      date: '12 Oct 2026',
      status: 'Rejected',
      priority: 'Low',
    },
  ];

  const filteredComplaints = historyComplaints.filter((complaint) => {
    const matchesSearch =
      complaint.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      complaint.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      complaint.category.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === 'All' || complaint.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const resolvedCount = historyComplaints.filter(
    (complaint) => complaint.status === 'Resolved'
  ).length;

  const closedCount = historyComplaints.filter(
    (complaint) => complaint.status === 'Closed'
  ).length;

  const rejectedCount = historyComplaints.filter(
    (complaint) => complaint.status === 'Rejected'
  ).length;

  const getStatusClass = (status) => {
    switch (status) {
      case 'Resolved':
        return 'history-status-resolved';
      case 'Closed':
        return 'history-status-closed';
      case 'Rejected':
        return 'history-status-rejected';
      default:
        return '';
    }
  };

  const getPriorityClass = (priority) => {
    return `history-priority-${priority.toLowerCase()}`;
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

        {filteredComplaints.length > 0 ? (
          filteredComplaints.map((complaint) => (

            <div className="history-card" key={complaint.id}>

              <div className="history-card-top">

                <div className="history-main-info">

                  <span className="history-complaint-id">
                    {complaint.id}
                  </span>

                  <h3>{complaint.title}</h3>

                  <span className="history-category">
                    {complaint.category}
                  </span>

                </div>

                <div className="history-badges">

                  <span className={`history-status ${getStatusClass(complaint.status)}`}>
                    {complaint.status}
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
                  {complaint.status === 'Resolved'
                    ? 'Complaint successfully resolved'
                    : complaint.status === 'Closed'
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
            <p>Try changing your search or status filter.</p>
          </div>

        )}

      </div>

    </div>
  );
}

export default ComplaintHistory;