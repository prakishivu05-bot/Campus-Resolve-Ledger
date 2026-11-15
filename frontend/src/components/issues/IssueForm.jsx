import './IssueForm.css';
import { useState } from 'react';
import {
  MapPin,
  Tag,
  AlertCircle,
  Upload,
  ShieldCheck,
  Send,
  X,
} from 'lucide-react';

function IssueForm({ onSubmit, submitButtonText = 'Submit Issue' }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [isConfidential, setIsConfidential] = useState(false);
  const [files, setFiles] = useState([]);

  // Handle file selection
  const handleFileChange = (e) => {
    const selectedFiles = Array.from(e.target.files);

    setFiles((previousFiles) => [
      ...previousFiles,
      ...selectedFiles,
    ]);

    e.target.value = '';
  };

  // Remove selected file
  const removeFile = (index) => {
    setFiles((previousFiles) =>
      previousFiles.filter((_, i) => i !== index)
    );
  };

  // Handle form submission
  const handleSubmit = (e) => {
    e.preventDefault();

    if (
      !title.trim() ||
      !description.trim() ||
      !category ||
      !location.trim()
    ) {
      alert('Please fill in all required fields.');
      return;
    }

    const issueData = {
      title: title.trim(),
      description: description.trim(),
      category,
      location: location.trim(),
      priority,
      isConfidential,
      files,
    };

    if (onSubmit) {
      onSubmit(issueData);
    } else {
      alert('Issue submitted successfully!');
    }
  };

  return (
    <div className="complaint-form-card">

      {/* Form Heading */}
      <div className="complaint-form-title">
        <h2>Issue Details</h2>
        <p>Fields marked with * are mandatory.</p>
      </div>

      <form onSubmit={handleSubmit}>

        {/* Issue Title */}
        <div className="complaint-field">
          <label>
            Issue Title <span>*</span>
          </label>

          <input
            type="text"
            placeholder="Briefly describe your issue"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={100}
            required
          />

          <small>{title.length}/100 characters</small>
        </div>

        {/* Issue Description */}
        <div className="complaint-field">
          <label>
            Issue Description <span>*</span>
          </label>

          <textarea
            placeholder="Explain the issue in detail. Include when it started and how it affects you..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows="5"
            maxLength={1000}
            required
          />

          <small>{description.length}/1000 characters</small>
        </div>

        {/* Category and Location */}
        <div className="complaint-form-row">

          <div className="complaint-field">
            <label>
              <Tag size={16} />
              Issue Category <span>*</span>
            </label>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              required
            >
              <option value="">Select a category</option>
              <option value="Infrastructure">Infrastructure</option>
              <option value="Facilities">Facilities</option>
              <option value="Academics">Academics</option>
              <option value="IT Support">IT Support</option>
              <option value="Hostel">Hostel</option>
              <option value="Library">Library</option>
              <option value="Cleanliness">Cleanliness</option>
              <option value="Electrical">Electrical</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div className="complaint-field">
            <label>
              <MapPin size={16} />
              Location of Issue <span>*</span>
            </label>

            <input
              type="text"
              placeholder="Example: Block A, Room 204"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              required
            />
          </div>

        </div>

        {/* Priority */}
        <div className="complaint-field">
          <label>
            <AlertCircle size={16} />
            Priority Level
          </label>

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="Low">Low - Can wait</option>
            <option value="Medium">Medium - Needs attention</option>
            <option value="High">High - Requires urgent attention</option>
          </select>
        </div>

        {/* File Upload */}
        <div className="complaint-field">
          <label>Supporting Photographs / Documents</label>

          <div className="complaint-upload-box">
            <input
              type="file"
              id="issue-files"
              accept="image/*,.pdf"
              multiple
              onChange={handleFileChange}
            />

            <label htmlFor="issue-files">
              <Upload size={25} />
              <strong>Click to upload files</strong>
              <span>Images or PDF documents</span>
            </label>
          </div>

          {/* Selected Files */}
          {files.length > 0 && (
            <div className="complaint-file-list">
              {files.map((file, index) => (
                <div
                  className="complaint-file-item"
                  key={`${file.name}-${index}`}
                >
                  <span>{file.name}</span>

                  <button
                    type="button"
                    onClick={() => removeFile(index)}
                    aria-label="Remove file"
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Confidentiality */}
        <div className="complaint-confidential">

          <div className="confidential-icon">
            <ShieldCheck size={23} />
          </div>

          <div className="confidential-content">
            <h3>Confidential Issue</h3>

            <p>
              Request restricted access to your identity.
              Authorized staff may still need your details
              to investigate the issue.
            </p>
          </div>

          <label className="confidential-toggle">
            <input
              type="checkbox"
              checked={isConfidential}
              onChange={(e) =>
                setIsConfidential(e.target.checked)
              }
            />

            <span></span>
          </label>

        </div>

        {/* Submit Button */}
        <div className="complaint-submit-section">

          <p>Please review your issue before submitting.</p>

          <button type="submit" className="complaint-submit-btn">
            <Send size={17} />
            {submitButtonText}
          </button>

        </div>

      </form>
    </div>
  );
}

export default IssueForm;
