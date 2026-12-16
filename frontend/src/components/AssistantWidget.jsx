import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api, { apiErrMsg } from '../api/axios';
import '../styles/Assistant.css';

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const Svg = ({ size = 18, children, ...props }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    {children}
  </svg>
);

const IconChat = p => (
  <Svg {...p}>
    <path d="M4 5.5A2.5 2.5 0 016.5 3h11A2.5 2.5 0 0120 5.5v9a2.5 2.5 0 01-2.5 2.5H10l-5 4v-4.5A2.5 2.5 0 014 14V5.5z" />
    <path d="M8 8h8M8 12h5" />
  </Svg>
);
const IconShield = p => (
  <Svg strokeWidth="1.6" {...p}>
    <path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6l8-3z" />
    <path d="M8.5 12l2.5 2.5 4.5-5" />
  </Svg>
);
const IconTrash = p => (
  <Svg {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3" />
  </Svg>
);
const IconMinimise = p => (
  <Svg {...p}>
    <path d="M6 9l6 6 6-6" />
  </Svg>
);
const IconSend = p => (
  <Svg {...p}>
    <path d="M5 12l14-7-5 14-2.5-5.5L5 12zM11.5 13.5L19 5" />
  </Svg>
);
const IconArrow = p => (
  <Svg {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);
const IconBulb = p => (
  <Svg {...p}>
    <path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0012 3z" />
  </Svg>
);
const IconList = p => (
  <Svg {...p}>
    <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
  </Svg>
);
const IconCopy = p => (
  <Svg {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 012-2h9" />
  </Svg>
);
const IconCheck = p => (
  <Svg {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
const IconCompass = p => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M15.5 8.5l-2 5-5 2 2-5 5-2z" />
  </Svg>
);
const IconAlert = p => (
  <Svg {...p}>
    <path d="M12 3.5l9.5 16.5h-19L12 3.5zM12 10v4.5M12 17.2h.01" />
  </Svg>
);
const IconClose = p => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

/* ------------------------------------------------------------------ */
/* Response rendering helpers                                          */
/* ------------------------------------------------------------------ */

const timeNow = () =>
  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/* Splits an answer into paragraphs and bullet lists so long replies stay scannable. */
function AnswerText({ text }) {
  const blocks = [];
  let list = null;

  String(text || '').split('\n').forEach(raw => {
    const line = raw.trim();

    if (!line) {
      list = null;
      return;
    }

    const bullet = line.match(/^[-•*]\s+(.*)/);

    if (bullet) {
      if (!list) {
        list = { type: 'list', items: [] };
        blocks.push(list);
      }
      list.items.push(bullet[1]);
    } else {
      list = null;
      blocks.push({ type: 'p', text: line });
    }
  });

  return (
    <div className="ast-answer">
      {blocks.map((block, index) =>
        block.type === 'list' ? (
          <ul key={index} className="ast-list">
            {block.items.map((item, i) => <li key={i}>{item}</li>)}
          </ul>
        ) : (
          <p key={index}>{block.text}</p>
        )
      )}
    </div>
  );
}

/* "Open Audits: select the row" -> bold lead + detail. */
function StepText({ text }) {
  const match = String(text).match(/^([^:]{3,40}):\s+([\s\S]+)$/);

  if (!match) return <span>{text}</span>;

  return (
    <span>
      <strong>{match[1]}</strong> {match[2]}
    </span>
  );
}

function AssistantReply({ message, copied, disabled, onCopy, onNavigate, onAsk }) {
  const data = message.data || {};
  const steps = data.steps || [];
  const related = !data.matched ? (data.suggestions || []).slice(0, 4) : [];

  return (
    <div className="ast-card">
      <div className="ast-card-top">
        {data.category && <span className="ast-badge">{data.category}</span>}
        {!data.matched && <span className="ast-badge ast-badge-warn">No exact match</span>}
      </div>

      <AnswerText text={data.answer || 'I could not find an answer.'} />

      {steps.length > 0 && (
        <>
          <p className="ast-label">
            <IconList size={14} />
            Steps <span className="ast-label-count">{steps.length}</span>
          </p>
          <ol className="ast-steps">
            {steps.map((step, index) => (
              <li key={index}>
                <span className="ast-step-num">{index + 1}</span>
                <StepText text={step} />
              </li>
            ))}
          </ol>
        </>
      )}

      {data.tip && (
        <div className="ast-tip">
          <IconBulb size={16} />
          <p>
            <strong>Tip</strong> {data.tip}
          </p>
        </div>
      )}

      {data.navigation?.route && (
        <button
          type="button"
          className="ast-nav"
          onClick={() => onNavigate(data.navigation.route)}
        >
          <IconCompass size={16} />
          <span>{data.navigation.label || 'Open page'}</span>
          <IconArrow size={16} />
        </button>
      )}

      {related.length > 0 && (
        <>
          <p className="ast-label">Try asking</p>
          <div className="ast-chip-wrap">
            {related.map((item, index) => (
              <button
                key={item.intent || index}
                type="button"
                className="ast-chip"
                disabled={disabled}
                onClick={() => onAsk(item.question)}
              >
                {item.question}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="ast-card-foot">
        <span>{message.time}</span>
        <button type="button" className="ast-ghost" onClick={() => onCopy(message)}>
          {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Widget                                                              */
/* ------------------------------------------------------------------ */

export default function AssistantWidget() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState(null);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const wasOpen = useRef(false);

  // Load suggested questions when the assistant opens.
  useEffect(() => {
    if (!isOpen || suggestions.length > 0) return;

    let active = true;

    const loadSuggestions = async () => {
      setSuggestionsLoading(true);
      setError('');

      try {
        const response = await api.get('/assistant/suggestions/');
        if (active) {
          setSuggestions(response.data?.suggestions || []);
        }
      } catch (err) {
        if (active) {
          setError(apiErrMsg(err));
        }
      } finally {
        if (active) setSuggestionsLoading(false);
      }
    };

    loadSuggestions();

    return () => {
      active = false;
    };
  }, [isOpen, suggestions.length]);

  // Keep the latest chat message visible.
  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading, isOpen]);

  // Focus the input when the chat opens, and the launcher again when it closes.
  useEffect(() => {
    if (isOpen) {
      wasOpen.current = true;
      const timer = setTimeout(() => inputRef.current?.focus(), 100);
      return () => clearTimeout(timer);
    }

    if (wasOpen.current) {
      wasOpen.current = false;
      launcherRef.current?.focus();
    }

    return undefined;
  }, [isOpen]);

  // Allow other components to open the assistant.
  useEffect(() => {
    const openAssistant = () => setIsOpen(true);

    window.addEventListener('icat:open-assistant', openAssistant);

    return () => {
      window.removeEventListener('icat:open-assistant', openAssistant);
    };
  }, []);

  if (!user || user.must_change_password) return null;

  const sendQuestion = async (value = question) => {
    const text = String(value).trim();

    if (!text || loading) return;

    setQuestion('');
    setError('');

    setMessages(previous => [
      ...previous,
      {
        id: `${Date.now()}-user`,
        role: 'user',
        text,
        time: timeNow(),
      },
    ]);

    setLoading(true);

    try {
      const response = await api.post('/assistant/ask/', {
        question: text,
      });

      const data = response.data;

      setMessages(previous => [
        ...previous,
        {
          id: `${Date.now()}-assistant`,
          role: 'assistant',
          data,
          time: timeNow(),
        },
      ]);

      // Show fallback suggestions if the backend returns them.
      if (!data.matched && data.suggestions?.length) {
        setSuggestions(data.suggestions);
      }
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setLoading(false);
    }
  };

  const openNavigation = route => {
    // Only allow internal application routes.
    if (
      typeof route !== 'string' ||
      !route.startsWith('/') ||
      route.startsWith('//')
    ) {
      return;
    }

    navigate(route);
    setIsOpen(false);
  };

  const clearChat = () => {
    setMessages([]);
    setError('');
    setQuestion('');
  };

  const copyResponse = async message => {
    const data = message.data || {};
    const lines = [data.answer || ''];

    if (data.steps?.length) {
      lines.push('', 'Steps:', ...data.steps.map((step, index) => `${index + 1}. ${step}`));
    }
    if (data.tip) lines.push('', `Tip: ${data.tip}`);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(message.id);
      setTimeout(() => setCopiedId(current => (current === message.id ? null : current)), 1600);
    } catch {
      // Clipboard unavailable.
    }
  };

  const showChips = messages.length > 0 && suggestions.length > 0 && !loading;

  return (
    <div className="ast-root">
      {/* Launcher */}
      {!isOpen && (
        <button
          ref={launcherRef}
          type="button"
          className="ast-launcher"
          onClick={() => setIsOpen(true)}
          aria-label="Open ICAT assistant"
          aria-expanded="false"
          title="ICAT Assistant"
        >
          <IconChat size={24} />
          <span className="ast-launcher-label">Ask ICAT</span>
          <span className="ast-launcher-dot" />
        </button>
      )}

      {/* Chat window */}
      {isOpen && (
        <section
          className="ast-window"
          role="dialog"
          aria-label="ICAT Assistant"
          onKeyDown={event => {
            if (event.key === 'Escape') setIsOpen(false);
          }}
        >
          {/* Header */}
          <header className="ast-header">
            <span className="ast-avatar"><IconShield size={22} /></span>

            <div className="ast-header-text">
              <h2>ICAT Assistant</h2>
              <p><span className="ast-status" />Application help and guidance</p>
            </div>

            <div className="ast-header-actions">
              <button
                type="button"
                onClick={clearChat}
                title="Clear conversation"
                aria-label="Clear conversation"
                disabled={messages.length === 0}
              >
                <IconTrash size={16} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Minimise"
                aria-label="Close assistant"
              >
                <IconMinimise size={18} />
              </button>
            </div>
          </header>

          {/* Messages */}
          <div className="ast-body" aria-live="polite">
            {messages.length === 0 && (
              <div className="ast-welcome">
                <div className="ast-card ast-intro">
                  <p className="ast-intro-title">Hi, I&apos;m the ICAT Assistant.</p>
                  <p>
                    Ask me how to run an audit, read the dashboard, manage findings or
                    generate reports. Pick a topic below or type your own question.
                  </p>
                </div>

                <p className="ast-label ast-label-plain">Suggested questions</p>

                {suggestionsLoading ? (
                  <div className="ast-skeleton" aria-label="Loading suggestions">
                    <span /><span /><span />
                  </div>
                ) : (
                  <div className="ast-suggest-list">
                    {suggestions.map((item, index) => (
                      <button
                        key={item.intent || index}
                        type="button"
                        className="ast-suggest"
                        disabled={loading}
                        onClick={() => sendQuestion(item.question)}
                      >
                        <span className="ast-suggest-text">{item.question}</span>
                        <IconArrow size={15} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {messages.map(message =>
              message.role === 'user' ? (
                <div key={message.id} className="ast-row ast-row-user">
                  <div className="ast-user">
                    {message.text}
                    <span className="ast-time">{message.time}</span>
                  </div>
                </div>
              ) : (
                <div key={message.id} className="ast-row">
                  <span className="ast-mini-avatar"><IconShield size={15} /></span>
                  <AssistantReply
                    message={message}
                    copied={copiedId === message.id}
                    disabled={loading}
                    onCopy={copyResponse}
                    onNavigate={openNavigation}
                    onAsk={sendQuestion}
                  />
                </div>
              )
            )}

            {loading && (
              <div className="ast-row">
                <span className="ast-mini-avatar"><IconShield size={15} /></span>
                <div className="ast-typing" aria-label="Assistant is thinking">
                  <span /><span /><span />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Error */}
          {error && (
            <div className="ast-error" role="alert">
              <IconAlert size={16} />
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
                <IconClose size={14} />
              </button>
            </div>
          )}

          {/* Quick suggestions once a conversation has started */}
          {showChips && (
            <div className="ast-chip-strip" aria-label="Suggested questions">
              {suggestions.slice(0, 8).map((item, index) => (
                <button
                  key={item.intent || index}
                  type="button"
                  className="ast-chip"
                  onClick={() => sendQuestion(item.question)}
                >
                  {item.question}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <form
            className="ast-form"
            onSubmit={event => {
              event.preventDefault();
              sendQuestion();
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={question}
              onChange={event => setQuestion(event.target.value)}
              placeholder="Ask something about ICAT…"
              aria-label="Your question"
              maxLength={500}
              disabled={loading}
            />
            <button
              type="submit"
              disabled={!question.trim() || loading}
              aria-label="Send question"
            >
              <IconSend size={18} />
            </button>
          </form>

          <p className="ast-foot">Rule-based help for ICAT · Enter to send · Esc to close</p>
        </section>
      )}
    </div>
  );
}