import {
  ArrowLeft,
  FileText,
  MapPin,
  CalendarDays,
  Clock,
  UserRound,
  Building2,
  CheckCircle2,
  Circle,
  AlertCircle,
  ShieldCheck,
  RefreshCcw,
  Image,
} from 'lucide-react';

import './ComplaintDetails.css';

function ComplaintDetails({ complaint: selectedComplaint, onBack }) {

  // Neutral default values
  const defaultDetails = {
    id: 'Not available',
    title: 'Complaint details unavailable',
    description: 'No additional description is available for this complaint.',
    category: 'Not available',
    location: 'Not available',
    priority: 'Not available',
    status: 'Pending',
    submittedDate: 'Not available',
    deadline: 'Not assigned yet',
    assignedDepartment: 'Not assigned yet',
    assignedPerson: 'Not assigned yet',
    commitment: 'An official commitment has not yet been recorded.',
  };

  // Display the selected complaint's information
  const complaint = {
    ...defaultDetails,
    ...(selectedComplaint || {}),

    submittedDate:
      selectedComplaint?.submittedDate ||
      selectedComplaint?.date ||
      defaultDetails.submittedDate,

    assignedDepartment:
      selectedComplaint?.assignedDepartment ||
      selectedComplaint?.assignedTo ||
      defaultDetails.assignedDepartment,

    deadline:
      selectedComplaint?.deadline ||
      defaultDetails.deadline,

    description:
      selectedComplaint?.description ||
      defaultDetails.description,

    assignedPerson:
      selectedComplaint?.assignedPerson ||
      defaultDetails.assignedPerson,

    commitment:
      selectedComplaint?.commitment ||
      defaultDetails.commitment,
  };

  // Check whether the complaint is resolved
  const isResolved = complaint.status === 'Resolved';

  // Handle student verification
  const handleVerifyResolution = () => {
    alert('Resolution verified successfully!');
  };

  // Handle reopening a complaint
  const handleReopenComplaint = () => {
    alert('Complaint reopened successfully!');
  };

  // Complaint Timeline
  const timeline = [
    {
      title: 'Complaint Submitted',
      description: 'Your complaint was successfully registered.',
      date: complaint.submittedDate,
      completed: true,
    },
    {
      title: 'Complaint Verified',
      description: 'The complaint was reviewed and verified by the administration.',
      date: 'Verification details not available',
      completed: false,
    },
    {
      title: 'Assigned to Department',
      description: `Assigned to ${complaint.assignedDepartment}.`,
      date: 'Assignment details not available',
      completed: complaint.assignedDepartment !== 'Not assigned yet',
    },
    {
      title: 'Work in Progress',
      description: 'The department is currently inspecting the issue.',
      date: 'Work progress details not available',
      completed:
        complaint.status === 'In Progress' ||
        complaint.status === 'Resolved',
    },
    {
      title: 'Resolution',
      description:
        complaint.status === 'Resolved'
          ? 'The department has marked this complaint as resolved.'
          : 'Waiting for the department to complete the work.',
      date: `Expected by ${complaint.deadline}`,
      completed: isResolved,
    },
  ];

  // Priority Badge Styling
  const getPriorityClass = (priority) => {
    switch (priority) {
      case 'High':
        return 'details-high-priority';

      case 'Medium':
        return 'details-medium-priority';

      case 'Low':
        return 'details-low-priority';

      default:
        return '';
    }
  };

  return (
    <div className="complaint-details-page">

      {/* Back Navigation */}
      <button
        type="button"
        className="details-back-button"
        onClick={onBack}
      >
        <ArrowLeft size={18} />
        Back to My Complaints
      </button>

      {/* Page Heading */}
      <div className="details-page-heading">

        <div>
          <h1>Complaint Details</h1>

          <p>
            Track the progress and commitments related to your complaint.
          </p>
        </div>

        <span className="details-status-badge">
          <span></span>
          {complaint.status}
        </span>

      </div>

      {/* Complaint Information */}
      <div className="details-main-grid">

        <div className="details-left-column">

          {/* Complaint Overview */}
          <div className="details-card">

            <div className="details-card-heading">
              <FileText size={21} />
              <h2>Complaint Information</h2>
            </div>

            <span className="details-complaint-id">
              {complaint.id}
            </span>

            <h3 className="details-complaint-title">
              {complaint.title}
            </h3>

            <p className="details-description">
              {complaint.description}
            </p>

            <div className="details-information-grid">

              <div>
                <span>Category</span>
                <strong>{complaint.category}</strong>
              </div>

              <div>
                <span>Priority</span>

                <strong className={getPriorityClass(complaint.priority)}>
                  <AlertCircle size={15} />
                  {complaint.priority}
                </strong>
              </div>

              <div>
                <span>Location</span>

                <strong>
                  <MapPin size={15} />
                  {complaint.location}
                </strong>
              </div>

              <div>
                <span>Submitted On</span>

                <strong>
                  <CalendarDays size={15} />
                  {complaint.submittedDate}
                </strong>
              </div>

            </div>

          </div>

          {/* Commitment Details */}
          <div className="details-card">

            <div className="details-card-heading">
              <ShieldCheck size={21} />
              <h2>Official Commitment</h2>
            </div>

            <div className="details-commitment-box">

              <span>COMMITTED ACTION</span>

              <p>{complaint.commitment}</p>

            </div>

            <div className="details-assignment-grid">

              <div>
                <Building2 size={19} />

                <div>
                  <span>Assigned Department</span>
                  <strong>{complaint.assignedDepartment}</strong>
                </div>
              </div>

              <div>
                <UserRound size={19} />

                <div>
                  <span>Responsible Person</span>
                  <strong>{complaint.assignedPerson}</strong>
                </div>
              </div>

              <div>
                <CalendarDays size={19} />

                <div>
                  <span>Expected Deadline</span>
                  <strong>{complaint.deadline}</strong>
                </div>
              </div>

            </div>

          </div>

          {/* Progress Timeline */}
          <div className="details-card">

            <div className="details-card-heading">
              <Clock size={21} />
              <h2>Complaint Progress Timeline</h2>
            </div>

            <div className="details-timeline">

              {timeline.map((item, index) => (

                <div
                  className="details-timeline-item"
                  key={index}
                >

                  <div className="details-timeline-marker">

                    {item.completed ? (
                      <CheckCircle2 size={21} />
                    ) : (
                      <Circle size={21} />
                    )}

                  </div>

                  <div className="details-timeline-content">

                    <h3>{item.title}</h3>

                    <p>{item.description}</p>

                    <span>{item.date}</span>

                  </div>

                </div>

              ))}

            </div>

          </div>

        </div>

        {/* Right Column */}
        <div className="details-right-column">

          {/* Deadline Card */}
          <div className="details-card details-deadline-card">

            <div className="details-card-heading">
              <CalendarDays size={21} />
              <h2>Resolution Deadline</h2>
            </div>

            <h3>{complaint.deadline}</h3>

            <p>
              The department is expected to resolve this complaint
              by the committed deadline.
            </p>

            <div className="deadline-status">
              <Clock size={17} />

              {complaint.status === 'Resolved'
                ? 'Marked as resolved'
                : 'Currently within deadline'}
            </div>

          </div>

          {/* Resolution Proof */}
          <div className="details-card">

            <div className="details-card-heading">
              <Image size={21} />
              <h2>Resolution Evidence</h2>
            </div>

            <div className="details-no-evidence">

              <Image size={30} />

              <p>No resolution evidence uploaded yet.</p>

              <span>
                Evidence will appear here after the department
                completes the work.
              </span>

            </div>

          </div>

          {/* Student Actions */}
          <div className="details-card">

            <div className="details-card-heading">
              <RefreshCcw size={21} />
              <h2>Student Actions</h2>
            </div>

            <p className="details-action-description">
              {isResolved
                ? 'The department has marked this complaint as resolved. Please verify whether the issue has actually been fixed or reopen it if the problem still exists.'
                : 'You can verify the resolution or reopen this complaint after the department marks it as resolved.'}
            </p>

            {/* Verify Resolution Button */}
            <button
              type="button"
              className={
                isResolved
                  ? 'details-action-button'
                  : 'details-disabled-button'
              }
              disabled={!isResolved}
              onClick={handleVerifyResolution}
            >
              <CheckCircle2 size={17} />
              Verify Resolution
            </button>

            {/* Reopen Complaint Button */}
            <button
              type="button"
              className={
                isResolved
                  ? 'details-action-button details-reopen-button'
                  : 'details-disabled-button'
              }
              disabled={!isResolved}
              onClick={handleReopenComplaint}
            >
              <RefreshCcw size={17} />
              Reopen Complaint
            </button>

            <small>
              {isResolved
                ? 'Choose an action based on whether the issue has been resolved.'
                : 'These actions become available after resolution.'}
            </small>

          </div>

        </div>

      </div>

    </div>
  );
}

export default ComplaintDetails;