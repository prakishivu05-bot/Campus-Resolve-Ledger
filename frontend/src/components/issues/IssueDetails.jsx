import { useEffect, useState } from 'react';
import {
  confirmLifecycleResolution,
  getLifecycleProgress,
  hodVerifyComplaint,
  hodRoutingDecision,
  resubmitToManagement,
  respondToClarification,
  getComplaintTimeline,
  formatLifecycleError
} from '../../utils/lifecycle-api';
import { reopenComplaintCycle } from '../../utils/phase2-api';
import {
  getRelatedComplaints,
  recordDuplicateReview,
  getDuplicateReviewHistory
} from '../../utils/duplicate-api';
import ComplaintLifecycleTimeline from '../common/ComplaintLifecycleTimeline';
import {
  DynamicJourneyPanel,
  ExternalReferralPanel,
  ReopenDisputePanel,
  DelayJustificationPanel
} from '../common/Phase2Panels';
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
  Sparkles,
} from 'lucide-react';
import { assistComplaintInvestigation, formatAiErrorMessage } from '../../utils/ai-api';

import { useComplaints } from '../../context/useComplaints';
import { useAuth } from '../../context/useAuth';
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
  onHodReject,
  onAssignIssue,
}) {
  const { user } = useAuth();
  const {
    fetchResolutionsForComplaint,
    downloadEvidenceAttachment,
    verifyResolution: submitVerification,
    fetchComplaints,
  } = useComplaints();

  const [resolutions, setResolutions] = useState([]);
  const [lifecycleProgress, setLifecycleProgress] = useState(null);
  const [timelineEvents, setTimelineEvents] = useState(null);
  const [relatedInfo, setRelatedInfo] = useState(null);
  const [reviewHistory, setReviewHistory] = useState(null);
  const [relatedError, setRelatedError] = useState('');
  const [submittingDuplicateReview, setSubmittingDuplicateReview] = useState(false);
  const [routingSubmitting, setRoutingSubmitting] = useState(false);
  const [loadingResolutions, setLoadingResolutions] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [clarificationReply, setClarificationReply] = useState('');
  const [clarificationError, setClarificationError] = useState('');
  const [clarificationSuccess, setClarificationSuccess] = useState('');
  const [downloadingId, setDownloadingId] = useState(null);
  const [aiAssist, setAiAssist] = useState(null);
  const [aiAssistLoading, setAiAssistLoading] = useState(false);
  const [aiAssistError, setAiAssistError] = useState('');

  const canUseInvestigationAssist = ['Staff', 'Faculty', 'HOD', 'Department Head'].includes(role);

  const handleInvestigationAssist = async () => {
    const targetId = selectedIssue?.numericId || selectedIssue?.id;
    if (!targetId || aiAssistLoading) return;
    setAiAssistLoading(true);
    setAiAssistError('');
    try {
      const res = await assistComplaintInvestigation(targetId, { focus: 'both' });
      setAiAssist(res?.assistance || null);
    } catch (err) {
      setAiAssist(null);
      setAiAssistError(formatAiErrorMessage(err));
    } finally {
      setAiAssistLoading(false);
    }
  };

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
      if (selectedIssue?.numericId) {
        getLifecycleProgress(selectedIssue.numericId)
          .then((prog) => {
            if (isMounted && prog) setLifecycleProgress(prog);
          })
          .catch(() => {
            if (isMounted) setLifecycleProgress(null);
          });
        getComplaintTimeline(selectedIssue.numericId)
          .then((tl) => {
            if (isMounted && tl) setTimelineEvents(tl);
          })
          .catch(() => {
            if (isMounted) setTimelineEvents(null);
          });
        if (role !== 'Student') {
          getRelatedComplaints(selectedIssue.numericId)
            .then((rel) => {
              if (isMounted) {
                setRelatedInfo(rel || null);
                setRelatedError('');
              }
            })
            .catch((err) => {
              if (isMounted) {
                setRelatedInfo(null);
                setRelatedError(err?.message || '');
              }
            });
          if (role === 'Department Head' || role === 'HOD' || role === 'Administrator' || role === 'Admin') {
            getDuplicateReviewHistory(selectedIssue.numericId)
              .then((hist) => {
                if (isMounted) setReviewHistory(hist || null);
              })
              .catch(() => {
                if (isMounted) setReviewHistory(null);
              });
          }
        }
      }
    } else {
      setResolutions([]);
      setLifecycleProgress(null);
      setRelatedInfo(null);
      setReviewHistory(null);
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
    (['admin_verified', 'hod_verified', 'management_pending', 'management_approved', 'assigned', 'in_progress', 'awaiting_verification', 'resolved', 'closed'].includes(String(storedIssue.rawStatus || '').toLowerCase()) ||
    storedIssue.adminVerifiedAt ||
    storedIssue.admin_verified_at ||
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

  const numericComplaintId =
    issue?.numericId ||
    (Number.isInteger(Number(issue?.id)) ? Number(issue.id) : null);

  // Resolution and status derivation
  const activeResolution =
    resolutions.find((r) => r.status === 'submitted') || resolutions[0];

  const isReopened =
    String(issue.rawStatus || '').toLowerCase() === 'reopened';

  const isClosed =
    !isReopened &&
    (issue.status === 'Closed' ||
      issue.rawStatus === 'closed' ||
      (resolutions && resolutions.some((r) => r.status === 'accepted')));

  const isAwaitingVerification =
    !isReopened &&
    !isClosed &&
    (issue.rawStatus === 'awaiting_verification' ||
      (resolutions && resolutions.some((r) => r.status === 'submitted')) ||
      (issue.status === 'Resolved' && !isClosed));

  const isResolved =
    !isReopened &&
    (issue.status === 'Resolved' || isClosed || isAwaitingVerification);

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
  const isHod = normalizedRole === 'hod' || normalizedRole === 'department head';
  const isIdentityRestrictedRole = ['hod', 'department head', 'faculty', 'staff', 'faculty admin'].includes(
    String(user?.role || role || '').trim().toLowerCase()
  );
  const shouldMaskReporter = Boolean(
    issue.reporterIdentityMasked || (issue.isConfidential && isIdentityRestrictedRole)
  );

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
      description: isReopened
        ? 'Complaint was reopened and returned to Faculty for further work.'
        : issue.status === 'In Progress' || isResolved
          ? 'Work is being carried out to resolve the issue.'
          : 'Work has not started yet.',
      date: issue.progressDate || 'Progress date not available',
      completed:
        !isReopened && (issue.status === 'In Progress' || isResolved),
    },
    {
      title: 'Resolution',
      description: isReopened
        ? 'Previous resolution was not approved. Awaiting updated resolution and evidence from Faculty.'
        : isClosed
          ? 'The reporter has verified the resolution and the issue is closed.'
          : isAwaitingVerification
            ? 'Staff submitted resolution work and evidence. Awaiting student verification.'
            : isResolved
              ? 'The issue has been marked as resolved.'
              : 'Waiting for the issue to be resolved.',
      date: isReopened
        ? `Expected by ${issue.deadline}`
        : (issue.resolvedDate || (activeResolution?.submitted_at ? new Date(activeResolution.submitted_at).toLocaleDateString('en-GB') : `Expected by ${issue.deadline}`)),
      completed: !isReopened && (isAwaitingVerification || isResolved || isClosed),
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
    if (verifying) return;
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
      const result = await confirmLifecycleResolution(activeResolution.id, {
        decision: 'accepted',
        remarks: role === 'Department Head' || role === 'HOD'
          ? 'Resolution confirmed by HOD.'
          : 'Resolution accepted by student.'
      });
      if (result?.isFinallyResolved) {
        alert('Both Student and HOD confirmations recorded! Complaint is now closed.');
      } else {
        alert(`Your confirmation is recorded. Awaiting ${result?.awaitingRole || 'counterparty'} confirmation.`);
      }
      if (typeof onVerifyResolution === 'function') {
        onVerifyResolution(issue);
      }
      const updated = await fetchResolutionsForComplaint(issue);
      setResolutions(updated || []);
      const prog = await getLifecycleProgress(issue.numericId || issue.id).catch(() => null);
      if (prog) setLifecycleProgress(prog);
      if (typeof fetchComplaints === 'function') {
        await fetchComplaints();
      }
    } catch (err) {
      alert(formatLifecycleError(err));
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyDispute = async () => {
    if (verifying) return;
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
      const canUseResolutionConfirm =
        activeResolution &&
        activeResolution.status === 'submitted' &&
        !isClosed &&
        String(issue.rawStatus || '').toLowerCase() === 'awaiting_verification';

      if (canUseResolutionConfirm) {
        await confirmLifecycleResolution(activeResolution.id, {
          decision: 'disputed',
          remarks: trimmedReason
        });
        setResolutions((prev) =>
          prev.map((r) => (r.id === activeResolution.id ? { ...r, status: 'disputed' } : r))
        );
      } else if (numericComplaintId) {
        await reopenComplaintCycle(numericComplaintId, trimmedReason);
      } else {
        throw new Error('Unable to reopen: missing complaint ID.');
      }

      alert('Complaint reopened and sent to HOD for verification.');
      if (typeof onReopenIssue === 'function') {
        onReopenIssue({ ...issue, rawStatus: 'reopened', status: 'In Progress' });
      }
      const updated = await fetchResolutionsForComplaint(issue);
      setResolutions(updated || []);
      const prog = await getLifecycleProgress(issue.numericId || issue.id).catch(() => null);
      if (prog) setLifecycleProgress(prog);
      if (typeof fetchComplaints === 'function') {
        await fetchComplaints();
      }
    } catch (err) {
      alert(formatLifecycleError(err));
    } finally {
      setVerifying(false);
    }
  };

  const handleHodRejectIssue = async () => {
    if (onHodReject) {
      onHodReject(issue);
      return;
    }
    if (!numericComplaintId || routingSubmitting) return;
    const remarks = window.prompt('Enter the reason for rejecting this complaint (mandatory):');
    if (remarks === null) return;
    const trimmed = remarks.trim();
    if (trimmed.length < 5) {
      alert('Rejection remarks are mandatory (minimum 5 characters).');
      return;
    }
    setRoutingSubmitting(true);
    try {
      await hodVerifyComplaint(numericComplaintId, {
        decision: 'rejected',
        remarks: trimmed,
      });
      alert('Complaint rejected successfully.');
      const prog = await getLifecycleProgress(numericComplaintId).catch(() => null);
      if (prog) setLifecycleProgress(prog);
      if (typeof fetchComplaints === 'function') {
        await fetchComplaints();
      }
    } catch (err) {
      alert(formatLifecycleError(err));
    } finally {
      setRoutingSubmitting(false);
    }
  };

  const handleHodRoute = async (route) => {
    if (routingSubmitting) return;
    const targetId = issue.numericId || issue.id;
    let remarks = '';
    let supportDetails = '';

    if (route === 'request_management') {
      const reasonInput = window.prompt('Enter mandatory reason for requesting Management support:');
      if (reasonInput === null) return;
      remarks = reasonInput.trim();
      if (!remarks) {
        alert('A reason is required when routing a complaint to Management.');
        return;
      }
      const supportInput = window.prompt('Specify required support/sanction details (budget, equipment, policy, etc.):');
      if (supportInput === null) return;
      supportDetails = supportInput.trim();
    } else {
      const noteInput = window.prompt('Optional remarks for handling locally within the department:', '');
      if (noteInput === null) return;
      remarks = noteInput.trim();
    }

    setRoutingSubmitting(true);
    try {
      await hodRoutingDecision(targetId, {
        route,
        remarks: remarks || undefined,
        support_details: supportDetails || undefined,
      });
      alert(route === 'request_management'
        ? 'Complaint routed to Management for support/sanction.'
        : 'Complaint marked for local department resolution (Route A).');
      const tl = await getComplaintTimeline(targetId).catch(() => null);
      if (tl) setTimelineEvents(tl);
      if (typeof fetchComplaints === 'function') await fetchComplaints();
    } catch (err) {
      alert(formatLifecycleError(err));
    } finally {
      setRoutingSubmitting(false);
    }
  };

  const handleResubmitManagement = async () => {
    if (routingSubmitting) return;
    const targetId = issue.numericId || issue.id;
    const responseInput = window.prompt('Enter your clarification/resubmission details for Management:');
    if (responseInput === null) return;
    const response = responseInput.trim();
    if (!response) {
      alert('Clarification response is required.');
      return;
    }

    setRoutingSubmitting(true);
    try {
      await resubmitToManagement(targetId, { response });
      alert('Clarification submitted back to Management.');
      const tl = await getComplaintTimeline(targetId).catch(() => null);
      if (tl) setTimelineEvents(tl);
      if (typeof fetchComplaints === 'function') await fetchComplaints();
    } catch (err) {
      alert(formatLifecycleError(err));
    } finally {
      setRoutingSubmitting(false);
    }
  };

  const handleRespondClarification = async (inlineText = null) => {
    if (verifying) return;
    const targetId = issue.numericId || issue.id;
    const rawInput = typeof inlineText === 'string'
      ? inlineText
      : window.prompt('Enter your clarification response (min 5 characters):');
    if (rawInput === null) return;
    const response = rawInput.trim();
    if (response.length < 5) {
      const msg = 'Clarification response must be at least 5 characters.';
      setClarificationError(msg);
      if (typeof inlineText !== 'string') alert(msg);
      return;
    }

    setClarificationError('');
    setClarificationSuccess('');
    setVerifying(true);
    try {
      await respondToClarification(targetId, { response });
      setClarificationReply('');
      setClarificationSuccess('Clarification submitted and forwarded back to Faculty Admin.');
      if (typeof inlineText !== 'string') alert('Clarification response submitted and forwarded to Faculty Admin.');
      const tl = await getComplaintTimeline(targetId).catch(() => null);
      if (tl) setTimelineEvents(tl);
      if (typeof fetchComplaints === 'function') await fetchComplaints();
    } catch (err) {
      const msg = formatLifecycleError(err);
      setClarificationError(msg);
      if (typeof inlineText !== 'string') alert(msg);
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

  const handleDuplicateReview = async (potentialDuplicateId, decision) => {
    if (submittingDuplicateReview || (!isHod && !isAdmin)) return;
    if (decision !== 'confirmed_duplicate' && decision !== 'not_duplicate') return;

    const reason = window.prompt(
      `Enter review notes for marking #${potentialDuplicateId} as ${decision === 'confirmed_duplicate' ? 'Confirmed Duplicate' : 'Not Duplicate'} (minimum 5 characters):`
    );
    if (reason === null) return;
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      alert('Please provide meaningful review notes (at least 5 characters).');
      return;
    }

    setSubmittingDuplicateReview(true);
    try {
      await recordDuplicateReview(issue.numericId || issue.id, {
        potential_duplicate_id: potentialDuplicateId,
        decision,
        review_notes: trimmed
      });
      const updated = await getRelatedComplaints(issue.numericId || issue.id).catch(() => null);
      if (updated) setRelatedInfo(updated);
      const updatedHist = await getDuplicateReviewHistory(issue.numericId || issue.id).catch(() => null);
      if (updatedHist) setReviewHistory(updatedHist);
      alert('Duplicate review decision recorded (complaint status unchanged).');
    } catch (err) {
      alert(err?.message || 'Unable to record duplicate review.');
    } finally {
      setSubmittingDuplicateReview(false);
    }
  };

  const renderDuplicateReviewSection = () => {
    if (!isHod && !isAdmin) return null;
    const candidates = relatedInfo?.candidates || [];
    const reviews = relatedInfo?.reviews || [];
    const currentHistReviews = reviewHistory?.currentReviews || [];
    const auditEntries = reviewHistory?.auditHistory || [];
    if (relatedError && candidates.length === 0) {
      return <p className="details-action-description">Related check unavailable: {relatedError}</p>;
    }
    if (candidates.length === 0 && reviews.length === 0 && currentHistReviews.length === 0) return null;

    return (
      <>
        <p className="details-action-description">
          Potential Related / Duplicate Candidates ({candidates.length}). Note: Marking &quot;Not Duplicate&quot; does not mean &quot;Related Only&quot;, and duplicate review never alters complaint status.
        </p>
        {candidates.map((cand) => {
          const existing =
            currentHistReviews.find((r) => Number(r.potential_duplicate_id) === Number(cand.complaint_id)) ||
            reviews.find((r) => Number(r.potential_duplicate_id) === Number(cand.complaint_id));
          return (
            <div key={cand.complaint_id}>
              <p className="details-action-description">
                {cand.complaint_code}: {cand.title} ({cand.match_type}, {cand.similarity_score}%) —{' '}
                {existing
                  ? `Human Review: ${existing.review_status === 'confirmed_duplicate' ? 'Confirmed Duplicate' : existing.review_status === 'not_duplicate' ? 'Not Duplicate' : 'Pending'}${existing.reviewer_name ? ` by ${existing.reviewer_name}` : ''}${existing.reviewed_at ? ` at ${existing.reviewed_at}` : ''}${existing.review_notes ? ` — Notes: ${existing.review_notes}` : ''}`
                  : 'Unreviewed Candidate'}
              </p>
              {(!existing || existing.review_status === 'pending') && (
                <>
                  <button
                    type="button"
                    className="details-action-button details-secondary-button"
                    disabled={submittingDuplicateReview}
                    onClick={() => handleDuplicateReview(cand.complaint_id, 'confirmed_duplicate')}
                  >
                    Confirm Duplicate
                  </button>
                  <button
                    type="button"
                    className="details-action-button details-reopen-button"
                    disabled={submittingDuplicateReview}
                    onClick={() => handleDuplicateReview(cand.complaint_id, 'not_duplicate')}
                  >
                    Mark Not Duplicate
                  </button>
                </>
              )}
            </div>
          );
        })}
        {auditEntries.length > 0 ? (
          <p className="details-action-description">
            Review Audit Trail:{' '}
            {auditEntries
              .map(
                (a) =>
                  `${a.recorded_status} (${a.lifecycle_state}${a.actor_name ? `, by ${a.actor_name}` : ''})`
              )
              .join(' | ')}
          </p>
        ) : (
          (reviews.length > 0 || currentHistReviews.length > 0) && (
            <p className="details-action-description">
              Earlier historical review details are unavailable (current row reflects latest decision only).
            </p>
          )
        )}
      </>
    );
  };

  // ROLE-BASED ACTIONS
  const renderRoleActions = () => {
    // STUDENT AND FACULTY REPORTER ACTIONS
    if (isStudent || isFacultyReporter) {
      const studentAccepted = Boolean(lifecycleProgress?.confirmations?.studentAccepted);
      return (
        <>
          <h2>
            {isStudent ? 'Student Actions' : 'Faculty Actions'}
          </h2>

          <p className="details-action-description">
            {isClosed
              ? 'You and HOD have confirmed this resolution. The issue is now solved and closed.'
              : isAwaitingVerification
                ? (studentAccepted
                    ? 'You confirmed this issue is solved. Awaiting HOD final confirmation to close.'
                    : 'Faculty has marked this complaint as solved. Please review the resolution and confirm: Yes, it is solved (or reopen if unresolved).')
                : 'You can verify the resolution or reopen this issue after it has been marked as resolved.'}
          </p>

          <button
            type="button"
            className={
              isAwaitingVerification && !isClosed && !studentAccepted
                ? 'details-action-button'
                : 'details-disabled-button'
            }
            disabled={!isAwaitingVerification || isClosed || verifying || studentAccepted}
            onClick={handleVerifyAccept}
          >
            <CheckCircle2 size={17} />
            {isClosed
              ? 'Solved & Closed'
              : studentAccepted
                ? 'Confirmed Solved (Awaiting HOD)'
                : (verifying ? 'Confirming...' : 'Yes, It Is Solved')}
          </button>

          <button
            type="button"
            className={
              (isAwaitingVerification || isClosed) && !isReopened
                ? 'details-action-button details-reopen-button'
                : 'details-disabled-button'
            }
            disabled={(!isAwaitingVerification && !isClosed) || isReopened || verifying}
            onClick={handleVerifyDispute}
          >
            <RefreshCcw size={17} />
            {verifying ? 'Updating...' : 'Reopen Issue'}
          </button>

          {String(issue.rawStatus || issue.status || '').toLowerCase().includes('clarification') && (
            <button
              type="button"
              className="details-action-button details-secondary-button"
              disabled={verifying}
              onClick={() => handleRespondClarification()}
            >
              <FileText size={17} />
              Provide Clarity &amp; Resubmit to Faculty Admin
            </button>
          )}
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

          {renderDuplicateReviewSection()}
        </>
      );
    }

    // HOD ACTIONS
    if (isHod) {
      const studentAccepted = Boolean(lifecycleProgress?.confirmations?.studentAccepted);
      const hodAccepted = Boolean(lifecycleProgress?.confirmations?.hodAccepted);
      const rawLower = String(issue.rawStatus || '').toLowerCase();
      const canHodVerifyOrReject = rawLower === 'admin_verified' || rawLower === 'reopened';
      const disputedRes = resolutions.find((r) => r.status === 'disputed');
      const reopenEvent = Array.isArray(timelineEvents)
        ? [...timelineEvents].reverse().find((ev) =>
            String(ev?.new_status || ev?.event_type || ev?.stage || '').toLowerCase().includes('reopen') ||
            String(ev?.event_type || '').toLowerCase().includes('disput')
          )
        : null;
      const reopenReasonText =
        reopenEvent?.remarks ||
        reopenEvent?.description ||
        disputedRes?.verification_remarks ||
        disputedRes?.remarks ||
        issue.reopenReason ||
        null;

      return (
        <>
          <h2>HOD Actions</h2>

          <p className="details-action-description">
            {rawLower === 'reopened'
              ? 'This issue was reopened by the student. Verify whether the reopen reason is genuine to continue the assignment workflow, or reject it if not genuine.'
              : 'Review the issue referred to your department and verify it if HOD verification has been requested.'}
          </p>

          {rawLower === 'reopened' && reopenReasonText && (
            <div className="details-admin-remarks" style={{ marginBottom: '12px' }}>
              <strong>Student Reopen Reason</strong>
              <p>{reopenReasonText}</p>
            </div>
          )}

          <button
            type="button"
            className="details-action-button"
            disabled={routingSubmitting || !canHodVerifyOrReject}
            onClick={() => {
              if (onHodVerify) {
                onHodVerify(issue);
              } else {
                handleHodRoute('handle_locally');
              }
            }}
          >
            <UserCheck size={17} />
            {rawLower === 'reopened' ? 'Verify Reopened Issue (Genuine)' : 'Verify Issue (Keep in Department)'}
          </button>

          <button
            type="button"
            className="details-action-button details-reopen-button"
            disabled={routingSubmitting || !canHodVerifyOrReject}
            onClick={handleHodRejectIssue}
          >
            <XCircle size={17} />
            {rawLower === 'reopened' ? 'Reject Reopened Issue (Not Genuine)' : 'Reject Issue'}
          </button>

          <button
            type="button"
            className="details-action-button details-secondary-button"
            disabled={!adminVerified || rawLower === 'reopened'}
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

          <button
            type="button"
            className="details-action-button details-secondary-button"
            disabled={routingSubmitting}
            onClick={() => handleHodRoute('handle_locally')}
          >
            <CheckCircle2 size={17} />
            Handle Locally (Route A)
          </button>

          <button
            type="button"
            className="details-action-button details-secondary-button"
            disabled={routingSubmitting}
            onClick={() => handleHodRoute('request_management')}
          >
            <Building2 size={17} />
            Request Management Support (Route B)
          </button>

          {String(issue.rawStatus || '').toLowerCase() === 'management_clarification' && (
            <button
              type="button"
              className="details-action-button details-secondary-button"
              disabled={routingSubmitting}
              onClick={handleResubmitManagement}
            >
              <RefreshCcw size={17} />
              Resubmit to Management
            </button>
          )}

          {String(issue.rawStatus || '').toLowerCase() === 'clarification_requested' && (
            <button
              type="button"
              className="details-action-button details-secondary-button"
              disabled={verifying}
              onClick={() => handleRespondClarification()}
            >
              <FileText size={17} />
              Provide Clarity &amp; Resubmit to Faculty Admin
            </button>
          )}

          {(isAwaitingVerification || isClosed) && (
            <>
              <p className="details-action-description">
                {isClosed
                  ? 'Dual confirmation complete (Student & HOD). This issue is closed.'
                  : `Dual confirmation status — Student: ${studentAccepted ? 'Accepted' : 'Pending'}, HOD: ${hodAccepted ? 'Accepted' : 'Pending'}.`}
              </p>

              <button
                type="button"
                className={
                  isAwaitingVerification && !isClosed && !hodAccepted
                    ? 'details-action-button'
                    : 'details-disabled-button'
                }
                disabled={!isAwaitingVerification || isClosed || verifying || hodAccepted}
                onClick={handleVerifyAccept}
              >
                <CheckCircle2 size={17} />
                {isClosed || hodAccepted ? 'Confirmed Solved' : (verifying ? 'Confirming...' : 'Yes, It Is Solved (Confirm Closure)')}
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
          )}

          {renderDuplicateReviewSection()}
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {issue.isConfidential && (
            <span
              className="details-status-badge"
              style={{ background: 'var(--primary-soft, #f5f3ff)', color: 'var(--primary-text, #6d28d9)', borderColor: 'var(--border, #ddd6fe)' }}
            >
              Confidential{issue.reporterIdentityMasked ? ' · Identity Protected' : ''}
            </span>
          )}
          <span className="details-status-badge">
            <span></span>
            {issue.status}
          </span>
        </div>
      </div>

      {(() => {
        const rs = String(issue.rawStatus || issue.status || '').toLowerCase();
        const latestMgmt = Array.isArray(timelineEvents?.management_requests)
          ? timelineEvents.management_requests[0]
          : null;
        const latestHist = Array.isArray(timelineEvents?.events)
          ? [...timelineEvents.events].reverse().find((e) => e?.remarks || e?.description)
          : null;

        let notice = null;
        if (rs === 'rejected') {
          notice = {
            role: 'Faculty Admin',
            title: 'Complaint Rejected (Not Genuine)',
            reason: issue.adminVerificationRemarks || latestHist?.remarks || 'No rejection reason recorded.',
            nextAction: 'No further workflow action is available on this rejected complaint.',
            tone: 'danger',
          };
        } else if (rs === 'clarification_requested') {
          notice = {
            role: issue.hodVerificationRemarks ? 'HOD' : 'Faculty Admin',
            title: 'Clarification Requested',
            reason:
              issue.hodVerificationRemarks ||
              issue.adminVerificationRemarks ||
              latestHist?.remarks ||
              'Additional details or evidence were requested.',
            nextAction: 'Please review the remarks and use "Submit Clarification Response" to return this complaint for verification.',
            tone: 'warning',
          };
        } else if (rs === 'management_rejected') {
          notice = {
            role: 'Management',
            title: 'Returned to HOD — Management Rejected Request',
            reason: latestMgmt?.decision_notes || latestHist?.remarks || 'Management declined the forwarded request.',
            nextAction: 'HOD must review Management feedback and handle locally within the department.',
            tone: 'danger',
          };
        } else if (rs === 'management_clarification') {
          notice = {
            role: 'Management',
            title: 'Returned to HOD — Management Requested Clarification',
            reason: latestMgmt?.decision_notes || latestHist?.remarks || 'Management requested additional justification.',
            nextAction: 'HOD must submit a clarification response to Management.',
            tone: 'warning',
          };
        }

        if (!notice) return null;
        const isDanger = notice.tone === 'danger';
        return (
          <div
            role="status"
            style={{
              marginBottom: '18px',
              padding: '14px 16px',
              borderRadius: '12px',
              background: isDanger ? '#fef2f2' : '#fffbeb',
              border: `1px solid ${isDanger ? '#fecaca' : '#fde68a'}`,
              color: isDanger ? '#991b1b' : '#92400e',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: '4px' }}>
              {notice.title} · Decision by {notice.role}
            </div>
            <div style={{ fontSize: '13px', marginBottom: '4px' }}>
              <strong>Reason:</strong> {notice.reason}
            </div>
            <div style={{ fontSize: '12.5px' }}>
              <strong>Required Next Action:</strong> {notice.nextAction}
            </div>
            {rs === 'clarification_requested' && (isStudent || isFacultyReporter || isHod) && (
              <div style={{ marginTop: '10px', display: 'grid', gap: '8px' }}>
                <textarea
                  rows="2"
                  value={clarificationReply}
                  onChange={(e) => setClarificationReply(e.target.value)}
                  placeholder="Provide the requested clarification or reason (min 5 characters)..."
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #f59e0b', fontSize: '13px' }}
                />
                {clarificationError && (
                  <div style={{ fontSize: '12px', color: '#b91c1c' }}>{clarificationError}</div>
                )}
                {clarificationSuccess && (
                  <div style={{ fontSize: '12px', color: '#15803d' }}>{clarificationSuccess}</div>
                )}
                <div>
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => handleRespondClarification(clarificationReply)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#d97706',
                      color: '#ffffff',
                      fontWeight: 600,
                      fontSize: '13px',
                      cursor: verifying ? 'wait' : 'pointer',
                    }}
                  >
                    {verifying ? 'Submitting...' : 'Provide Clarity & Resubmit to Faculty Admin'}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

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
                <span>Submitted By</span>
                <strong>
                  {shouldMaskReporter
                    ? 'Confidential Reporter'
                    : (issue.submittedBy || issue.student_name || issue.reporter_name || 'Registered Reporter')}
                </strong>
              </div>

              <div>
                <span>Department</span>
                <strong>{issue.department_name || issue.department || 'Unassigned'}</strong>
              </div>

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

            <ComplaintLifecycleTimeline complaint={issue} timelineData={timelineEvents} />

            <div style={{ display: 'grid', gap: '12px', marginTop: '14px' }}>
              <DynamicJourneyPanel complaintId={numericComplaintId} />
              <ExternalReferralPanel
                complaint={issue}
                canRefer={String(user?.role || '').toLowerCase() === 'faculty admin'}
              />
              <ReopenDisputePanel complaint={issue} role={user?.role} />
              <DelayJustificationPanel
                complaint={issue}
                isHod={['hod', 'department head'].includes(String(user?.role || '').toLowerCase())}
              />
            </div>

            <div className="details-timeline" style={{ marginTop: '16px' }}>
              {(Array.isArray(timelineEvents?.events) && timelineEvents.events.length > 0
                ? timelineEvents.events.map((ev) => ({
                    title: ev.title || ev.event_type || 'Update',
                    description: ev.description || ev.remarks || '',
                    date: ev.timestamp ? new Date(ev.timestamp).toLocaleString('en-GB') : '',
                    completed: true,
                  }))
                : timeline
              ).map((item, index) => (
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
              <h2>
                {issue.deadlineSource === 'ai_assigned'
                  ? 'AI-Assigned Deadline'
                  : 'Resolution Deadline'}
              </h2>
            </div>

            <h3>{issue.deadline}</h3>

            <p>
              {issue.deadlineSource === 'ai_assigned'
                ? 'Automatically fixed by Resolve AI at complaint filing based on priority and urgency.'
                : 'The responsible department is expected to resolve this issue by the committed deadline.'}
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

          {/* RESOLVE AI INVESTIGATION & RESOLUTION ASSIST (Faculty / HOD only, advisory) */}
          {canUseInvestigationAssist && (
            <div className="details-card">
              <div className="details-card-heading">
                <Sparkles size={20} />
                <h3>Resolve AI Investigation &amp; Resolution Assist</h3>
              </div>
              <p style={{ fontSize: '13px', color: '#475569', marginBottom: '10px' }}>
                Advisory summary of complaint history, unresolved questions, and draft resolution text. Human review is required.
              </p>
              <button
                type="button"
                onClick={handleInvestigationAssist}
                disabled={aiAssistLoading}
                style={{ padding: '7px 14px', borderRadius: '6px', border: '1px solid var(--border, #cbd5e1)', background: 'var(--surface-2, #f8fafc)', color: 'var(--text, #172033)', cursor: aiAssistLoading ? 'wait' : 'pointer', fontSize: '13px', fontWeight: 500 }}
              >
                {aiAssistLoading ? 'Generating Advisory...' : 'Generate Investigation & Resolution Assist'}
              </button>
              {aiAssistError && (
                <div style={{ marginTop: '8px', padding: '8px 10px', borderRadius: '6px', background: 'var(--warning-bg, #fef3c7)', color: 'var(--warning-text, #92400e)', fontSize: '12px' }}>
                  {aiAssistError}
                </div>
              )}
              {aiAssist && (
                <div style={{ marginTop: '10px', display: 'grid', gap: '6px', fontSize: '13px', background: 'var(--surface-2, #f8fafc)', color: 'var(--text, #172033)', padding: '10px', borderRadius: '6px', border: '1px solid var(--border, #e2e8f0)' }}>
                  <div><strong>History Summary:</strong> {aiAssist.historySummary}</div>
                  {aiAssist.unresolvedQuestions?.length > 0 && (
                    <div><strong>Unresolved Questions:</strong> {aiAssist.unresolvedQuestions.join('; ')}</div>
                  )}
                  {aiAssist.draftProgressUpdate && (
                    <div><strong>Draft Progress Update:</strong> {aiAssist.draftProgressUpdate}</div>
                  )}
                  {aiAssist.draftResolutionDescription && (
                    <div><strong>Draft Resolution Description:</strong> {aiAssist.draftResolutionDescription}</div>
                  )}
                  {aiAssist.missingEvidence?.length > 0 && (
                    <div><strong>Missing Supporting Evidence:</strong> {aiAssist.missingEvidence.join('; ')}</div>
                  )}
                </div>
              )}
            </div>
          )}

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