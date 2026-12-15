import { useState, useEffect, useCallback } from 'react';
import {
  getComplaintJourney,
  listComplaintReferrals,
  listExternalDepartments,
  upsertExternalDepartment,
  createComplaintReferral,
  sendExternalReferralEmail,
  listReopenCycles,
  submitFacultyReopenInspection,
  submitAdminDisputeDecision,
  listDelayJustifications,
  submitDelayJustification,
  listComplaintClusters,
  getUnifiedReport,
  downloadUnifiedCsvReport,
} from '../../utils/phase2-api';

const cardStyle = {
  borderRadius: '14px',
  border: '1px solid var(--border, #e2e8f0)',
  background: 'var(--surface, #ffffff)',
  color: 'var(--text, #172033)',
  padding: '16px',
  display: 'grid',
  gap: '12px',
};

export function DynamicJourneyPanel({ complaintId }) {
  const [journey, setJourney] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!complaintId) return;
    let active = true;
    setLoading(true);
    getComplaintJourney(complaintId)
      .then((data) => {
        if (active) setJourney(data);
      })
      .catch(() => {
        if (active) setJourney(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [complaintId]);

  if (loading) {
    return <div style={cardStyle}><div className="crl-skeleton" style={{ height: '72px' }} /></div>;
  }
  if (!journey) return null;

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <strong style={{ fontSize: '15px', color: 'var(--text, #0f172a)' }}>Live Complaint Journey Tracker</strong>
        <span
          style={{
            padding: '4px 10px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 600,
            background: journey.deadlineStatus === 'overdue' ? 'var(--danger-bg, #fee2e2)' : journey.deadlineStatus === 'approaching' ? 'var(--warning-bg, #fef3c7)' : 'var(--primary-soft, #e0e7ff)',
            color: journey.deadlineStatus === 'overdue' ? 'var(--danger-text, #b91c1c)' : journey.deadlineStatus === 'approaching' ? 'var(--warning-text, #92400e)' : 'var(--primary-text, #3730a3)',
          }}
        >
          {journey.deadlineStatus === 'overdue'
            ? 'Overdue'
            : journey.deadlineStatus === 'approaching'
              ? 'Deadline Approaching'
              : journey.deadlineStatus === 'within_deadline'
                ? 'Within Deadline'
                : 'Active Tracking'}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', fontSize: '13px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)', padding: '10px 12px', borderRadius: '10px' }}>
        <div><span style={{ color: 'var(--text-muted, #64748b)' }}>Current Action Owner:</span><br /><strong>{journey.whoNeedsToAct}</strong></div>
        <div><span style={{ color: 'var(--text-muted, #64748b)' }}>Time in Current Stage:</span><br /><strong>{journey.timeInCurrentStageHours} hrs</strong></div>
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {(journey.stages || []).map((st) => {
          const isCurrent = st.state === 'current';
          const isDone = st.state === 'completed';
          return (
            <span
              key={st.key}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: isCurrent ? 700 : 500,
                border: st.isReopenedStage
                  ? '1px solid var(--warning, #f97316)'
                  : isCurrent
                    ? '1px solid var(--primary, #4f46e5)'
                    : '1px solid var(--border, #cbd5e1)',
                background: st.isReopenedStage
                  ? 'var(--warning-bg, #fff7ed)'
                  : isCurrent
                    ? 'var(--primary-soft, #eef2ff)'
                    : isDone
                      ? 'var(--success-bg, #ecfdf5)'
                      : 'var(--surface-2, #f8fafc)',
                color: isDone ? 'var(--success-text, #047857)' : isCurrent ? 'var(--primary-text, #3730a3)' : 'var(--text-muted, #475569)',
              }}
            >
              {isDone ? '✓ ' : isCurrent ? '● ' : '○ '}
              {st.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function ExternalReferralPanel({ complaint, canRefer = false, onUpdated }) {
  const numericId = complaint?.numericId || (Number.isInteger(Number(complaint?.id)) ? Number(complaint.id) : null);
  const [referrals, setReferrals] = useState([]);
  const [extDepts, setExtDepts] = useState([]);
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [showAddDept, setShowAddDept] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptKey, setNewDeptKey] = useState('');
  const [newDeptEmail, setNewDeptEmail] = useState('');
  const [newDeptPortal, setNewDeptPortal] = useState('');

  const load = useCallback(async () => {
    if (!numericId) return;
    const [refs, depts] = await Promise.all([
      listComplaintReferrals(numericId).catch(() => []),
      canRefer ? listExternalDepartments(false).catch(() => []) : Promise.resolve([]),
    ]);
    setReferrals(refs);
    setExtDepts(depts);
  }, [numericId, canRefer]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedDept = extDepts.find((d) => String(d.id) === String(selectedDeptId)) || null;
  const effectiveEmail = recipientEmail.trim() || selectedDept?.official_email || '';

  const defaultTypeOptions = [
    { key: 'exam', label: 'Exam Department' },
    { key: 'placement', label: 'Placement Department' },
    { key: 'external', label: 'External Department' },
  ];

  const handleDeptChange = (val) => {
    setSelectedDeptId(val);
    const found = extDepts.find((d) => String(d.id) === String(val));
    if (found?.official_email && !recipientEmail.trim()) {
      setRecipientEmail(found.official_email);
    }
  };

  const handleQuickAddDept = async (e) => {
    e.preventDefault();
    setFeedback('');
    try {
      const key = (newDeptKey || newDeptName).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
      const created = await upsertExternalDepartment({
        department_key: key,
        department_name: newDeptName.trim(),
        official_email: newDeptEmail.trim() || null,
        portal_url: newDeptPortal.trim() || null,
        is_active: true,
      });
      await load();
      if (created?.id) {
        setSelectedDeptId(String(created.id));
        if (created.official_email) setRecipientEmail(created.official_email);
      }
      setNewDeptName('');
      setNewDeptKey('');
      setNewDeptEmail('');
      setNewDeptPortal('');
      setShowAddDept(false);
      setFeedback('External department saved and selected.');
    } catch (err) {
      setFeedback(err?.message || 'Unable to save department (ensure Migration 008 is applied).');
    }
  };

  const handleRecordReferral = async (actionType = 'record_only') => {
    if (!selectedDeptId || summary.trim().length < 10) {
      setFeedback('Select an external department and enter a summary (min 10 chars).');
      return;
    }
    if (actionType === 'send_email' && !effectiveEmail) {
      setFeedback('Enter a valid recipient email address in Add Mail before sending.');
      return;
    }
    setSubmitting(true);
    setFeedback('');
    try {
      const isTypeSelection = String(selectedDeptId).startsWith('type:');
      const created = await createComplaintReferral(numericId, {
        ...(isTypeSelection
          ? { department_type: String(selectedDeptId).slice(5) }
          : { external_department_id: Number(selectedDeptId) }),
        referral_summary: summary.trim(),
        ...(effectiveEmail ? { email_recipient: effectiveEmail } : {}),
        action_type: actionType,
      });
      setSummary('');
      if (actionType === 'send_email') {
        if (created?.emailDelivery?.sent) {
          setFeedback(`Referral recorded and email accepted by mail server for ${created.emailDelivery.recipient} (Message ID: ${created.emailDelivery.messageId}).`);
        } else {
          setFeedback(`Referral recorded in CRL, but email delivery failed: ${created?.emailDelivery?.error || 'Email service unavailable.'}`);
        }
      } else {
        setFeedback('External referral recorded in CRL. Original complaint remains traceable.');
      }
      await load();
      onUpdated?.();
    } catch (err) {
      setFeedback(err?.message || 'Failed to record external referral.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendExistingReferralEmail = async (referral) => {
    if (submitting) return;
    const targetEmail = recipientEmail.trim() || referral.email_recipient || referral.official_email || '';
    if (!targetEmail) {
      setFeedback('Enter a recipient email address in Add Mail to send notification.');
      return;
    }
    setSubmitting(true);
    setFeedback('');
    try {
      const delivery = await sendExternalReferralEmail(referral.id, targetEmail);
      setFeedback(`Referral email accepted by mail server for ${delivery.recipient} (Message ID: ${delivery.messageId}).`);
      await load();
      onUpdated?.();
    } catch (err) {
      setFeedback(`Email delivery failed: ${err?.message || 'Provider error'}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (!canRefer && referrals.length === 0) return null;

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <strong style={{ fontSize: '15px', color: 'var(--text, #0f172a)' }}>External Department Routing (Exam / Placement)</strong>
        {canRefer && (
          <button
            type="button"
            onClick={() => setShowAddDept((v) => !v)}
            style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--border, #cbd5e1)', background: 'var(--surface-2, #f8fafc)', color: 'var(--text, #172033)', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
          >
            {showAddDept ? 'Hide Add Dept' : '+ Add Department'}
          </button>
        )}
      </div>

      {showAddDept && canRefer && (
        <form onSubmit={handleQuickAddDept} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', padding: '10px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #cbd5e1)' }}>
          <input required placeholder="Department Name (e.g. Exam Cell)" value={newDeptName} onChange={(e) => setNewDeptName(e.target.value)} style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12.5px' }} />
          <input placeholder="Key (e.g. exam, placement)" value={newDeptKey} onChange={(e) => setNewDeptKey(e.target.value)} style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12.5px' }} />
          <input type="email" placeholder="Official Email (optional)" value={newDeptEmail} onChange={(e) => setNewDeptEmail(e.target.value)} style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12.5px' }} />
          <input type="url" placeholder="Portal URL (optional)" value={newDeptPortal} onChange={(e) => setNewDeptPortal(e.target.value)} style={{ padding: '7px 9px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12.5px' }} />
          <button type="submit" style={{ padding: '7px 12px', borderRadius: '6px', border: 'none', background: '#0f172a', color: '#fff', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}>
            Save Department
          </button>
        </form>
      )}

      {referrals.map((r) => (
        <div key={r.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)', fontSize: '13px', display: 'grid', gap: '4px' }}>
          <div><strong>Destination:</strong> {r.department_name} · <strong>Status:</strong> {r.referral_status}</div>
          {r.email_recipient && (
            <div>
              <strong>Recipient Email:</strong> {r.email_recipient}{' '}
              {r.email_sent_at ? `(Sent: ${new Date(r.email_sent_at).toLocaleString()})` : '(Not yet sent)'}
            </div>
          )}
          <div><strong>Summary:</strong> {r.referral_summary}</div>
          {r.latest_update && <div><strong>Latest Update:</strong> {r.latest_update}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <small style={{ color: 'var(--text-muted, #64748b)' }}>Referred on {new Date(r.created_at).toLocaleString()}</small>
            {canRefer && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSendExistingReferralEmail(r)}
                style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--info, #0284c7)', background: 'var(--info-bg, #e0f2fe)', color: 'var(--info-text, #0369a1)', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                {r.email_sent_at ? 'Resend Real Email' : 'Send Real Email'}
              </button>
            )}
          </div>
        </div>
      ))}

      {canRefer && (
        <div style={{ display: 'grid', gap: '8px', paddingTop: '6px', borderTop: '1px solid #e2e8f0' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '8px' }}>
            <select
              value={selectedDeptId}
              onChange={(e) => handleDeptChange(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
            >
              <option value="">Select Routing Type (Exam / Placement / External)...</option>
              {defaultTypeOptions.map((opt) => {
                const matched = extDepts.find((d) => String(d.department_key).toLowerCase() === opt.key);
                const val = matched ? String(matched.id) : `type:${opt.key}`;
                return (
                  <option key={opt.key} value={val}>
                    {matched ? `${matched.department_name} (${opt.key})` : opt.label}
                  </option>
                );
              })}
              {extDepts
                .filter((d) => !['exam', 'placement', 'external'].includes(String(d.department_key).toLowerCase()))
                .map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.department_name} ({d.department_key})
                  </option>
                ))}
            </select>

            <input
              type="email"
              placeholder="Add Mail (Official Recipient Email)"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
            />
          </div>

          <textarea
            rows={3}
            placeholder="Prepared referral summary (never include confidential identity unless authorized)..."
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
          />

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleRecordReferral('record_only')}
              style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: '#4f46e5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
            >
              Record Referral in CRL
            </button>
            {selectedDept?.portal_url && (
              <a
                href={selectedDept.portal_url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleRecordReferral('portal_opened')}
                style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--primary, #4f46e5)', color: 'var(--primary-text, #3730a3)', fontWeight: 600, textDecoration: 'none' }}
              >
                Open Official Portal
              </a>
            )}
            {effectiveEmail && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleRecordReferral('send_email')}
                style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--info, #0284c7)', background: 'var(--info-bg, #e0f2fe)', color: 'var(--info-text, #0369a1)', fontWeight: 600, cursor: 'pointer' }}
              >
                Record &amp; Send Real Email ({effectiveEmail})
              </button>
            )}
          </div>
          {feedback && <small style={{ color: 'var(--primary-text, #3730a3)' }}>{feedback}</small>}
        </div>
      )}
    </div>
  );
}

export function ReopenDisputePanel({ complaint, role, onUpdated }) {
  const numericId = complaint?.numericId || (Number.isInteger(Number(complaint?.id)) ? Number(complaint.id) : null);
  const [cycles, setCycles] = useState([]);
  const [inspectionResult, setInspectionResult] = useState('confirmed_unresolved');
  const [explanation, setExplanation] = useState('');
  const [evidenceSummary, setEvidenceSummary] = useState('');
  const [adminDecision, setAdminDecision] = useState('continue_workflow');
  const [closureReason, setClosureReason] = useState('');
  const [feedback, setFeedback] = useState('');

  const load = useCallback(async () => {
    if (!numericId) return;
    const list = await listReopenCycles(numericId).catch(() => []);
    setCycles(list);
  }, [numericId]);

  useEffect(() => {
    load();
  }, [load]);

  const latestCycle = cycles[cycles.length - 1] || null;
  const normRole = String(role || '').toLowerCase();
  const isFaculty = normRole === 'faculty' || normRole === 'staff';
  const isFacultyAdmin = normRole === 'faculty admin';

  if (cycles.length === 0) return null;

  const handleFacultyInspection = async (e) => {
    e.preventDefault();
    setFeedback('');
    try {
      await submitFacultyReopenInspection(numericId, {
        inspection_result: inspectionResult,
        explanation: explanation.trim(),
        evidence_summary: evidenceSummary.trim(),
      });
      setExplanation('');
      setEvidenceSummary('');
      setFeedback('Inspection verification submitted to Faculty Admin.');
      await load();
      onUpdated?.();
    } catch (err) {
      setFeedback(err?.message || 'Failed to submit inspection.');
    }
  };

  const handleAdminDecision = async (e) => {
    e.preventDefault();
    setFeedback('');
    try {
      await submitAdminDisputeDecision(numericId, {
        decision: adminDecision,
        closure_reason: closureReason.trim(),
      });
      setClosureReason('');
      setFeedback('Administrative reopening decision recorded.');
      await load();
      onUpdated?.();
    } catch (err) {
      setFeedback(err?.message || 'Failed to record decision.');
    }
  };

  return (
    <div style={cardStyle}>
      <strong style={{ fontSize: '15px', color: 'var(--text, #0f172a)' }}>Reopening &amp; Dispute Verification Cycles</strong>
      {cycles.map((c) => (
        <div key={c.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--warning-bg, #fff7ed)', border: '1px solid var(--warning, #fed7aa)', fontSize: '13px', display: 'grid', gap: '4px' }}>
          <div><strong>Cycle #{c.cycle_number}</strong> · Reopened by {c.reopened_by_name || 'Reporter'}</div>
          <div><strong>Reason:</strong> {c.reopen_reason}</div>
          <div><strong>Faculty Inspection:</strong> {c.faculty_inspection_result} {c.faculty_explanation ? `— ${c.faculty_explanation}` : ''}</div>
          <div><strong>Faculty Admin Decision:</strong> {c.admin_decision} {c.admin_closure_reason ? `— ${c.admin_closure_reason}` : ''}</div>
        </div>
      ))}

      {isFaculty && latestCycle?.admin_decision === 'pending' && (
        <form onSubmit={handleFacultyInspection} style={{ display: 'grid', gap: '8px', paddingTop: '6px', borderTop: '1px solid #e2e8f0' }}>
          <select value={inspectionResult} onChange={(e) => setInspectionResult(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
            <option value="confirmed_unresolved">Confirmed Unresolved (Reopening is Genuine)</option>
            <option value="already_resolved_not_genuine">Already Resolved (Dispute Not Genuine)</option>
          </select>
          <textarea rows={2} required minLength={10} placeholder="Inspection explanation (min 10 chars)..." value={explanation} onChange={(e) => setExplanation(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <input type="text" placeholder="Supporting evidence summary (optional)" value={evidenceSummary} onChange={(e) => setEvidenceSummary(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <button type="submit" style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: '#4f46e5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
            Submit Faculty Inspection Findings
          </button>
        </form>
      )}

      {isFacultyAdmin && latestCycle?.admin_decision === 'pending' && latestCycle?.faculty_inspection_result !== 'pending' && (
        <form onSubmit={handleAdminDecision} style={{ display: 'grid', gap: '8px', paddingTop: '6px', borderTop: '1px solid #e2e8f0' }}>
          <select value={adminDecision} onChange={(e) => setAdminDecision(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
            <option value="continue_workflow">Continue Reopening Workflow</option>
            {latestCycle.faculty_inspection_result === 'already_resolved_not_genuine' && (
              <option value="closed_false_dispute">Close False Dispute (Evidence Verified)</option>
            )}
          </select>
          <textarea rows={2} required minLength={10} placeholder="Mandatory Faculty Admin decision/closure reason (min 10 chars)..." value={closureReason} onChange={(e) => setClosureReason(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <button type="submit" style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: '#0f172a', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
            Record Final Faculty Admin Decision
          </button>
        </form>
      )}

      {feedback && <small style={{ color: '#3730a3' }}>{feedback}</small>}
    </div>
  );
}

export function DelayJustificationPanel({ complaint, isHod = false, onUpdated }) {
  const numericId = complaint?.numericId || (Number.isInteger(Number(complaint?.id)) ? Number(complaint.id) : null);
  const [items, setItems] = useState([]);
  const [reason, setReason] = useState('');
  const [progress, setProgress] = useState('');
  const [remaining, setRemaining] = useState('');
  const [revisedDate, setRevisedDate] = useState('');
  const [evidence, setEvidence] = useState('');
  const [feedback, setFeedback] = useState('');

  const load = useCallback(async () => {
    if (!numericId) return;
    const list = await listDelayJustifications(numericId).catch(() => []);
    setItems(list);
  }, [numericId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!isHod && items.length === 0) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback('');
    try {
      await submitDelayJustification(numericId, {
        delay_reason: reason.trim(),
        current_progress: progress.trim(),
        remaining_work: remaining.trim(),
        revised_expected_date: revisedDate,
        evidence_notes: evidence.trim(),
      });
      setReason('');
      setProgress('');
      setRemaining('');
      setRevisedDate('');
      setEvidence('');
      setFeedback('Delay justification recorded and reporter/oversight notified.');
      await load();
      onUpdated?.();
    } catch (err) {
      setFeedback(err?.message || 'Failed to submit delay justification.');
    }
  };

  return (
    <div style={cardStyle}>
      <strong style={{ fontSize: '15px', color: 'var(--text, #0f172a)' }}>Deadline Delay Justifications</strong>
      {items.map((j) => (
        <div key={j.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--danger-bg, #fef2f2)', border: '1px solid var(--danger, #fecaca)', fontSize: '13px', display: 'grid', gap: '4px' }}>
          <div><strong>Reason:</strong> {j.delay_reason}</div>
          <div><strong>Current Progress:</strong> {j.current_progress} · <strong>Remaining:</strong> {j.remaining_work}</div>
          <div><strong>Revised Expected Date:</strong> {new Date(j.revised_expected_date).toLocaleDateString()} (Submitted by {j.submitted_by_name || 'HOD'})</div>
        </div>
      ))}

      {isHod && (
        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '8px', paddingTop: '6px', borderTop: '1px solid #e2e8f0' }}>
          <input required minLength={5} placeholder="Reason for delay..." value={reason} onChange={(e) => setReason(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <input required minLength={5} placeholder="Current progress..." value={progress} onChange={(e) => setProgress(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <input required minLength={5} placeholder="Remaining work..." value={remaining} onChange={(e) => setRemaining(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <input required type="date" value={revisedDate} onChange={(e) => setRevisedDate(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <input placeholder="Supporting evidence notes (optional)" value={evidence} onChange={(e) => setEvidence(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <button type="submit" style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: '#b91c1c', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
            Submit Delay Justification
          </button>
        </form>
      )}
      {feedback && <small style={{ color: '#3730a3' }}>{feedback}</small>}
    </div>
  );
}

export function RepeatedClustersWidget() {
  const [clusters, setClusters] = useState([]);

  useEffect(() => {
    listComplaintClusters().then(setClusters).catch(() => setClusters([]));
  }, []);

  if (clusters.length === 0) return null;

  return (
    <div style={cardStyle}>
      <strong style={{ fontSize: '15px', color: 'var(--text, #0f172a)' }}>Repeated Complaint Clusters &amp; Dynamic Priority</strong>
      <div style={{ display: 'grid', gap: '8px' }}>
        {clusters.slice(0, 6).map((c) => (
          <div key={c.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--warning-bg, #fffbeb)', border: '1px solid var(--warning, #fde68a)', fontSize: '13px' }}>
            <div>
              <strong>{c.common_location || 'Campus Location'}</strong> · {c.category_name || 'General'} ({c.department_name || 'Unassigned'})
            </div>
            <div>
              <strong>{c.unique_reporter_count}</strong> independent reports ({c.report_count} total) · Priority: <strong>{String(c.current_priority || '').toUpperCase()}</strong>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function UnifiedReportingPanel() {
  const [period, setPeriod] = useState('monthly');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getUnifiedReport({
        period,
        ...(period === 'custom' ? { date_from: dateFrom, date_to: dateTo } : {}),
      });
      setReport(data);
    } catch {
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [period, dateFrom, dateTo]);

  useEffect(() => {
    if (period !== 'custom' || (dateFrom && dateTo)) {
      load();
    }
  }, [load, period, dateFrom, dateTo]);

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <strong style={{ fontSize: '16px', color: 'var(--text, #0f172a)' }}>Dynamic Institutional Reports ({report?.periodLabel || period})</strong>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <select value={period} onChange={(e) => setPeriod(e.target.value)} style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
            <option value="daily">Daily Report</option>
            <option value="monthly">Monthly Report</option>
            <option value="yearly">Yearly Report</option>
            <option value="custom">Custom Range</option>
          </select>
          {period === 'custom' && (
            <>
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={{ padding: '7px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={{ padding: '7px', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
            </>
          )}
          <button
            type="button"
            onClick={() => downloadUnifiedCsvReport({ period, date_from: dateFrom, date_to: dateTo })}
            style={{ padding: '7px 12px', borderRadius: '8px', border: '1px solid var(--primary, #4f46e5)', background: 'var(--primary-soft, #eef2ff)', color: 'var(--primary-text, #3730a3)', fontWeight: 600, cursor: 'pointer' }}
          >
            Download CSV / Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            style={{ padding: '7px 12px', borderRadius: '8px', border: 'none', background: '#0f172a', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
          >
            Print / PDF
          </button>
        </div>
      </div>

      {loading && <div className="crl-skeleton" style={{ height: '90px' }} />}

      {report?.summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', fontSize: '13px' }}>
          {[
            ['Total Received', report.summary.total_complaints],
            ['Resolved / Closed', report.summary.resolved_complaints],
            ['Pending', report.summary.pending_complaints],
            ['In Progress', report.summary.in_progress_complaints],
            ['Awaiting Verification', report.summary.awaiting_verification_complaints],
            ['Forwarded to Mgmt', report.summary.forwarded_to_management],
            ['Assigned to Faculty', report.summary.assigned_to_faculty],
            ['Reopened', report.summary.reopened_complaints],
            ['Overdue', report.summary.overdue_complaints],
            ['Repeated Groups', report.summary.repeated_issue_groups],
          ].map(([label, val]) => (
            <div key={label} style={{ padding: '10px', borderRadius: '10px', background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
              <span style={{ color: 'var(--text-muted, #64748b)', display: 'block' }}>{label}</span>
              <strong style={{ fontSize: '18px', color: 'var(--text, #0f172a)' }}>{val}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
