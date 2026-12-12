import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getSessions, getSession, createSession, deleteSession, sendMessage } from '../../api/chatApi';
import * as notesApi from '../../api/notesApi';
import { handleApiError } from '../../utils/handleApiError';
import { ROUTES } from '../../constants/routes';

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
    const [deletingSessionId, setDeletingSessionId] = useState(null);

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const freshContextRef = useRef(false);
  const clickedSessionIdRef = useRef(null);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const nearBottomRef = useRef(true);
  const [sessionSearch, setSessionSearch] = useState('');
  const [expandedSource, setExpandedSource] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  // Auto-resize textarea as content changes
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      if (!input) {
        textarea.style.height = '44px';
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
    else if (topic) setInput(`Can you explain the topic "${topic}" from my notes?`);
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
  const fetchSessions = useCallback(async (noteId = null, selectFirst = true) => {
    try {
      setSessionsLoading(true);
      setSessionsError(null);
      const data = await getSessions(noteId);
      const normalizedData = data || [];
      setSessions(normalizedData);
      if (normalizedData.length > 0 && selectFirst) {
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
    const fresh = freshContextRef.current;
    freshContextRef.current = false;
    fetchSessions(contextNote?.id || null, !fresh);
  }, [contextNote?.id, fetchSessions]);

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
    freshContextRef.current = true;
    setContextNote(note);
    setActiveSession(null);
    setMessages([]);
    setErrorMessage(null);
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

  const readyNotes = notes.filter((n) => !n.processingStatus || n.processingStatus === 'ready');
  const selectedNote = contextNote
    ? notes.find((n) => String(n.id) === String(contextNote.id)) || contextNote
    : null;
  const selectedTopics = Array.isArray(selectedNote?.extractedTopics)
    ? selectedNote.extractedTopics.filter(Boolean)
    : [];
  const SUGGESTED_PROMPTS = contextNote
    ? [
        `Summarize "${contextNote.title}" for revision`,
        ...(selectedTopics[0] ? [`Explain ${selectedTopics[0]} in simple words`] : []),
        ...(selectedTopics[1] ? [`Test my understanding of ${selectedTopics[1]} with questions in this chat`] : []),
        'What should I study first from this note?',
      ].slice(0, 4)
    : readyNotes.length > 0
      ? [
          'Summarize the key ideas across my notes',
          'What themes appear across my notes?',
          'Test my understanding with questions in this chat',
          'Help me plan what to revise first from my notes',
        ]
      : [
          'Explain a difficult concept step by step',
          'Help me plan a revision session',
          'Test my understanding with questions in this chat',
          'Give me tips for remembering key definitions',
        ];
  const filteredSessions = sessions.filter((conv) => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return true;
    return [conv.title, conv.noteTitle, conv.lastMessagePreview].some((v) => (v || '').toLowerCase().includes(q));
  });

  const noteSelector = (
    <label className="flex items-center gap-2 min-w-0">
      <span className="text-[13px] font-semibold text-secondary shrink-0">Note</span>
      <select
        aria-label="Choose which notes to ask about"
        value={contextNote?.id || ''}
        disabled={isStreaming}
        onChange={(e) => {
          const note = readyNotes.find((n) => String(n.id) === e.target.value);
          changeContextNote(note ? { id: note.id, title: note.title } : null);
        }}
        className="h-10 max-w-[220px] sm:max-w-[300px] rounded-lg border border-outline bg-surface px-3 text-[13px] font-semibold text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
      >
        <option value="">All notes</option>
        {contextNote && !readyNotes.some((n) => String(n.id) === String(contextNote.id)) && (
          <option value={contextNote.id}>{contextNote.title}</option>
        )}
        {readyNotes.map((n) => (
          <option key={n.id} value={n.id}>{n.title}</option>
        ))}
      </select>
    </label>
  );

  const stripMarkdown = (text) => (text || '')
    .replace(/[*_`#>]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  const sessionRow = (conv) => {
    const isActive = activeSession?.id === conv.id;
    const title = stripMarkdown(conv.title && conv.title !== 'New Conversation'
      ? conv.title
      : conv.noteTitle ? `Q&A: ${conv.noteTitle}` : 'New conversation');
    return (
      <div
        key={conv.id}
        className={`group flex items-start gap-1 rounded-lg border-l-2 px-2 py-1 ${isActive ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-surface-container-low'}`}
      >
        <button
          type="button"
          onClick={() => handleSelectSession(conv)}
          aria-current={isActive ? 'true' : undefined}
          className="flex-1 min-w-0 text-left rounded-md px-1 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <span className={`block truncate text-[13px] font-medium ${isActive ? 'text-primary' : 'text-on-surface'}`}>{title}</span>
          <span className="block truncate text-[12px] text-on-surface-variant mt-0.5">
            {stripMarkdown(conv.lastMessagePreview) || 'No messages yet'}
          </span>
          {(conv.lastUpdated || conv.createdAt) && (
            <span className="block truncate text-[11px] text-secondary mt-0.5">
              {new Date(conv.lastUpdated || conv.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
              {conv.noteTitle ? ` · ${conv.noteTitle}` : ' · All notes'}
            </span>
          )}
        </button>
        {deletingSessionId === conv.id ? (
          <span className="flex shrink-0 pt-1">
            <button type="button" aria-label="Confirm delete chat" title="Confirm delete"
              onClick={() => { performDeleteSession(conv.id); setDeletingSessionId(null); }}
              className="w-8 h-8 flex items-center justify-center rounded-md text-green-700 hover:bg-green-50 dark:hover:bg-green-950">
              <span aria-hidden="true" className="material-symbols-outlined !text-[16px]">check</span>
            </button>
            <button type="button" aria-label="Cancel delete chat" title="Cancel delete"
              onClick={() => setDeletingSessionId(null)}
              className="w-8 h-8 flex items-center justify-center rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950">
              <span aria-hidden="true" className="material-symbols-outlined !text-[16px]">close</span>
            </button>
          </span>
        ) : (
          <button type="button" aria-label={`Delete chat: ${title}`} title="Delete chat"
            disabled={isStreaming}
            onClick={() => handleDeleteSession(conv.id)}
            className="w-8 h-8 mt-1 shrink-0 flex items-center justify-center rounded-md text-secondary opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-red-600 disabled:opacity-30">
            <span aria-hidden="true" className="material-symbols-outlined !text-[16px]">delete</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold text-on-surface leading-tight tracking-tight">AI Assistant</h1>
          <p className="text-[14px] text-secondary mt-1">
            {contextNote
              ? 'Answers focus on the selected note, with sources when excerpts are used.'
              : readyNotes.length > 0
                ? 'Answers search across all your ready notes. Choose one note to focus.'
                : 'General study help until you upload a note.'}
          </p>
        </div>
        {noteSelector}
      </div>

      <div className="flex flex-1 min-h-0 bg-surface border border-outline rounded-xl overflow-hidden">
        <aside className="hidden md:flex w-[240px] shrink-0 flex-col border-r border-outline" aria-label="Conversations">
          <div className="p-3 pb-2">
            <button
              type="button"
              onClick={handleNewChat}
              disabled={isStreaming}
              className="w-full h-10 rounded-lg bg-primary hover:bg-primary-dark text-white text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <span aria-hidden="true" className="material-symbols-outlined !text-[16px]">add</span>
              New chat
            </button>
            {sessions.length > 0 && (
              <input
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder="Search chats"
                aria-label="Search chats"
                className="mt-2 w-full h-9 px-3 rounded-lg border border-outline bg-surface text-[13px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            )}
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-3">
            {sessionsLoading ? (
              <p className="text-[13px] text-secondary px-2 py-3">Loading chats...</p>
            ) : sessionsError && sessions.length === 0 ? (
              <div className="px-2 py-3 space-y-2">
                <p className="text-[13px] text-danger font-semibold">Could not load chats. This is a loading problem, not an empty history.</p>
                <button type="button" onClick={() => fetchSessions(contextNote?.id || null)} className="text-[13px] font-bold text-primary hover:underline">Retry</button>
              </div>
            ) : sessions.length === 0 ? (
              <p className="text-[13px] text-secondary px-2 py-3">No chats yet. Ask a question to start one.</p>
            ) : filteredSessions.length === 0 ? (
              <p className="text-[13px] text-secondary px-2 py-3">No chats match your search.</p>
            ) : filteredSessions.map(sessionRow)}
          </div>
        </aside>

        <section className="flex-1 min-w-0 flex flex-col relative" aria-label="Chat">
          <div className="md:hidden flex items-center gap-2 px-3 py-2 border-b border-outline">
            <button
              type="button"
              onClick={handleNewChat}
              disabled={isStreaming}
              className="h-9 px-3 rounded-lg bg-primary text-white text-[13px] font-bold flex items-center gap-1 disabled:opacity-50 shrink-0"
            >
              <span aria-hidden="true" className="material-symbols-outlined !text-[15px]">add</span>
              New chat
            </button>
            {sessions.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto py-0.5" aria-label="Recent chats">
                {sessions.slice(0, 8).map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSelectSession(conv)}
                    aria-current={activeSession?.id === conv.id ? 'true' : undefined}
                    className={`h-9 px-3 rounded-full border text-[12px] font-semibold whitespace-nowrap max-w-[160px] truncate ${
                      activeSession?.id === conv.id
                        ? 'bg-primary text-white border-primary'
                        : 'border-outline text-on-surface-variant'
                    }`}
                  >
                    {stripMarkdown(conv.title && conv.title !== 'New Conversation' ? conv.title : conv.noteTitle || 'New conversation')}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            ref={scrollRef}
            onScroll={handleMessagesScroll}
            className={`flex-1 min-h-0 px-4 sm:px-6 ${messages.length === 0 ? 'overflow-hidden' : 'overflow-y-auto py-5'}`}
          >
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto h-full flex flex-col justify-center py-3 sm:py-4">
                <h2 className="text-[20px] font-bold text-on-surface text-center">
                  {contextNote ? `Ask about ${contextNote.title}` : readyNotes.length > 0 ? 'Ask across all your notes' : 'Ask a study question'}
                </h2>
                <p className="text-[13px] text-secondary text-center mt-2 leading-relaxed">
                  {contextNote
                    ? 'Questions in this chat use this note first. Changing the note starts a fresh chat.'
                    : readyNotes.length > 0
                      ? 'Or focus on one note:'
                      : 'Upload a note and answers can use your own material with sources.'}
                </p>

                {!contextNote && readyNotes.length > 0 && (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {readyNotes.slice(0, 6).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => changeContextNote({ id: n.id, title: n.title })}
                        className="min-h-[40px] px-3.5 rounded-full border border-outline hover:border-primary hover:text-primary text-[13px] font-semibold text-on-surface-variant outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      >
                        {n.title}{n.pageCount ? ` · ${n.pageCount} ${n.pageCount === 1 ? 'page' : 'pages'}` : ''}
                      </button>
                    ))}
                  </div>
                )}
                {!contextNote && readyNotes.length === 0 && !loadingNotes && (
                  <p className="text-center mt-4">
                    <Link to={ROUTES.NOTES} className="text-[13px] font-bold text-primary hover:underline">Upload a note</Link>
                  </p>
                )}

                <div className="mt-5 space-y-2">
                  {SUGGESTED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleSend(prompt)}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-outline hover:border-primary/50 hover:bg-primary/5 text-left text-[14px] font-semibold text-on-surface outline-none focus-visible:ring-2 focus-visible:ring-primary/40 flex items-center justify-between gap-3"
                    >
                      <span>{prompt}</span>
                      <span aria-hidden="true" className="material-symbols-outlined !text-[16px] text-secondary shrink-0">arrow_forward</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-5">
                {messages.map((msg) => {
                  const isUser = msg.sender === 'user';
                  const isLoading = msg.isStreaming && !msg.text;
                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[85%] sm:max-w-[75%] px-4 py-3 rounded-2xl rounded-br-md bg-primary text-white text-[14px] leading-relaxed">
                          {renderFormattedText(msg.text)}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={msg.id} className="max-w-full">
                      <div className={`text-[14px] leading-relaxed text-on-surface ${msg.isError ? 'text-danger' : ''}`}>
                        {isLoading ? (
                          <div className="flex gap-1.5 items-center h-6" aria-label="Assistant is thinking">
                            <div className="w-2 h-2 rounded-full bg-primary typing-dot" style={{ animationDelay: '0s' }} />
                            <div className="w-2 h-2 rounded-full bg-primary typing-dot" style={{ animationDelay: '0.2s' }} />
                            <div className="w-2 h-2 rounded-full bg-primary typing-dot" style={{ animationDelay: '0.4s' }} />
                          </div>
                        ) : renderFormattedText(msg.text)}
                      </div>
                      {msg.text && !msg.isStreaming && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(msg.text);
                              setCopiedId(msg.id);
                              setTimeout(() => setCopiedId(null), 1500);
                            } catch { toast.error('Copy failed. Select the text manually.'); }
                          }}
                          className="mt-2 text-[12px] font-bold text-primary hover:underline"
                        >
                          {copiedId === msg.id ? 'Copied' : 'Copy answer'}
                        </button>
                      )}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-2.5">
                          <p className="text-[12px] font-semibold text-secondary">Sources supplied to the model for this answer:</p>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {msg.sources.map((src, sIdx) => {
                              const key = `${msg.id}-${sIdx}`;
                              const open = expandedSource === key;
                              return (
                                <span key={sIdx} className="inline-flex flex-col">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedSource(open ? null : key)}
                                    aria-expanded={open}
                                    className="min-h-[32px] px-2.5 rounded-full border border-outline hover:border-primary/50 text-primary text-[12px] font-semibold"
                                  >
                                    [{sIdx + 1}] {src.title}{src.isSummary ? ' · summary' : src.excerpt ? ` · excerpt ${src.excerpt}` : ''}
                                  </button>
                                  {open && (
                                    <span className="mt-1.5 p-2.5 rounded-lg border border-outline bg-surface-container-low text-[12px] text-on-surface-variant max-w-[280px]">
                                      {src.isSummary
                                        ? 'From the AI summary of this note.'
                                        : `From excerpt ${src.excerpt ?? 'unknown'} of this note, in document order. Exact page numbers are not stored.`}
                                      {src.noteId && (
                                        <button
                                          type="button"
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
                  );
                })}
                {errorMessage && (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-danger-light border border-danger/30 rounded-xl text-[13px] font-semibold">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">error</span>
                      {errorMessage}
                    </span>
                    <button type="button" onClick={retryLastMessage} className="min-h-[40px] px-3 rounded-lg bg-error text-white text-[12px] font-bold flex items-center gap-1">
                      <span aria-hidden="true" className="material-symbols-outlined text-[13px]">refresh</span>
                      Try again
                    </button>
                  </div>
                )}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <form
            onSubmit={(e) => { e.preventDefault(); handleSend(); }}
            className="shrink-0 px-4 sm:px-6 pb-4 pt-2"
          >
            <div className="max-w-3xl mx-auto">
              <div className="flex items-end gap-2 border border-outline rounded-2xl focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary bg-surface p-1.5">
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  aria-label={contextNote ? `Ask about ${contextNote.title}` : 'Ask a question'}
                  className="flex-1 py-2.5 px-3 bg-transparent border-none focus:ring-0 text-[14px] resize-none min-h-[44px] max-h-40 outline-none overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  placeholder={contextNote ? `Ask about "${contextNote.title}"...` : readyNotes.length > 0 ? 'Ask across all your notes...' : 'Ask a study question...'}
                  rows="1"
                  style={{ height: '44px' }}
                />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="Stop generating"
                    className="h-10 px-3.5 bg-red-600 hover:bg-red-700 text-white rounded-xl flex items-center gap-1 text-[13px] font-bold shrink-0"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined !text-[16px]">stop</span> Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    aria-label="Send message"
                    className="w-10 h-10 bg-primary hover:bg-primary-dark text-white rounded-xl flex items-center justify-center shrink-0 disabled:opacity-40 disabled:pointer-events-none outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">send</span>
                  </button>
                )}
              </div>
              <p className="text-[12px] text-secondary text-right mt-1.5">Enter to send · Shift+Enter for a new line</p>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};

export default AIAssistant;
