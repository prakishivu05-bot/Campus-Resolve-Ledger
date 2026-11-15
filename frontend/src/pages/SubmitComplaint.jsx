import {
  ArrowLeft,
  FileText,
} from 'lucide-react';

import IssueForm from '../components/issues/IssueForm';
import { useComplaints } from '../context/useComplaints';

import './SubmitComplaint.css';

function SubmitComplaint() {

  const { addComplaint } = useComplaints();

  // Handle complaint submission
  const handleIssueSubmit = (issueData) => {

    // Convert uploaded files into filenames
    // File objects themselves should not be stored in localStorage.
    const attachmentNames = issueData.files.map(
      (file) => file.name
    );

    // Prepare complaint in the format expected by Admin
    const complaintData = {

      title: issueData.title,

      description: issueData.description,

      student: 'Amulya K A',

      usn: '1BI23CS111',

      department: 'CSE',

      category: issueData.category,

      priority: issueData.priority,

      location: issueData.location,

      date: new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),

      attachment: attachmentNames.length > 0
        ? attachmentNames.join(', ')
        : 'No attachment',

      attachments: attachmentNames,

      isConfidential: issueData.isConfidential,

      submitterRole: 'Student',

      submitterId: '1BI23CS111',

    };

    // Add complaint to centralized context
    const newComplaint = addComplaint(complaintData);

    alert(
      `Complaint submitted successfully!\n\nYour Complaint ID: ${newComplaint.id}\n\nYou can track its progress under My Complaints.`
    );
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