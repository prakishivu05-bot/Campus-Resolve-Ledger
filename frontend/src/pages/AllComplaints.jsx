import { useState } from 'react';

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

import '../AllComplaints.css';

function AllComplaints({ globalSearchQuery = '' }) {
  // =====================================
  // SAMPLE COMPLAINT DATA
  // =====================================

  const [complaints] = useState([
    {
      id: 'CLR-0041',
      title: 'Computer Lab Systems Not Working',
      student: 'Rahul Sharma',
      usn: '1RN23CS045',
      department: 'CSE',
      category: 'IT Infrastructure',
      priority: 'High',
      date: '13 Nov 2026',
      location: 'Computer Lab 2',
      description:
        'Several computers in Computer Lab 2 are not starting properly. Students are unable to complete their practical assignments.',
      status: 'Pending Verification',
      history: [
        { label: 'Complaint Submitted', date: '13 Nov 2026', completed: true },
        { label: 'Admin Verification', date: 'Awaiting review', completed: false },
        { label: 'Assigned to Faculty', date: 'Not started', completed: false },
        { label: 'Resolution', date: 'Not started', completed: false },
      ],
    },
    {
      id: 'CLR-0042',
      title: 'Projector Not Functioning',
      student: 'Priya Kumar',
      usn: '1RN23EC032',
      department: 'ECE',
      category: 'Classroom Facilities',
      priority: 'Medium',
      date: '12 Nov 2026',
      location: 'ECE Classroom 204',
      description:
        'The projector in classroom 204 is not displaying any output. Faculty members are facing difficulties conducting presentations.',
      status: 'In Progress',
      history: [
        { label: 'Complaint Submitted', date: '12 Nov 2026', completed: true },
        { label: 'Admin Verification', date: '12 Nov 2026', completed: true },
        { label: 'Assigned to Faculty', date: '13 Nov 2026', completed: true },
        { label: 'Resolution', date: 'In progress', completed: false },
      ],
    },
    {
      id: 'CLR-0043',
      title: 'Internet Connectivity Issue',
      student: 'Arjun Rao',
      usn: '1RN23IS018',
      department: 'ISE',
      category: 'IT Infrastructure',
      priority: 'High',
      date: '12 Nov 2026',
      location: 'ISE Department',
      description:
        'Students are experiencing frequent internet disconnections in the department. This is affecting online learning activities.',
      status: 'Pending Verification',
      history: [
        { label: 'Complaint Submitted', date: '12 Nov 2026', completed: true },
        { label: 'Admin Verification', date: 'Awaiting review', completed: false },
        { label: 'Assigned to Faculty', date: 'Not started', completed: false },
        { label: 'Resolution', date: 'Not started', completed: false },
      ],
    },
    {
      id: 'CLR-0044',
      title: 'Classroom Fan Not Working',
      student: 'Sneha Patel',
      usn: '1RN23EE027',
      department: 'EEE',
      category: 'Electrical Maintenance',
      priority: 'Low',
      date: '11 Nov 2026',
      location: 'EEE Classroom 105',
      description:
        'One of the ceiling fans in the classroom is not functioning. Students are experiencing discomfort during lectures.',
      status: 'Resolved',
      history: [
        { label: 'Complaint Submitted', date: '11 Nov 2026', completed: true },
        { label: 'Admin Verification', date: '11 Nov 2026', completed: true },
        { label: 'Assigned to Faculty', date: '12 Nov 2026', completed: true },
        { label: 'Resolution', date: '13 Nov 2026', completed: true },
      ],
    },
    {
      id: 'CLR-0045',
      title: 'Laboratory Equipment Issue',
      student: 'Kiran Kumar',
      usn: '1RN23ME015',
      department: 'ME',
      category: 'Laboratory Equipment',
      priority: 'Medium',
      date: '10 Nov 2026',
      location: 'Mechanical Workshop',
      description:
        'A laboratory machine is not operating correctly. Students are unable to perform scheduled practical experiments.',
      status: 'Verified',
      history: [
        { label: 'Complaint Submitted', date: '10 Nov 2026', completed: true },
        { label: 'Admin Verification', date: '11 Nov 2026', completed: true },
        { label: 'Assigned to Faculty', date: 'Awaiting assignment', completed: false },
        { label: 'Resolution', date: 'Not started', completed: false },
      ],
    },
    {
      id: 'CLR-0046',
      title: 'Water Leakage in Laboratory',
      student: 'Meghana Rao',
      usn: '1RN23CV022',
      department: 'CIVIL',
      category: 'Infrastructure',
      priority: 'High',
      date: '09 Nov 2026',
      location: 'Civil Engineering Laboratory',
      description:
        'Water is leaking from the ceiling of the laboratory. This may damage equipment and create safety concerns.',
      status: 'Rejected',
      history: [
        { label: 'Complaint Submitted', date: '09 Nov 2026', completed: true },
        { label: 'Admin Verification', date: '10 Nov 2026', completed: true },
        { label: 'Complaint Rejected', date: '10 Nov 2026', completed: true },
      ],
    },
  ]);

  // =====================================
  // STATES
  // =====================================

  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [selectedComplaint, setSelectedComplaint] = useState(null);

  // Prefer the Admin Dashboard search when it has a query; otherwise use
  // the search field on this page. This avoids synchronizing state in an effect.
  const activeSearchQuery = globalSearchQuery || searchQuery;

  // =====================================
  // FILTER COMPLAINTS
  // =====================================

  const filteredComplaints = complaints.filter((complaint) => {
    const search = activeSearchQuery.toLowerCase().trim();

    const searchableFields = [
      complaint.id,
      complaint.title,
      complaint.student,
      complaint.usn,
      complaint.department,
      complaint.category,
      complaint.priority,
      complaint.status,
      complaint.location,
      complaint.description,
      complaint.date,
    ];
    const matchesSearch = searchableFields.some((field) =>
      String(field ?? '').toLowerCase().includes(search)
    );

    const matchesDepartment =
      departmentFilter === 'All' ||
      complaint.department === departmentFilter;

    const matchesPriority =
      priorityFilter === 'All' ||
      complaint.priority === priorityFilter;

    const matchesStatus =
      statusFilter === 'All' ||
      complaint.status === statusFilter;

    return (
      matchesSearch &&
      matchesDepartment &&
      matchesPriority &&
      matchesStatus
    );
  });

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const totalCount = complaints.length;

  const pendingCount = complaints.filter(
    (c) => c.status === 'Pending Verification'
  ).length;

  const progressCount = complaints.filter(
    (c) => c.status === 'In Progress'
  ).length;

  const resolvedCount = complaints.filter(
    (c) => c.status === 'Resolved'
  ).length;

  // =====================================
  // STATUS CLASS
  // =====================================

  const getStatusClass = (status) => {
    switch (status) {
      case 'Pending Verification':
        return 'ac-status-pending';

      case 'Verified':
        return 'ac-status-verified';

      case 'In Progress':
        return 'ac-status-progress';

      case 'Resolved':
        return 'ac-status-resolved';

      case 'Rejected':
        return 'ac-status-rejected';

      default:
        return '';
    }
  };

  // =====================================
  // PRIORITY CLASS
  // =====================================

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

  // =====================================
  // RESET FILTERS
  // =====================================

  const resetFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('All');
    setPriorityFilter('All');
    setStatusFilter('All');
  };

  // =====================================
  // JSX
  // =====================================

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

          <p>Pending Verification</p>
          <h2>{pendingCount}</h2>
          <span>Awaiting admin review</span>
        </div>

        <div className="ac-summary-card">
          <div className="ac-summary-icon blue">
            <AlertCircle size={21} />
          </div>

          <p>In Progress</p>
          <h2>{progressCount}</h2>
          <span>Currently being resolved</span>
        </div>

        <div className="ac-summary-card">
          <div className="ac-summary-icon green">
            <CheckCircle2 size={21} />
          </div>

          <p>Resolved</p>
          <h2>{resolvedCount}</h2>
          <span>Successfully completed</span>
        </div>

      </section>

      {/* COMPLAINT LIST */}

      <section className="ac-list-section">

        <div className="ac-list-header">

          <div>
            <h2>Complaint Records</h2>

            <p>
              Complete complaint records from all user departments.
            </p>
          </div>

          <span className="ac-total-badge">
            {filteredComplaints.length} Records
          </span>

        </div>

        {/* FILTER SECTION */}

        <div className="ac-filter-section">

          <div className="ac-search">

            <Search size={18} />

            <input
              type="text"
              placeholder="Search ID, title, student name or USN..."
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
              <option value="CSE">CSE</option>
              <option value="ISE">ISE</option>
              <option value="ECE">ECE</option>
              <option value="EEE">EEE</option>
              <option value="ME">ME</option>
              <option value="CIVIL">CIVIL</option>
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
            <option value="Pending Verification">Pending Verification</option>
            <option value="Verified">Verified</option>
            <option value="In Progress">In Progress</option>
            <option value="Resolved">Resolved</option>
            <option value="Rejected">Rejected</option>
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
                <th>Student</th>
                <th>Department</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>

              {filteredComplaints.length > 0 ? (

                filteredComplaints.map((complaint) => (

                  <tr key={complaint.id}>

                    <td className="ac-complaint-id">
                      {complaint.id}
                    </td>

                    <td>
                      <strong className="ac-title">
                        {complaint.title}
                      </strong>

                      <span className="ac-date">
                        {complaint.date}
                      </span>
                    </td>

                    <td>{complaint.student}</td>

                    <td>
                      <span className="ac-department">
                        {complaint.department}
                      </span>
                    </td>

                    <td>
                      <span className={getPriorityClass(complaint.priority)}>
                        {complaint.priority}
                      </span>
                    </td>

                    <td>
                      <span className={getStatusClass(complaint.status)}>
                        {complaint.status}
                      </span>
                    </td>

                    <td>
                      <button
                        type="button"
                        className="ac-view-btn"
                        onClick={() => setSelectedComplaint(complaint)}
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

      </section>

      {/* =====================================
          COMPLAINT DETAILS MODAL
      ===================================== */}

      {selectedComplaint && (

        <div
          className="ac-modal-overlay"
          onClick={() => setSelectedComplaint(null)}
        >

          <div
            className="ac-modal"
            onClick={(e) => e.stopPropagation()}
          >

            {/* MODAL HEADER */}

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

                <span className={getStatusClass(selectedComplaint.status)}>
                  {selectedComplaint.status}
                </span>

              </div>

              {/* STUDENT INFORMATION */}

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
                      <span>USN</span>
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

              {/* COMPLAINT INFORMATION */}

              <div className="ac-detail-section">

                <h4>Complaint Information</h4>

                <div className="ac-info-row">
                  <span>Category</span>
                  <strong>{selectedComplaint.category}</strong>
                </div>

                <div className="ac-location">
                  <MapPin size={17} />
                  {selectedComplaint.location}
                </div>

                <p className="ac-description">
                  {selectedComplaint.description}
                </p>

              </div>

              {/* COMPLAINT TRACKING */}

              <div className="ac-detail-section">

                <h4>
                  <History size={17} />
                  Complaint History
                </h4>

                <div className="ac-timeline">

                  {selectedComplaint.history.map((step, index) => (

                    <div className="ac-timeline-item" key={index}>

                      <div
                        className={`ac-timeline-marker ${
                          step.completed ? 'completed' : ''
                        }`}
                      >
                        {step.completed ? (
                          <CheckCircle2 size={17} />
                        ) : (
                          <Clock size={17} />
                        )}
                      </div>

                      <div className="ac-timeline-content">

                        <strong>{step.label}</strong>

                        <span>{step.date}</span>

                      </div>

                    </div>

                  ))}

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