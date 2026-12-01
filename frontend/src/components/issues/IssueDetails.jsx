import { useEffect, useState } from 'react';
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

import { useComplaints } from '../../context/useComplaints';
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
  const {
    fetchResolutionsForComplaint,
    downloadEvidenceAttachment,
    verifyResolution: submitVerification,
    fetchComplaints,
  } = useComplaints();

  const [resolutions, setResolutions] = useState([]);
  const [loadingResolutions, setLoadingResolutions] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  useEffect(() => {
    let isMounted = true;
    if (selectedIssue && typeof fetchResolutionsForComplaint === 'function') {
      setLoadingResolutions(true);
      fetchResolutionsForComplaint(selectedIssue)
        .then((list) => {
          if (isMounted) setResolutions(list || []);
        })
        .catch((err) => {
          console.warn('Could not load resolutions for complaint:', err);
          if (isMounted) setResolutions([]);
        })
        .finally(() => {
          if (isMounted) setLoadingResolutions(false);
        });
    } else {
      setResolutions([]);
    }
    return () => {
      isMounted = false;
    };
  }, [selectedIssue?.id, selectedIssue?.numericId]);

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

  // Resolution and status derivation
  const activeResolution =
    resolutions.find((r) => r.status === 'submitted') || resolutions[0];

  const isClosed =
    issue.status === 'Closed' ||
    issue.rawStatus === 'closed' ||
    (resolutions && resolutions.some((r) => r.status === 'accepted'));

  const isAwaitingVerification =
    issue.rawStatus === 'awaiting_verification' ||
    (resolutions && resolutions.some((r) => r.status === 'submitted')) ||
    (issue.status === 'Resolved' && !isClosed);

  const isResolved =
    issue.status === 'Resolved' || isClosed || isAwaitingVerification;

  const backendEvidence = resolutions.flatMap((r) =>
    (r.evidence || []).map((e) => ({ ...e, resolutionId: r.id }))
  );
  const allEvidence = [
    ...backendEvidence,
    ...(issue.resolutionEvidence || []),
  ];
  const hasEvidence = allEvidence.length > 0;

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
        : isAwaitingVerification
          ? 'Staff submitted resolution work and evidence. Awaiting student verification.'
          : isResolved
            ? 'The issue has been marked as resolved.'
            : 'Waiting for the issue to be resolved.',
      date: issue.resolvedDate || (activeResolution?.submitted_at ? new Date(activeResolution.submitted_at).toLocaleDateString('en-GB') : `Expected by ${issue.deadline}`),
      completed: isAwaitingVerification || isResolved || isClosed,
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

  const handleVerifyAccept = async () => {
    if (!activeResolution) {
      handleAction(onVerifyResolution, 'Resolution verified successfully!');
      return;
    }
    const confirmed = window.confirm(
      'Are you satisfied that this issue has been resolved properly? This will accept the resolution and mark the complaint as Closed.'
    );
    if (!confirmed) return;

    setVerifying(true);
    try {
      await submitVerification(activeResolution.id, {
        decision: 'accepted',
        remarks: 'Resolution accepted by student.'
      });
      alert('Resolution accepted successfully! Complaint is now closed.');
      if (typeof onVerifyResolution === 'function') {
        onVerifyResolution(issue);
      }
      const updated = await fetchResolutionsForComplaint(issue);
      setResolutions(updated || []);
      if (typeof fetchComplaints === 'function') {
        await fetchComplaints();
      }
    } catch (err) {
      alert(`Failed to verify resolution: ${err.message || 'Server error'}`);
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyDispute = async () => {
    if (!activeResolution) {
      handleAction(onReopenIssue, 'Issue reopened successfully!');
      return;
    }
    const reason = window.prompt(
      'Please describe why the resolution is incomplete or unsatisfactory (minimum 15 characters):'
    );
    if (reason === null) return;

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 15) {
      alert('Dispute remarks are mandatory and must contain at least 15 characters explaining the issue.');
      return;
    }

    setVerifying(true);
    try {
      await submitVerification(activeResolution.id, {
        decision: 'disputed',
        remarks: trimmedReason
      });
      alert('Resolution disputed. The complaint has been reopened for staff investigation.');
      if (typeof onReopenIssue === 'function') {
        onReopenIssue(issue);
      }
      const updated = await fetchResolutionsForComplaint(issue);
      setResolutions(updated || []);
      if (typeof fetchComplaints === 'function') {
        await fetchComplaints();
      }
    } catch (err) {
      alert(`Failed to dispute resolution: ${err.message || 'Server error'}`);
    } finally {
      setVerifying(false);
    }
  };

  const handleDownloadAttachment = async (resId, attachment) => {
    const targetResId = resId || activeResolution?.id;
    if (!targetResId || !attachment?.id) {
      alert('Evidence download is not available for this file.');
      return;
    }
    setDownloadingId(attachment.id);
    try {
      const blob = await downloadEvidenceAttachment(targetResId, attachment.id);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.original_filename || 'evidence-file';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert(`Failed to download attachment: ${err.message || 'Server error'}`);
    } finally {
      setDownloadingId(null);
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
              : isAwaitingVerification
                ? 'Please verify whether the issue has actually been fixed or reopen it if the problem still exists.'
                : 'You can verify the resolution or reopen this issue after it has been marked as resolved.'}
          </p>

          <button
            type="button"
            className={
              isAwaitingVerification && !isClosed
                ? 'details-action-button'
                : 'details-disabled-button'
            }
            disabled={!isAwaitingVerification || isClosed || verifying}
            onClick={handleVerifyAccept}
          >
            <CheckCircle2 size={17} />
            {isClosed ? 'Resolution Verified' : (verifying ? 'Verifying...' : 'Verify Resolution')}
          </button>

          <button
            type="button"
            className={
              isAwaitingVerification && !isClosed
                ? 'details-action-button details-reopen-button'
                : 'details-disabled-button'
            }
            disabled={!isAwaitingVerification || isClosed || verifying}
            onClick={handleVerifyDispute}
          >
            <RefreshCcw size={17} />
            {verifying ? 'Updating...' : 'Reopen Issue'}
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

          {/* RESOLUTION DETAILS (if resolution exists) */}
          {resolutions && resolutions.length > 0 && (
            <div className="details-card">
              <div className="details-card-heading">
                <CheckCircle2 size={21} />
                <h2>Resolution Details</h2>
              </div>

              {resolutions.map((res) => (
                <div
                  key={res.id}
                  style={{
                    marginBottom: '14px',
                    borderBottom: resolutions.length > 1 ? '1px solid #f1f5f9' : 'none',
                    paddingBottom: resolutions.length > 1 ? '12px' : '0',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '6px',
                    }}
                  >
                    <span style={{ fontSize: '12px', color: '#64748b' }}>
                      Submitted {res.submitted_at ? new Date(res.submitted_at).toLocaleDateString('en-GB') : ''}
                      {res.submitted_by?.full_name ? ` by ${res.submitted_by.full_name}` : ''}
                    </span>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: '4px',
                        textTransform: 'capitalize',
                        background:
                          res.status === 'accepted'
                            ? '#dcfce7'
                            : res.status === 'disputed'
                              ? '#fee2e2'
                              : '#fef3c7',
                        color:
                          res.status === 'accepted'
                            ? '#166534'
                            : res.status === 'disputed'
                              ? '#991b1b'
                              : '#92400e',
                      }}
                    >
                      {res.status === 'submitted' ? 'Awaiting Verification' : res.status}
                    </span>
                  </div>
                  <p style={{ fontSize: '13px', color: '#334155', lineHeight: 1.6, margin: 0 }}>
                    {res.resolution_description}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* RESOLUTION EVIDENCE */}
          <div className="details-card">
            <div className="details-card-heading">
              <Image size={21} />
              <h2>Resolution Evidence</h2>
            </div>

            {hasEvidence ? (
              <div className="details-evidence-list">
                {allEvidence.map((file, index) => (
                  <div
                    key={file.id || index}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      background: '#f8fafc',
                      borderRadius: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <FileText size={18} style={{ flexShrink: 0 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 500, fontSize: '13px', overflowWrap: 'anywhere' }}>
                          {file.original_filename || file.name || 'Evidence Attachment'}
                        </div>
                        <small style={{ color: '#94a3b8', fontSize: '11px' }}>
                          {file.file_size
                            ? `${Math.max(1, Math.round(file.file_size / 1024))} KB`
                            : file.size
                              ? `${Math.max(1, Math.round(file.size / 1024))} KB`
                              : ''}
                          {file.mime_type ? ` · ${file.mime_type}` : ''}
                        </small>
                      </div>
                    </div>
                    {file.id && (
                      <button
                        type="button"
                        onClick={() =>
                          handleDownloadAttachment(file.resolutionId || activeResolution?.id, file)
                        }
                        disabled={downloadingId === file.id}
                        style={{
                          background: 'none',
                          border: '1px solid #cbd5e1',
                          borderRadius: '4px',
                          padding: '4px 8px',
                          fontSize: '11px',
                          cursor: 'pointer',
                          color: '#2563eb',
                          flexShrink: 0,
                        }}
                      >
                        {downloadingId === file.id ? 'Downloading...' : 'Download'}
                      </button>
                    )}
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