import React, { useState, useEffect } from 'react';
import { API, apiFetch as fetch } from '../config';

export default function Dashboard({ onNavigate }) {
  const [stats, setStats] = useState(null);
  const [recentOrders, setRecentOrders] = useState([]);
  const [menu, setMenu] = useState([]);
  const [providers, setProviders] = useState([]);

  const loadDashboard = () => {
    const jsonOk = r => r.ok ? r.json() : Promise.reject();
    fetch(`${API}/stats`).then(jsonOk).then(setStats).catch(() => {});
    fetch(`${API}/orders`).then(jsonOk).then(d => Array.isArray(d) && setRecentOrders(d.slice(0, 5))).catch(() => {});
    fetch(`${API}/menu`).then(jsonOk).then(d => Array.isArray(d) && setMenu(d)).catch(() => {});
    fetch(`${API}/providers`).then(jsonOk).then(d => Array.isArray(d) && setProviders(d)).catch(() => {});
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const togglePrimaryAvailability = async () => {
    const primary = providers.find(p => p.id === 'prov-truck-1');
    if (!primary) return;
    const nextAvail = !primary.isAvailable;
    const res = await fetch(`${API}/providers/prov-truck-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isAvailable: nextAvail,
        status: nextAvail ? 'Serving' : 'Paused'
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.error || 'Failed to update provider availability');
    }
    loadDashboard();
  };

  const primaryProvider = providers.find(p => p.id === 'prov-truck-1');

  const cards = stats ? [
    { icon: '📋', value: stats.todayOrders, label: "Today's Orders", action: () => onNavigate('orders') },
    { icon: '💰', value: `₹${stats.totalGMV?.toLocaleString('en-IN')}`, label: 'Total GMV', action: () => onNavigate('analytics') },
    { icon: '🏦', value: `₹${stats.totalVendorEarnings?.toLocaleString('en-IN')}`, label: 'Vendor Net Earnings', action: () => onNavigate('analytics') },
    { icon: '🏃', value: stats.activeMembers, label: 'RefuelPass Members', action: () => onNavigate('members', { filter: 'active' }) },
    { icon: '⭐', value: `${stats.avgFeedbackRating}★`, label: `Validation (${stats.feedbackCount})`, action: () => onNavigate('validation') },
  ] : [];

  return (
    <div>
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">REFUEL<span>HUB</span> VENDOR CONSOLE</h1>
          <div style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {primaryProvider && (
            <button
              className={`btn ${primaryProvider.isAvailable ? 'btn-green' : 'btn-danger'}`}
              onClick={togglePrimaryAvailability}
              title="Toggle live order acceptance"
            >
              {primaryProvider.isAvailable ? '🟢 Truck Accepting Orders' : '🔴 Truck Paused (Offline)'}
            </button>
          )}
          <button
            className="btn btn-primary"
            onClick={() => onNavigate('orders', { openOrderModal: true })}
          >
            ➕ New Order
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => onNavigate('location')}
          >
            📍 Fleet & Availability
          </button>
        </div>
      </div>

      {/* Weather & Live GPS Mini Banner */}
      <div
        className="interactive-card"
        onClick={() => onNavigate('location')}
        style={{
          background: 'linear-gradient(135deg, var(--surface) 0%, rgba(255,92,0,0.12) 100%)',
          border: '1px solid rgba(255,92,0,0.4)',
          borderRadius: 'var(--radius)',
          padding: '16px 20px',
          marginBottom: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          transition: 'all 0.2s'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ fontSize: '2rem' }}>🚚</span>
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--orange)' }}>
              LIVE AT: {stats?.activeLocation || 'Cubbon Park Main Gate'}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
              {stats?.weatherCondition || 'Clear Sky'} | Fridge: {stats?.fridgeTemperature || '3.8°C'} | {stats?.availableProviders || 4}/{stats?.totalProviders || 4} Providers Online
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="badge badge-green">LIVE GPS ACTIVE</span>
          <span style={{ color: 'var(--orange)', fontSize: '1.2rem' }}>➔</span>
        </div>
      </div>

      {/* Clickable Stat Cards */}
      <div className="stats-grid">
        {cards.map((c, i) => (
          <div
            className="stat-card interactive-card"
            key={i}
            onClick={c.action}
            style={{ cursor: 'pointer' }}
          >
            <div className="stat-icon">{c.icon}</div>
            <div className="stat-value">{c.value ?? '–'}</div>
            <div className="stat-label">{c.label}</div>
            <div className="stat-card-hint">Click to view ➔</div>
          </div>
        ))}
      </div>

      {/* Orders Table & Quick Actions */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '24px' }}>
        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">RECENT ORDERS & EARNINGS</div>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('orders')}>Manage All ➔</button>
          </div>
          {recentOrders.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">📋</div>
              <div className="empty-text">No orders recorded yet</div>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr><th>Athlete</th><th>Total</th><th>Net Payout</th><th>Status</th></tr>
              </thead>
              <tbody>
                {recentOrders.map(o => (
                  <tr key={o.id} onClick={() => onNavigate('orders')} style={{ cursor: 'pointer' }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{o.customerName}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{o.pickupStop || 'Cubbon Park'} · {o.pickupTime || o.time}</div>
                    </td>
                    <td style={{ fontFamily: 'Space Mono, monospace' }}>₹{o.total}</td>
                    <td style={{ fontFamily: 'Space Mono, monospace', color: 'var(--green)' }}>
                      ₹{o.vendorNetEarnings ?? Math.round(o.total * 0.88)}
                    </td>
                    <td>
                      <span className={`badge ${o.status === 'completed' ? 'badge-green' : o.status === 'ready' ? 'badge-blue' : 'badge-yellow'}`}>
                        {o.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">VENDOR OPERATIONS SHORTCUTS</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {[
              { icon: '🥗', text: 'Manage nutrition catalogue & stock availability', color: 'var(--orange)', action: () => onNavigate('menu') },
              { icon: '📍', text: 'Toggle fleet availability & move route stops', color: 'var(--green)', action: () => onNavigate('location') },
              { icon: '📋', text: 'Process orders (Pending → Preparing → Ready)', color: 'var(--yellow)', action: () => onNavigate('orders') },
              { icon: '⭐', text: 'Review athlete validation & route requests', color: '#0091ff', action: () => onNavigate('validation') },
              { icon: '📊', text: 'Inspect business model & 12-mo projections', color: 'var(--green)', action: () => onNavigate('analytics') },
            ].map((a, i) => (
              <div
                key={i}
                onClick={a.action}
                className="interactive-card"
                style={{
                  display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '11px 16px', borderRadius: 'var(--radius-sm)',
                  background: 'var(--surface2)', border: '1px solid var(--border)',
                  cursor: 'pointer'
                }}
              >
                <span style={{ fontSize: '1.2rem' }}>{a.icon}</span>
                <span style={{ fontSize: '0.84rem', color: 'var(--text)', flex: 1 }}>{a.text}</span>
                <span style={{ color: a.color, fontSize: '0.9rem' }}>➔</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Menu & Stock Highlights */}
      <div className="section-card">
        <div className="section-card-header">
          <div className="section-card-title">POPULAR NUTRITION ITEMS & STOCK STATUS</div>
          <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('menu')}>Manage Stock ➔</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          {menu.slice(0, 4).map(item => (
            <div
              key={item.id}
              onClick={() => onNavigate('menu')}
              className="interactive-card"
              style={{
                padding: '16px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--surface2)',
                border: '1px solid var(--border)',
                cursor: 'pointer'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontSize: '1.6rem' }}>{item.icon || '🥤'}</span>
                <span className="badge badge-yellow">★ {item.rating}</span>
              </div>
              <div style={{ fontWeight: 600, fontSize: '0.92rem', marginBottom: '4px' }}>{item.name}</div>
              <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.2rem', color: 'var(--green)' }}>₹{item.price}</div>
              <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                <span className="badge badge-orange">{item.protein} Protein</span>
                <span className={`badge ${item.availability === 'sold_out' ? 'badge-red' : item.availability === 'low_stock' ? 'badge-yellow' : 'badge-green'}`}>
                  {item.availability === 'sold_out' ? 'Sold Out' : item.availability === 'low_stock' ? 'Low Stock' : 'In Stock'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
