import { GPSControl } from '../components/Operations';
import React, { useState, useEffect } from 'react';
import RouteMap from '../components/RouteMap';
import { API, apiFetch as fetch } from '../config';

export default function LiveLocation({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showStopModal, setShowStopModal] = useState(false);
  const [stopForm, setStopForm] = useState({
    name: '',
    area: 'Bengaluru',
    lat: '12.9716',
    lng: '77.5946',
    time: '06:00 AM - 08:30 AM',
    expectedFootfall: '100-150 athletes'
  });

  const fetchLocation = () => {
    fetch(`${API}/location`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(d => {
        setData(d);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    fetchLocation();
    const interval = setInterval(fetchLocation, 5000);
    return () => clearInterval(interval);
  }, []);

  const updateStatus = async (status) => {
    const res = await fetch(`${API}/location`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.error || 'Could not update status');
    }
    fetchLocation();
  };

  const updateProvider = async (providerId, patch) => {
    const res = await fetch(`${API}/providers/${providerId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.error || 'Could not update provider');
    }
    fetchLocation();
  };

  const addStop = async (e) => {
    e.preventDefault();
    if (!stopForm.name.trim()) return;
    const res = await fetch(`${API}/routes/stops`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stopForm)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.error || 'Could not add route stop');
    }
    setShowStopModal(false);
    setStopForm({ name: '', area: 'Bengaluru', lat: '12.9716', lng: '77.5946', time: '06:00 AM - 08:30 AM', expectedFootfall: '100-150 athletes' });
    fetchLocation();
  };

  if (loading) {
    return <div style={{ padding: '40px', color: 'var(--text-dim)' }}>Loading Live GPS & Fleet Availability...</div>;
  }

  const loc = data?.location || {};
  const routes = data?.routes || [];
  const providers = data?.providers || [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">FLEET GPS <span>& STOP AVAILABILITY</span></h1>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
            Manage Nutrition Provider Availability, Active Stops & Route Telemetry
          </div>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" onClick={() => setShowStopModal(true)}>
            + Add Route Stop
          </button>
          <button className="btn btn-ghost" onClick={() => onNavigate && onNavigate('chat')}>
            💬 Crew Chat
          </button>
        </div>
      </div>

      <GPSControl providerId="prov-truck-1" externalProvider={providers.find(p => p.id === 'prov-truck-1')} onProviderChange={fetchLocation} />
      {/* Weather & Cold Chain Alert Banner */}
      <div style={{
        background: loc.isRainWarning
          ? 'linear-gradient(135deg, rgba(255,23,68,0.2) 0%, rgba(30,30,30,0.9) 100%)'
          : 'linear-gradient(135deg, rgba(0,230,118,0.1) 0%, rgba(255,92,0,0.1) 100%)',
        border: `1px solid ${loc.isRainWarning ? 'var(--red)' : 'var(--orange)'}`,
        borderRadius: 'var(--radius)',
        padding: '16px 20px',
        marginBottom: '20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ fontSize: '2rem' }}>{loc.isRainWarning ? '🌧️' : '☀️'}</span>
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>
              ROUTE CONDITION: <span style={{ color: 'var(--orange)' }}>{loc.weatherCondition}</span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
              Temp: {loc.temperature} | Primary Hub: {loc.activeStopName}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.68rem', color: 'var(--text-muted)' }}>COLD CHAIN FRIDGE</div>
            <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.2rem', color: 'var(--green)' }}>
              ❄️ {loc.coldChainTemp} ({loc.coldChainStatus})
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Provider Availability Matrix */}
      <div className="section-card">
        <div className="section-card-header">
          <div className="section-card-title">PROVIDER AVAILABILITY & DISPATCH CONTROLS</div>
          <span className="badge badge-green">{providers.filter(p => p.isAvailable).length}/{providers.length} ACCEPTING ORDERS</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
          {providers.map(p => (
            <div key={p.id} style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--surface2)', border: `1px solid ${p.isAvailable ? 'var(--green)' : 'var(--border)'}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: '0.92rem' }}>{p.name}</strong>
                <span className={`badge ${p.isAvailable ? 'badge-green' : 'badge-red'}`}>
                  {p.isAvailable ? 'ONLINE' : 'PAUSED'}
                </span>
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginBottom: 10 }}>
                {p.type} · Stop: <strong>{p.activeStopName}</strong>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <select
                  value={p.status}
                  onChange={e => updateProvider(p.id, { status: e.target.value, isAvailable: e.target.value !== 'Offline' && e.target.value !== 'Paused' })}
                  style={{ fontSize: '0.76rem', padding: '6px 8px' }}
                >
                  <option value="Serving">🟢 Serving</option>
                  <option value="In Transit">🚚 In Transit</option>
                  <option value="Paused">⏸️ Paused</option>
                  <option value="Offline">🔴 Offline</option>
                </select>
                <select
                  value={p.activeStopId}
                  onChange={e => updateProvider(p.id, { activeStopId: e.target.value })}
                  style={{ fontSize: '0.76rem', padding: '6px 8px' }}
                >
                  {routes.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
                </select>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: '20px', alignItems: 'start' }}>
        <div className="section-card" style={{ padding: 0, overflow: 'hidden' }}>
          <RouteMap
            providers={providers}
            stops={routes}
            matchedProviderIds={providers.filter(p => p.isAvailable).map(p => p.id)}
            selectedProviderId="prov-truck-1"
            height={460}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="section-card">
            <div className="section-card-title" style={{ marginBottom: '12px' }}>PRIMARY TRUCK STATUS</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              {['Serving', 'In Transit', 'Paused', 'Offline'].map(st => (
                <button
                  key={st}
                  onClick={() => updateStatus(st)}
                  className={`btn btn-sm ${loc.status === st ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ justifyContent: 'center' }}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="section-card">
            <div className="section-card-header">
              <div className="section-card-title">BENGALURU ATHLETIC HUBS</div>
              <span className="badge badge-orange">{routes.length} STOPS</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '290px', overflowY: 'auto' }}>
              {routes.map(stop => (
                <div
                  key={stop.id}
                  onClick={async () => {
                    await fetch(`${API}/location`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        activeStopId: stop.id,
                        activeStopName: stop.name,
                        lat: stop.lat,
                        lng: stop.lng,
                        status: 'Serving'
                      })
                    });
                    fetchLocation();
                  }}
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius-sm)',
                    background: stop.active ? 'var(--orange-glow)' : 'var(--surface2)',
                    border: `1px solid ${stop.active ? 'var(--orange)' : 'var(--border)'}`,
                    cursor: 'pointer'
                  }}
                  className="interactive-card"
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontWeight: 600, fontSize: '0.88rem', color: stop.active ? 'var(--orange)' : 'var(--text)' }}>
                      {stop.active ? '🚚 ' : '📍 '} {stop.name}
                    </span>
                    {stop.active && <span className="badge badge-green">ACTIVE STOP</span>}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
                    ⏰ {stop.time}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    👥 Expected: {stop.expectedFootfall}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {showStopModal && (
        <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && setShowStopModal(false)}>
          <div className="modal">
            <div className="modal-title">ADD NEW ATHLETIC ROUTE STOP</div>
            <form onSubmit={addStop} className="form-grid">
              <div className="form-group">
                <label className="form-label">Stop Name *</label>
                <input value={stopForm.name} onChange={e => setStopForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Sankey Tank North Gate" required />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Latitude *</label>
                  <input value={stopForm.lat} onChange={e => setStopForm(f => ({ ...f, lat: e.target.value }))} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Longitude *</label>
                  <input value={stopForm.lng} onChange={e => setStopForm(f => ({ ...f, lng: e.target.value }))} required />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Operating Window</label>
                  <input value={stopForm.time} onChange={e => setStopForm(f => ({ ...f, time: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Expected Footfall</label>
                  <input value={stopForm.expectedFootfall} onChange={e => setStopForm(f => ({ ...f, expectedFootfall: e.target.value }))} />
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setShowStopModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Stop</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
