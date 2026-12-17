import React, { Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import BottomTabBar from './BottomTabBar';
import RouteLoader from '../ui/RouteLoader';
import * as notesApi from '../../api/notesApi';
import * as plannerApi from '../../api/plannerApi';
import { useAuth } from '../../hooks/useAuth';
import ErrorBanner from '../ui/ErrorBanner';
import CommandPalette from './CommandPalette';

const AppShell = () => {
  const location = useLocation();
  // Quiz IDs are Mongo ObjectIds (24 hex chars), not numbers. The
  // generate and results routes must not match.
  const isQuizTaking = /^\/app\/quizzes\/[0-9a-fA-F]{24}$/.test(location.pathname);
  const isChat = location.pathname === '/app/chat';
  // Only chat is a fixed-height surface with its own message scroll.
  // Every other page flows with the single main page scroll.
  const isFixedHeightPage = isChat;
  const [userCollapsed, setUserCollapsed] = useState(() => {
    try { return localStorage.getItem('pm-sidebar-collapsed') === '1'; } catch { return false; }
  });
  const sidebarCollapsed = isQuizTaking || userCollapsed;
  const toggleSidebar = () => setUserCollapsed((v) => {
    try { localStorage.setItem('pm-sidebar-collapsed', v ? '0' : '1'); } catch { /* private mode */ }
    return !v;
  });
  
  // Publish sidebar width for portalled modal overlays (.app-overlay),
  // which must cover the content area but not the sidebar.
  useEffect(() => {
    document.documentElement.style.setProperty('--app-sidebar-w', sidebarCollapsed ? '60px' : '240px');
    return () => document.documentElement.style.removeProperty('--app-sidebar-w');
  }, [sidebarCollapsed]);

  const [notes, setNotes] = useState(null);
  const [notesLoading, setNotesLoading] = useState(true);
  const [notesError, setNotesError] = useState(null);
  const { authNotice, retryAuthCheck } = useAuth();

  const fetchNotes = useCallback(async (forceFresh = false) => {
    try {
      setNotesLoading(true);
      setNotesError(null);
      const data = await notesApi.getAllNotes({ forceFresh: forceFresh === true });
      setNotes(Array.isArray(data) ? data : []);
    } catch {
      // Keep notes null so pages show an error, not a fake empty state.
      setNotesError('Could not load your notes. Please check your connection and retry.');
    } finally {
      setNotesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotes();
  }, [fetchNotes]);

  const notesCount = notes !== null ? notes.length : null;
  const [dueTodayCount, setDueTodayCount] = useState(null);
  const [swUpdate, setSwUpdate] = useState(null);
  useEffect(() => {
    const onUpdate = (e) => setSwUpdate(e.detail);
    window.addEventListener('pm:sw-update', onUpdate);
    return () => window.removeEventListener('pm:sw-update', onUpdate);
  }, []);
  const missionFetchedAt = useRef(0);
  const mainRef = useRef(null);
  // Chat is fixed-height; its scroll must never carry into other pages.
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [location.pathname]);
  useEffect(() => {
    // The due-today badge only changes when tasks change (dashboard or
    // planner) or with time. Refetching on every navigation was waste.
    const taskSurface = ['/app/dashboard', '/app/planner'].includes(location.pathname);
    if (!taskSurface && Date.now() - missionFetchedAt.current < 60000) return undefined;
    missionFetchedAt.current = Date.now();
    let active = true;
    plannerApi.getTodaysMission()
      .then((mission) => {
        if (!active) return;
        const tasks = mission?.tasks || [];
        setDueTodayCount(mission?.expired ? 0 : tasks.filter((task) => !task.completed).length);
      })
      .catch(() => { if (active) setDueTodayCount(null); });
    return () => { active = false; };
  }, [location.pathname]);

  return (
    <div className="relative h-dvh overflow-hidden bg-background text-on-surface font-sans">
      {/* Same soft paper shapes as the auth pages */}
      <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-56 h-[320px] w-[440px] rounded-full bg-surface-container/60" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-64 -left-40 h-[260px] w-[360px] rounded-full bg-surface-container/60" />
      {/* Sidebar - Desktop Only */}
      <div className="hidden md:block">
        <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} notesCount={notesCount} dueTodayCount={dueTodayCount} />
      </div>

      {/* Main Content wrapper */}
      <div className={`relative z-10 flex flex-col min-w-0 h-dvh overflow-hidden transition-all duration-150 ${
        sidebarCollapsed ? 'md:ml-[60px]' : 'md:ml-sidebar_width'
      }`}>
        {/* Top Header */}
        {!isQuizTaking && <Topbar notes={notes} />}

        {authNotice && <ErrorBanner message={authNotice} onRetry={retryAuthCheck} />}

      {/* Page Canvas */}
        <main ref={mainRef} className={`flex-1 overflow-x-hidden pb-[calc(72px+env(safe-area-inset-bottom))] md:pb-0 px-4 md:px-6 relative ${
          isFixedHeightPage ? 'overflow-y-hidden flex flex-col' : 'overflow-y-auto overscroll-contain'
        }`}>
          <div key={location.pathname} className={`mx-auto w-full max-w-6xl ${
            isFixedHeightPage
              ? 'flex-1 flex flex-col min-h-0 py-4'
              : 'py-6'
          }`}>
            <Suspense fallback={<RouteLoader fullscreen={false} />}>
              <Outlet context={{ notes, setNotes, fetchNotes, notesLoading, notesError }} />
            </Suspense>
          </div>
        </main>
      </div>

      <CommandPalette notes={notes || []} />
      {/* Never offer a reload mid-quiz; the prompt returns on the next page. */}
      {swUpdate && !isQuizTaking && (
        <div role="status" className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 bg-inverse-surface text-inverse-on-surface px-4 py-3 rounded-xl shadow-2xl max-w-[calc(100vw-2rem)]">
          <p className="text-[13px] font-semibold">A new version is ready.</p>
          <button onClick={() => swUpdate.apply()} className="min-h-[40px] px-3 rounded-lg bg-action text-on-action text-[13px] font-bold">
            Update now
          </button>
          <button onClick={() => setSwUpdate(null)} aria-label="Dismiss update prompt" className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-inverse-on-surface/10">
            <span aria-hidden="true" className="material-symbols-outlined">close</span>
          </button>
        </div>
      )}

      {/* Bottom Nav Bar - Mobile Only */}
      {!isQuizTaking && <BottomTabBar dueTodayCount={dueTodayCount} />}
    </div>
  );
};

export default AppShell;
