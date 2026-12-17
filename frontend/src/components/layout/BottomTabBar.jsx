import React, { useState } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { MOBILE_TABS, MOBILE_DRAWER } from '../../constants/nav';

const BottomTabBar = ({ dueTodayCount }) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { logout } = useAuth();

  const toggleDrawer = () => setDrawerOpen(!drawerOpen);
  const closeDrawer = () => setDrawerOpen(false);
  const drawerRef = useFocusTrap(drawerOpen, closeDrawer);

  const mainTabs = MOBILE_TABS;
  const drawerLinks = MOBILE_DRAWER;

  return (
    <>
      {/* Bottom Tab Bar (Mobile Only) */}
      <nav aria-label="Primary" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} className="md:hidden min-h-[56px] w-full bg-surface-container-lowest border-t border-outline-variant flex items-stretch justify-around px-2 z-40 fixed bottom-0 left-0 right-0">
        {mainTabs.map((tab) => {
          const isActive = location.pathname === tab.path || location.pathname.startsWith(tab.path + '/');

          return (
            <NavLink
              key={tab.path}
              to={tab.path}
              className={`flex flex-col items-center justify-center h-full flex-1 transition-all ${
                isActive ? 'text-on-surface font-semibold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="relative">
                <span aria-hidden="true" className={`material-symbols-outlined ${isActive ? 'font-fill-1' : ''}`}>{tab.icon}</span>
                {tab.badgeKey === 'dueToday' && dueTodayCount > 0 && (
                  <span aria-label={`${dueTodayCount} tasks due today`} className="absolute -top-1.5 -right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[12px] font-bold flex items-center justify-center">
                    {dueTodayCount}
                  </span>
                )}
              </span>
              <span className="text-label font-label">{tab.name}</span>
            </NavLink>
          );
        })}

        <button
          aria-label="More menu" aria-expanded={drawerOpen}
          onClick={toggleDrawer}
          className={`flex flex-col items-center justify-center h-full flex-1 transition-all ${
            drawerOpen ? 'text-on-surface font-semibold' : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <span aria-hidden="true" className="material-symbols-outlined">more_horiz</span>
          <span className="text-label font-label">More</span>
        </button>
      </nav>

      {/* Drawer: rendered only while open so closed-drawer controls
          are never focusable while invisible. */}
      {drawerOpen && (
      <div
        className="fixed inset-0 bg-black/40 z-50 md:hidden"
        onClick={closeDrawer}
      >
        <div
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className="absolute bottom-0 w-full bg-surface-container-lowest rounded-t-3xl flex flex-col max-h-[85%]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Handle Bar */}
          <div className="w-full flex flex-col items-center py-4 border-b border-outline-variant">
            <div className="w-12 h-1.5 bg-outline-variant rounded-full mb-3"></div>
            <h2 className="font-section-header text-section-header font-bold text-on-surface">Menu</h2>
          </div>

          {/* Drawer Navigation Items */}
          <div className="flex-grow overflow-y-auto overscroll-contain px-4 py-6 space-y-2" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
            {drawerLinks.map((link) => {
              const isActive = location.pathname.startsWith(link.path);
              return (
                <button
                  key={link.path}
                  onClick={() => {
                    navigate(link.path);
                    closeDrawer();
                  }}
                  className={`w-full flex items-center justify-between p-4 rounded-xl transition-colors ${
                    isActive ? 'bg-surface-container text-on-surface' : 'bg-surface-container-low hover:bg-surface-container text-on-surface'
                  }`}
                >
                  <div className="flex items-center gap-4">
                    <span aria-hidden="true" className="material-symbols-outlined text-on-surface">{link.icon}</span>
                    <span className="font-body text-body font-medium">{link.name}</span>
                  </div>
                  <span aria-hidden="true" className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
                </button>
              );
            })}

            <hr className="border-outline-variant my-4" />

            {/* Logout button */}
            <button
              onClick={async () => {
                closeDrawer();
                await logout();
              }}
              className="w-full py-4 text-error font-medium flex items-center justify-center gap-2 hover:bg-error-container/20 rounded-xl transition-colors"
            >
              <span aria-hidden="true" className="material-symbols-outlined">logout</span>
              Sign Out
            </button>
          </div>
        </div>
      </div>
      )}
    </>
  );
};

export default BottomTabBar;
