import './IssueForm.css';
import { useState, useEffect, useContext } from 'react';
import {
  MapPin,
  Tag,
  AlertCircle,
  Upload,
  ShieldCheck,
  Send,
  X,
} from 'lucide-react';
import { ComplaintContext } from '../../context/complaintContext';

function IssueForm({ onSubmit, submitButtonText = 'Submit Issue' }) {
  const complaintCtx = useContext(ComplaintContext);
  const contextCategories = complaintCtx?.categories || [];
  const categoriesLoading = Boolean(complaintCtx?.categoriesLoading);
  const categoriesError = complaintCtx?.categoriesError || null;
  const categoriesLoaded = Boolean(complaintCtx?.categoriesLoaded);
  const fetchCategories = complaintCtx?.fetchCategories;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [isConfidential, setIsConfidential] = useState(false);
  const [files, setFiles] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (typeof fetchCategories === 'function' && !categoriesLoaded && !categoriesLoading && !categoriesError) {
      fetchCategories().catch(() => {});
    }
  }, [fetchCategories, categoriesLoaded, categoriesLoading, categoriesError]);

  const categoryOptions = contextCategories.map((c) => ({
    id: c.id,
    name: c.category_name,
  }));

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
  const handleSubmit = async (e) => {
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

    if (title.trim().length < 5) {
      alert('Title must be at least 5 characters.');
      return;
    }

    if (description.trim().length < 10) {
      alert('Description must be at least 10 characters.');
      return;
    }

    const selectedCategory = categoryOptions.find((cat) => String(cat.id) === String(category));

    const issueData = {
      title: title.trim(),
      description: description.trim(),
      category: selectedCategory ? selectedCategory.name : category,
      category_id: Number(category),
      location: location.trim(),
      priority,
      isConfidential,
      files,
    };

    if (onSubmit) {
      setIsSubmitting(true);
      try {
        await onSubmit(issueData);
        // Reset form inputs after successful submission
        setTitle('');
        setDescription('');
        setCategory('');
        setLocation('');
        setPriority('Medium');
        setIsConfidential(false);
        setFiles([]);
      } finally {
        setIsSubmitting(false);
      }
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
              disabled={categoriesLoading || Boolean(categoriesError) || (categoriesLoaded && categoryOptions.length === 0)}
              required
            >
              {categoriesLoading ? (
                <option value="">Loading categories...</option>
              ) : categoriesError ? (
                <option value="">Unable to load categories</option>
              ) : categoriesLoaded && categoryOptions.length === 0 ? (
                <option value="">No active categories available</option>
              ) : (
                <>
                  <option value="">Select a category</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat.id} value={String(cat.id)}>
                      {cat.name}
                    </option>
                  ))}
                </>
              )}
            </select>

            {categoriesError && (
              <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '12px' }}>
                <span>{categoriesError}</span>
                {typeof fetchCategories === 'function' && (
                  <button
                    type="button"
                    onClick={() => fetchCategories().catch(() => {})}
                    style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #fca5a5', background: '#ffffff', color: '#b91c1c', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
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

          <button
            type="submit"
            className="complaint-submit-btn"
            disabled={isSubmitting}
          >
            <Send size={17} />
            {isSubmitting ? 'Submitting...' : submitButtonText}
          </button>

        </div>

      </form>
    </div>
  );
}

export default IssueForm;
