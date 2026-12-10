import { useState } from 'react';
import {
  ArrowLeft,
  FileText,
} from 'lucide-react';

import IssueForm from '../components/issues/IssueForm';
import { useComplaints } from '../context/useComplaints';

import './SubmitComplaint.css';

function SubmitComplaint({ onSuccess }) {
  const { addComplaint } = useComplaints();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Handle genuine backend complaint submission
  const handleIssueSubmit = async (issueData) => {
    setSubmitting(true);
    setErrorMessage('');

    try {
      // addComplaint strictly extracts and maps backend-authorized fields
      const newComplaint = await addComplaint(issueData);

      const deadlineNote =
        newComplaint?.deadline && newComplaint.deadline !== 'Not assigned yet'
          ? `\nAI-Assigned Deadline: ${newComplaint.deadline}`
          : '';
      alert(
        `Complaint submitted successfully!\n\nYour Complaint ID: ${newComplaint.complaint_code || newComplaint.id}${deadlineNote}\n\nYou can track its progress under My Complaints.`
      );

      if (typeof onSuccess === 'function') {
        onSuccess(newComplaint);
      }
    } catch (err) {
      const msg = err.message || 'Failed to submit complaint. Please check your network and try again.';
      setErrorMessage(msg);
      alert(`Submission failed:\n\n${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="submit-complaint-page">

      {/* Page Header */}
      <div className="complaint-page-header">

        <a
          href="/student-dashboard"
          className="complaint-back"
        >
          <ArrowLeft size={18} />
          Back to Dashboard
        </a>

        <div className="complaint-heading">

          <div className="complaint-heading-icon">
            <FileText size={25} />
          </div>

          <div>
            <h1>Submit an Issue</h1>

            <p>
              Tell us about the issue. Your feedback helps us
              improve the campus.
            </p>
          </div>

        </div>

      </div>

      {/* Reusable Issue Form */}
      <IssueForm
        onSubmit={handleIssueSubmit}
        submitButtonText="Submit Issue"
      />

    </div>
  );
}

export default SubmitComplaint;