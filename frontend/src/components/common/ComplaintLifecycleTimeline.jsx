import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  ShieldCheck,
  Building2,
  UserCheck,
  Wrench,
  FileCheck2,
  RotateCcw,
  GitBranch,
  Loader2,
} from 'lucide-react';
import { getComplaintTimeline } from '../../utils/lifecycle-api';
import './ComplaintLifecycleTimeline.css';

function formatTimestamp(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildStagesFromData(complaint, timeline) {
  const rawStatus = String(
    timeline?.current_status || complaint?.rawStatus || complaint?.status || 'submitted'
  ).toLowerCase();

  const events = Array.isArray(timeline?.events)
    ? timeline.events
    : Array.isArray(timeline?.timeline)
      ? timeline.timeline
      : Array.isArray(complaint?.history)
        ? complaint.history
        : [];

  const mgmtRequests = Array.isArray(timeline?.management_requests)
    ? timeline.management_requests
    : [];

  const resolutions = Array.isArray(timeline?.resolutions)
    ? timeline.resolutions
    : Array.isArray(complaint?.resolutions)
      ? complaint.resolutions
      : [];

  const confirmations = Array.isArray(timeline?.confirmations)
    ? timeline.confirmations
    : [];

  const findEvent = (patterns) =>
    events.find((ev) => {
      const text = `${ev?.action || ''} ${ev?.event_type || ''} ${ev?.stage || ''} ${ev?.status || ''}`.toLowerCase();
      return patterns.some((p) => text.includes(p));
    }) || null;

  const submittedEv = findEvent(['submit', 'created']);
  const faEv = findEvent(['faculty_admin', 'faculty admin', 'admin_verified']);
  const hodEv = findEvent(['hod_verified', 'hod_decision', 'hod verify', 'local_handling', 'forward_to_management']);
  const mgmtReq = mgmtRequests[0] || null;
  const mgmtEv = findEvent(['management']);
  const assignEv = findEvent(['assign']);
  const invEv = findEvent(['investigat', 'progress']);
  const latestRes = resolutions[0] || null;
  const resEv = findEvent(['resolution']);

  const isClosed = rawStatus === 'closed' || rawStatus === 'resolved';
  const isRejected = rawStatus === 'rejected';
  const isReopened = rawStatus === 'reopened';

  const activeCycleConfirmations = !isReopened && (isClosed || latestRes?.status === 'submitted')
    ? confirmations.filter((c) => !latestRes?.id || !c.resolution_id || Number(c.resolution_id) === Number(latestRes.id))
    : [];

  const hodConfirmed = activeCycleConfirmations.some(
    (c) =>
      (String(c.verifier_role || c.role || '').toLowerCase().includes('hod') ||
        String(c.verifier_role || c.role || '').toLowerCase().includes('department')) &&
      ['confirm', 'accepted'].includes(String(c.decision || c.verification_status || '').toLowerCase())
  );

  const reporterConfirmed = activeCycleConfirmations.some(
    (c) => {
      const role = String(c.verifier_role || c.role || '').toLowerCase();
      return (role.includes('student') || role.includes('reporter') || role.includes('faculty')) &&
        ['confirm', 'accepted'].includes(String(c.decision || c.verification_status || '').toLowerCase());
    }
  );
  const isForwardedToMgmt =
    Boolean(mgmtReq) ||
    Boolean(mgmtEv) ||
    rawStatus.includes('management') ||
    rawStatus === 'escalated' ||
    Boolean(complaint?.isEscalatedToManagement);

  const hasPassed = (targets) => targets.includes(rawStatus);

  const stage1 = {
    key: 'submitted',
    title: 'Complaint Submitted',
    role: complaint?.submitterRole || 'Reporter',
    icon: ShieldCheck,
    state: 'completed',
    timestamp: submittedEv?.created_at || submittedEv?.date || complaint?.createdAt || null,
    remarks: submittedEv?.remarks || submittedEv?.description || 'Registered in Campus Resolve Ledger.',
  };

  const faDone = Boolean(faEv) || hasPassed([
    'faculty_admin_verified', 'admin_verified', 'hod_verified', 'assigned',
    'in_progress', 'awaiting_verification', 'closed', 'resolved',
    'escalated', 'forwarded_to_management', 'management_approved',
  ]);
  const stage2 = {
    key: 'faculty_admin',
    title: 'Faculty Admin Verification',
    role: 'Faculty Admin',
    icon: UserCheck,
    state: faDone ? 'completed' : rawStatus === 'submitted' ? 'active' : isRejected ? 'rejected' : 'pending',
    timestamp: faEv?.created_at || faEv?.date || null,
    remarks: faEv?.remarks || faEv?.description || (faDone ? 'Genuineness & department routing verified.' : 'Pending initial genuineness and evidence review.'),
  };

  const hodDone = Boolean(hodEv) || hasPassed([
    'hod_verified', 'assigned', 'in_progress', 'awaiting_verification',
    'closed', 'resolved', 'forwarded_to_management', 'management_approved',
  ]);
  const stage3 = {
    key: 'hod_routing',
    title: isForwardedToMgmt ? 'HOD Verification & Management Forwarding' : 'HOD Verification & Routing Decision',
    role: 'HOD',
    icon: GitBranch,
    state: hodDone ? 'completed' : faDone ? 'active' : 'pending',
    timestamp: hodEv?.created_at || hodEv?.date || null,
    remarks: hodEv?.remarks || hodEv?.description || (
      isForwardedToMgmt
        ? 'Explicitly forwarded to Management for sanction/approval.'
        : hodDone
          ? 'Handled locally within department workflow.'
          : 'Awaiting HOD verification and local vs Management routing decision.'
    ),
    routeBadge: isForwardedToMgmt ? 'Forwarded to Management' : hodDone ? 'Local Department Handling' : null,
  };

  const stages = [stage1, stage2, stage3];

  if (isForwardedToMgmt) {
    const mgmtDecision = String(mgmtReq?.decision || mgmtReq?.status || '').toLowerCase();
    const mgmtDone = mgmtDecision === 'approved' || rawStatus === 'management_approved' || hasPassed(['assigned', 'in_progress', 'awaiting_verification', 'closed', 'resolved']);
    const mgmtReturned = mgmtDecision === 'rejected' || mgmtDecision === 'clarification_requested';
    stages.push({
      key: 'management',
      title: 'Management Review & Decision',
      role: 'Management',
      icon: Building2,
      state: mgmtDone ? 'completed' : mgmtReturned ? 'warning' : 'active',
      timestamp: mgmtReq?.decided_at || mgmtEv?.created_at || mgmtEv?.date || null,
      remarks: mgmtReq?.decision_notes || mgmtEv?.remarks || (
        mgmtDecision === 'approved' || rawStatus === 'management_approved' || mgmtDone
          ? 'Approved by Management and returned to HOD for execution.'
          : mgmtDecision === 'rejected'
            ? 'Rejected by Management — returned to HOD workflow.'
            : mgmtDecision === 'clarification_requested'
              ? 'Clarification requested — awaiting HOD response.'
              : 'Awaiting Management decision.'
      ),
    });
  }

  const assignedDone = Boolean(assignEv) || Boolean(complaint?.assignedTo) || hasPassed(['assigned', 'in_progress', 'awaiting_verification', 'closed', 'resolved']);
  stages.push({
    key: 'assigned',
    title: 'Faculty Assignment',
    role: 'HOD',
    icon: UserCheck,
    state: assignedDone ? 'completed' : (hodDone && (!isForwardedToMgmt || mgmtDone)) ? 'active' : 'pending',
    timestamp: assignEv?.created_at || assignEv?.date || null,
    remarks: assignEv?.remarks || (complaint?.assignedTo ? `Assigned to ${complaint.assignedTo}.` : 'Pending assignment to Faculty investigator.'),
  });

  const invDone = Boolean(invEv) || hasPassed(['in_progress', 'awaiting_verification', 'closed', 'resolved']);
  stages.push({
    key: 'investigation',
    title: 'Investigation & Progress Updates',
    role: 'Faculty',
    icon: Wrench,
    state: hasPassed(['awaiting_verification', 'closed', 'resolved']) ? 'completed' : invDone ? 'active' : 'pending',
    timestamp: invEv?.created_at || invEv?.date || null,
    remarks: invEv?.remarks || invEv?.description || (invDone ? 'Investigation active with progress tracking.' : 'Waiting for Faculty investigation start.'),
  });

  const resDone = !isReopened && (Boolean(latestRes?.status === 'submitted' || latestRes?.status === 'accepted') || hasPassed(['awaiting_verification', 'closed', 'resolved']));
  stages.push({
    key: 'resolution',
    title: 'Resolution Proposal & Evidence',
    role: 'Faculty',
    icon: FileCheck2,
    state: resDone ? 'completed' : (rawStatus === 'in_progress' || isReopened) ? 'active' : 'pending',
    timestamp: (!isReopened && (latestRes?.created_at || resEv?.created_at)) || null,
    remarks: isReopened
      ? 'Previous resolution was reopened; awaiting updated Faculty resolution and evidence.'
      : latestRes?.resolution_description
        ? `${latestRes.resolution_description.slice(0, 140)}${latestRes.resolution_description.length > 140 ? '…' : ''}`
        : 'Pending Faculty resolution summary and supporting evidence.',
  });

  stages.push({
    key: 'dual_confirm',
    title: 'Dual Confirmation (HOD + Reporter)',
    role: 'HOD & Original Reporter',
    icon: CheckCircle2,
    state: isClosed ? 'completed' : rawStatus === 'awaiting_verification' ? 'active' : isReopened ? 'warning' : 'pending',
    timestamp: null,
    remarks: `HOD: ${hodConfirmed || isClosed ? 'Confirmed' : 'Pending'} · Reporter: ${reporterConfirmed || isClosed ? 'Confirmed' : 'Pending'}`,
  });

  stages.push({
    key: 'closed',
    title: isReopened ? 'Reopened After Dispute' : 'Official Closure',
    role: 'System Ledger',
    icon: isReopened ? RotateCcw : ShieldCheck,
    state: isClosed ? 'completed' : isReopened ? 'warning' : 'pending',
    timestamp: isClosed ? (complaint?.updatedAt || null) : null,
    remarks: isClosed
      ? 'Closed after both HOD and original reporter confirmed resolution.'
      : isReopened
        ? 'Complaint reopened due to resolution dispute.'
        : 'Closes only after independent confirmation by both parties.',
  });

  return { rawStatus, events, stages };
}

function ComplaintLifecycleTimeline({ complaint, timelineData = null }) {
  const [fetchedTimeline, setFetchedTimeline] = useState(null);
  const [loading, setLoading] = useState(false);

  const complaintId = complaint?.numericId || complaint?.complaintId || complaint?.id;

  useEffect(() => {
    if (timelineData || !complaintId || !Number.isInteger(Number(complaintId))) return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setLoading(true);
    });
    getComplaintTimeline(complaintId)
      .then((data) => {
        if (active) setFetchedTimeline(data);
      })
      .catch(() => {
        if (active) setFetchedTimeline(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [complaintId, timelineData]);

  const effectiveTimeline = timelineData || fetchedTimeline;
  const { rawStatus, events, stages } = buildStagesFromData(complaint, effectiveTimeline);

  return (
    <div className="crl-timeline-wrap">
      <div className="crl-timeline-header">
        <div>
          <h4>Accountability Lifecycle Timeline</h4>
          <p>Real backend stage progression &amp; verification events</p>
        </div>
        <div className="crl-timeline-status-pill">
          {loading ? (
            <>
              <Loader2 size={13} className="crl-spin" /> Syncing…
            </>
          ) : (
            <>Status: {rawStatus.replace(/_/g, ' ')}</>
          )}
        </div>
      </div>

      <ol className="crl-timeline-list">
        {stages.map((st, idx) => {
          const Icon = st.icon;
          const ts = formatTimestamp(st.timestamp);
          return (
            <li key={st.key} className={`crl-timeline-item state-${st.state}`}>
              <div className="crl-timeline-rail">
                <span className="crl-timeline-node" aria-hidden="true">
                  {st.state === 'completed' ? (
                    <CheckCircle2 size={15} />
                  ) : st.state === 'warning' || st.state === 'rejected' ? (
                    <AlertTriangle size={15} />
                  ) : st.state === 'active' ? (
                    <Icon size={15} />
                  ) : (
                    <Clock size={14} />
                  )}
                </span>
                {idx < stages.length - 1 && <span className="crl-timeline-connector" />}
              </div>

              <div className="crl-timeline-body">
                <div className="crl-timeline-row">
                  <strong>{st.title}</strong>
                  <span className="crl-timeline-role">{st.role}</span>
                </div>
                {st.routeBadge && (
                  <span className={`crl-route-badge ${st.routeBadge.includes('Management') ? 'is-mgmt' : 'is-local'}`}>
                    {st.routeBadge}
                  </span>
                )}
                <p className="crl-timeline-remarks">{st.remarks}</p>
                {ts && <span className="crl-timeline-time">{ts}</span>}
              </div>
            </li>
          );
        })}
      </ol>

      {events.length > 0 && (
        <details className="crl-timeline-raw">
          <summary>Backend Event Log ({events.length})</summary>
          <ul>
            {events.slice(0, 12).map((ev, i) => (
              <li key={`ev-${i}`}>
                <strong>{ev.action || ev.event_type || 'Lifecycle Event'}</strong>
                {ev.performedBy || ev.actor_name ? ` · ${ev.performedBy || ev.actor_name}` : ''}
                {ev.created_at || ev.date ? ` · ${formatTimestamp(ev.created_at || ev.date)}` : ''}
                {ev.remarks || ev.description ? <p>{ev.remarks || ev.description}</p> : null}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default ComplaintLifecycleTimeline;
