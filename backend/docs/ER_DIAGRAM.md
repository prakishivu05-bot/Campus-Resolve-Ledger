# Campus Resolve Ledger – Entity Relationship (ER) Diagram

This diagram represents the complete 16-table relational architecture designed for the Campus Resolve Ledger database in MySQL 8.

```mermaid
erDiagram
    ROLES {
        int id PK
        string role_name UK
        string description
        timestamp created_at
    }

    DEPARTMENTS {
        int id PK
        string department_name UK
        string description
        int department_head_id FK
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    USERS {
        int id PK
        string full_name
        string email UK
        string password_hash
        int role_id FK
        int department_id FK
        string student_identifier
        string phone
        boolean is_active
        timestamp email_verified_at
        timestamp created_at
        timestamp updated_at
    }

    CATEGORIES {
        int id PK
        string category_name UK
        string description
        boolean is_active
        timestamp created_at
    }

    COMPLAINTS {
        int id PK
        string complaint_code UK
        int student_id FK
        int category_id FK
        int department_id FK
        string title
        string description
        string location
        string severity
        decimal priority_score
        string priority_level
        string status
        timestamp created_at
        timestamp updated_at
        timestamp closed_at
    }

    COMPLAINT_ASSIGNMENTS {
        int id PK
        int complaint_id FK
        int assigned_to FK
        int assigned_by FK
        int department_id FK
        string assignment_notes
        timestamp assigned_at
        timestamp unassigned_at
    }

    COMMITMENTS {
        int id PK
        int complaint_id FK
        int responsible_user_id FK
        int responsible_department_id FK
        int created_by FK
        string required_action
        string expected_outcome
        datetime original_deadline
        datetime current_deadline
        string status
        timestamp created_at
        timestamp updated_at
        timestamp fulfilled_at
    }

    DEADLINE_EXTENSIONS {
        int id PK
        int commitment_id FK
        datetime previous_deadline
        datetime requested_deadline
        string reason
        int requested_by FK
        int approved_by FK
        string approval_status
        string approval_remarks
        timestamp requested_at
        timestamp reviewed_at
    }

    RESOLUTIONS {
        int id PK
        int complaint_id FK
        int commitment_id FK
        int submitted_by FK
        string resolution_description
        timestamp submitted_at
        string status
    }

    ATTACHMENTS {
        int id PK
        int complaint_id FK
        int resolution_id FK
        int uploaded_by FK
        string original_filename
        string stored_filename
        string mime_type
        bigint file_size
        string storage_path
        timestamp uploaded_at
    }

    RESOLUTION_VERIFICATIONS {
        int id PK
        int resolution_id FK
        int verified_by FK
        string verification_status
        string remarks
        timestamp verified_at
    }

    ESCALATIONS {
        int id PK
        int commitment_id FK
        int complaint_id FK
        int escalated_to FK
        int escalated_by FK
        int escalation_level
        string reason
        string status
        timestamp created_at
        timestamp resolved_at
    }

    NOTIFICATIONS {
        int id PK
        int recipient_user_id FK
        int complaint_id FK
        int commitment_id FK
        string notification_type
        string title
        string message
        boolean is_read
        timestamp created_at
        timestamp read_at
    }

    AUDIT_LOGS {
        int id PK
        int actor_user_id FK
        string entity_type
        int entity_id
        string action
        json old_values
        json new_values
        string ip_address
        timestamp created_at
    }

    DUPLICATE_REVIEWS {
        int id PK
        int complaint_id FK
        int potential_duplicate_id FK
        decimal similarity_score
        string review_status
        int reviewed_by FK
        string review_notes
        timestamp created_at
        timestamp reviewed_at
    }

    COMPLAINT_STATUS_HISTORY {
        int id PK
        int complaint_id FK
        string previous_status
        string new_status
        int changed_by FK
        string remarks
        timestamp changed_at
    }

    ROLES ||--o{ USERS : "assigned_to"
    DEPARTMENTS ||--o{ USERS : "member_of"
    USERS ||--o| DEPARTMENTS : "heads"

    USERS ||--o{ COMPLAINTS : "files"
    CATEGORIES ||--o{ COMPLAINTS : "classifies"
    DEPARTMENTS ||--o{ COMPLAINTS : "assigned_to"

    COMPLAINTS ||--o{ COMPLAINT_ASSIGNMENTS : "has_history"
    USERS ||--o{ COMPLAINT_ASSIGNMENTS : "assigned_officer"
    USERS ||--o{ COMPLAINT_ASSIGNMENTS : "delegating_officer"
    DEPARTMENTS ||--o{ COMPLAINT_ASSIGNMENTS : "responsible_dept"

    COMPLAINTS ||--o{ COMMITMENTS : "binds_commitment"
    USERS ||--o{ COMMITMENTS : "assignee"
    DEPARTMENTS ||--o{ COMMITMENTS : "department_pledge"
    USERS ||--o{ COMMITMENTS : "recorded_by"

    COMMITMENTS ||--o{ DEADLINE_EXTENSIONS : "requests_extension"
    USERS ||--o{ DEADLINE_EXTENSIONS : "requested_by"
    USERS ||--o{ DEADLINE_EXTENSIONS : "approved_by"

    COMPLAINTS ||--o{ RESOLUTIONS : "submitted_for"
    COMMITMENTS ||--o{ RESOLUTIONS : "fulfills"
    USERS ||--o{ RESOLUTIONS : "resolved_by"

    RESOLUTIONS ||--o{ RESOLUTION_VERIFICATIONS : "undergoes_verification"
    USERS ||--o{ RESOLUTION_VERIFICATIONS : "verified_by"

    COMPLAINTS ||--o{ ATTACHMENTS : "complaint_evidence"
    RESOLUTIONS ||--o{ ATTACHMENTS : "resolution_evidence"
    USERS ||--o{ ATTACHMENTS : "uploaded_by"

    COMMITMENTS ||--o{ ESCALATIONS : "escalates_commitment"
    COMPLAINTS ||--o{ ESCALATIONS : "escalates_complaint"
    USERS ||--o{ ESCALATIONS : "escalated_to"
    USERS ||--o{ ESCALATIONS : "escalated_by"

    USERS ||--o{ NOTIFICATIONS : "receives"
    COMPLAINTS ||--o{ NOTIFICATIONS : "references_complaint"
    COMMITMENTS ||--o{ NOTIFICATIONS : "references_commitment"

    USERS ||--o{ AUDIT_LOGS : "audited_actor"

    COMPLAINTS ||--o{ DUPLICATE_REVIEWS : "source_complaint"
    COMPLAINTS ||--o{ DUPLICATE_REVIEWS : "duplicate_candidate"
    USERS ||--o{ DUPLICATE_REVIEWS : "reviewed_by"

    COMPLAINTS ||--o{ COMPLAINT_STATUS_HISTORY : "tracks_transitions"
    USERS ||--o{ COMPLAINT_STATUS_HISTORY : "changed_by"
```

---

### Integrity Constraints & Trigger Highlights

1. **Exclusive Attachment Association (XOR)**:
   - Enforced by `chk_attachments_exactly_one_parent`:
     `((complaint_id IS NOT NULL AND resolution_id IS NULL) OR (complaint_id IS NULL AND resolution_id IS NOT NULL))`
   - Every file attachment belongs strictly to either a complaint or a resolution proof, never both simultaneously and never detached.

2. **Commitment Deadline Immutability**:
   - `commitments.original_deadline` is safeguarded by the `trg_commitments_prevent_original_deadline_update` trigger on `BEFORE UPDATE`.
   - `commitments.current_deadline` remains adjustable via approved `deadline_extensions`.

3. **MySQL Version Requirement**:
   - Requires **MySQL 8.0.16 or later** for engine-level enforcement of table `CHECK` constraints.
