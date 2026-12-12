import { useState, useRef, useEffect, Fragment } from 'react';
import { Sparkles, X, Minus, Send, Trash2, RotateCcw, AlertCircle, PlusCircle } from 'lucide-react';
import { useAuth } from '../../context/useAuth';
import ResolveOrb3D from '../three/ResolveOrb3D';
import {
  getResolveAiStatus,
  sendResolveAiChat,
  analyzeComplaintEvidence,
  formatEvidenceAnalysisText,
  formatAiErrorMessage,
  AI_DISCLAIMER
} from '../../utils/ai-api';
import './ResolveAIAssistant.css';

export {
  AI_DISCLAIMER,
  sendResolveAiChat,
  analyzeComplaintEvidence,
  formatEvidenceAnalysisText,
  formatAiErrorMessage
};

function getSuggestedPrompts(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'faculty' || r === 'staff') {
    return [
      'Which assigned complaints are overdue?',
      'Help me draft a resolution description.',
      'Explain commitments and deadline extensions.'
    ];
  }
  if (r === 'faculty admin' || r === 'faculty_admin') {
    return [
      'Explain Faculty Admin verification requirements.',
      'What checks are needed before forwarding to HOD?'
    ];
  }
  if (r === 'hod' || r === 'department head' || r === 'department_head') {
    return [
      'How many complaints are pending in my department?',
      'When should I handle locally vs forward to Management?'
    ];
  }
  if (r === 'management') {
    return [
      'Which complaints are forwarded to Management?',
      'Explain Management decision options.'
    ];
  }
  if (r === 'system admin' || r === 'administrator') {
    return [
      'Summarize institution-wide platform monitoring.',
      'How do privileged account approvals and audit logs work?'
    ];
  }
  return [
    'What is happening with my complaint?',
    'What does awaiting_verification mean?',
    'How do I submit an effective complaint?'
  ];
}

function renderFormattedMessage(text) {
  const raw = String(text || '');
  const parts = raw.split(/(```[\s\S]*?```)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const code = part.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '');
      return (
        <pre key={`code-${idx}`} style={{ background: '#0f172a', color: '#e2e8f0', padding: '8px 10px', borderRadius: '6px', overflowX: 'auto', fontSize: '12px', margin: '6px 0' }}>
          <code>{code}</code>
        </pre>
      );
    }
    const lines = part.split('\n');
    return (
      <Fragment key={`txt-${idx}`}>
        {lines.map((line, lIdx) => {
          const inlineParts = line.split(/(`[^`]+`)/g);
          return (
            <Fragment key={`line-${idx}-${lIdx}`}>
              {inlineParts.map((seg, sIdx) =>
                seg.startsWith('`') && seg.endsWith('`') ? (
                  <code key={`ic-${sIdx}`} style={{ background: 'rgba(15,23,42,0.08)', padding: '1px 4px', borderRadius: '4px', fontSize: '12px' }}>
                    {seg.slice(1, -1)}
                  </code>
                ) : (
                  <Fragment key={`t-${sIdx}`}>{seg}</Fragment>
                )
              )}
              {lIdx < lines.length - 1 && <br />}
            </Fragment>
          );
        })}
      </Fragment>
    );
  });
}

function ResolveAIAssistant({ complaintId = null }) {
  const { user } = useAuth();
  const storageKey = `crl_ai_history_${user?.id || 'guest'}`;

  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [aiStatus, setAiStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastFailedMessage, setLastFailedMessage] = useState('');
  const endRef = useRef(null);

  // Isolate conversation history when authenticated user changes
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      setMessages(saved ? JSON.parse(saved) : []);
    } catch {
      setMessages([]);
    }
    setError(null);
    setLastFailedMessage('');
  }, [storageKey]);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-20)));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages, storageKey]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getResolveAiStatus()
      .then((status) => {
        if (active) setAiStatus(status);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && endRef.current && typeof endRef.current.scrollIntoView === 'function') {
      endRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, loading]);

  const handleSend = async (overrideMessage = null) => {
    if (loading) return;
    const text = String(overrideMessage !== null ? overrideMessage : input).trim();
    if (!text) return;

    const priorHistory = messages.map((m) => ({
      role: m.sender === 'user' ? 'user' : 'assistant',
      content: m.text
    }));

    setError(null);
    setLastFailedMessage('');
    if (overrideMessage === null) {
      setInput('');
    }
    if (!lastFailedMessage || overrideMessage === null) {
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, sender: 'user', text }]);
    }

    setLoading(true);
    try {
      const data = await sendResolveAiChat(text, complaintId, priorHistory);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: data?.reply || 'No response received.',
          role: data?.role
        }
      ]);
    } catch (err) {
      setError(formatAiErrorMessage(err));
      setLastFailedMessage(text);
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    if (loading) return;
    setMessages([]);
    setError(null);
    setLastFailedMessage('');
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
  };

  const handleAnalyzeEvidence = async () => {
    if (loading || !complaintId) return;
    const authorized = window.confirm(
      'Analyze authorized evidence for this complaint? Resolve AI findings are strictly advisory.'
    );
    if (!authorized) return;

    setError(null);
    setLastFailedMessage('');
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'user', text: 'Analyze complaint and resolution evidence.' }
    ]);
    setLoading(true);
    try {
      const analysis = await analyzeComplaintEvidence(complaintId, {
        includeResolutionEvidence: true,
        externalTransmissionAuthorized: true
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: formatEvidenceAnalysisText(analysis)
        }
      ]);
    } catch (err) {
      setError(formatAiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const suggestedPrompts = getSuggestedPrompts(user?.role);

  return (
    <div className="resolve-ai-root">
      {(!isOpen || isMinimized) && (
        <div className="resolve-ai-launcher-wrap">
          <button
            type="button"
            className={`resolve-ai-standing-trigger ${aiStatus?.enabled === false ? 'is-offline' : 'is-online'}`}
            onClick={() => {
              setIsOpen(true);
              setIsMinimized(false);
            }}
            title={aiStatus?.enabled === false ? 'Resolve AI (Offline)' : 'Open Resolve AI Assistant'}
            aria-label={aiStatus?.enabled === false ? 'Open Resolve AI Assistant (currently offline)' : 'Open Resolve AI Assistant'}
          >
            <span
              className={`resolve-ai-status-dot ${aiStatus?.enabled === false ? 'is-offline' : 'is-online'}`}
              aria-hidden="true"
            />
            <ResolveOrb3D
              variant="standing"
              active={!loading}
              unavailable={aiStatus?.enabled === false}
            />
            <span className="resolve-ai-tooltip" role="tooltip">
              {aiStatus?.enabled === false ? 'Resolve AI (Offline)' : 'Ask Resolve AI'}
            </span>
          </button>
        </div>
      )}

      {isOpen && !isMinimized && (
        <section className="resolve-ai-drawer" aria-label="Resolve AI Assistant">
          <header className="resolve-ai-header">
            <div className="resolve-ai-title">
              <ResolveOrb3D size="sm" active={loading} unavailable={aiStatus?.enabled === false} />
              <div>
                <strong>Resolve AI</strong>
                <span>Interactive Assistant</span>
              </div>
            </div>
            <div className="resolve-ai-header-actions">
              {messages.length > 0 && (
                <>
                  <button
                    type="button"
                    className="resolve-ai-icon-btn"
                    onClick={handleClear}
                    title="New conversation"
                    aria-label="New conversation"
                    disabled={loading}
                  >
                    <PlusCircle size={15} />
                  </button>
                  <button
                    type="button"
                    className="resolve-ai-icon-btn"
                    onClick={handleClear}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    disabled={loading}
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              )}
              <button
                type="button"
                className="resolve-ai-icon-btn"
                onClick={() => setIsMinimized(true)}
                title="Minimize Resolve AI"
                aria-label="Minimize Resolve AI"
              >
                <Minus size={16} />
              </button>
              <button
                type="button"
                className="resolve-ai-icon-btn"
                onClick={() => {
                  setIsOpen(false);
                  setIsMinimized(false);
                }}
                title="Close Resolve AI"
                aria-label="Close Resolve AI"
              >
                <X size={17} />
              </button>
            </div>
          </header>

          <div className="resolve-ai-disclaimer">
            {AI_DISCLAIMER}
            {complaintId && (
              <button
                type="button"
                className="resolve-ai-retry-btn"
                onClick={handleAnalyzeEvidence}
                disabled={loading}
              >
                Analyze Evidence
              </button>
            )}
          </div>

          {aiStatus && aiStatus.enabled === false && (
            <div className="resolve-ai-offline-banner" role="status">
              <AlertCircle size={15} />
              <span>
                Resolve AI is currently offline on the server.
              </span>
              <button
                type="button"
                className="resolve-ai-retry-btn"
                onClick={() => {
                  getResolveAiStatus().then(setAiStatus).catch(() => {});
                }}
                disabled={loading}
              >
                <RotateCcw size={13} />
                Retry
              </button>
            </div>
          )}

          <div className="resolve-ai-messages">
            {messages.length === 0 ? (
              <div className="resolve-ai-empty">
                <Sparkles size={24} />
                <p>Ask Resolve AI general questions or about CRL workflows, live complaint status, deadlines, and role actions.</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center', marginTop: '8px' }}>
                  {suggestedPrompts.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="resolve-ai-retry-btn"
                      onClick={() => handleSend(q)}
                      disabled={loading}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`resolve-ai-msg ${msg.sender === 'user' ? 'is-user' : 'is-ai'}`}>
                  <div className="resolve-ai-bubble">
                    {msg.sender === 'assistant' ? renderFormattedMessage(msg.text) : msg.text}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="resolve-ai-msg is-ai">
                <div className="resolve-ai-bubble resolve-ai-loading">
                  <span className="resolve-ai-typing-dots" aria-hidden="true">
                    <span /><span /><span />
                  </span>
                  <span>Analyzing…</span>
                </div>
              </div>
            )}

            {error && (
              <div className="resolve-ai-error" role="alert">
                <AlertCircle size={15} />
                <span>{error}</span>
                {lastFailedMessage && (
                  <button
                    type="button"
                    className="resolve-ai-retry-btn"
                    onClick={() => handleSend(lastFailedMessage)}
                    disabled={loading}
                  >
                    <RotateCcw size={13} />
                    Retry
                  </button>
                )}
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="resolve-ai-form"
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about CRL workflows or general questions..."
              maxLength={4000}
              disabled={loading}
              aria-label="Ask Resolve AI"
            />
            <button
              type="submit"
              className="resolve-ai-send-btn"
              disabled={loading || !input.trim()}
              aria-label="Send question"
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

export default ResolveAIAssistant;
