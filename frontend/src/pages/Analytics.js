import React, { useState, useEffect } from 'react';
import { API, apiFetch as fetch } from '../config';

export default function Analytics({ onNavigate }) {
  const [data, setData] = useState(null);
  const [feedbackData, setFeedbackData] = useState({ items: [], summary: null });
  const [loading, setLoading] = useState(true);

  // Interactive financial model sliders
  const [scenario, setScenario] = useState('base');
  const [truckCount, setTruckCount] = useState(1);
  const [monthlyOrders, setMonthlyOrders] = useState(420);
  const [avgTicket, setAvgTicket] = useState(215);
  const [marginPercent, setMarginPercent] = useState(42);
  const [activePasses, setActivePasses] = useState(45);
  const [commissionPct, setCommissionPct] = useState(12);

  useEffect(() => {
    const jsonOk = r => r.ok ? r.json() : Promise.reject();
    Promise.all([
      fetch(`${API}/analytics`).then(jsonOk),
      fetch(`${API}/feedback`).then(jsonOk)
    ])
      .then(([analyticsRes, fbRes]) => {
        setData(analyticsRes);
        setFeedbackData(fbRes);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const applyScenario = (mode) => {
    setScenario(mode);
    if (mode === 'conservative') {
      setTruckCount(1);
      setMonthlyOrders(280);
      setAvgTicket(185);
      setMarginPercent(38);
      setActivePasses(25);
    } else if (mode === 'base') {
      setTruckCount(1);
      setMonthlyOrders(420);
      setAvgTicket(215);
      setMarginPercent(42);
      setActivePasses(45);
    } else {
      setTruckCount(3);
      setMonthlyOrders(1450);
      setAvgTicket(235);
      setMarginPercent(45);
      setActivePasses(190);
    }
  };

  if (loading) return <div style={{ padding: '40px', color: 'var(--text-dim)' }}>Loading Financial Projections &amp; Validation Intelligence...</div>;

  const ue = data?.unitEconomics || {};
  const stops = data?.conversionByStop || [];
  const spoilage = data?.spoilageLogs || [];
  const costStructure = data?.costStructure || {};
  const monthlyProjections = data?.monthlyProjection || [];
  const expansionRoadmap = data?.expansionPhases || [];
  const monthlyOperatingCost = 67000;
  const perTruckCapex = ue.initialInvestment || 800000;

  // Interactive model calculations
  const orderGmv = monthlyOrders * avgTicket;
  const ownFoodGrossProfit = Math.round(orderGmv * 0.65 * (marginPercent / 100));
  const partnerCommissionRev = Math.round(orderGmv * 0.35 * (commissionPct / 100));
  const subscriptionMrr = activePasses * 1150;
  const deliveryFeeRev = Math.round(monthlyOrders * 0.3 * 29);
  const totalGrossRevenue = ownFoodGrossProfit + partnerCommissionRev + Math.round(subscriptionMrr * 0.7) + deliveryFeeRev;
  const fixedOpEx = truckCount * (costStructure.totalMonthlyFixedOpex || monthlyOperatingCost);
  const netMonthlyProfit = totalGrossRevenue - fixedOpEx;
  const capexTotal = truckCount * (costStructure.capexPerTruck || perTruckCapex);
  const monthsToPayback = netMonthlyProfit > 0 ? (capexTotal / netMonthlyProfit).toFixed(1) : '∞';

  const maxProjectedRev = Math.max(...monthlyProjections.map(m => m.platformRev), 1);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">FINANCIAL PROJECTIONS <span>&amp; VALIDATION</span></h1>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
            Business Model, Cost Structure, 12-Month Growth Forecast, Expansion &amp; Athlete Validation
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--yellow)', marginTop: 6 }}>
            Seeded operating figures and financial projections are illustrative demo assumptions, not audited results or a committed forecast.
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => onNavigate && onNavigate('orders')}>
          📋 View Live Orders
        </button>
      </div>

      {/* Live Business Model KPIs */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon">💰</div>
          <div className="stat-value">₹{(ue.currentRecordedGMV || 0).toLocaleString('en-IN')}</div>
          <div className="stat-label">Recorded Order GMV</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">🏦</div>
          <div className="stat-value">₹{(ue.totalCommissionRevenue || 0).toLocaleString('en-IN')}</div>
          <div className="stat-label">Platform Commission (12-15%)</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">🔄</div>
          <div className="stat-value">₹{(ue.subscriptionMRR || 0).toLocaleString('en-IN')}</div>
          <div className="stat-label">Active Subscription MRR</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">⭐</div>
          <div className="stat-value" style={{ color: 'var(--green)' }}>
            {feedbackData.summary?.avgRating || 0}/5 ({feedbackData.summary?.recommendRatePct || 0}%)
          </div>
          <div className="stat-label">Athlete Validation &amp; Retention</div>
        </div>
      </div>

      {/* Interactive Cost & Revenue Projections Calculator */}
      <div className="section-card" style={{ marginBottom: 24 }}>
        <div className="section-card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="section-card-title">INTERACTIVE FINANCIAL MODEL &amp; EXPANSION STRESS-TESTER</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {[
              ['conservative', 'Conservative'],
              ['base', 'Base Case'],
              ['aggressive', '3-Truck Scale']
            ].map(([id, label]) => (
              <button
                key={id}
                className={`btn btn-sm ${scenario === id ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => applyScenario(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
          <div className="form-grid" style={{ gap: 12 }}>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Active Trucks: {truckCount}</label>
                <input type="range" min="1" max="8" step="1" value={truckCount} onChange={e => setTruckCount(Number(e.target.value))} />
              </div>
              <div className="form-group">
                <label className="form-label">Monthly Orders: {monthlyOrders}</label>
                <input type="range" min="150" max="3000" step="10" value={monthlyOrders} onChange={e => setMonthlyOrders(Number(e.target.value))} />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Avg Order Value: ₹{avgTicket}</label>
                <input type="range" min="120" max="400" step="5" value={avgTicket} onChange={e => setAvgTicket(Number(e.target.value))} />
              </div>
              <div className="form-group">
                <label className="form-label">Active Refuel Passes: {activePasses}</label>
                <input type="range" min="10" max="500" step="5" value={activePasses} onChange={e => setActivePasses(Number(e.target.value))} />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Gross Food Margin: {marginPercent}%</label>
                <input type="range" min="25" max="60" step="1" value={marginPercent} onChange={e => setMarginPercent(Number(e.target.value))} />
              </div>
              <div className="form-group">
                <label className="form-label">Partner Commission: {commissionPct}%</label>
                <input type="range" min="8" max="20" step="1" value={commissionPct} onChange={e => setCommissionPct(Number(e.target.value))} />
              </div>
            </div>
          </div>

          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>GROSS GMV / MO</div>
                <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.7rem', color: 'var(--text)' }}>₹{orderGmv.toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>NET CONTRIBUTION REV</div>
                <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.7rem', color: 'var(--orange)' }}>₹{totalGrossRevenue.toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>MONTHLY FIXED OPEX</div>
                <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.7rem', color: 'var(--red)' }}>₹{fixedOpEx.toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>NET MONTHLY EBITDA</div>
                <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.7rem', color: netMonthlyProfit >= 0 ? 'var(--green)' : 'var(--red)' }}>
                  ₹{netMonthlyProfit.toLocaleString('en-IN')}
                </div>
              </div>
            </div>
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
              <span>Capex ({truckCount} truck{truckCount > 1 ? 's' : ''}): ₹{capexTotal.toLocaleString('en-IN')}</span>
              <strong style={{ color: 'var(--yellow)', fontFamily: 'Space Mono, monospace' }}>Payback: {monthsToPayback} months</strong>
            </div>
          </div>
        </div>
      </div>

      {/* 12-Month Projections Chart + Cost Breakdown */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 0.65fr', gap: 20, marginBottom: 24 }}>
        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">12-MONTH REVENUE VS OPEX TRAJECTORY</div>
            <span className="badge badge-yellow">ILLUSTRATIVE YEAR 1 SCENARIO</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 8, alignItems: 'end', height: 180, padding: '12px 0' }}>
            {monthlyProjections.map(m => {
              const revHeight = Math.max(12, Math.round((m.platformRev / maxProjectedRev) * 140));
              const costHeight = Math.max(10, Math.round((m.totalCosts / maxProjectedRev) * 140));
              return (
                <div key={m.month} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 145 }}>
                    <div
                      style={{ width: 10, height: revHeight, background: 'var(--green)', borderRadius: '3px 3px 0 0' }}
                      title={`${m.month} Projected platform revenue: ₹${m.platformRev.toLocaleString('en-IN')}`}
                    />
                    <div
                      style={{ width: 10, height: costHeight, background: 'var(--orange)', borderRadius: '3px 3px 0 0', opacity: 0.75 }}
                      title={`${m.month} OpEx: ₹${m.totalCosts.toLocaleString('en-IN')}`}
                    />
                  </div>
                  <span style={{ fontSize: '0.68rem', fontFamily: 'Space Mono, monospace', color: 'var(--text-dim)' }}>{m.month}</span>
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 16, fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 8 }}>
            <span><b style={{ color: 'var(--green)' }}>■</b> Projected platform revenue</span>
            <span><b style={{ color: 'var(--orange)' }}>■</b> Estimated operating costs (OpEx)</span>
          </div>
        </div>

        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">PER-TRUCK COST STRUCTURE</div>
            <span className="badge badge-orange">OPEX</span>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {(costStructure.monthlyOpexBreakdown || [{ item: 'Illustrative fixed operating cost / hub', amount: monthlyOperatingCost }]).map((row, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 8, borderBottom: '1px solid var(--border)', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--text-dim)' }}>{row.item}</span>
                <strong style={{ fontFamily: 'Space Mono, monospace' }}>₹{row.amount.toLocaleString('en-IN')}</strong>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 4, fontWeight: 700 }}>
              <span>Total Monthly OpEx / Truck</span>
              <span style={{ color: 'var(--orange)', fontFamily: 'Space Mono, monospace' }}>
                ₹{(costStructure.totalMonthlyFixedOpex || 67000).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Phase Expansion Roadmap */}
      <div className="section-card" style={{ marginBottom: 24 }}>
        <div className="section-card-header">
          <div className="section-card-title">MULTI-HUB &amp; MULTI-CITY EXPANSION ESTIMATES</div>
          <span className="badge badge-yellow">12-MONTH SCALE ESTIMATE</span>
        </div>
        <table className="data-table">
          <thead>
            <tr><th>Phase</th><th>Planned Footprint</th><th>Break-even Estimate</th><th>Monthly OpEx</th><th>Projected Monthly GMV</th><th>Capex Estimate</th></tr>
          </thead>
          <tbody>
            {expansionRoadmap.map((phase, idx) => (
              <tr key={idx}>
                <td style={{ fontWeight: 600, color: 'var(--orange)' }}>{phase.phase}</td>
                <td>{phase.footprint}</td>
                <td>{phase.breakEvenPoint}</td>
                <td style={{ fontFamily: 'Space Mono, monospace' }}>{phase.monthlyOpEx}</td>
                <td style={{ fontFamily: 'Space Mono, monospace', color: 'var(--green)' }}>{phase.projectedMonthlyGMV}</td>
                <td style={{ fontFamily: 'Space Mono, monospace' }}>{phase.capex}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Stop Conversion + Athlete Validation Feedback */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 24 }}>
        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">STOP CONVERSION &amp; LIVE ORDERS</div>
            <span className="badge badge-orange">ROUTE METRICS</span>
          </div>
          <table className="data-table">
            <thead>
              <tr><th>Hub</th><th>Footfall</th><th>Orders</th><th>Conversion</th><th>Revenue</th></tr>
            </thead>
            <tbody>
              {stops.map((s, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: 600 }}>📍 {s.stop}</td>
                  <td style={{ fontFamily: 'Space Mono, monospace' }}>{s.footfall}</td>
                  <td style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.1rem', color: 'var(--orange)' }}>{s.orders}</td>
                  <td><span className="badge badge-green">{s.conversion}</span></td>
                  <td style={{ fontFamily: 'Space Mono, monospace', color: 'var(--green)' }}>₹{s.revenue.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">ATHLETE VALIDATION LOG</div>
            <span className="badge badge-green">RECOMMEND {feedbackData.summary?.recommendRatePct || 0}%</span>
          </div>
          <div style={{ display: 'grid', gap: 10, maxHeight: 280, overflowY: 'auto' }}>
            {(feedbackData.feedback || []).map(fb => (
              <div key={fb.id} style={{ padding: 12, background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                  <strong>{fb.athleteName} • {fb.activity}</strong>
                  <span style={{ color: 'var(--yellow)' }}>★ {fb.rating} | {fb.willingnessToPay}</span>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--orange)', margin: '3px 0' }}>{fb.routeOrStop}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>{fb.comment}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Spoilage Audit */}
      <div className="section-card">
        <div className="section-card-header">
          <div className="section-card-title">PERISHABLE PRODUCE SPOILAGE LOG</div>
          <span className="badge badge-red">COLD CHAIN AUDIT</span>
        </div>
        <table className="data-table">
          <thead>
            <tr><th>Date</th><th>Perishable Item</th><th>Qty Lost</th><th>Direct Cost</th><th>Root Cause Audit</th></tr>
          </thead>
          <tbody>
            {spoilage.map((l) => (
              <tr key={l.id}>
                <td style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.78rem' }}>{l.date}</td>
                <td style={{ fontWeight: 600 }}>{l.item}</td>
                <td>{l.quantity}</td>
                <td style={{ fontFamily: 'Space Mono, monospace', color: 'var(--red)' }}>₹{l.cost}</td>
                <td style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontStyle: 'italic' }}>{l.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
