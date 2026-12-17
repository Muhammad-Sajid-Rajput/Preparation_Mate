import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { NAV_ITEMS } from '../../constants/nav';
import { ROUTES } from '../../constants/routes';
import { useFocusTrap } from '../../hooks/useFocusTrap';

// Ctrl/Cmd+K palette: notes already loaded in AppShell context, nav
// destinations from the shared config, and quick actions. No backend.
const CommandPalette = ({ notes }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuery('');
        setActiveIndex(0);
        setOpen((v) => !v);
      }
    };
    const onOpen = () => { setQuery(''); setActiveIndex(0); setOpen(true); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pm:open-command-palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pm:open-command-palette', onOpen);
    };
  }, []);

  const dialogRef = useFocusTrap(open, () => setOpen(false));
  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open ]);

  const items = useMemo(() => {
    const actions = [
      { id: 'action-upload', group: 'Actions', label: 'Upload a note', icon: 'upload_file', run: () => navigate(ROUTES.NOTES) },
      { id: 'action-quiz', group: 'Actions', label: (notes || []).length ? 'Generate a quiz' : 'Upload a note first', icon: 'auto_awesome', run: () => navigate((notes || []).length ? ROUTES.QUIZ_GENERATE : ROUTES.NOTES) },
      { id: 'action-plan', group: 'Actions', label: 'Create a study plan', icon: 'edit_calendar', run: () => navigate(ROUTES.PLANNER_CREATE) },
      { id: 'action-chat', group: 'Actions', label: 'Ask AI', icon: 'smart_toy', run: () => navigate(ROUTES.CHAT) },
      { id: 'action-interview', group: 'Actions', label: 'Start interview practice', icon: 'record_voice_over', run: () => navigate(ROUTES.INTERVIEW) },
    ];
    const destinations = NAV_ITEMS.map((item) => ({
      id: `nav-${item.path}`,
      group: item.section,
      label: item.name,
      icon: item.icon,
      run: () => navigate(item.path),
    }));
    const noteItems = (notes || []).map((note) => ({
      id: `note-${note.id || note._id}`,
      group: 'Notes',
      label: note.title || 'Untitled note',
      hint: note.processingStatus && note.processingStatus !== 'ready' ? note.processingStatus : undefined,
      icon: 'description',
      run: () => navigate(`/app/notes/${note.id || note._id}`),
    }));
    return [...actions, ...destinations, ...noteItems];
  }, [notes, navigate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 12);
    const scored = items
      .map((item) => {
        const label = item.label.toLowerCase();
        const score = label.startsWith(q) ? 0 : label.includes(q) ? 1
          : q.split(/\s+/).every((word) => label.includes(word)) ? 2 : -1;
        return { item, score };
      })
      .filter((x) => x.score >= 0)
      .sort((a, b) => a.score - b.score);
    return scored.map((x) => x.item).slice(0, 20);
  }, [items, query]);


  if (!open) return null;

  const choose = (item) => {
    setOpen(false);
    item.run();
  };

  const onInputKey = (e) => {
    if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      choose(filtered[activeIndex]);
    }
  };

  let lastGroup = null;

  return createPortal(
    <div
      className="app-overlay z-[100] bg-black/50 backdrop-blur-sm flex items-start justify-center p-0 sm:p-6"
      onClick={() => setOpen(false)}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search and commands"
        className="w-full h-full sm:h-auto sm:max-w-xl bg-surface-container-lowest sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 border-b border-outline-variant">
          <span aria-hidden="true" className="material-symbols-outlined text-on-surface">search</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
            onKeyDown={onInputKey}
            aria-label="Search notes, pages, and actions" placeholder="Search notes, pages, and actions"
            aria-label="Search notes, pages, and actions"
            className="flex-1 h-14 bg-transparent border-none outline-none focus:ring-0 text-[15px] font-semibold text-on-surface"
          />
          <button
            onClick={() => setOpen(false)}
            aria-label="Close search"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container"
          >
            <span aria-hidden="true" className="material-symbols-outlined">close</span>
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain p-2" role="listbox" aria-label="Results">
          {filtered.length === 0 ? (
            <p className="p-4 text-sm font-semibold text-on-surface-variant">
              No matches for “{query}”. Try a note title or a page name.
            </p>
          ) : filtered.map((item, index) => {
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <React.Fragment key={item.id}>
                {showGroup && (
                  <p className="px-3 pt-3 pb-1 text-[12px] font-bold uppercase tracking-wider text-on-surface">
                    {item.group}
                  </p>
                )}
                <button
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(item)}
                  className={`w-full flex items-center gap-3 px-3 min-h-[44px] rounded-lg text-left text-[14px] font-semibold ${
                    index === activeIndex ? 'bg-surface-container text-on-surface' : 'text-on-surface hover:bg-surface-container'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{item.icon}</span>
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="text-[12px] font-bold text-warning capitalize">{item.hint}</span>}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <p className="hidden sm:block px-4 py-2.5 border-t border-outline-variant text-[12px] font-semibold text-on-surface-variant">
          Arrow keys to move, Enter to open, Esc to close.
        </p>
      </div>
    </div>,
    document.body
  );
};

export default CommandPalette;
