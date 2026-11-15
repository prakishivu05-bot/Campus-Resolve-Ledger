import { useState } from 'react';

import {
  ClipboardCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Search,
  Eye,
  X,
  User,
  Building2,
  CalendarDays,
  MapPin,
  FileText,
  MessageSquare,
  Image,
  Check,
  AlertCircle,
} from 'lucide-react';

import '../ResolutionVerification.css';

function ResolutionVerification() {
  // =====================================
  // SAMPLE RESOLUTION DATA
  // =====================================

  const [resolutions, setResolutions] = useState([
    {
      id: 'CLR-0051',
      title: 'Computer Lab Systems Not Working',
      student: 'Rahul Sharma',
      faculty: 'Dr. Anil Kumar',
      department: 'CSE',
      priority: 'High',
      date: '13 Nov 2026',
      location: 'Computer Lab 2',
      description:
        'Several computers in Computer Lab 2 are not starting properly. Students are unable to complete their practical assignments.',
      resolutionDate: '13 Nov 2026',
      resolutionRemarks:
        'The affected computer systems were inspected. Operating system issues were corrected and all computers are now functioning properly.',
      evidence: 'computer_lab_repair.jpg',
      status: 'Awaiting Verification',
    },
    {
      id: 'CLR-0052',
      title: 'Projector Not Functioning',
      student: 'Priya Kumar',
      faculty: 'Dr. Priya Sharma',
      department: 'ECE',
      priority: 'Medium',
      date: '12 Nov 2026',
      location: 'ECE Classroom 204',
      description:
        'The projector in classroom 204 is not displaying any output.',
      resolutionDate: '13 Nov 2026',
      resolutionRemarks:
        'The projector cable connection was repaired and the display is working correctly.',
      evidence: 'projector_repair.jpg',
      status: 'Awaiting Verification',
    },
    {
      id: 'CLR-0053',
      title: 'Internet Connectivity Issue',
      student: 'Arjun Rao',
      faculty: 'Prof. Rajesh Kumar',
      department: 'ISE',
      priority: 'High',
      date: '12 Nov 2026',
      location: 'ISE Department',
      description:
        'Students are experiencing frequent internet disconnections in the department.',
      resolutionDate: '13 Nov 2026',
      resolutionRemarks:
        'The network router was restarted and the network configuration was corrected. Connectivity has been restored.',
      evidence: 'network_status.png',
      status: 'Awaiting Verification',
    },
    {
      id: 'CLR-0054',
      title: 'Classroom Fan Not Working',
      student: 'Sneha Patel',
      faculty: 'Dr. Sneha Patel',
      department: 'EEE',
      priority: 'Low',
      date: '11 Nov 2026',
      location: 'EEE Classroom 105',
      description:
        'One of the ceiling fans in the classroom is not functioning.',
      resolutionDate: '12 Nov 2026',
      resolutionRemarks:
        'The faulty capacitor was replaced and the fan is now working.',
      evidence: 'fan_repair.jpg',
      status: 'Verified',
    },
    {
      id: 'CLR-0055',
      title: 'Laboratory Equipment Issue',
      student: 'Kiran Kumar',
      faculty: 'Prof. Kiran Rao',
      department: 'ME',
      priority: 'Medium',
      date: '10 Nov 2026',
      location: 'Mechanical Workshop',
      description:
        'A laboratory machine is not operating correctly.',
      resolutionDate: '13 Nov 2026',
      resolutionRemarks:
        'The machine was inspected and the loose electrical connection was repaired.',
      evidence: 'machine_repair.jpg',
      status: 'Awaiting Verification',
    },
  ]);

  // =====================================
  // STATES
  // =====================================

  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [selectedResolution, setSelectedResolution] = useState(null);
  const [showModal, setShowModal] = useState(false);

  const [adminRemarks, setAdminRemarks] = useState('');

  // =====================================
  // SUMMARY COUNTS
  // =====================================

  const totalResolutions = resolutions.length;

  const pendingCount = resolutions.filter(
    (item) => item.status === 'Awaiting Verification'
  ).length;

  const approvedCount = resolutions.filter(
    (item) => item.status === 'Verified'
  ).length;

  const rejectedCount = resolutions.filter(
    (item) => item.status === 'Rejected'
  ).length;

  // =====================================
  // FILTER RESOLUTIONS
  // =====================================

  const filteredResolutions = resolutions.filter((item) => {
    const search = searchQuery.toLowerCase().trim();

    const matchesSearch =
      item.id.toLowerCase().includes(search) ||
      item.title.toLowerCase().includes(search) ||
      item.student.toLowerCase().includes(search) ||
      item.faculty.toLowerCase().includes(search) ||
      item.department.toLowerCase().includes(search);

    const matchesDepartment =
      departmentFilter === 'All' ||
      item.department === departmentFilter;

    const matchesStatus =
      statusFilter === 'All' ||
      item.status === statusFilter;

    return (
      matchesSearch &&
      matchesDepartment &&
      matchesStatus
    );
  });

  // =====================================
  // OPEN MODAL
  // =====================================

  const openModal = (resolution) => {
    setSelectedResolution(resolution);
    setAdminRemarks('');
    setShowModal(true);
  };

  // =====================================
  // CLOSE MODAL
  // =====================================

  const closeModal = () => {
    setShowModal(false);
    setSelectedResolution(null);
    setAdminRemarks('');
  };

  // =====================================
  // APPROVE RESOLUTION
  // =====================================

  const handleApprove = () => {
    if (!selectedResolution) return;

    setResolutions((previous) =>
      previous.map((item) =>
        item.id === selectedResolution.id
          ? {
              ...item,
              status: 'Verified',
              adminRemarks: adminRemarks.trim(),
            }
          : item
      )
    );

    alert('Resolution approved successfully!');

    closeModal();
  };

  // =====================================
  // REJECT RESOLUTION
  // =====================================

  const handleReject = () => {
    if (!selectedResolution) return;

    if (!adminRemarks.trim()) {
      alert('Please provide a reason for rejecting the resolution.');
      return;
    }

    setResolutions((previous) =>
      previous.map((item) =>
        item.id === selectedResolution.id
          ? {
              ...item,
              status: 'Rejected',
              adminRemarks: adminRemarks.trim(),
            }
          : item
      )
    );

    alert('Resolution rejected. The complaint requires further attention.');

    closeModal();
  };

  // =====================================
  // STATUS CLASS
  // =====================================

  const getStatusClass = (status) => {
    switch (status) {
      case 'Awaiting Verification':
        return 'rv-status-pending';

      case 'Verified':
        return 'rv-status-approved';

      case 'Rejected':
        return 'rv-status-rejected';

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
        return 'rv-priority-high';

      case 'Medium':
        return 'rv-priority-medium';

      case 'Low':
        return 'rv-priority-low';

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
    setStatusFilter('All');
  };

  // =====================================
  // JSX
  // =====================================

  return (
    <div className="rv-page">

      {/* PAGE HEADER */}

      <section className="rv-page-header">

        <div>
          <h1>Resolution Verification</h1>

          <p>
            Review faculty-submitted resolution details and evidence
            before closing complaints.
          </p>
        </div>

      </section>

      {/* SUMMARY CARDS */}

      <section className="rv-summary-grid">

        <div className="rv-summary-card">

          <div className="rv-summary-icon purple">
            <ClipboardCheck size={21} />
          </div>

          <p>Total Resolutions</p>
          <h2>{totalResolutions}</h2>
          <span>All submitted resolutions</span>

        </div>

        <div className="rv-summary-card">

          <div className="rv-summary-icon orange">
            <Clock size={21} />
          </div>

          <p>Pending Verification</p>
          <h2>{pendingCount}</h2>
          <span>Awaiting admin review</span>

        </div>

        <div className="rv-summary-card">

          <div className="rv-summary-icon green">
            <CheckCircle2 size={21} />
          </div>

          <p>Approved</p>
          <h2>{approvedCount}</h2>
          <span>Successfully verified</span>

        </div>

        <div className="rv-summary-card">

          <div className="rv-summary-icon red">
            <XCircle size={21} />
          </div>

          <p>Rejected</p>
          <h2>{rejectedCount}</h2>
          <span>Require further attention</span>

        </div>

      </section>

      {/* RESOLUTION LIST */}

      <section className="rv-list-section">

        <div className="rv-list-header">

          <div>
            <h2>Submitted Resolutions</h2>

            <p>
              Review completed complaints and verify their
              supporting evidence.
            </p>
          </div>

          <span className="rv-total-badge">
            {filteredResolutions.length} Records
          </span>

        </div>

        {/* FILTERS */}

        <div className="rv-filter-section">

          <div className="rv-search">

            <Search size={18} />

            <input
              type="text"
              placeholder="Search ID, title, student, faculty..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />

          </div>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
          >
            <option value="All">All Departments</option>
            <option value="CSE">CSE</option>
            <option value="ISE">ISE</option>
            <option value="ECE">ECE</option>
            <option value="EEE">EEE</option>
            <option value="ME">ME</option>
            <option value="CIVIL">CIVIL</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Awaiting Verification">
              Pending Verification
            </option>
            <option value="Verified">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>

          <button
            type="button"
            className="rv-reset-btn"
            onClick={resetFilters}
          >
            Reset
          </button>

        </div>

        {/* TABLE */}

        <div className="rv-table-wrapper">

          <table className="rv-table">

            <thead>

              <tr>
                <th>Complaint ID</th>
                <th>Complaint Details</th>
                <th>Faculty</th>
                <th>Department</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Action</th>
              </tr>

            </thead>

            <tbody>

              {filteredResolutions.length > 0 ? (

                filteredResolutions.map((item) => (

                  <tr key={item.id}>

                    <td className="rv-complaint-id">
                      {item.id}
                    </td>

                    <td>
                      <strong className="rv-title">
                        {item.title}
                      </strong>

                      <span className="rv-date">
                        Submitted: {item.resolutionDate}
                      </span>
                    </td>

                    <td>{item.faculty}</td>

                    <td>
                      <span className="rv-department">
                        {item.department}
                      </span>
                    </td>

                    <td>
                      <span className={getPriorityClass(item.priority)}>
                        {item.priority}
                      </span>
                    </td>

                    <td>
                      <span className={getStatusClass(item.status)}>
                        {item.status === 'Awaiting Verification'
                          ? 'Pending'
                          : item.status === 'Verified'
                            ? 'Approved'
                            : 'Rejected'}
                      </span>
                    </td>

                    <td>

                      <button
                        type="button"
                        className="rv-view-btn"
                        onClick={() => openModal(item)}
                      >
                        <Eye size={15} />
                        View
                      </button>

                    </td>

                  </tr>

                ))

              ) : (

                <tr>
                  <td colSpan="7" className="rv-empty">
                    No resolutions found.
                  </td>
                </tr>

              )}

            </tbody>

          </table>

        </div>

      </section>

      {/* =====================================
          RESOLUTION DETAILS MODAL
      ===================================== */}

      {showModal && selectedResolution && (

        <div
          className="rv-modal-overlay"
          onClick={closeModal}
        >

          <div
            className="rv-modal"
            onClick={(e) => e.stopPropagation()}
          >

            {/* MODAL HEADER */}

            <div className="rv-modal-header">

              <div>
                <span>RESOLUTION REVIEW</span>
                <h2>{selectedResolution.id}</h2>
              </div>

              <button
                type="button"
                className="rv-close-btn"
                onClick={closeModal}
                aria-label="Close modal"
              >
                <X size={21} />
              </button>

            </div>

            {/* MODAL BODY */}

            <div className="rv-modal-body">

              <h3>{selectedResolution.title}</h3>

              {/* COMPLAINT DETAILS */}

              <div className="rv-detail-grid">

                <div>
                  <User size={17} />
                  <div>
                    <span>Student</span>
                    <strong>{selectedResolution.student}</strong>
                  </div>
                </div>

                <div>
                  <User size={17} />
                  <div>
                    <span>Assigned Faculty</span>
                    <strong>{selectedResolution.faculty}</strong>
                  </div>
                </div>

                <div>
                  <Building2 size={17} />
                  <div>
                    <span>Department</span>
                    <strong>{selectedResolution.department}</strong>
                  </div>
                </div>

                <div>
                  <CalendarDays size={17} />
                  <div>
                    <span>Resolution Date</span>
                    <strong>{selectedResolution.resolutionDate}</strong>
                  </div>
                </div>

                <div>
                  <MapPin size={17} />
                  <div>
                    <span>Location</span>
                    <strong>{selectedResolution.location}</strong>
                  </div>
                </div>

              </div>

              {/* ORIGINAL COMPLAINT */}

              <div className="rv-description">

                <h4>
                  <FileText size={16} />
                  Original Complaint
                </h4>

                <p>{selectedResolution.description}</p>

              </div>

              {/* FACULTY RESOLUTION */}

              <div className="rv-resolution-box">

                <h4>
                  <CheckCircle2 size={17} />
                  Faculty Resolution Remarks
                </h4>

                <p>{selectedResolution.resolutionRemarks}</p>

              </div>

              {/* EVIDENCE */}

              <div className="rv-evidence-box">

                <h4>
                  <Image size={17} />
                  Supporting Evidence
                </h4>

                <div className="rv-evidence-file">

                  <FileText size={19} />

                  <div>
                    <strong>{selectedResolution.evidence}</strong>
                    <span>Evidence filename (sample data)</span>
                  </div>

                </div>

                <p className="rv-evidence-note">
                  <AlertCircle size={14} />
                  This is a demonstration filename. Actual evidence
                  preview and download will be available after backend
                  file upload integration.
                </p>

              </div>

              {/* ADMIN REMARKS */}

              {selectedResolution.status === 'Awaiting Verification' ? (

                <div className="rv-admin-remarks">

                  <label>
                    <MessageSquare size={17} />
                    Admin Remarks
                    <span>(Required when rejecting)</span>
                  </label>

                  <textarea
                    rows="3"
                    placeholder="Enter feedback or reason for rejection..."
                    value={adminRemarks}
                    onChange={(e) => setAdminRemarks(e.target.value)}
                  />

                </div>

              ) : (

                <div className="rv-previous-decision">

                  <strong>
                    {selectedResolution.status === 'Verified'
                      ? 'Resolution Approved'
                      : 'Resolution Rejected'}
                  </strong>

                  <p>
                    {selectedResolution.adminRemarks ||
                      'No additional admin remarks provided.'}
                  </p>

                </div>

              )}

            </div>

            {/* MODAL FOOTER */}

            <div className="rv-modal-footer">

              <button
                type="button"
                className="rv-cancel-btn"
                onClick={closeModal}
              >
                Close
              </button>

              {selectedResolution.status === 'Awaiting Verification' && (

                <>
                  <button
                    type="button"
                    className="rv-reject-btn"
                    onClick={handleReject}
                  >
                    <XCircle size={16} />
                    Reject Resolution
                  </button>

                  <button
                    type="button"
                    className="rv-approve-btn"
                    onClick={handleApprove}
                  >
                    <Check size={16} />
                    Approve Resolution
                  </button>
                </>

              )}

            </div>

          </div>

        </div>

      )}

    </div>
  );
}

export default ResolutionVerification;