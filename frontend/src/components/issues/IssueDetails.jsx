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
  ClipboardCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';

import './IssueDetails.css';

function IssueDetails({
  issue: selectedIssue,
  role = 'Student',
  isReporter = false,
  onBack,
  onVerifyResolution,
  onReopenIssue,
  onAdminVerify,
  onRejectIssue,
  onRequestInformation,
  onHodVerify,
  onAssignIssue,
}) {
  const defaultDetails = {
    id: 'Not available',
    title: 'Issue details unavailable',
    description: 'No additional description is available.',
    category: 'Not available',
    location: 'Not available',
    priority: 'Medium',
    status: 'Pending',
    submittedDate: 'Not available',
    deadline: 'Not assigned yet',
    assignedDepartment: 'Not assigned yet',
    assignedPerson: 'Not assigned yet',
    commitment: 'An official commitment has not yet been recorded.',
    adminVerification: 'Pending',
    hodVerification: 'Not Required',
    resolutionEvidence: [],
  };

  // Convert the Admin workflow fields into the verification fields
  // displayed by this component. Admin stores the route in
  // `verificationRoute`, while this page displays `hodVerification`.
  const storedIssue = selectedIssue || {};

  const derivedAdminVerification =
    storedIssue.adminVerification ||
    (storedIssue.adminVerifiedAt ||
    storedIssue.verificationRoute === 'HOD Verification Required' ||
    storedIssue.verificationRoute === 'HOD Verification Not Required' ||
    storedIssue.status === 'Pending HOD Verification' ||
    storedIssue.status === 'Approved – Awaiting Assignment'
      ? 'Verified'
      : 'Pending');

  const derivedHodVerification = (() => {
    // The Admin route is authoritative. A newly submitted complaint may still
    // carry the initial 'Not Required' value until Admin chooses a route.
    if (storedIssue.verificationRoute === 'HOD Verification Required') {
      if (storedIssue.hodVerification === 'Rejected' || storedIssue.status === 'Rejected') {
        return 'Rejected';
      }
      if (storedIssue.hodVerification === 'Verified' ||
          storedIssue.status === 'Approved – Awaiting Assignment') {
        return 'Verified';
      }
      return 'Required';
    }

    if (storedIssue.verificationRoute === 'HOD Verification Not Required') {
      return 'Not Required';
    }

    return storedIssue.hodVerification || 'Not Required';
  })();

  const issue = {
    ...defaultDetails,
    ...storedIssue,
    adminVerification: derivedAdminVerification,
    hodVerification: derivedHodVerification,
    adminVerifiedDate:
      storedIssue.adminVerifiedDate ||
      (storedIssue.adminVerifiedAt
        ? new Date(storedIssue.adminVerifiedAt).toLocaleDateString('en-GB')
        : undefined),
  };

  // Both Resolved and Closed mean that the issue has been resolved.
  const isResolved =
    issue.status === 'Resolved' || issue.status === 'Closed';

  const isClosed = issue.status === 'Closed';

  const normalizedRole = role.toLowerCase();

  const isStudent = normalizedRole === 'student';

  const isFacultyReporter =
    normalizedRole === 'faculty' && isReporter;

  const isAdmin = normalizedRole === 'admin';
  const isHod = normalizedRole === 'hod';

  const adminVerified =
    issue.adminVerification === 'Verified';

  const hodRequired =
    issue.hodVerification !== 'Not Required';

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

  // ISSUE PROGRESS TIMELINE
  const timeline = [
    {
      title: 'Issue Submitted',
      description: 'The issue was successfully registered.',
      date: issue.submittedDate,
      completed: true,
    },
    {
      title: 'Admin Verification',
      description: adminVerified
        ? 'The issue has been verified by the administration.'
        : 'Waiting for administrative verification.',
      date: issue.adminVerifiedDate || 'Verification date not available',
      completed: adminVerified,
    },
    {
      title: 'HOD Verification',
      description: !hodRequired
        ? 'HOD verification is not required for this issue.'
        : issue.hodVerification === 'Verified'
          ? 'The issue has been verified by the HOD.'
          : 'HOD verification is required. Waiting for the HOD to review this issue.',
      date: issue.hodVerifiedDate || 'Verification date not available',
      completed:
        !hodRequired || issue.hodVerification === 'Verified',
    },
    {
      title: 'Issue Assigned',
      description: `Assigned to ${issue.assignedDepartment}.`,
      date: issue.assignedDate || 'Assignment date not available',
      completed: issue.assignedDepartment !== 'Not assigned yet',
    },
    {
      title: 'Work in Progress',
      description:
        issue.status === 'In Progress' || isResolved
          ? 'Work is being carried out to resolve the issue.'
          : 'Work has not started yet.',
      date: issue.progressDate || 'Progress date not available',
      completed:
        issue.status === 'In Progress' || isResolved,
    },
    {
      title: 'Resolution',
      description: isClosed
        ? 'The reporter has verified the resolution and the issue is closed.'
        : isResolved
          ? 'The issue has been marked as resolved.'
          : 'Waiting for the issue to be resolved.',
      date: issue.resolvedDate || `Expected by ${issue.deadline}`,
      completed: isResolved,
    },
  ];

  // HANDLE ACTIONS
  const handleAction = (callback, message) => {
    if (callback) {
      callback(issue);
    } else {
      alert(message);
    }
  };

  // ROLE-BASED ACTIONS
  const renderRoleActions = () => {
    // STUDENT AND FACULTY REPORTER ACTIONS
    if (isStudent || isFacultyReporter) {
      return (
        <>
          <h2>
            {isStudent ? 'Student Actions' : 'Faculty Actions'}
          </h2>

          <p className="details-action-description">
            {isClosed
              ? 'You have verified this resolution. The issue is now closed.'
              : isResolved
                ? 'Please verify whether the issue has actually been fixed or reopen it if the problem still exists.'
                : 'You can verify the resolution or reopen this issue after it has been marked as resolved.'}
          </p>

          <button
            type="button"
            className={
              isResolved && !isClosed
                ? 'details-action-button'
                : 'details-disabled-button'
            }
            disabled={!isResolved || isClosed}
            onClick={() =>
              handleAction(
                onVerifyResolution,
                'Resolution verified successfully!'
              )
            }
          >
            <CheckCircle2 size={17} />
            {isClosed ? 'Resolution Verified' : 'Verify Resolution'}
          </button>

          <button
            type="button"
            className={
              isResolved && !isClosed
                ? 'details-action-button details-reopen-button'
                : 'details-disabled-button'
            }
            disabled={!isResolved || isClosed}
            onClick={() =>
              handleAction(
                onReopenIssue,
                'Issue reopened successfully!'
              )
            }
          >
            <RefreshCcw size={17} />
            Reopen Issue
          </button>
        </>
      );
    }

    // ADMIN ACTIONS
    if (isAdmin) {
      return (
        <>
          <h2>Admin Actions</h2>

          <p className="details-action-description">
            Verify the reported issue before it moves to the next stage.
          </p>

          <button
            type="button"
            className="details-action-button"
            disabled={adminVerified}
            onClick={() =>
              handleAction(
                onAdminVerify,
                'Issue verified successfully!'
              )
            }
          >
            <ShieldCheck size={17} />
            {adminVerified ? 'Issue Verified' : 'Verify Issue'}
          </button>

          <button
            type="button"
            className="details-action-button details-reopen-button"
            disabled={adminVerified || issue.status === 'Rejected'}
            onClick={() =>
              handleAction(
                onRejectIssue,
                'Issue rejection action selected.'
              )
            }
          >
            <XCircle size={17} />
            Reject Issue
          </button>

          <button
            type="button"
            className="details-action-button details-secondary-button"
            disabled={adminVerified}
            onClick={() =>
              handleAction(
                onRequestInformation,
                'Request for additional information selected.'
              )
            }
          >
            <FileText size={17} />
            Request Information
          </button>
        </>
      );
    }

    // HOD ACTIONS
    if (isHod) {
      return (
        <>
          <h2>HOD Actions</h2>

          <p className="details-action-description">
            Review the issue referred to your department and verify it
            if HOD verification has been requested.
          </p>

          <button
            type="button"
            className="details-action-button"
            disabled={
              !adminVerified ||
              !hodRequired ||
              issue.hodVerification === 'Verified'
            }
            onClick={() =>
              handleAction(
                onHodVerify,
                'HOD verification completed!'
              )
            }
          >
            <UserCheck size={17} />
            Verify Issue
          </button>

          <button
            type="button"
            className="details-action-button details-secondary-button"
            disabled={!adminVerified}
            onClick={() =>
              handleAction(
                onAssignIssue,
                'Assignment action selected.'
              )
            }
          >
            <UserRound size={17} />
            Assign Issue
          </button>
        </>
      );
    }

    // FACULTY AND MANAGEMENT VIEW
    return (
      <>
        <h2>{role} View</h2>

        <p className="details-action-description">
          View the issue information, verification status, commitments
          and progress updates.
        </p>
      </>
    );
  };

  return (
    <div className="complaint-details-page">

      {/* BACK NAVIGATION */}
      <button
        type="button"
        className="details-back-button"
        onClick={onBack}
      >
        <ArrowLeft size={18} />
        Back
      </button>

      {/* PAGE HEADING */}
      <div className="details-page-heading">
        <div>
          <h1>Issue Details</h1>
          <p>
            Track issue progress, verification and official commitments.
          </p>
        </div>

        <span className="details-status-badge">
          <span></span>
          {issue.status}
        </span>
      </div>

      <div className="details-main-grid">

        {/* LEFT COLUMN */}
        <div className="details-left-column">

          {/* ISSUE INFORMATION */}
          <div className="details-card">
            <div className="details-card-heading">
              <FileText size={21} />
              <h2>Issue Information</h2>
            </div>

            <span className="details-complaint-id">
              {issue.id}
            </span>

            <h3 className="details-complaint-title">
              {issue.title}
            </h3>

            <p className="details-description">
              {issue.description}
            </p>

            <div className="details-information-grid">
              <div>
                <span>Category</span>
                <strong>{issue.category}</strong>
              </div>

              <div>
                <span>Priority</span>
                <strong className={getPriorityClass(issue.priority)}>
                  <AlertCircle size={15} />
                  {issue.priority}
                </strong>
              </div>

              <div>
                <span>Location</span>
                <strong>
                  <MapPin size={15} />
                  {issue.location}
                </strong>
              </div>

              <div>
                <span>Submitted On</span>
                <strong>
                  <CalendarDays size={15} />
                  {issue.submittedDate}
                </strong>
              </div>
            </div>
          </div>

          {/* VERIFICATION DETAILS */}
          <div className="details-card">
            <div className="details-card-heading">
              <ClipboardCheck size={21} />
              <h2>Verification Details</h2>
            </div>

            <div className="details-verification-row">
              <div>
                <ShieldCheck size={19} />
                <span>Admin Verification</span>
              </div>

              <strong
                className={
                  adminVerified
                    ? 'details-verified'
                    : 'details-pending'
                }
              >
                {issue.adminVerification}
              </strong>
            </div>

            <div className="details-verification-row">
              <div>
                <UserCheck size={19} />
                <span>HOD Verification</span>
              </div>

              <strong
                className={
                  issue.hodVerification === 'Verified' ||
                  issue.hodVerification === 'Not Required'
                    ? 'details-verified'
                    : 'details-pending'
                }
              >
                {issue.hodVerification}
              </strong>
            </div>
          </div>

          {/* OFFICIAL COMMITMENT */}
          <div className="details-card">
            <div className="details-card-heading">
              <ShieldCheck size={21} />
              <h2>Official Commitment</h2>
            </div>

            <div className="details-commitment-box">
              <span>COMMITTED ACTION</span>
              <p>{issue.commitment}</p>
            </div>

            <div className="details-assignment-grid">
              <div>
                <Building2 size={19} />
                <div>
                  <span>Assigned Department</span>
                  <strong>{issue.assignedDepartment}</strong>
                </div>
              </div>

              <div>
                <UserRound size={19} />
                <div>
                  <span>Responsible Person</span>
                  <strong>{issue.assignedPerson}</strong>
                </div>
              </div>

              <div>
                <CalendarDays size={19} />
                <div>
                  <span>Expected Deadline</span>
                  <strong>{issue.deadline}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* ISSUE PROGRESS TIMELINE */}
          <div className="details-card">
            <div className="details-card-heading">
              <Clock size={21} />
              <h2>Issue Progress Timeline</h2>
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

        {/* RIGHT COLUMN */}
        <div className="details-right-column">

          {/* RESOLUTION DEADLINE */}
          <div className="details-card details-deadline-card">
            <div className="details-card-heading">
              <CalendarDays size={21} />
              <h2>Resolution Deadline</h2>
            </div>

            <h3>{issue.deadline}</h3>

            <p>
              The responsible department is expected to resolve
              this issue by the committed deadline.
            </p>

            <div className="deadline-status">
              <Clock size={17} />
              {isClosed
                ? 'Resolution verified and issue closed'
                : isResolved
                  ? 'Marked as resolved'
                  : 'Awaiting resolution'}
            </div>
          </div>

          {/* RESOLUTION EVIDENCE */}
          <div className="details-card">
            <div className="details-card-heading">
              <Image size={21} />
              <h2>Resolution Evidence</h2>
            </div>

            {issue.resolutionEvidence?.length > 0 ? (
              <div className="details-evidence-list">
                {issue.resolutionEvidence.map((file, index) => (
                  <div key={index}>
                    <FileText size={18} />
                    <span>{file.name || file}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="details-no-evidence">
                <Image size={30} />
                <p>No resolution evidence uploaded yet.</p>
                <span>
                  Evidence will appear here after the issue is resolved.
                </span>
              </div>
            )}
          </div>

          {/* ROLE-BASED ACTIONS */}
          <div className="details-card details-role-actions">
            <div className="details-card-heading">
              <RefreshCcw size={21} />
              {renderRoleActions()}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

export default IssueDetails;