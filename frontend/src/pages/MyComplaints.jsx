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

import './MyComplaints.css';

function MyComplaints({ onViewDetails, initialSearchTerm = '' }) {
  const [searchTerm, setSearchTerm] = useState(initialSearchTerm);
  const [statusFilter, setStatusFilter] = useState('All');

  // Sample issue data
  const complaints = [
    {
      id: 'CLR-0012',
      title: 'Classroom projector not working',
      category: 'Infrastructure',
      location: 'Block A Room 204',
      date: '08 Nov 2026',
      status: 'In Progress',
      priority: 'High',
      assignedTo: 'Infrastructure Department',
      deadline: '15 Nov 2026',
    },
    {
      id: 'CLR-0011',
      title: 'Water cooler maintenance',
      category: 'Facilities',
      location: 'Main Block Ground Floor',
      date: '05 Nov 2026',
      status: 'Pending',
      priority: 'Medium',
      assignedTo: 'Facilities Department',
      deadline: '18 Nov 2026',
    },
    {
      id: 'CLR-0010',
      title: 'Library Wi-Fi connectivity issue',
      category: 'IT Support',
      location: 'Central Library',
      date: '02 Nov 2026',
      status: 'Resolved',
      priority: 'Medium',
      assignedTo: 'IT Support Department',
      deadline: '06 Nov 2026',
    },
    {
      id: 'CLR-0009',
      title: 'Broken classroom furniture',
      category: 'Infrastructure',
      location: 'Block B Room 105',
      date: '30 Oct 2026',
      status: 'Resolved',
      priority: 'Low',
      assignedTo: 'Infrastructure Department',
      deadline: '04 Nov 2026',
    },
    {
      id: 'CLR-0008',
      title: 'Washroom cleanliness issue',
      category: 'Cleanliness',
      location: 'Block C First Floor',
      date: '27 Oct 2026',
      status: 'Pending',
      priority: 'High',
      assignedTo: 'Facilities Department',
      deadline: '12 Nov 2026',
    },
  ];

  // Search and filter
  const filteredComplaints = complaints.filter((complaint) => {
    const matchesSearch =
      complaint.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      complaint.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      complaint.category.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === 'All' || complaint.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // Summary counts
  const pendingCount = complaints.filter(
    (complaint) => complaint.status === 'Pending'
  ).length;

  const progressCount = complaints.filter(
    (complaint) => complaint.status === 'In Progress'
  ).length;

  const resolvedCount = complaints.filter(
    (complaint) => complaint.status === 'Resolved'
  ).length;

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

        {filteredComplaints.length > 0 ? (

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
            <p>Try changing your search or status filter.</p>
          </div>

        )}

      </div>

    </div>
  );
}

export default MyComplaints;