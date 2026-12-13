import './IssueForm.css';
import { useState, useEffect, useContext, useRef, useCallback } from 'react';
import {
  MapPin,
  Tag,
  AlertCircle,
  Upload,
  ShieldCheck,
  Send,
  X,
  Sparkles,
  Mic,
  MicOff,
  CalendarDays,
} from 'lucide-react';
import { ComplaintContext } from '../../context/complaintContext';
import { detectRelatedDraft, formatDuplicateNotice } from '../../utils/duplicate-api';
import { classifyComplaintDraft, formatAiErrorMessage } from '../../utils/ai-api';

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
  const [isConfidential, setIsConfidential] = useState(false);
  const [files, setFiles] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [relatedResult, setRelatedResult] = useState(null);
  const [checkingRelated, setCheckingRelated] = useState(false);
  const [aiIntake, setAiIntake] = useState(null);
  const [aiIntakeLoading, setAiIntakeLoading] = useState(false);
  const [aiIntakeError, setAiIntakeError] = useState('');
  const [aiAssignedPriority, setAiAssignedPriority] = useState('');
  const [aiAssignedDeadline, setAiAssignedDeadline] = useState('');
  const [aiDeadlineReason, setAiDeadlineReason] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const computeLocalDeadlinePreview = useCallback((t, d) => {
    const text = `${t} ${d}`;
    let priorityLevel = 'Medium';
    let days = 5;
    if (
      /\b(fire|smoke|spark|short circuit|electrocution|gas leak|flood|collapse|medical|injury|assault|harassment|ragging|unsafe|hazard|emergency|sewage|water supply|power outage|live wire|broken glass|immediate danger|exam tomorrow)\b/i.test(text)
    ) {
      priorityLevel = 'High';
      days = 1;
    } else if (
      /\b(exam|hostel|wifi down|network down|server down|projector|ac not working|air conditioner|water leak|bathroom|toilet|lock broken|security|cctv|lab equipment|blocked|overflow|drinking water|internet outage|electricity)\b/i.test(text)
    ) {
      priorityLevel = 'High';
      days = 2;
    } else if (
      /\b(paint|repaint|cosmetic|beautification|suggestion|feedback|minor|dust|poster|garden|aesthetic|whenever possible)\b/i.test(text)
    ) {
      priorityLevel = 'Low';
      days = 10;
    }
    const target = new Date();
    target.setDate(target.getDate() + days);
    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, '0');
    const dd = String(target.getDate()).padStart(2, '0');
    return {
      priorityLevel,
      deadlineDate: `${yyyy}-${mm}-${dd}`,
      reason: `Assigned ${days}-day resolution window for ${priorityLevel} priority issue.`
    };
  }, []);

  const runAiAnalysis = useCallback(async (t, d, loc) => {
    setAiIntakeLoading(true);
    setAiIntakeError('');
    try {
      const res = await classifyComplaintDraft({
        title: t,
        description: d,
        ...(loc ? { location: loc } : {})
      });
      const cls = res?.classification || null;
      setAiIntake(cls);
      const fallbackPreview = computeLocalDeadlinePreview(t, d);
      const resolvedPriority = cls?.suggestedPriority || fallbackPreview.priorityLevel;
      const resolvedDeadline = cls?.suggestedDeadlineDate || fallbackPreview.deadlineDate;
      setAiAssignedPriority(resolvedPriority);
      setAiAssignedDeadline(resolvedDeadline);
      setAiDeadlineReason(cls?.deadlineReason || fallbackPreview.reason);
      if (cls?.suggestedCategoryId && !category) {
        setCategory(String(cls.suggestedCategoryId));
      }
    } catch (err) {
      const fallbackPreview = computeLocalDeadlinePreview(t, d);
      setAiIntake(null);
      setAiAssignedPriority(fallbackPreview.priorityLevel);
      setAiAssignedDeadline(fallbackPreview.deadlineDate);
      setAiDeadlineReason(fallbackPreview.reason);
      setAiIntakeError(`${formatAiErrorMessage(err)} Using policy-based AI priority & exact deadline.`);
    } finally {
      setAiIntakeLoading(false);
    }
  }, [category, computeLocalDeadlinePreview]);

  const handleAnalyzeDraft = async () => {
    if (aiIntakeLoading) return;
    const t = title.trim();
    const d = description.trim();
    if (t.length < 3 || d.length < 5) {
      setAiIntakeError('Enter a title (at least 3 chars) and description (at least 5 chars) to analyze.');
      return;
    }
    await runAiAnalysis(t, d, location.trim());
  };

  useEffect(() => {
    const t = title.trim();
    const d = description.trim();
    if (t.length < 5 || d.length < 10) {
      setAiAssignedPriority('');
      setAiAssignedDeadline('');
      setAiDeadlineReason('');
      return undefined;
    }
    const timer = setTimeout(() => {
      runAiAnalysis(t, d, location.trim());
    }, 700);
    return () => clearTimeout(timer);
  }, [title, description, location, runAiAnalysis]);

  useEffect(() => () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore cleanup error
      }
    }
  }, []);

  const toggleVoiceInput = () => {
    if (!speechSupported) {
      setVoiceError('Voice input is not supported in this browser. Please use Chrome or Edge.');
      return;
    }
    setVoiceError('');
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onstart = () => setIsListening(true);
    recognition.onerror = (event) => {
      setVoiceError(`Voice input error: ${event.error || 'microphone unavailable'}`);
      setIsListening(false);
    };
    recognition.onend = () => {
      setIsListening(false);
    };
    recognition.onresult = (event) => {
      let spoken = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        if (event.results[i].isFinal) {
          spoken += `${event.results[i][0].transcript} `;
        }
      }
      const cleanSpoken = spoken.trim();
      if (!cleanSpoken) return;
      setDescription((prev) => (prev ? `${prev.trim()} ${cleanSpoken}`.slice(0, 1000) : cleanSpoken.slice(0, 1000)));
      setTitle((prevTitle) => {
        if (prevTitle.trim()) return prevTitle;
        const firstSentence = cleanSpoken.split(/[.!?]/)[0].trim();
        return firstSentence.slice(0, 80);
      });
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setVoiceError('Unable to start microphone. Please check browser permissions.');
      setIsListening(false);
    }
  };

  useEffect(() => {
    const t = title.trim();
    const d = description.trim();
    if (t.length < 5 || d.length < 10) {
      setRelatedResult(null);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(() => {
      setCheckingRelated(true);
      detectRelatedDraft({
        title: t,
        description: d,
        category_id: category ? Number(category) : null,
        location: location.trim()
      })
        .then((res) => {
          if (active) setRelatedResult(res || null);
        })
        .catch(() => {
          if (active) setRelatedResult(null);
        })
        .finally(() => {
          if (active) setCheckingRelated(false);
        });
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [title, description, category, location]);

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
    const selectedFiles = Array.from(e.target.files || []);
    const allowedExt = /\.(jpe?g|png|webp|pdf)$/i;
    const maxBytes = 10 * 1024 * 1024;
    const validFiles = [];

    for (const f of selectedFiles) {
      if (!allowedExt.test(f.name || '')) {
        alert(`Unsupported file "${f.name}". Allowed types: JPG, PNG, WebP, PDF.`);
        continue;
      }
      if (f.size > maxBytes) {
        alert(`File "${f.name}" exceeds the 10 MB size limit.`);
        continue;
      }
      validFiles.push(f);
    }

    setFiles((previousFiles) => {
      const combined = [...previousFiles, ...validFiles];
      if (combined.length > 5) {
        alert('Maximum 5 evidence files can be attached per complaint.');
        return combined.slice(0, 5);
      }
      return combined;
    });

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
    if (isSubmitting) return;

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

    if (!aiAssignedPriority || !aiAssignedDeadline) {
      alert('Please wait for Resolve AI to assign the Priority and Exact Deadline before submitting.');
      return;
    }

    const selectedCategory = categoryOptions.find((cat) => String(cat.id) === String(category));

    const issueData = {
      title: title.trim(),
      description: description.trim(),
      category: selectedCategory ? selectedCategory.name : category,
      category_id: Number(category),
      location: location.trim(),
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
        setAiAssignedPriority('');
        setAiAssignedDeadline('');
        setAiDeadlineReason('');
        setAiIntake(null);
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

          <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={toggleVoiceInput}
                disabled={isSubmitting}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: isListening ? '1px solid #dc2626' : '1px solid #4f46e5',
                  background: isListening ? '#fee2e2' : '#eef2ff',
                  color: isListening ? '#b91c1c' : '#3730a3',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 600
                }}
              >
                {isListening ? <MicOff size={14} /> : <Mic size={14} />}
                {isListening ? 'Stop Voice Input' : 'Speak Complaint (Voice Input)'}
              </button>

              <button
                type="button"
                onClick={handleAnalyzeDraft}
                disabled={aiIntakeLoading || isSubmitting}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#0f172a',
                  cursor: aiIntakeLoading ? 'wait' : 'pointer',
                  fontSize: '13px',
                  fontWeight: 500
                }}
              >
                <Sparkles size={14} />
                {aiIntakeLoading ? 'Analyzing with Resolve AI...' : 'Analyze Draft with Resolve AI'}
              </button>
            </div>

            {voiceError && (
              <div style={{ padding: '8px 10px', borderRadius: '6px', background: '#fef2f2', color: '#b91c1c', fontSize: '12px' }}>
                {voiceError}
              </div>
            )}

            {aiIntakeError && (
              <div style={{ padding: '8px 10px', borderRadius: '6px', background: '#fef3c7', color: '#92400e', fontSize: '12px' }}>
                {aiIntakeError}
              </div>
            )}

            {aiIntake && (
              <div style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '12px', display: 'grid', gap: '6px' }}>
                <div style={{ fontWeight: 600, color: '#0f172a' }}>
                  Resolve AI Intake Suggestions (Advisory — Review Before Applying)
                </div>
                {aiIntake.shortSummary && <div><strong>Summary:</strong> {aiIntake.shortSummary}</div>}
                {aiIntake.mainIssue && <div><strong>Main Issue:</strong> {aiIntake.mainIssue}</div>}
                <div>
                  <strong>Recommended Category:</strong> {aiIntake.suggestedCategoryName || 'None'} ·{' '}
                  <strong>Department:</strong> {aiIntake.suggestedDepartmentName || 'None'} ·{' '}
                  <strong>Priority:</strong> {aiIntake.suggestedPriority || 'Medium'} ({aiIntake.confidence} confidence)
                </div>
                {aiIntake.missingInformation?.length > 0 && (
                  <div><strong>Missing Details:</strong> {aiIntake.missingInformation.join('; ')}</div>
                )}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {aiIntake.suggestedCategoryId && (
                    <button
                      type="button"
                      onClick={() => setCategory(String(aiIntake.suggestedCategoryId))}
                      style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', cursor: 'pointer', fontSize: '12px' }}
                    >
                      Apply Category ({aiIntake.suggestedCategoryName})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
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

        {/* AI-Assigned Priority & Exact Deadline Date (Auto-Filled & Locked) */}
        <div className="complaint-form-row">
          <div className="complaint-field">
            <label>
              <AlertCircle size={16} />
              Priority Level (Auto-Filled by AI)
            </label>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border, #cbd5e1)', background: 'var(--surface-2, #f8fafc)' }}>
              {['Low', 'Medium', 'High'].map((level) => {
                const checked = aiAssignedPriority === level;
                return (
                  <label
                    key={level}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '13px',
                      fontWeight: checked ? 700 : 500,
                      color: checked ? 'var(--primary-text, #3730a3)' : 'var(--text-muted, #64748b)',
                      cursor: 'not-allowed'
                    }}
                  >
                    <input type="checkbox" checked={checked} readOnly disabled />
                    {level}
                  </label>
                );
              })}
            </div>
            <small>
              {aiIntakeLoading
                ? 'Analyzing priority...'
                : aiAssignedPriority
                  ? `Final AI Priority: ${aiAssignedPriority} (Only Faculty Admin can adjust during review)`
                  : 'Auto-filled after entering title & description.'}
            </small>
          </div>

          <div className="complaint-field">
            <label>
              <CalendarDays size={16} />
              AI-Assigned Deadline Date (Auto-Filled)
            </label>
            <input
              type="date"
              value={aiAssignedDeadline}
              readOnly
              disabled
              aria-label="AI-Assigned Deadline Date"
            />
            <small>
              {aiIntakeLoading
                ? 'Calculating exact deadline...'
                : aiAssignedDeadline
                  ? aiDeadlineReason || `Exact date assigned by Resolve AI: ${aiAssignedDeadline}`
                  : 'Exact deadline date will appear automatically before submission.'}
            </small>
          </div>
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

          <p>
            {checkingRelated
              ? 'Checking for related reports...'
              : !aiAssignedPriority || !aiAssignedDeadline
                ? 'Enter title & description (or use Voice Input) so Resolve AI can assign Priority & Exact Deadline before submitting.'
                : formatDuplicateNotice(relatedResult) || 'Please review your issue before submitting.'}
          </p>

          <button
            type="submit"
            className="complaint-submit-btn"
            disabled={isSubmitting || aiIntakeLoading || !aiAssignedPriority || !aiAssignedDeadline}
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
