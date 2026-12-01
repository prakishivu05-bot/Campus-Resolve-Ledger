import {
  MapPin,
  CalendarDays,
  Building2,
  Clock,
  Eye,
  FileText,
} from 'lucide-react';

import './IssueCard.css';

function IssueCard({ issue, onViewDetails }) {

  const getStatusClass = (status) => {
    if (!status) return '';
    const s = String(status).toLowerCase();
    if (s.includes('pending') || s.includes('submitted') || s.includes('review')) return 'issue-status-pending';
    if (s.includes('progress') || s.includes('assigned') || s.includes('verification') || s.includes('reopen')) return 'issue-status-progress';
    if (s.includes('resolved') || s.includes('closed')) return 'issue-status-resolved';
    if (s.includes('reject')) return 'issue-status-rejected';

    return '';
  };

  const getPriorityClass = (priority) => {
    return `issue-priority-${priority?.toLowerCase() || 'medium'}`;
  };

  return (
    <div className="shared-issue-card">

      {/* Card Header */}
      <div className="shared-issue-card-top">

        <div className="shared-issue-main-info">

          <span className="shared-issue-id">
            {issue.id || 'ID not assigned'}
          </span>

          <h3>{issue.title}</h3>

          <span className="shared-issue-category">
            {issue.category}
          </span>

        </div>

        <div className="shared-issue-badges">

          <span className={`shared-issue-status ${getStatusClass(issue.status)}`}>
            {issue.status}
          </span>

          <span className={`shared-issue-priority ${getPriorityClass(issue.priority)}`}>
            {issue.priority || 'Medium'} Priority
          </span>

        </div>

      </div>

      {/* Issue Information */}
      <div className="shared-issue-details">

        <div>
          <MapPin size={16} />
          <span>{issue.location || 'Location not specified'}</span>
        </div>

        <div>
          <CalendarDays size={16} />
          <span>
            Submitted: {issue.submittedDate || issue.date || 'Not available'}
          </span>
        </div>

        <div>
          <Building2 size={16} />
          <span>
            {issue.assignedDepartment || issue.assignedTo || 'Not assigned yet'}
          </span>
        </div>

        <div>
          <Clock size={16} />
          <span>
            Deadline: {issue.deadline || 'Not assigned yet'}
          </span>
        </div>

      </div>

      {/* Card Footer */}
      <div className="shared-issue-card-bottom">

        <div className="shared-issue-reference">
          <FileText size={15} />
          <span>{issue.category || 'General Issue'}</span>
        </div>

        <button
          type="button"
          className="shared-issue-view-btn"
          onClick={() => onViewDetails?.(issue)}
        >
          <Eye size={16} />
          View Details
        </button>

      </div>

    </div>
  );
}

export default IssueCard;