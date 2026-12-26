import React, { useEffect, useState } from 'react';
import { API, apiFetch as fetch } from '../config';

export default function Landing({ onOpenCustomer, onOpenCrew, onOpenAuth }) {
  const [stats, setStats] = useState(null);

  useEffect(() => {
    fetch(`${API}/stats`)
      .then(r => r.json())
      .then(setStats)
      .catch(() => {});
  }, []);

  return (
    <main className="landing-page">
      <nav className="landing-nav" aria-label="Primary navigation">
        <button className="landing-brand" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <span className="landing-brand-mark"><span>R</span><small>H</small></span>
          <span>REFUEL HUB</span>
        </button>
        <div className="landing-nav-actions">
          <button className="landing-nav-link" onClick={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}>How it works</button>
          <button className="landing-nav-link" onClick={() => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' })}>Features</button>
          <button className="landing-nav-link" onClick={onOpenCrew}>Vendor console</button>
          <button className="landing-primary-button" onClick={onOpenCustomer}>Athlete portal</button>
        </div>
      </nav>

      <section className="landing-hero">
        <div className="landing-hero-copy">
          <p className="landing-eyebrow"><span /> Route-matched sports nutrition network</p>
          <h1>Fuel where<br /><em>the run happens.</em></h1>
          <p className="landing-lead">
            Discover nearby nutrition providers, match mobile fuel stops along your running or cycling route, and pre-order recovery meals, protein shakes, and electrolytes without detouring.
          </p>
          <div className="landing-hero-actions">
            <button className="landing-primary-button landing-primary-large" onClick={onOpenCustomer}>
              Launch Athlete Portal
            </button>
            <button className="landing-secondary-button landing-primary-large" onClick={onOpenCrew}>
              Launch Vendor Console
            </button>
          </div>
          <div className="landing-proof">
            <div><strong>{stats?.totalProviders || 4}</strong><span>active nutrition hubs</span></div>
            <div><strong>{stats?.avgFeedbackRating ? `${stats.avgFeedbackRating}★` : '—'}</strong><span>demo feedback rating</span></div>
            <div><strong>&lt;4°C</strong><span>cold-chain guarantee</span></div>
          </div>
        </div>
        <div className="landing-hero-visual" aria-label="Refuel Hub mobile service illustration">
          <div className="landing-route-card">
            <div className="landing-route-top">
              <span>LIVE HUB</span>
              <strong><i /> {stats?.activeLocation || 'Cubbon Park Main Gate'}</strong>
            </div>
            <div className="landing-truck">
              <div className="landing-truck-cabin">RH</div>
              <div className="landing-truck-body"><span>REFUEL</span><b>HUB</b></div>
            </div>
            <div className="landing-route-footer">
              <span>{stats?.availableProviders || 4} providers online</span>
              <b>{stats?.fridgeTemperature || '3.8°C'} Cold Chain</b>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-how" id="how-it-works">
        <div className="landing-section-heading">
          <p>HOW IT WORKS</p>
          <h2>A refuel stop without the detour.</h2>
          <span>Location discovery, route matching, and zero-wait pickup.</span>
        </div>
        <div className="landing-step-grid">
          <article>
            <span className="landing-step-number">01</span>
            <div className="landing-step-icon">GPS</div>
            <h3>Discover & match your route</h3>
            <p>Find nearby nutrition providers or match vendors directly along your 5K, 10K, or cycling corridor.</p>
          </article>
          <article>
            <span className="landing-step-number">02</span>
            <div className="landing-step-icon">FUEL</div>
            <h3>Pre-order macro-transparent nutrition</h3>
            <p>Pick high-protein shakes, meals, electrolytes, or recovery snacks with hub pickup or route-side handoff.</p>
          </article>
          <article>
            <span className="landing-step-number">03</span>
            <div className="landing-step-icon">PASS</div>
            <h3>Track, collect & earn streaks</h3>
            <p>Track order status, unlock RefuelPass perks, and submit post-session feedback that can be linked to your order.</p>
          </article>
        </div>
      </section>

      <section className="landing-features" id="features">
        <div className="landing-section-heading">
          <p>DEMONSTRABLE PLATFORM</p>
          <h2>Built for athletes, mobile vendors, and unit economics.</h2>
        </div>
        <div className="landing-feature-grid">
          <article><strong>Nearby + Route Matching</strong><p>Haversine geo-discovery and polyline detour scoring connect athletes to vendors on their path.</p></article>
          <article><strong>Nutrition Catalogue</strong><p>Meals, protein shakes, hydration, and recovery snacks with dietary tags and live stock control.</p></article>
          <article><strong>Vendor Operations</strong><p>Manage incoming orders, stop availability, menu stock, and net earnings after commission.</p></article>
          <article><strong>Validation & Projections</strong><p>Live athlete feedback, route demand votes, and 12-month expansion unit economics.</p></article>
        </div>
      </section>

      <section className="landing-benefits">
        <div className="landing-benefit-card landing-benefit-customer">
          <p>ATHLETE JOURNEY</p>
          <h2>Ready when your workout is.</h2>
          <ul>
            <li>Nearby provider discovery & route matching</li>
            <li>Meals, protein shakes, hydration & recovery snacks</li>
            <li>RefuelPass subscriptions & verified feedback</li>
          </ul>
          <button className="landing-secondary-button" onClick={onOpenCustomer}>Open Athlete Portal</button>
        </div>
        <div className="landing-benefit-card landing-benefit-crew">
          <p>VENDOR JOURNEY</p>
          <h2>One console. Every moving part.</h2>
          <ul>
            <li>Order pipeline, stock & stop availability</li>
            <li>Commission, delivery fee & subscription earnings</li>
            <li>Athlete validation & 12-month financial projections</li>
          </ul>
          <button className="landing-secondary-button" onClick={onOpenCrew}>Open Vendor Console</button>
        </div>
      </section>

      <footer className="landing-footer">
        <button className="landing-brand" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}><span className="landing-brand-mark">RH</span><span>REFUEL HUB</span></button>
        <p>Fueling Athletes, One Stop at a Time.</p>
        <div>
          <button onClick={onOpenCustomer}>Athlete portal</button>
          <button onClick={onOpenCrew}>Vendor console</button>
          <button onClick={onOpenAuth}>Sign in</button>
        </div>
      </footer>
    </main>
  );
}
