import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Bot } from 'lucide-react';
import { getSessions, getSession, createSession, deleteSession, sendMessage } from '../../api/chatApi';
import * as notesApi from '../../api/notesApi';
import { handleApiError } from '../../utils/handleApiError';
import { ROUTES } from '../../constants/routes';
import Button from '../../components/ui/Button';
import PageHeader from '../../components/layout/PageHeader';

const normalizeMessages = (backendMessages) => {
  if (!backendMessages) return [];
  return backendMessages.map((msg) => ({
    id: msg._id || msg.id || `msg-${Date.now()}-${Math.random()}`,
    sender: msg.role === 'user' ? 'user' : 'bot',
    text: msg.content || '',
    timestamp: msg.createdAt || msg.timestamp || new Date().toISOString(),
    sources: msg.sources || [],
    isError: msg.isError || false,
    isStreaming: false,
  }));
};

const parseInlineStyles = (text) => {
  const parts = String(text).split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index} className="font-bold text-primary">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={index} className="px-1 py-0.5 rounded bg-primary-fixed/60 font-mono text-[12px]">{part.slice(1, -1)}</code>;
    }
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (link) {
      return <a key={index} href={link[2]} target="_blank" rel="noopener noreferrer" className="text-primary font-bold underline">{link[1]}</a>;
    }
    return part;
  });
};

const renderFormattedText = (text) => {
  if (!text) return null;

  // Split content by code block markers (```lang ... ```)
  const parts = text.split(/(```[\s\S]*?```)/g);

  return parts.map((part, pIdx) => {
    // If it's a code block
    if (part.startsWith('```') && part.endsWith('```')) {
      const content = part.slice(3, -3);
      // Try to match the language prefix (e.g. javascript, html, python, etc.) followed by a newline
      const match = content.match(/^([a-zA-Z0-9+#-]+)\n/);
      const language = match ? match[1] : '';
      const code = match ? content.slice(match[0].length) : content;

      return (
        <div key={pIdx} className="my-3 rounded-lg overflow-hidden border border-outline bg-slate-950 shadow-inner font-mono text-[12px] text-slate-200">
          {language && (
            <div className="bg-slate-900 px-4 py-1.5 text-[12px] text-slate-400 font-sans border-b border-slate-800 flex justify-between items-center select-none">
              <span>{language}</span>
            </div>
          )}
          <pre className="p-4 overflow-x-auto whitespace-pre leading-relaxed select-text">
            <code>{code}</code>
          </pre>
        </div>
      );
    }

    // Otherwise, parse standard paragraphs, headings and lists
    const subParagraphs = part.split('\n\n');
    return subParagraphs.map((para, spIdx) => {
      const trimmed = para.trim();
      if (!trimmed) return null;

      const key = `${pIdx}-${spIdx}`;

      // Headers (### Heading, ## Heading, # Heading)
      if (trimmed.startsWith('### ')) {
        return (
          <h4 key={key} className="text-[13px] font-bold text-primary mt-3.5 mb-1.5 uppercase tracking-wide">
            {parseInlineStyles(trimmed.slice(4))}
          </h4>
        );
      }
      if (trimmed.startsWith('## ')) {
        return (
          <h3 key={key} className="text-sm font-bold text-primary mt-4 mb-2">
            {parseInlineStyles(trimmed.slice(3))}
          </h3>
        );
      }
      if (trimmed.startsWith('# ')) {
        return (
          <h2 key={key} className="text-base font-bold text-primary mt-5 mb-2.5">
            {parseInlineStyles(trimmed.slice(2))}
          </h2>
        );
      }

      // Tables: header row, separator row, body rows
      const tableLines = para.split('\n').filter((l) => l.trim().startsWith('|'));
      if (tableLines.length >= 2 && /^\|[\s:|-]+\|$/.test(tableLines[1].trim())) {
        const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const head = cells(tableLines[0]);
        const rows = tableLines.slice(2).map(cells);
        return (
          <div key={key} className="overflow-x-auto my-2.5">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead><tr>{head.map((h, i) => <th key={i} className="border border-outline px-2 py-1 bg-primary-fixed/40 font-bold">{parseInlineStyles(h)}</th>)}</tr></thead>
              <tbody>{rows.map((row, r) => (
                <tr key={r}>{row.map((c, i) => <td key={i} className="border border-outline px-2 py-1">{parseInlineStyles(c)}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        );
      }

      // Numbered lists
      if (/^\d+[.)]\s/.test(trimmed)) {
        const lines = para.split('\n').filter((l) => /^\d+[.)]\s/.test(l.trim()));
        if (lines.length > 0) {
          return (
            <ol key={key} className="list-decimal pl-5 space-y-1.5 my-2.5">
              {lines.map((line, lIdx) => (
                <li key={lIdx}>{parseInlineStyles(line.replace(/^\d+[.)]\s+/, ''))}</li>
              ))}
            </ol>
          );
        }
      }

      // Bullet lists
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        const lines = para.split('\n');
        return (
          <ul key={key} className="list-disc pl-5 space-y-1.5 my-2.5">
            {lines.map((line, lIdx) => {
              const cleanLine = line.replace(/^[-*]\s+/, '');
              return <li key={lIdx}>{parseInlineStyles(cleanLine)}</li>;
            })}
          </ul>
        );
      }

      // Normal paragraph
      return (
        <p key={key} className="mb-2 last:mb-0 leading-relaxed">
          {parseInlineStyles(para)}
        </p>
      );
    });
  });
};

const AIAssistant = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { noteId, noteTitle, topic, draft } = location.state || {};

  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState(null);
  const [contextNote, setContextNote] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);

  // Notes dropdown list for Context Switcher
  const [notes, setNotes] = useState([]);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [showNotePicker, setShowNotePicker] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState(null);

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const notePickerRef = useRef(null);
  const clickedSessionIdRef = useRef(null);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const nearBottomRef = useRef(true);
  const [sessionSearch, setSessionSearch] = useState('');
  const [expandedSource, setExpandedSource] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  // Close note context picker when clicking outside of it
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notePickerRef.current && !notePickerRef.current.contains(event.target)) {
        setShowNotePicker(false);
      }
    };
    if (showNotePicker) {
      document.addEventListener('mousedown', handleClickOutside);
    } else {
      document.removeEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showNotePicker]);

  // Auto-resize textarea as content changes
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      if (!input) {
        textarea.style.height = '36px';
      } else {
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
      }
    }
  }, [input]);

  // Fetch all notes on mount to support note context resolving and context switcher
  useEffect(() => {
    setLoadingNotes(true);
    notesApi.getAllNotes()
      .then((data) => {
        setNotes(data || []);
      })
      .catch(() => toast.error('Could not load your notes list.'))
      .finally(() => {
        setLoadingNotes(false);
      });
  }, []);

  // Initialize and resolve context note from router state
  useEffect(() => {
    if (noteId) {
      let resolvedTitle = noteTitle;
      if (!resolvedTitle && notes.length > 0) {
        const match = notes.find((n) => String(n.id) === String(noteId));
        if (match) {
          resolvedTitle = match.title;
        }
      }
      setContextNote({ id: noteId, title: resolvedTitle || 'Linked Note' });
    }
  }, [noteId, noteTitle, notes]);

  // Pre-populate input prompt if a topic context is provided
  useEffect(() => {
    if (draft) setInput(draft);
    else if (topic) setInput(`Can you explain the topic"${topic}" from my notes?`);
  }, [topic, draft]);

  // The session list carries metadata and previews only; full history
  // is fetched per session when one is opened.
  const loadSessionMessages = useCallback(async (session) => {
    if (!session) { setMessages([]); return; }
    if (session.messages?.length) {
      setMessages(normalizeMessages(session.messages));
      return;
    }
    try {
      const detail = await getSession(session.id);
      setMessages(normalizeMessages(detail?.messages));
    } catch {
      setMessages([]);
      toast.error('Could not load this chat history. Please retry.');
    }
  }, []);

  // Fetch sessions on mount
  const fetchSessions = useCallback(async (noteId = null) => {
    try {
      setSessionsLoading(true);
      setSessionsError(null);
      const data = await getSessions(noteId);
      const normalizedData = data || [];
      setSessions(normalizedData);
      if (normalizedData.length > 0) {
        const targetSessionId = clickedSessionIdRef.current;
        const matchingSession = targetSessionId
          ? normalizedData.find((s) => s.id === targetSessionId)
          : null;
        const target = matchingSession || normalizedData[0];
        setActiveSession(target);
        await loadSessionMessages(target);
      } else {
        setActiveSession(null);
        setMessages([]);
      }
    } catch (err) {
      setSessionsError(handleApiError(err).message);
    } finally {
      setSessionsLoading(false);
      clickedSessionIdRef.current = null;
    }
  }, [loadSessionMessages]);

  useEffect(() => {
    fetchSessions(contextNote?.id || null);
  }, [contextNote?.id, fetchSessions]);

  // Fetch notes for switcher on demand
  const loadNotesForPicker = async () => {
    if (notes.length > 0 || loadingNotes) return;
    try {
      setLoadingNotes(true);
      const data = await notesApi.getAllNotes();
      setNotes(data || []);
    } catch {
      toast.error('Could not load notes picker list.');
    } finally {
      setLoadingNotes(false);
    }
  };

  // Scroll to bottom on new messages or error
  useEffect(() => {
    if (nearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isStreaming, errorMessage]);

  const handleMessagesScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  // Handle switching active sessions
  const handleSelectSession = (session) => {
    if (isStreaming) return;
    clickedSessionIdRef.current = session.id;
    setActiveSession(session);
    loadSessionMessages(session);
    setErrorMessage(null);
    if (session.noteId) {
      setContextNote({ id: session.noteId, title: session.noteTitle || 'Linked Note' });
    } else {
      setContextNote(null);
    }
  };

  // Changing the context note starts a fresh conversation, so answers
  // never mix sources from two notes in one thread.
  const changeContextNote = (note) => {
    setContextNote(note);
    setActiveSession(null);
    setMessages([]);
    setErrorMessage(null);
    setShowNotePicker(false);
  };

  // Start new conversation session (client-only state reset)
  const handleNewChat = () => {
    if (isStreaming) return;
    setActiveSession(null);
    setMessages([]);
    setErrorMessage(null);
  };

  const handleDeleteSession = (sessionId) => {
    if (isStreaming) return;
    setDeletingSessionId(sessionId);
  };

  const performDeleteSession = async (sessionId) => {
    try {
      await deleteSession(sessionId);
      toast.success('Chat session deleted.');
      
      const updatedSessions = sessions.filter((s) => s.id !== sessionId);
      setSessions(updatedSessions);
      
      if (activeSession?.id === sessionId) {
        if (updatedSessions.length > 0) {
          setActiveSession(updatedSessions[0]);
          loadSessionMessages(updatedSessions[0]);
          if (updatedSessions[0].noteId) {
            setContextNote({ id: updatedSessions[0].noteId, title: updatedSessions[0].noteTitle || 'Linked Note' });
          } else {
            setContextNote(null);
          }
        } else {
          setActiveSession(null);
          setMessages([]);
          setContextNote(null);
        }
      }
    } catch {
      toast.error('Could not delete chat session.');
    }
  };

  // Send message utilizing SSE streaming
  const handleSend = async (overrideText = null, isRetry = false) => {
    if (isStreaming) return;

    let text;
    if (isRetry) {
      const userMessages = messages.filter((m) => m.sender === 'user');
      if (userMessages.length === 0) return;
      text = userMessages[userMessages.length - 1].text;
    } else {
      text = (overrideText || input).trim();
      if (!text) return;
    }

    let sessionId = activeSession?.id;

    // Create session if none exists
    if (!sessionId) {
      try {
        const session = await createSession(contextNote?.id || null);
        const normalizedSession = {
          ...session,
          messages: normalizeMessages(session.messages),
        };
        setSessions((prev) => [normalizedSession, ...prev]);
        setActiveSession(normalizedSession);
        sessionId = session.id;
      } catch {
        toast.error('Could not start conversation.');
        return;
      }
    }

    setErrorMessage(null);

    if (!isRetry) {
      const userMsg = {
        id: `user-${Date.now()}`,
        sender: 'user',
        text,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
    }

    setIsStreaming(true);

    const botMsgId = `bot-${Date.now()}`;
    const botMsg = {
      id: botMsgId,
      sender: 'bot',
      text: '',
      timestamp: new Date().toISOString(),
      sources: [],
      isStreaming: true,
    };

    setMessages((prev) => [...prev, botMsg]);

    try {
      const controller = new AbortController();
      abortRef.current = controller;
      const response = await sendMessage(sessionId, text, contextNote?.id || null, controller.signal);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullText = '';
      let sources = [];
      let hadError = false;

      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        // Buffer partial lines: an SSE event can split across network chunks.
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6).trim();
            if (data === '[DONE]') break;
            try {
              const parsed = JSON.parse(data);
              if (parsed.type === 'text') {
                fullText += parsed.content;
                setMessages((prev) =>
                  prev.map((m) => (m.id === botMsgId ? { ...m, text: fullText } : m))
                );
              }
              if (parsed.type === 'sources') {
                sources = parsed.content;
                setMessages((prev) =>
                  prev.map((m) => (m.id === botMsgId ? { ...m, sources } : m))
                );
              }
              if (parsed.type === 'error') {
                setErrorMessage(parsed.content || 'AI temporarily unavailable. Please try again.');
                setMessages((prev) => prev.filter((m) => m.id !== botMsgId));
                hadError = true;
                break;
              }
            } catch (err) {
              /* ignore malformed JSON chunks */
            }
          }
        }
        if (hadError) break;
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        // Keep the partial answer and label it honestly.
        setMessages((prev) => prev.map((m) => (
          m.id === botMsgId
            ? { ...m, text: m.text ? `${m.text}\n\n(Stopped by you. This answer is incomplete.)` : 'Stopped by you before any answer arrived.' }
            : m
        )));
      } else {
        setErrorMessage('Failed to get a response. Please try again.');
        setMessages((prev) => prev.filter((m) => m.id !== botMsgId));
      }
    } finally {
      abortRef.current = null;
      setMessages((prev) =>
        prev.map((m) => (m.id === botMsgId ? { ...m, isStreaming: false } : m))
      );
      setIsStreaming(false);
      // Refresh sessions history in background to store new messages
      getSessions(contextNote?.id || null).then((data) => {
        if (data) {
          setSessions(data);
          const currentSessionUpdated = data.find((s) => s.id === sessionId);
          if (currentSessionUpdated) {
            setActiveSession(currentSessionUpdated);
          }
        }
      }).catch(() => { });
    }
  };

  const retryLastMessage = () => {
    handleSend(null, true);
  };

  const handleTextareaKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const SUGGESTED_PROMPTS = [
    'Summarize this chapter for me',
    'Test my understanding with questions in this chat',
    contextNote
      ? `Explain the main topics in ${contextNote.title}`
      : 'What are my weakest topics?',
    'Outline what I should study first from this material',
  ];


  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Page Header */}
      <PageHeader
        icon={Bot}
        title="AI Assistant"
        subtitle="Ask questions about your notes"
      />
      <div className="flex flex-1 min-h-0 bg-surface border border-outline rounded-xl overflow-hidden shadow-[0_20px_50px_rgba(15,82,186,0.04)]">
        {/* LEFT PANEL: Conversations Sidebar */}
        <aside className="w-[132px] sm:w-[200px] bg-surface-container-low border-r border-outline flex flex-col shrink-0">
          <div className="p-4 flex items-center justify-between border-b border-outline select-none">
            <h2 className="text-sm font-bold text-on-surface">Conversations</h2>
            <Button
              variant="primary"
              size="sm"
              onClick={handleNewChat}
              disabled={isStreaming}
              className="h-9 w-9 p-0  flex items-center justify-center"
              title="New Chat"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px] font-bold">add</span>
            </Button>
          </div>
          {/* Active Context Indicator */}
          <div className="px-4 py-2.5 bg-primary/5 border-b border-outline select-none text-left">
            <p className="text-[12px] font-bold uppercase tracking-wider text-primary">Active Note</p>
            <p className="text-[12px] font-bold text-on-surface truncate mt-0.5" title={contextNote ? contextNote.title : 'None'}>
              {contextNote ? contextNote.title : 'None'}
            </p>
          </div>
          <div className="p-2 border-b border-outline">
            <input
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              className="w-full h-9 px-3 rounded-lg border border-outline bg-surface-container-lowest text-[13px] font-semibold outline-none focus:border-primary"
            />
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {sessionsLoading ? (
              <p className="text-[13px] text-secondary p-4 italic font-bold">Loading chats...</p>
            ) : sessionsError && sessions.length === 0 ? (
              <div className="p-4 text-center space-y-2">
                <p className="text-[13px] text-danger font-bold">Could not load chats. This is a loading problem, not an empty history.</p>
                <button onClick={() => fetchSessions(contextNote?.id || null)} className="text-[13px] font-bold text-primary hover:underline">Retry</button>
              </div>
            ) : sessions.length === 0 ? (
              <div className="p-4 text-center">
                <p className="text-[13px] text-secondary font-bold italic">No chats right now</p>
              </div>
            ) : (
              sessions.filter((conv) => {
                const q = sessionSearch.trim().toLowerCase();
                if (!q) return true;
                return [conv.title, conv.noteTitle, conv.lastMessagePreview].some((v) => (v || '').toLowerCase().includes(q));
              }).map((conv) => {
                const lastMsgText = conv.lastMessagePreview || 'No messages yet';
                const isActive = activeSession?.id === conv.id;
                return (
                  <div
                    key={conv.id}
                    role="button"
                    tabIndex={0}
                    aria-current={isActive ? 'true' : undefined}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleSelectSession(conv); } }}
                    onClick={() => handleSelectSession(conv)}
                    className={`p-3 rounded-lg cursor-pointer transition-all duration-200 text-left border ${isActive
                        ? 'bg-primary text-white border-primary shadow-sm'
                        : 'hover:bg-surface-container border-transparent text-on-surface-variant'
                      }`}
                  >
                    <div className="flex justify-between items-start">
                      <p className="text-[13px] font-bold truncate flex-grow pr-2">
                        {conv.title && conv.title !== 'New Conversation' ? conv.title : conv.noteTitle ? `Q&A: ${conv.noteTitle}` : 'New conversation'}
                      </p>
                      {deletingSessionId === conv.id ? (
                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => {
                              performDeleteSession(conv.id);
                              setDeletingSessionId(null);
                            }}
                            className={`hover:text-green-500 rounded p-0.5 transition-colors shrink-0 flex items-center justify-center -mt-0.5 ${
                              isActive ? 'text-white hover:text-green-300' : 'text-green-600'
                            }`}
                            title="Confirm delete"
                          >
                            <span aria-hidden="true" className="material-symbols-outlined !text-[14px] font-bold">check</span>
                          </button>
                          <button
                            onClick={() => setDeletingSessionId(null)}
                            className={`hover:text-red-500 rounded p-0.5 transition-colors shrink-0 flex items-center justify-center -mt-0.5 ${
                              isActive ? 'text-white hover:text-red-300' : 'text-red-600'
                            }`}
                            title="Cancel delete"
                          >
                            <span aria-hidden="true" className="material-symbols-outlined !text-[14px] font-bold">close</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSession(conv.id);
                          }}
                          className={`hover:text-red-500 rounded p-0.5 transition-colors shrink-0 flex items-center justify-center -mt-0.5 ${
                            isActive ? 'text-white/70 hover:text-red-200' : 'text-secondary hover:text-red-600'
                          }`}
                          title="Delete chat"
                          disabled={isStreaming}
                        >
                          <span aria-hidden="true" className="material-symbols-outlined !text-[15px]">delete</span>
                        </button>
                      )}
                    </div>
                    <p className={`text-[12px] truncate mt-1 font-semibold ${isActive ? 'text-white/80' : 'text-secondary'}`}>
                      {lastMsgText}
                    </p>
                    {(conv.lastUpdated || conv.createdAt) && (
                      <p className={`text-[12px] mt-0.5 font-semibold ${isActive ? 'text-white/60' : 'text-secondary/70'}`}>
                        {new Date(conv.lastUpdated || conv.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                        {conv.noteTitle ? ` · ${conv.noteTitle}` : ''}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT PANEL: Chat Area */}
        <section className="flex-1 flex flex-col bg-surface relative">
          {/* Context Bar */}
          <div className="h-10 bg-surface-container-low border-b border-outline flex items-center px-4 justify-between shrink-0 select-none">
            <div ref={notePickerRef} className="flex items-center gap-2 relative">
              <span className="text-[12px] text-secondary font-bold">Context:</span>
              {contextNote ? (
                <div className="flex items-center gap-1 bg-primary/10 border border-primary/20 text-primary px-2 py-0.5 rounded text-[12px] font-bold">
                  <span aria-hidden="true" className="material-symbols-outlined text-[13px] shrink-0">description</span>
                  <span className="max-w-[150px] truncate">{contextNote.title}</span>
                  {!isStreaming && (
                    <button
                      onClick={() => changeContextNote(null)}
                      className="hover:text-red-500 ml-1 font-bold text-[13px] leading-none"
                    >
                      ×
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-[12px] text-secondary/70 italic font-semibold">None</span>
              )}

              {!isStreaming && (
                <>
                  <button
                    onClick={() => {
                      loadNotesForPicker();
                      setShowNotePicker(!showNotePicker);
                    }}
                    className="text-primary text-[12px] font-bold hover:underline select-none ml-1"
                  >
                    (Change)
                  </button>

                  {showNotePicker && (
                    <div className="absolute top-8 left-0 w-[200px] bg-surface border border-outline rounded-lg shadow-lg p-2 z-10 text-left">
                      <p className="text-[12px] font-bold uppercase tracking-wider text-primary mb-1 px-2">
                        Select Note
                      </p>
                      {loadingNotes ? (
                        <p className="text-[13px] text-secondary italic px-2 font-semibold">Loading notes...</p>
                      ) : notes.length === 0 ? (
                        <div className="p-2 text-[13px] text-secondary font-semibold">
                          No notes found.{' '}
                          <Link to={ROUTES.NOTES} className="text-primary font-bold hover:underline">
                            Upload here
                          </Link>
                        </div>
                      ) : (
                        <div className="max-h-[160px] overflow-y-auto space-y-0.5 scrollbar-hide">
                          {notes.map((n) => (
                            <button
                              key={n.id}
                              onClick={() => changeContextNote({ id: n.id, title: n.title })}
                              className="w-full text-left p-1.5 text-[13px] font-semibold hover:bg-surface-container text-on-surface rounded transition-colors truncate"
                            >
                              {n.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Messages Stream */}
          <div ref={scrollRef} onScroll={handleMessagesScroll} className={`flex-1 p-4 sm:p-6 space-y-5 ${
            messages.length === 0 ? 'overflow-hidden flex flex-col justify-center' : 'overflow-y-auto'
          }`}>
            {messages.length === 0 ? (
              /* Suggested prompts */
              <div className="flex flex-col items-center justify-center max-w-md mx-auto text-center space-y-4 py-4">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mb-1">
                  <span aria-hidden="true" className="material-symbols-outlined text-primary text-[20px]">
                    smart_toy
                  </span>
                </div>
                <div>
                  <h3 className="text-[18px] font-bold text-on-surface">Ask about your notes</h3>
                  <p className="text-[12px] text-on-surface-variant mt-1 leading-relaxed font-semibold">
                    Choose a starting point, or type your own question below.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left">
                  {SUGGESTED_PROMPTS.map((prompt, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleSend(prompt)}
                      className="p-2.5 bg-surface-container-lowest border border-outline hover:border-primary hover:bg-primary-fixed/30 rounded-xl transition-all duration-200 text-[12px] font-bold text-on-surface-variant shadow-sm select-none  flex items-center text-left"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => {
                  const isUser = msg.sender === 'user';
                  const isLoading = msg.isStreaming && !msg.text;

                  return (
                    <div
                      key={msg.id}
                      className={`flex items-start gap-4 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0 shadow-sm shadow-primary/20">
                          <span aria-hidden="true"
                            className="material-symbols-outlined text-white text-lg"
                            style={{ fontVariationSettings:"'FILL' 1" }}
                          >
                            smart_toy
                          </span>
                        </div>
                      )}

                      <div className="max-w-[88%] sm:max-w-[75%] space-y-2 text-left">
                        <div
                          className={`p-4 rounded-xl shadow-sm leading-relaxed text-[13px] font-semibold ${isUser
                              ? 'bg-primary text-white rounded-tr-none'
                              : 'bg-surface-container-low border border-outline text-on-surface rounded-tl-none'
                            } ${msg.isError ? 'border-red-500 bg-red-100/70 text-red-950' : ''}`}
                        >
                          {isLoading ? (
                            /* Streaming Indicator */
                            <div className="flex gap-1.5 items-center h-5 py-2">
                              <div className="w-2.5 h-2.5 rounded-full bg-primary typing-dot" style={{ animationDelay: '0s' }}></div>
                              <div className="w-2.5 h-2.5 rounded-full bg-primary typing-dot" style={{ animationDelay: '0.2s' }}></div>
                              <div className="w-2.5 h-2.5 rounded-full bg-primary typing-dot" style={{ animationDelay: '0.4s' }}></div>
                            </div>
                          ) : (
                            renderFormattedText(msg.text)
                          )}
                        </div>

                        {/* Copy + sources */}
                        {!isUser && msg.text && !msg.isStreaming && (
                          <button
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(msg.text);
                                setCopiedId(msg.id);
                                setTimeout(() => setCopiedId(null), 1500);
                              } catch { toast.error('Copy failed. Select the text manually.'); }
                            }}
                            className="text-[12px] font-bold text-primary hover:underline"
                          >
                            {copiedId === msg.id ? 'Copied' : 'Copy answer'}
                          </button>
                        )}
                        {!isUser && msg.sources && msg.sources.length > 0 && (
                          <div className="space-y-1.5 mt-1.5">
                            <p className="text-[12px] font-bold text-secondary">
                              Sources supplied to the model for this answer:
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {msg.sources.map((src, sIdx) => {
                                const key = `${msg.id}-${sIdx}`;
                                const open = expandedSource === key;
                                return (
                                  <span key={sIdx} className="inline-flex flex-col">
                                    <button
                                      onClick={() => setExpandedSource(open ? null : key)}
                                      aria-expanded={open}
                                      className="flex items-center gap-1 px-3 py-1 bg-surface-container border border-outline hover:border-primary/40 text-primary rounded-full text-[12px] w-fit font-bold transition-all shadow-sm min-h-[32px]"
                                    >
                                      [{sIdx + 1}] {src.title}{src.isSummary ? ' · summary' : src.excerpt ? ` · excerpt ${src.excerpt}` : ''}
                                    </button>
                                    {open && (
                                      <span className="mt-1 p-2 rounded-lg border border-outline bg-surface-container-lowest text-[12px] font-semibold text-on-surface-variant max-w-[260px]">
                                        {src.isSummary
                                          ? 'From the AI summary of this note.'
                                          : `From excerpt ${src.excerpt ?? 'unknown'} of this note, in document order. Exact page numbers are not stored.`}
                                        {src.noteId && (
                                          <button
                                            onClick={() => navigate(`${ROUTES.NOTE_DETAIL.replace(':id', src.noteId)}${src.excerpt ? `?excerpt=${src.excerpt}` : ''}`)}
                                            className="block mt-1 text-primary font-bold hover:underline"
                                          >
                                            Open note
                                          </button>
                                        )}
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {isUser && (
                        <div className="w-8 h-8 rounded-full bg-surface-container border border-outline flex items-center justify-center shrink-0">
                          <span aria-hidden="true" className="material-symbols-outlined text-lg text-primary">person</span>
                        </div>
                      )}
                    </div>
                  );
                })}
                {errorMessage && (
                  <div className="flex items-center justify-between gap-3 p-4 bg-danger-light border border-danger/30 text-on-surface rounded-xl text-[13px] font-semibold max-w-2xl mt-4">
                    <div className="flex items-center gap-2">
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">error</span>
                      <span>{errorMessage}</span>
                    </div>
                    <button
                      onClick={retryLastMessage}
                      className="px-3 py-1.5 bg-error text-white hover:bg-[#991B1B] rounded-lg text-[12px] font-bold transition-colors shrink-0 flex items-center gap-1 select-none"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[13px]">refresh</span>
                      Try again
                    </button>
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Textarea Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-4 shrink-0 w-full relative"
          >
            <div className="flex items-end gap-1.5 border border-outline rounded-xl focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary transition-all overflow-hidden bg-surface-container-lowest shadow-sm p-1 max-w-3xl mx-auto">
               <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
                className="flex-1 py-2 px-3 bg-transparent border-none focus:ring-0 text-[14px] resize-none min-h-[36px] max-h-40 outline-none text-left disabled:opacity-50 overflow-y-auto"
                placeholder={
                  contextNote
                    ? `Ask about"${contextNote.title}"...`
                    : 'Ask anything about your study notes...'
                }
                rows="1"
                style={{ height: '36px' }}
              ></textarea>
              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="Stop generating"
                  className="h-9 px-3 bg-red-600 hover:bg-red-700 text-white rounded-lg flex items-center gap-1 text-[13px] font-bold shrink-0"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-white text-base">stop</span> Stop
                </button>
              ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="w-9 h-9 bg-primary hover:bg-primary-dark text-white rounded-lg flex items-center justify-center   transition-all disabled:opacity-40 disabled:pointer-events-none shrink-0"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-white text-base">send</span>
              </button>
              )}
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};

export default AIAssistant;
