import React, { useEffect, useState } from 'react';
import { API, apiFetch as fetch } from '../config';

export default function Validation({ onNavigate }) {
  const [data, setData] = useState({ summary: {}, feedback: [], routeRequests: [] });
  const [loading, setLoading] = useState(true);
  const [deployMessage, setDeployMessage] = useState('');

  const loadValidation = () => {
    fetch(`${API}/feedback`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(d => {
        setData(d);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    loadValidation();
  }, []);

  const deployStopFromRequest = async (req) => {
    const res = await fetch(`${API}/routes/stops`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: req.hubName,
        area: 'Community Requested',
        lat: req.lat,
        lng: req.lng,
        time: req.preferredTime,
        expectedFootfall: `${Math.max(80, (req.votes || 10) * 5)}+ athletes`
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return alert(err.error || 'Could not deploy stop');
    }
    setDeployMessage(`Deployed "${req.hubName}" into active Route Stops!`);
    setTimeout(() => setDeployMessage(''), 4000);
    loadValidation();
  };

  if (loading) {
    return <div style={{ padding: 40, color: 'var(--text-dim)' }}>Loading Athlete Validation Insights...</div>;
  }

  const s = data.summary || {};
  const wtpEntries = Object.entries(s.willingnessCounts || {});
  const catEntries = Object.entries(s.categoryCounts || {});

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">ATHLETE <span>VALIDATION & FEEDBACK</span></h1>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
            Pilot Feedback, Willingness-to-Pay Signals & Route Stop Demand
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => onNavigate && onNavigate('location')}>
          📍 View Route Network
        </button>
      </div>

      {deployMessage && (
        <div style={{ padding: '12px 16px', marginBottom: 18, background: 'rgba(85,216,154,0.15)', border: '1px solid var(--green)', borderRadius: 8, color: 'var(--green)' }}>
          ✅ {deployMessage}
        </div>
      )}

      {/* Validation KPIs */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon">📝</div>
          <div className="stat-value">{s.totalResponses || 0}</div>
          <div className="stat-label">Athlete Responses</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">⭐</div>
          <div className="stat-value" style={{ color: 'var(--yellow)' }}>{s.avgRating || 0} / 5</div>
          <div className="stat-label">Avg Validation Score</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">👍</div>
          <div className="stat-value" style={{ color: 'var(--green)' }}>{s.recommendRatePct || 0}%</div>
          <div className="stat-label">Would Recommend</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">✅</div>
          <div className="stat-value">{s.verifiedCount || 0}</div>
          <div className="stat-label">Verified Order Reviews</div>
        </div>
      </div>

      {/* Willingness to Pay + Feedback Categories */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 24 }}>
        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">WILLINGNESS TO PAY SIGNALS</div>
            <span className="badge badge-orange">PRICING VALIDATION</span>
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            {wtpEntries.map(([tier, count]) => {
              const pct = Math.round((count / Math.max(1, s.totalResponses)) * 100);
              return (
                <div key={tier}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 4 }}>
                    <span>{tier}</span>
                    <strong style={{ color: 'var(--green)', fontFamily: 'Space Mono, monospace' }}>{count} ({pct}%)</strong>
                  </div>
                  <div style={{ height: 8, background: 'var(--surface3)', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: 'var(--orange)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">TOP VALIDATED VALUE DRIVERS</div>
            <span className="badge badge-green">PILOT INSIGHTS</span>
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            {catEntries.map(([cat, count]) => {
              const pct = Math.round((count / Math.max(1, s.totalResponses)) * 100);
              return (
                <div key={cat}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: 4 }}>
                    <span>{cat}</span>
                    <strong style={{ color: 'var(--orange)', fontFamily: 'Space Mono, monospace' }}>{count} mentions ({pct}%)</strong>
                  </div>
                  <div style={{ height: 8, background: 'var(--surface3)', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: 'var(--green)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Community Route Demand Requests */}
      <div className="section-card">
        <div className="section-card-header">
          <div className="section-card-title">ATHLETE ROUTE EXPANSION DEMAND</div>
          <span className="badge badge-yellow">{data.routeRequests?.length || 0} REQUESTED CORRIDORS</span>
        </div>
        <table className="data-table">
          <thead>
            <tr>
              <th>Requested Hub / Park</th>
              <th>Training Route</th>
              <th>Preferred Window</th>
              <th>Athlete Votes</th>
              <th>Expansion Action</th>
            </tr>
          </thead>
          <tbody>
            {(data.routeRequests || []).map(req => (
              <tr key={req.id}>
                <td style={{ fontWeight: 600 }}>📍 {req.hubName}</td>
                <td style={{ color: 'var(--text-dim)' }}>{req.routeName}</td>
                <td style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.78rem' }}>{req.preferredTime}</td>
                <td><span className="badge badge-orange">▲ {req.votes} votes</span></td>
                <td>
                  <button className="btn btn-primary btn-sm" onClick={() => deployStopFromRequest(req)}>
                    + Add to Active Stops
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Athlete Testimonials */}
      <div className="section-card">
        <div className="section-card-header">
          <div className="section-card-title">ATHLETE FEEDBACK LOG</div>
          <span className="badge badge-yellow">DEMO SEED + LIVE SUBMISSIONS</span>
        </div>
        <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 14 }}>
          Seeded entries are illustrative demo records. Treat feedback as actual pilot validation only after collecting it from consenting athletes.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
          {(data.feedback || []).map(fb => (
            <div key={fb.id} style={{ padding: 16, background: 'var(--surface2)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <div>
                  <strong style={{ fontSize: '0.94rem' }}>{fb.athleteName}</strong>
                  <div style={{ fontSize: '0.74rem', color: 'var(--orange)' }}>{fb.activity}</div>
                </div>
                <span style={{ color: 'var(--yellow)', fontSize: '0.9rem' }}>{'★'.repeat(Math.max(0, Math.min(5, Math.round(Number(fb.rating) || 0))))}</span>
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginBottom: 8 }}>
                Route/Stop: <strong>{fb.routeOrStop}</strong>
              </div>
              <p style={{ fontSize: '0.84rem', lineHeight: 1.5, marginBottom: 10 }}>"{fb.comment}"</p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem' }}>
                <span className="badge badge-blue">{fb.category}</span>
                <span style={{ color: 'var(--green)', fontFamily: 'Space Mono, monospace' }}>
                  {fb.verifiedOrder ? '✓ Verified Order' : 'Pilot Survey'} · {fb.willingnessToPay}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
