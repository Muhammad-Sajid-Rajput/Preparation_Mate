import React, { Suspense, useState, useEffect, useCallback } from 'react';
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
  const isQuizTaking = /^\/app\/quizzes\/\d+$/.test(location.pathname);
  const isQuizHistory = location.pathname === '/app/quizzes';
  const isKnowledgeGaps = location.pathname === '/app/gaps';
  const isChat = location.pathname === '/app/chat';
  const isQuizHistoryOrTakingOrGaps = isQuizTaking || isQuizHistory || isKnowledgeGaps || isChat;
  
  const [notes, setNotes] = useState(null);
  const [notesLoading, setNotesLoading] = useState(true);
  const [notesError, setNotesError] = useState(null);
  const { authNotice, retryAuthCheck } = useAuth();

  const fetchNotes = useCallback(async () => {
    try {
      setNotesLoading(true);
      setNotesError(null);
      const data = await notesApi.getAllNotes();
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
  useEffect(() => {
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
    <div className="h-screen overflow-hidden bg-background text-on-surface flex flex-col font-sans">
      {/* Sidebar - Desktop Only */}
      <div className="hidden md:block">
        <Sidebar collapsed={isQuizTaking} notesCount={notesCount} dueTodayCount={dueTodayCount} />
      </div>

      {/* Main Content wrapper */}
      <div className={`flex-1 flex flex-col h-screen overflow-hidden transition-all duration-150 ${
        isQuizTaking ? 'md:ml-[60px]' : 'md:ml-sidebar_width'
      }`}>
        {/* Top Header */}
        {!isQuizTaking && <Topbar />}

        {authNotice && <ErrorBanner message={authNotice} onRetry={retryAuthCheck} />}

      {/* Page Canvas */}
        <main className={`flex-1 overflow-x-hidden pb-topbar_height md:pb-0 px-4 md:px-6 relative ${
          isQuizHistoryOrTakingOrGaps ? 'overflow-y-hidden flex flex-col' : 'overflow-y-auto'
        }`}>
          <div key={location.pathname} className={`mx-auto w-full animate-fade-up max-w-6xl ${
            isQuizHistoryOrTakingOrGaps
              ? `flex-1 flex flex-col min-h-0 ${isQuizTaking ? 'py-2' : 'py-4'}`
              : 'py-6'
          }`}>
            <Suspense fallback={<RouteLoader fullscreen={false} />}>
              <Outlet context={{ notes, setNotes, fetchNotes, notesLoading, notesError }} />
            </Suspense>
          </div>
        </main>
      </div>

      <CommandPalette notes={notes || []} />

      {/* Bottom Nav Bar - Mobile Only */}
      {!isQuizTaking && <BottomTabBar dueTodayCount={dueTodayCount} />}
    </div>
  );
};

export default AppShell;
