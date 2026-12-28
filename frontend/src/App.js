import { Reviews, removePush } from './components/Community';
import React, { useEffect, useState } from 'react';
import Dashboard from './pages/Dashboard';
import LiveLocation from './pages/LiveLocation';
import Orders from './pages/Orders';
import Members from './pages/Members';
import Partners from './pages/Partners';
import Analytics from './pages/Analytics';
import VendorChat from './pages/VendorChat';
import CustomerPortal from './pages/CustomerPortal';
import LoginModal from './components/LoginModal';
import Landing from './pages/Landing';
import MenuManager from './pages/MenuManager';
import Validation from './pages/Validation';
import { API, apiFetch as fetch } from './config';
import './styles/app.css';
import './styles/operations.css';

import { Launch } from './pages/Launch';

const NAV = [
  { id: 'launch', label: 'Pilot & launch', icon: '◎' },
  { id: 'dashboard', label: 'Vendor Dashboard', icon: '⚡' },
  { id: 'inventory', label: 'Menu & Availability', icon: '📦' },
  { id: 'orders', label: 'Orders & Pre-Orders', icon: '📋' },
  { id: 'location', label: 'Live GPS & Route', icon: '📍' },
  { id: 'members', label: 'Passes & Streaks', icon: '🏃' },
  { id: 'partners', label: 'Run Club Partners', icon: '🤝' },
  { id: 'applications', label: 'Vendor applications', icon: '✓' },
  { id: 'analytics', label: 'Financials & Validation', icon: '📊' },
  { id: 'chat', label: 'Crew Live Chat', icon: '💬' },
];

export default function App() {
  const [page, setPage] = useState('dashboard');
  const [autoOpenOrderModal, setAutoOpenOrderModal] = useState(false);
  const [autoOpenMemberModal, setAutoOpenMemberModal] = useState(false);
  const [initialFilter, setInitialFilter] = useState('');
  const [liveStopName, setLiveStopName] = useState('Cubbon Park');

  const [showCustomerPortal, setShowCustomerPortal] = useState(() => {
    const p = window.location.pathname;
    return p.startsWith('/customer') || p.startsWith('/athlete');
  });

  const [showLanding, setShowLanding] = useState(() => {
    const p = window.location.pathname;
    return p === '/' || p === '';
  });

  const [currentUser, setCurrentUser] = useState(null);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    localStorage.removeItem('refuel_user');
    localStorage.removeItem('refuel_token');
    let alive = true;
    const expired = () => {
      setCurrentUser(null);
      setShowLanding(true);
      window.history.replaceState({}, '', '/');
    };
    window.addEventListener('session-expired', expired);
    fetch(API + '/auth/session').then(r => r.json()).then(data => {
      if (alive) setCurrentUser(data.user || null);
    }).catch(() => {}).finally(() => { if (alive) setChecking(false); });
    return () => { alive = false; window.removeEventListener('session-expired', expired); };
  }, []);
  const [showLoginModal, setShowLoginModal] = useState(false);

  useEffect(() => {
    fetch(`${API}/location`)
      .then(r => r.json())
      .then(d => {
        if (d?.location?.activeStopName) setLiveStopName(d.location.activeStopName.split('(')[0].trim());
      })
      .catch(() => {});
  }, [page, showCustomerPortal]);

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      setShowLanding(path === '/' || path === '');
      setShowCustomerPortal(path.startsWith('/customer') || path.startsWith('/athlete'));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleLogout = async () => {
    try {
      if (currentUser?.role === 'customer') await removePush().catch(() => {});
      const response = await fetch(API + '/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error();
      setCurrentUser(null);
      setPage('dashboard');
      openHome();
    } catch {
      window.alert('Sign out failed. Please retry before leaving this device.');
    }
  };

  const openAthletePortal = tab => {
    setShowLanding(false);
    setShowCustomerPortal(true);
    window.history.pushState({}, '', '/athlete' + (['pilot','pass'].includes(tab) ? '?tab='+tab : ''));
  };

  const openVendorConsole = () => {
    setShowLanding(false);
    setShowCustomerPortal(false);
    window.history.pushState({}, '', '/vendor');
  };

  const openHome = () => {
    setShowLanding(true);
    window.history.pushState({}, '', '/');
  };

  const navigateTo = (targetPage, options = {}) => {
    setPage(targetPage === 'menu' ? 'inventory' : targetPage);
    if (options.openOrderModal) setAutoOpenOrderModal(true);
    if (options.openMemberModal) setAutoOpenMemberModal(true);
    if (options.filter) setInitialFilter(options.filter);
  };

  const pages = {
    dashboard: <Dashboard onNavigate={navigateTo} />,
    inventory: <MenuManager />,
    menu: <MenuManager />,
    validation: <Validation onNavigate={navigateTo} />,
    location: <LiveLocation onNavigate={navigateTo} />,
    orders: <Orders autoOpenModal={autoOpenOrderModal} resetModalFlag={() => setAutoOpenOrderModal(false)} onNavigate={navigateTo} />,
    members: <Members autoOpenModal={autoOpenMemberModal} resetModalFlag={() => setAutoOpenMemberModal(false)} initialFilter={initialFilter} onNavigate={navigateTo} />,
    partners: <Partners initialFilter={initialFilter} onNavigate={navigateTo} />,
    launch: <Launch />,
    applications: <Reviews />,
    analytics: <Analytics onNavigate={navigateTo} />,
    chat: <VendorChat />
  };

  if (checking) return null;
  if (showLanding) {
    return (
      <>
        <Landing
          onOpenCustomer={openAthletePortal}
          onOpenCrew={openVendorConsole}
          onOpenAuth={() => setShowLoginModal(true)}
        />
        <LoginModal
          isOpen={showLoginModal}
          onClose={() => setShowLoginModal(false)}
          onLoginSuccess={user => {
            setShowLoginModal(false);
            setCurrentUser(user);
            if (user.role !== 'customer') openVendorConsole();
            else openAthletePortal();
          }}
        />
      </>
    );
  }

  if (showCustomerPortal) {
    return (
      <>
        <CustomerPortal
          onBack={openVendorConsole}
          onHome={openHome}
          currentUser={currentUser}
          onOpenAuth={() => setShowLoginModal(true)}
          onLogout={handleLogout}
        />
        <LoginModal
          isOpen={showLoginModal}
          onClose={() => setShowLoginModal(false)}
          onLoginSuccess={user => { setShowLoginModal(false); setCurrentUser(user); if (user.role !== "customer") openVendorConsole(); }}
        />
      </>
    );
  }

  if (!currentUser || currentUser.role === 'customer') {
    return <LoginModal isOpen onClose={openHome} onLoginSuccess={user => {
      setCurrentUser(user);
      if (user.role === 'customer') openAthletePortal();
    }} />;
  }
  const vendor = currentUser.role === 'vendor';
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button
          className="sidebar-brand-btn"
          onClick={openHome}
          title="Return to Landing Page"
        >
          <div className="sidebar-brand">
            <span className="brand-icon">🚚</span>
            <div>
              <div className="brand-name">REFUEL</div>
              <div className="brand-sub">VENDOR OPS</div>
            </div>
          </div>
        </button>

        <nav className="sidebar-nav">
          {NAV.filter(n => !vendor || n.id === 'orders').map(n => (
            <button
              key={n.id}
              className={`nav-item ${page === n.id ? 'active' : ''}`}
              onClick={() => {
                setPage(n.id);
                setInitialFilter('');
              }}
              title={`View ${n.label}`}
            >
              <span className="nav-icon">{n.icon}</span>
              <span className="nav-label">{n.label}</span>
              {n.badge && <span className="sidebar-badge">{n.badge}</span>}
              {page === n.id && <span className="nav-active-bar" />}
            </button>
          ))}
        </nav>

        {!vendor && <div className="sidebar-footer">
          <button
            onClick={() => setPage('location')}
            className="truck-status-btn"
            title="Click to view Live GPS Location & Route"
          >
            <div className="truck-status">
              <span className="status-dot" />
              <span>{liveStopName}</span>
            </div>
          </button>
        </div>}
      </aside>

      <main className="main-content">
        <div className="portal-switch-bar">
          <span>
            Vendor Operations Console{currentUser ? ` • Signed in as ${currentUser.name}` : ''}
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="btn btn-ghost btn-sm" onClick={handleLogout}>Sign out</button>
            <button className="btn btn-ghost btn-sm" onClick={openHome}>Home</button>
            <button className="btn btn-primary btn-sm" onClick={openAthletePortal}>
              Open Athlete Portal ➔
            </button>
          </div>
        </div>
        {vendor ? <Orders providerId={currentUser.providerId} /> : pages[page] || <Dashboard onNavigate={navigateTo} />}
      </main>

      <LoginModal
        isOpen={showLoginModal}
        onClose={() => setShowLoginModal(false)}
        onLoginSuccess={user => { setShowLoginModal(false); setCurrentUser(user); }}
      />
    </div>
  );
}
