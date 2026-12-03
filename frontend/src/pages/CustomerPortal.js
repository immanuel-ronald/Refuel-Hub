import React, { useCallback, useEffect, useMemo, useState } from 'react';
import RazorpayModal from '../components/RazorpayModal';
import RouteMap from '../components/RouteMap';
import { API } from '../config';

const CATEGORIES = [
  'all',
  'Meals & Bowls',
  'Protein Options & Shakes',
  'Hydration & Electrolytes',
  'Recovery & Quick Bites'
];

const DIETARY_TAGS = ['all', 'High-Protein', 'Vegan', 'Vegetarian', 'Dairy-Free', 'Gluten-Free'];

const HUB_PRESETS = [
  { label: 'Cubbon Park Main Gate', lat: 12.9757, lng: 77.5929 },
  { label: 'Kanteerava Stadium', lat: 12.9698, lng: 77.5935 },
  { label: 'Ulsoor Lake Boathouse', lat: 12.9817, lng: 77.6285 },
  { label: 'Indiranagar 100ft Rd', lat: 12.9784, lng: 77.6408 },
  { label: 'HSR Layout Sector 1', lat: 12.9116, lng: 77.6389 },
  { label: 'Lalbagh West Gate', lat: 12.9494, lng: 77.5847 }
];

export default function CustomerPortal({ onBack, onHome, currentUser, onOpenAuth, onLogout }) {
  const [activeTab, setActiveTab] = useState('discover');
  const [discoveryMode, setDiscoveryMode] = useState('route'); // 'route' | 'nearby'

  // Core data
  const [menu, setMenu] = useState([]);
  const [stops, setStops] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [location, setLocation] = useState(null);
  const [orders, setOrders] = useState([]);
  const [memberInfo, setMemberInfo] = useState(null);
  const [businessModel, setBusinessModel] = useState(null);
  const [feedbackData, setFeedbackData] = useState({ summary: {}, feedback: [], routeRequests: [] });

  // Location & Route Matching states
  const [userCoords, setUserCoords] = useState({ lat: 12.9757, lng: 77.5929, label: 'Cubbon Park Main Gate' });
  const [radiusKm, setRadiusKm] = useState(5);
  const [onlyAvailable, setOnlyAvailable] = useState(true);
  const [nearbyResult, setNearbyResult] = useState(null);

  const [selectedRouteId, setSelectedRouteId] = useState('route-cubbon-5k');
  const [isCustomRoute, setIsCustomRoute] = useState(false);
  const [customOriginIdx, setCustomOriginIdx] = useState(0);
  const [customDestIdx, setCustomDestIdx] = useState(3);
  const [maxDetourKm, setMaxDetourKm] = useState(1.5);
  const [routeMatchResult, setRouteMatchResult] = useState(null);
  const [selectedProviderId, setSelectedProviderId] = useState('all');

  // Catalogue Filters
  const [catFilter, setCatFilter] = useState('all');
  const [dietFilter, setDietFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Cart & Checkout
  const [cart, setCart] = useState([]);
  const [checkoutProviderId, setCheckoutProviderId] = useState('prov-truck-1');
  const [pickupStop, setPickupStop] = useState('Cubbon Park Main Gate');
  const [pickupTime, setPickupTime] = useState('06:45 AM');
  const [fulfillmentMode, setFulfillmentMode] = useState('hub_pickup'); // 'hub_pickup' | 'route_handoff'
  const [isGroupOrder, setIsGroupOrder] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [showPayment, setShowPayment] = useState(false);
  const [paymentContext, setPaymentContext] = useState({ type: 'order', plan: null, amount: 0 });
  const [toast, setToast] = useState('');

  // Feedback & Route Request forms
  const [fbForm, setFbForm] = useState({
    athleteName: currentUser?.name || 'Arjun Mehta',
    activity: '10K Runner',
    routeOrStop: 'Cubbon Park Heritage 5K Loop',
    providerId: 'prov-truck-1',
    rating: 5,
    category: 'Route Convenience',
    wouldRecommend: true,
    willingnessToPay: '₹150-₹250/session',
    comment: '',
    orderId: ''
  });
  const [reqForm, setReqForm] = useState({ hubName: '', routeName: '', preferredTime: '06:00 AM - 08:00 AM' });

  const showNotice = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const activeAthleteName = currentUser?.name || 'Arjun Mehta';

  const loadCoreData = useCallback(() => {
    fetch(`${API}/menu`).then(r => r.json()).then(setMenu).catch(() => {});
    fetch(`${API}/location`).then(r => r.json()).then(data => {
      setLocation(data.location);
      setStops(data.routes || []);
    }).catch(() => {});
    fetch(`${API}/routes`).then(r => r.json()).then(data => {
      setRoutes(data.routes || []);
    }).catch(() => {});
    fetch(`${API}/business-model`).then(r => r.json()).then(setBusinessModel).catch(() => {});
    fetch(`${API}/feedback`).then(r => r.json()).then(setFeedbackData).catch(() => {});
    fetch(`${API}/orders?customerName=${encodeURIComponent(activeAthleteName)}`)
      .then(r => r.json())
      .then(setOrders)
      .catch(() => {});
    fetch(`${API}/members`)
      .then(r => r.json())
      .then(list => {
        const found = list.find(m =>
          m.name.toLowerCase() === activeAthleteName.toLowerCase() ||
          (currentUser?.email && (m.email || '').toLowerCase() === currentUser.email.toLowerCase())
        );
        setMemberInfo(found || null);
      })
      .catch(() => {});
  }, [activeAthleteName, currentUser]);

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    if (currentUser?.name) {
      setFbForm(f => ({ ...f, athleteName: currentUser.name }));
    }
  }, [currentUser]);

  const runNearbyDiscovery = useCallback(async () => {
    const qs = new URLSearchParams({
      lat: String(userCoords.lat),
      lng: String(userCoords.lng),
      radiusKm: String(radiusKm),
      onlyAvailable: String(onlyAvailable)
    });
    const res = await fetch(`${API}/providers/nearby?${qs.toString()}`);
    if (res.ok) {
      setNearbyResult(await res.json());
    }
  }, [userCoords, radiusKm, onlyAvailable]);

  const runRouteMatching = useCallback(async () => {
    const payload = isCustomRoute
      ? {
          name: `${HUB_PRESETS[customOriginIdx].label} → ${HUB_PRESETS[customDestIdx].label}`,
          originName: HUB_PRESETS[customOriginIdx].label,
          originLat: HUB_PRESETS[customOriginIdx].lat,
          originLng: HUB_PRESETS[customOriginIdx].lng,
          destName: HUB_PRESETS[customDestIdx].label,
          destLat: HUB_PRESETS[customDestIdx].lat,
          destLng: HUB_PRESETS[customDestIdx].lng,
          maxDetourKm
        }
      : { routeId: selectedRouteId, maxDetourKm };

    const res = await fetch(`${API}/routes/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      setRouteMatchResult(await res.json());
    }
  }, [isCustomRoute, customOriginIdx, customDestIdx, selectedRouteId, maxDetourKm]);

  useEffect(() => {
    runNearbyDiscovery();
  }, [runNearbyDiscovery]);

  useEffect(() => {
    runRouteMatching();
  }, [runRouteMatching]);

  const useBrowserGps = () => {
    if (!navigator.geolocation) {
      showNotice('Browser geolocation unavailable; using selected Bengaluru hub.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        setUserCoords({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lng: Number(pos.coords.longitude.toFixed(4)),
          label: 'Live Device GPS'
        });
        showNotice('Updated coordinates from live GPS!');
      },
      () => showNotice('Location permission declined — select a Bengaluru hub preset.')
    );
  };

  const selectProviderForOrder = (provider) => {
    setSelectedProviderId(provider.id);
    setCheckoutProviderId(provider.id);
    if (provider.activeStopName) setPickupStop(provider.activeStopName);
    setActiveTab('catalogue');
    showNotice(`Showing menu for ${provider.name}`);
  };

  // Filtered Menu
  const filteredMenu = useMemo(() => {
    return menu.filter(item => {
      if (selectedProviderId !== 'all' && item.providerIds && !item.providerIds.includes(selectedProviderId)) {
        return false;
      }
      if (catFilter !== 'all' && item.category !== catFilter) return false;
      if (dietFilter !== 'all' && (!item.dietaryTags || !item.dietaryTags.includes(dietFilter))) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          (item.macroTag || '').toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [menu, selectedProviderId, catFilter, dietFilter, searchTerm]);

  // Cart Calculations & Business Model Pricing
  const allProviders = nearbyResult?.providers || [];
  const checkoutProvider = allProviders.find(p => p.id === checkoutProviderId) || allProviders[0];
  const hasActivePass = memberInfo?.status === 'active' && (memberInfo.plan === 'weekly' || memberInfo.plan === 'monthly');
  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.price * item.qty, 0), [cart]);
  const discountRate = isGroupOrder ? 0.10 : (memberInfo?.plan === 'monthly' && hasActivePass ? 0.10 : memberInfo?.plan === 'weekly' && hasActivePass ? 0.05 : 0);
  const discountAmount = Math.round(subtotal * discountRate);
  const baseDeliveryFee = fulfillmentMode === 'route_handoff' ? (checkoutProvider?.deliveryFee || 25) : 0;
  const deliveryFee = hasActivePass ? 0 : baseDeliveryFee;
  const finalTotal = Math.max(0, subtotal - discountAmount + deliveryFee);

  const addItem = (item) => {
    if (item.availability === 'sold_out' || Number(item.stockCount ?? 1) <= 0) return;
    setCart(items => {
      const existing = items.find(entry => entry.id === item.id);
      return existing
        ? items.map(entry => entry.id === item.id ? { ...entry, qty: entry.qty + 1 } : entry)
        : [...items, { ...item, qty: 1 }];
    });
    showNotice(`Added ${item.name} to cart`);
  };

  const updateQuantity = (id, delta) => {
    setCart(items =>
      items.map(item => item.id === id ? { ...item, qty: item.qty + delta } : item).filter(item => item.qty > 0)
    );
  };

  const openOrderCheckout = () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setPaymentContext({ type: 'order', plan: null, amount: finalTotal });
    setShowPayment(true);
  };

  const openSubscriptionCheckout = (plan) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setPaymentContext({ type: 'subscription', plan, amount: plan.price });
    setShowPayment(true);
  };

  const handlePaymentSuccess = async (payment) => {
    try {
      if (paymentContext.type === 'subscription' && paymentContext.plan) {
        const response = await fetch(`${API}/subscriptions/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: currentUser.name,
            email: currentUser.email,
            phone: currentUser.phone || '',
            plan: paymentContext.plan.id,
            preferredStop: pickupStop,
            paymentMethod: payment.paymentMethod,
            paymentTxnId: payment.paymentTxnId
          })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to activate subscription');
        setShowPayment(false);
        loadCoreData();
        showNotice(`${paymentContext.plan.name} activated! Free route delivery unlocked.`);
        return;
      }

      const response = await fetch(`${API}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: currentUser.name,
          phone: currentUser.phone || '',
          providerId: checkoutProvider?.id || 'prov-truck-1',
          items: cart.map(item => `${item.name} (x${item.qty})`),
          subtotal,
          discountAmount,
          deliveryFee,
          total: finalTotal,
          type: 'preorder',
          fulfillmentMode,
          routeId: routeMatchResult?.route?.id || null,
          pickupStop,
          pickupTime,
          isGroupOrder,
          groupName: isGroupOrder ? groupName : '',
          paymentMethod: payment.paymentMethod,
          paymentStatus: 'paid',
          paymentTxnId: payment.paymentTxnId,
          status: 'pending'
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to place order');

      setCart([]);
      setShowPayment(false);
      setActiveTab('orders');
      loadCoreData();
      showNotice(`Order ${result.id} confirmed & sent to vendor kitchen!`);
    } catch (error) {
      setShowPayment(false);
      showNotice(`Checkout failed: ${error.message}`);
    }
  };

  const rateMenuItem = async (id, rating) => {
    const res = await fetch(`${API}/menu/${id}/rate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating })
    });
    if (res.ok) {
      loadCoreData();
      showNotice(`Rated ${rating}★ — thank you!`);
    }
  };

  const submitFeedback = async (e) => {
    e.preventDefault();
    if (!fbForm.comment.trim()) return;
    const res = await fetch(`${API}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fbForm)
    });
    if (res.ok) {
      setFbForm(f => ({ ...f, comment: '', orderId: '' }));
      loadCoreData();
      showNotice('Athlete validation feedback recorded!');
    }
  };

  const submitRouteRequest = async (e) => {
    e.preventDefault();
    if (!reqForm.hubName.trim() || !reqForm.routeName.trim()) return;
    const res = await fetch(`${API}/route-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...reqForm, athleteName: activeAthleteName })
    });
    if (res.ok) {
      setReqForm({ hubName: '', routeName: '', preferredTime: '06:00 AM - 08:00 AM' });
      loadCoreData();
      showNotice('Route stop demand submitted!');
    }
  };

  const voteRouteRequest = async (id) => {
    await fetch(`${API}/route-requests/${id}/vote`, { method: 'POST' });
    loadCoreData();
  };

  const cartItemCount = cart.reduce((sum, item) => sum + item.qty, 0);

  return (
    <div className="athlete-portal-shell">
      {/* Top Header */}
      <header className="athlete-topbar">
        <div className="athlete-topbar-left">
          <button className="btn btn-ghost btn-sm" onClick={onHome} title="Back to Landing">
            ← Home
          </button>
          <div>
            <div className="customer-app-brand">REFUELHUB ATHLETE</div>
            <div className="customer-app-subtitle">ROUTE-MATCHED NUTRITION DISCOVERY</div>
          </div>
        </div>

        <nav className="athlete-desktop-tabs">
          {[
            ['discover', '📍 Discover & Route Match'],
            ['catalogue', '🥗 Nutrition Catalogue'],
            ['cart', `🛒 Cart${cartItemCount ? ` (${cartItemCount})` : ''}`],
            ['orders', '📦 Orders & Tracker'],
            ['pass', '🏅 RefuelPass & Feedback']
          ].map(([id, label]) => (
            <button
              key={id}
              className={`btn btn-sm ${activeTab === id ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab(id)}
              aria-current={activeTab === id ? 'page' : undefined}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="customer-app-actions">
          {currentUser ? (
            <>
              <span className="badge badge-green">{currentUser.name.split(' ')[0]}</span>
              <button className="btn btn-ghost btn-sm" onClick={onLogout}>Sign out</button>
            </>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={onOpenAuth}>Sign in (Demo)</button>
          )}
          <button className="btn btn-ghost btn-sm athlete-vendor-link" onClick={onBack} aria-label="Open Vendor Console">
            <span className="athlete-action-label">Vendor Console</span><span aria-hidden="true">→</span>
          </button>
        </div>
      </header>

      {toast && (
        <div className="athlete-toast">{toast}</div>
      )}

      <main className="athlete-main">
        {/* TAB 1: DISCOVER & ROUTE MATCH */}
        {activeTab === 'discover' && (
          <div>
            <div className="page-header" style={{ marginBottom: 18 }}>
              <div>
                <h1 className="page-title">LOCATION & <span>ROUTE MATCHING</span></h1>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
                  Connect with nearby nutrition providers or match vendors directly along your training route
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className={`btn btn-sm ${discoveryMode === 'route' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setDiscoveryMode('route')}
                >
                  🛣️ Route Matching
                </button>
                <button
                  className={`btn btn-sm ${discoveryMode === 'nearby' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setDiscoveryMode('nearby')}
                >
                  📍 Nearby Providers
                </button>
              </div>
            </div>

            {discoveryMode === 'route' ? (
              <div className="athlete-split-grid">
                <div className="section-card">
                  <div className="section-card-header">
                    <div className="section-card-title">1. SELECT OR BUILD YOUR ROUTE</div>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => setIsCustomRoute(v => !v)}
                    >
                      {isCustomRoute ? 'Use Saved Routes' : 'Build Custom Route'}
                    </button>
                  </div>

                  {!isCustomRoute ? (
                    <div className="form-grid" style={{ marginBottom: 16 }}>
                      <div className="form-group">
                        <label className="form-label">Training Route Corridor</label>
                        <select value={selectedRouteId} onChange={e => setSelectedRouteId(e.target.value)}>
                          {routes.map(r => (
                            <option key={r.id} value={r.id}>
                              {r.name} ({r.distanceKm} km · {r.activityType})
                            </option>
                          ))}
                        </select>
                      </div>
                      {routeMatchResult?.route?.description && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                          {routeMatchResult.route.description} · Peak window: <strong>{routeMatchResult.route.popularTime}</strong>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="form-row" style={{ marginBottom: 16 }}>
                      <div className="form-group">
                        <label className="form-label">Start Hub</label>
                        <select value={customOriginIdx} onChange={e => setCustomOriginIdx(Number(e.target.value))}>
                          {HUB_PRESETS.map((h, idx) => <option key={h.label} value={idx}>{h.label}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Finish Hub</label>
                        <select value={customDestIdx} onChange={e => setCustomDestIdx(Number(e.target.value))}>
                          {HUB_PRESETS.map((h, idx) => <option key={h.label} value={idx}>{h.label}</option>)}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="form-group" style={{ marginBottom: 16 }}>
                    <label className="form-label">Max Acceptable Detour Off-Route: {maxDetourKm} km</label>
                    <input
                      type="range"
                      min="0.5"
                      max="5"
                      step="0.5"
                      value={maxDetourKm}
                      onChange={e => setMaxDetourKm(Number(e.target.value))}
                    />
                  </div>

                  <RouteMap
                    waypoints={routeMatchResult?.route?.waypoints || []}
                    providers={routeMatchResult?.allProvidersRanked || []}
                    matchedProviderIds={(routeMatchResult?.matchedProviders || []).map(p => p.id)}
                    selectedProviderId={checkoutProviderId}
                    onSelectProvider={p => selectProviderForOrder(p)}
                    height={310}
                  />
                </div>

                <div>
                  <div className="section-card">
                    <div className="section-card-header">
                      <div className="section-card-title">
                        2. MATCHED VENDORS ALONG ROUTE ({routeMatchResult?.matchedCount || 0})
                      </div>
                      <span className="badge badge-green">
                        {routeMatchResult?.route?.totalDistanceKm || 0} KM ROUTE
                      </span>
                    </div>

                    {(routeMatchResult?.matchedProviders || []).length === 0 ? (
                      <div className="empty-state" style={{ padding: '24px 12px' }}>
                        <div className="empty-text">No providers within {maxDetourKm} km detour. Increase detour slider or request a new stop below.</div>
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gap: 12 }}>
                        {(routeMatchResult?.matchedProviders || []).map(p => (
                          <div
                            key={p.id}
                            className="interactive-card"
                            style={{
                              padding: 14,
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--surface2)',
                              border: '1px solid var(--orange)'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                              <strong style={{ fontSize: '0.96rem' }}>{p.name}</strong>
                              <span className="badge badge-green">{p.matchScore}% MATCH</span>
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--orange)', fontFamily: 'Space Mono, monospace', marginBottom: 6 }}>
                              {p.matchReason}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 10 }}>
                              Stop: <strong>{p.activeStopName}</strong> · {p.status} · Cold Chain {p.coldChainTemp} · ★ {p.rating}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {(p.specialties || []).map(s => <span key={s} className="badge badge-blue">{s}</span>)}
                              </div>
                              <button className="btn btn-primary btn-sm" onClick={() => selectProviderForOrder(p)}>
                                Order Along Route →
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Request a Stop on Route */}
                  <div className="section-card">
                    <div className="section-card-header" style={{ marginBottom: 12 }}>
                      <div className="section-card-title" style={{ fontSize: '1.05rem' }}>REQUEST A STOP ON YOUR ROUTE</div>
                      <span className="badge badge-yellow">DEMAND VOTING</span>
                    </div>
                    <form onSubmit={submitRouteRequest} className="form-grid" style={{ gap: 10, marginBottom: 14 }}>
                      <div className="form-row">
                        <input
                          placeholder="Landmark / Park (e.g. Sankey Tank)"
                          value={reqForm.hubName}
                          onChange={e => setReqForm(f => ({ ...f, hubName: e.target.value }))}
                        />
                        <input
                          placeholder="Route (e.g. Sankey 5K Morning Loop)"
                          value={reqForm.routeName}
                          onChange={e => setReqForm(f => ({ ...f, routeName: e.target.value }))}
                        />
                      </div>
                      <button type="submit" className="btn btn-ghost btn-sm" style={{ justifyContent: 'center' }}>
                        + Request Stop for Community Vote
                      </button>
                    </form>
                    <div style={{ display: 'grid', gap: 8 }}>
                      {(feedbackData.routeRequests || []).slice(0, 3).map(req => (
                        <div key={req.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: 'var(--surface2)', borderRadius: 8 }}>
                          <div>
                            <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>{req.hubName}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{req.routeName} · {req.preferredTime}</div>
                          </div>
                          <button className="btn btn-ghost btn-sm" onClick={() => voteRouteRequest(req.id)}>
                            ▲ {req.votes}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* NEARBY PROVIDERS MODE */
              <div className="athlete-split-grid">
                <div className="section-card">
                  <div className="section-card-header">
                    <div className="section-card-title">YOUR LOCATION & RADIUS</div>
                    <button className="btn btn-primary btn-sm" onClick={useBrowserGps}>
                      📡 Use Live GPS
                    </button>
                  </div>
                  <div className="form-grid" style={{ marginBottom: 16 }}>
                    <div className="form-group">
                      <label className="form-label">Select Starting Bengaluru Hub</label>
                      <select
                        value={userCoords.label}
                        onChange={e => {
                          const found = HUB_PRESETS.find(h => h.label === e.target.value);
                          if (found) setUserCoords(found);
                        }}
                      >
                        {HUB_PRESETS.map(h => <option key={h.label} value={h.label}>{h.label}</option>)}
                        {userCoords.label === 'Live Device GPS' && <option value="Live Device GPS">Live Device GPS ({userCoords.lat}, {userCoords.lng})</option>}
                      </select>
                    </div>
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">Search Radius: {radiusKm} km</label>
                        <input type="range" min="1" max="15" step="1" value={radiusKm} onChange={e => setRadiusKm(Number(e.target.value))} />
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', marginTop: 18 }}>
                        <input type="checkbox" checked={onlyAvailable} onChange={e => setOnlyAvailable(e.target.checked)} style={{ width: 'auto' }} />
                        Open / Accepting Orders Only
                      </label>
                    </div>
                  </div>

                  <RouteMap
                    origin={userCoords}
                    providers={nearbyResult?.providers || []}
                    matchedProviderIds={(nearbyResult?.providers || []).filter(p => p.withinRadius).map(p => p.id)}
                    selectedProviderId={checkoutProviderId}
                    onSelectProvider={p => selectProviderForOrder(p)}
                    height={310}
                  />
                </div>

                <div className="section-card">
                  <div className="section-card-header">
                    <div className="section-card-title">NEARBY PROVIDERS ({nearbyResult?.totalMatches || 0} IN {radiusKm} KM)</div>
                    <span className="badge badge-orange">HAVERSINE GEO</span>
                  </div>
                  <div style={{ display: 'grid', gap: 12 }}>
                    {(nearbyResult?.providers || []).map(p => (
                      <div
                        key={p.id}
                        className="interactive-card"
                        style={{
                          padding: 14,
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--surface2)',
                          border: `1px solid ${p.withinRadius ? 'var(--green)' : 'var(--border)'}`,
                          opacity: p.withinRadius ? 1 : 0.72
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <strong>{p.name}</strong>
                          <span className={`badge ${p.withinRadius ? 'badge-green' : 'badge-yellow'}`}>
                            {p.distanceKm} km away
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 8 }}>
                          {p.type} · At <strong>{p.activeStopName}</strong> · Run ETA {p.runEtaMin}m / Cycle {p.cycleEtaMin}m
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.75rem', fontFamily: 'Space Mono, monospace', color: 'var(--orange)' }}>
                            {p.availableItemsCount} items live · ★ {p.rating}
                          </span>
                          <button className="btn btn-primary btn-sm" onClick={() => selectProviderForOrder(p)} disabled={!p.isAvailable}>
                            {p.isAvailable ? 'Browse Menu →' : 'Currently Offline'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: NUTRITION CATALOGUE */}
        {activeTab === 'catalogue' && (
          <div>
            <div className="page-header" style={{ marginBottom: 18 }}>
              <div>
                <h1 className="page-title">SPORTS NUTRITION <span>CATALOGUE</span></h1>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
                  Meals, high-protein shakes, electrolyte hydration & recovery snacks with full macro transparency
                </div>
              </div>
              {cartItemCount > 0 && (
                <button className="btn btn-primary" onClick={() => setActiveTab('cart')}>
                  View Cart ({cartItemCount}) · ₹{subtotal} →
                </button>
              )}
            </div>

            {/* Filters Bar */}
            <div className="section-card" style={{ padding: 16, marginBottom: 20 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div>
                  <label className="form-label">Provider</label>
                  <select value={selectedProviderId} onChange={e => {
                    setSelectedProviderId(e.target.value);
                    if (e.target.value !== 'all') setCheckoutProviderId(e.target.value);
                  }}>
                    <option value="all">All Nutrition Providers</option>
                    {allProviders.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="form-label">Category</label>
                  <select value={catFilter} onChange={e => setCatFilter(e.target.value)}>
                    {CATEGORIES.map(c => <option key={c} value={c}>{c === 'all' ? 'All Categories' : c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="form-label">Dietary / Macro</label>
                  <select value={dietFilter} onChange={e => setDietFilter(e.target.value)}>
                    {DIETARY_TAGS.map(t => <option key={t} value={t}>{t === 'all' ? 'All Dietary Preferences' : t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="form-label">Search</label>
                  <input placeholder="Search shakes, bowls, electrolytes..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
                </div>
              </div>
            </div>

            {/* Catalogue Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
              {filteredMenu.map(item => {
                const isSoldOut = item.availability === 'sold_out' || Number(item.stockCount ?? 1) <= 0;
                const isLow = item.availability === 'low_stock' || Number(item.stockCount) <= 5;
                return (
                  <div key={item.id} className="section-card interactive-card" style={{ marginBottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', opacity: isSoldOut ? 0.65 : 1 }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <span style={{ fontSize: '1.8rem' }}>{item.icon || '🥤'}</span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {isSoldOut ? <span className="badge badge-red">SOLD OUT</span> : isLow ? <span className="badge badge-yellow">LOW STOCK ({item.stockCount})</span> : <span className="badge badge-green">IN STOCK</span>}
                        </div>
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--orange)', fontFamily: 'Space Mono, monospace', marginBottom: 4 }}>
                        {String(item.category || 'Nutrition').toUpperCase()}
                      </div>
                      <h3 style={{ fontSize: '1.02rem', marginBottom: 6 }}>{item.name}</h3>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                        <span className="badge badge-orange">{item.protein} Protein</span>
                        <span className="badge badge-blue">{item.calories} kcal</span>
                        <span className="badge badge-green">{item.carbs} Carbs</span>
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginBottom: 10 }}>
                        {(item.dietaryTags || []).join(' · ')} · Prep: {item.prepTime}
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                        <div>
                          <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.5rem', color: 'var(--green)', lineHeight: 1 }}>
                            ₹{item.price}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--yellow)' }}>
                            ★ {item.rating} ({item.reviewCount})
                            <button
                              type="button"
                              onClick={() => rateMenuItem(item.id, 5)}
                              style={{ marginLeft: 6, background: 'transparent', border: 0, color: 'var(--text-dim)', textDecoration: 'underline', fontSize: '0.68rem' }}
                            >
                              +5★
                            </button>
                          </div>
                        </div>
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={isSoldOut}
                          onClick={() => addItem(item)}
                        >
                          {isSoldOut ? 'Unavailable' : '+ Add'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: CART & CHECKOUT */}
        {activeTab === 'cart' && (
          <div style={{ maxWidth: 820, margin: '0 auto' }}>
            <div className="page-header" style={{ marginBottom: 18 }}>
              <div>
                <h1 className="page-title">PRE-ORDER <span>CART & CHECKOUT</span></h1>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
                  Transparent fulfillment pricing, RefuelPass discounts & Razorpay UPI demo checkout
                </div>
              </div>
            </div>

            {cart.length === 0 ? (
              <div className="section-card empty-state">
                <div className="empty-icon">🛒</div>
                <div className="empty-text" style={{ marginBottom: 14 }}>Your refuel cart is empty.</div>
                <button className="btn btn-primary" onClick={() => setActiveTab('catalogue')}>
                  Browse Nutrition Catalogue
                </button>
              </div>
            ) : (
              <div className="athlete-split-grid">
                <div>
                  <div className="section-card">
                    <div className="section-card-title" style={{ marginBottom: 12 }}>SELECTED NUTRITION ITEMS</div>
                    {cart.map(item => (
                      <div key={item.id} className="customer-cart-row">
                        <div>
                          <strong>{item.icon} {item.name}</strong>
                          <small>₹{item.price} each · {item.protein} protein</small>
                        </div>
                        <div className="customer-quantity">
                          <button onClick={() => updateQuantity(item.id, -1)}>-</button>
                          <b>{item.qty}</b>
                          <button onClick={() => updateQuantity(item.id, 1)}>+</button>
                        </div>
                        <strong>₹{item.price * item.qty}</strong>
                      </div>
                    ))}
                  </div>

                  <div className="section-card">
                    <div className="section-card-title" style={{ marginBottom: 12 }}>FULFILLMENT & ROUTE DETAILS</div>
                    <div className="form-grid">
                      <div className="form-group">
                        <label className="form-label">Fulfillment Mode</label>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${fulfillmentMode === 'hub_pickup' ? 'btn-primary' : 'btn-ghost'}`}
                            onClick={() => setFulfillmentMode('hub_pickup')}
                            style={{ justifyContent: 'center' }}
                          >
                            🏃 Hub Pickup (₹0 Fee)
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${fulfillmentMode === 'route_handoff' ? 'btn-primary' : 'btn-ghost'}`}
                            onClick={() => setFulfillmentMode('route_handoff')}
                            style={{ justifyContent: 'center' }}
                          >
                            🛣️ Route Handoff ({hasActivePass ? 'FREE Pass' : `₹${checkoutProvider?.deliveryFee || 25}`})
                          </button>
                        </div>
                      </div>

                      <div className="form-row">
                        <div className="form-group">
                          <label className="form-label">Nutrition Provider</label>
                          <select value={checkoutProviderId} onChange={e => setCheckoutProviderId(e.target.value)}>
                            {allProviders.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                        </div>
                        <div className="form-group">
                          <label className="form-label">Pickup Stop</label>
                          <select value={pickupStop} onChange={e => setPickupStop(e.target.value)}>
                            {stops.map(s => <option key={s.id} value={s.name}>{s.name} ({s.time})</option>)}
                          </select>
                        </div>
                      </div>

                      <div className="form-group">
                        <label className="form-label">Scheduled Pickup / Handoff Time</label>
                        <input value={pickupTime} onChange={e => setPickupTime(e.target.value)} />
                      </div>

                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', cursor: 'pointer' }}>
                        <input type="checkbox" checked={isGroupOrder} onChange={e => setIsGroupOrder(e.target.checked)} style={{ width: 'auto' }} />
                        Apply 10% Run Club / Squad Group Discount
                      </label>
                      {isGroupOrder && (
                        <input
                          placeholder="Run Club Name (e.g. Bengaluru Runners 10K)"
                          value={groupName}
                          onChange={e => setGroupName(e.target.value)}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Bill Breakdown */}
                <div className="section-card" style={{ height: 'fit-content' }}>
                  <div className="section-card-title" style={{ marginBottom: 14 }}>ORDER & BUSINESS MODEL SUMMARY</div>
                  {hasActivePass && (
                    <div className="badge badge-green" style={{ marginBottom: 12 }}>
                      🏅 {memberInfo.plan.toUpperCase()} REFUELPASS ACTIVE
                    </div>
                  )}
                  <div style={{ display: 'grid', gap: 10, fontSize: '0.88rem', marginBottom: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Items Subtotal</span>
                      <span>₹{subtotal}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--green)' }}>
                        <span>{isGroupOrder ? 'Run Club Discount (10%)' : 'RefuelPass Member Discount'}</span>
                        <span>-₹{discountAmount}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{fulfillmentMode === 'route_handoff' ? 'Route-Side Handoff Fee' : 'Hub Pickup Fee'}</span>
                      <span style={{ color: deliveryFee === 0 ? 'var(--green)' : 'var(--text)' }}>
                        {deliveryFee === 0 ? (hasActivePass && fulfillmentMode === 'route_handoff' ? '₹0 (Waived by Pass)' : '₹0') : `₹${deliveryFee}`}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 10, fontWeight: 700, fontSize: '1.1rem' }}>
                      <span>Total Payable</span>
                      <span style={{ color: 'var(--green)', fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.6rem' }}>₹{finalTotal}</span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
                      +{Math.round(finalTotal * 0.1)} loyalty points · Platform fee {Math.round((checkoutProvider?.commissionRate || 0.12) * 100)}% settled with vendor
                    </div>
                  </div>
                  <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: 14 }} onClick={openOrderCheckout}>
                    {currentUser ? `Pay ₹${finalTotal} via Razorpay UPI` : 'Sign in & Pay Securely'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: ORDERS & LIVE TRACKER */}
        {activeTab === 'orders' && (
          <div className="athlete-split-grid">
            <div className="section-card">
              <div className="section-card-header">
                <div className="section-card-title">MY ORDERS ({orders.length})</div>
                <span className="badge badge-orange">{activeAthleteName}</span>
              </div>
              {orders.length === 0 ? (
                <div className="empty-state">No orders yet for {activeAthleteName}. Place an order from the catalogue!</div>
              ) : (
                <div style={{ display: 'grid', gap: 12 }}>
                  {orders.map(o => (
                    <div key={o.id} style={{ padding: 14, background: 'var(--surface2)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.75rem', color: 'var(--orange)' }}>{o.id}</span>
                        <span className={`badge ${o.status === 'completed' ? 'badge-green' : o.status === 'ready' ? 'badge-blue' : o.status === 'preparing' ? 'badge-yellow' : 'badge-orange'}`}>
                          {o.status.toUpperCase()}
                        </span>
                      </div>
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>{(o.items || []).join(', ')}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 8 }}>
                        {o.providerName || 'RefuelHub Truck'} · {o.fulfillmentMode === 'route_handoff' ? 'Route Handoff' : 'Hub Pickup'} at <strong>{o.pickupStop}</strong> ({o.pickupTime})
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                        <span style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.3rem', color: 'var(--green)' }}>₹{o.total}</span>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setFbForm(f => ({
                              ...f,
                              orderId: o.id,
                              providerId: o.providerId || 'prov-truck-1',
                              routeOrStop: o.pickupStop || 'Cubbon Park Main Gate'
                            }));
                            setActiveTab('pass');
                          }}
                        >
                          ★ Leave Feedback
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="section-card">
              <div className="section-card-header">
                <div className="section-card-title">LIVE FLEET & COLD-CHAIN TRACKER</div>
                <span className="badge badge-green">{location?.status || 'Serving'}</span>
              </div>
              <div style={{ marginBottom: 14, padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--surface2)', border: '1px solid var(--orange)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--orange)', fontFamily: 'Space Mono, monospace' }}>PRIMARY TRUCK TELEMETRY</div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', margin: '4px 0' }}>{location?.activeStopName}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                  {location?.weatherCondition} · Cold Chain: <strong style={{ color: 'var(--green)' }}>{location?.coldChainTemp}</strong>
                </div>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {allProviders.map(p => (
                  <div key={p.id} style={{ padding: 12, background: 'var(--surface2)', borderRadius: 'var(--radius-sm)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{p.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{p.activeStopName} · {p.operatingHours}</div>
                    </div>
                    <span className={`badge ${p.isAvailable ? 'badge-green' : 'badge-red'}`}>
                      {p.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: REFUELPASS SUBSCRIPTIONS & ATHLETE VALIDATION FEEDBACK */}
        {activeTab === 'pass' && (
          <div className="athlete-split-grid">
            <div>
              <div className="section-card">
                <div className="section-card-header">
                  <div className="section-card-title">HABIT STREAKS & REFUELPASS SUBSCRIPTION</div>
                  <span className="badge badge-orange">{memberInfo?.streakCount || 1} RUN STREAK</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 16 }}>
                  <div style={{ padding: 12, background: 'var(--surface2)', borderRadius: 8, textAlign: 'center' }}>
                    <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.8rem', color: 'var(--orange)' }}>{memberInfo?.streakCount || 0}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>RUN STREAK</div>
                  </div>
                  <div style={{ padding: 12, background: 'var(--surface2)', borderRadius: 8, textAlign: 'center' }}>
                    <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.8rem', color: 'var(--green)' }}>{memberInfo?.loyaltyPoints || 0}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>LOYALTY PTS</div>
                  </div>
                  <div style={{ padding: 12, background: 'var(--surface2)', borderRadius: 8, textAlign: 'center' }}>
                    <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.8rem', color: 'var(--yellow)' }}>{memberInfo?.freeRewardsAvailable || 0}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>FREE SHAKES</div>
                  </div>
                </div>

                <div style={{ display: 'grid', gap: 12 }}>
                  {(businessModel?.subscriptionPlans || []).map(plan => {
                    const isCurrent = memberInfo?.plan === plan.id && memberInfo?.status === 'active';
                    return (
                      <div key={plan.id} style={{ padding: 14, background: 'var(--surface2)', borderRadius: 'var(--radius-sm)', border: `1px solid ${isCurrent ? 'var(--green)' : 'var(--border)'}` }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <strong>{plan.name}</strong>
                          <span style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.4rem', color: 'var(--orange)' }}>₹{plan.price}</span>
                        </div>
                        <ul style={{ paddingLeft: 18, fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 10 }}>
                          {plan.perks.map(perk => <li key={perk}>{perk}</li>)}
                        </ul>
                        <button
                          className={`btn btn-sm ${isCurrent ? 'btn-green' : 'btn-primary'}`}
                          onClick={() => openSubscriptionCheckout(plan)}
                          style={{ width: '100%', justifyContent: 'center' }}
                        >
                          {isCurrent ? '✓ Active Plan (Renew / Extend)' : `Subscribe to ${plan.name}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              {/* Athlete Validation Feedback Form */}
              <div className="section-card">
                <div className="section-card-header">
                  <div className="section-card-title">ATHLETE VALIDATION FEEDBACK</div>
                  <span className="badge badge-green">
                    ★ {feedbackData.summary?.avgRating || 0} ({feedbackData.summary?.totalResponses || 0} RESPONSES)
                  </span>
                </div>
                <form onSubmit={submitFeedback} className="form-grid" style={{ gap: 10 }}>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Athlete Name</label>
                      <input value={fbForm.athleteName} onChange={e => setFbForm(f => ({ ...f, athleteName: e.target.value }))} required />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Sport / Activity</label>
                      <select value={fbForm.activity} onChange={e => setFbForm(f => ({ ...f, activity: e.target.value }))}>
                        <option>5K / 10K Runner</option>
                        <option>Marathoner</option>
                        <option>Cyclist</option>
                        <option>Triathlete</option>
                        <option>Run Club Captain</option>
                      </select>
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Rating (1–5)</label>
                      <select value={fbForm.rating} onChange={e => setFbForm(f => ({ ...f, rating: Number(e.target.value) }))}>
                        <option value={5}>5 ★ — Excellent</option>
                        <option value={4}>4 ★ — Very Good</option>
                        <option value={3}>3 ★ — Good</option>
                        <option value={2}>2 ★ — Needs Work</option>
                        <option value={1}>1 ★ — Poor</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Willingness to Pay</label>
                      <select value={fbForm.willingnessToPay} onChange={e => setFbForm(f => ({ ...f, willingnessToPay: e.target.value }))}>
                        <option>₹100-₹150/session</option>
                        <option>₹150-₹250/session</option>
                        <option>₹250+/session</option>
                        <option>₹1,499/mo Pass</option>
                      </select>
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Feedback Comment *</label>
                    <textarea
                      rows={3}
                      placeholder="Share how route matching, nutrition macros, or pickup timing worked for your training..."
                      value={fbForm.comment}
                      onChange={e => setFbForm(f => ({ ...f, comment: e.target.value }))}
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-primary">Submit Athlete Feedback</button>
                </form>

                <div style={{ marginTop: 18, display: 'grid', gap: 10 }}>
                  {(feedbackData.feedback || []).slice(0, 4).map(fb => (
                    <div key={fb.id} style={{ padding: 12, background: 'var(--surface2)', borderRadius: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <strong>{fb.athleteName} <small style={{ color: 'var(--text-dim)', fontWeight: 400 }}>({fb.activity})</small></strong>
                        <span style={{ color: 'var(--yellow)', fontSize: '0.8rem' }}>{'★'.repeat(fb.rating)}</span>
                      </div>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>{fb.comment}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="athlete-mobile-nav">
        {[
          ['discover', '📍', 'Discover'],
          ['catalogue', '🥗', 'Menu'],
          ['cart', '🛒', `Cart${cartItemCount ? ` (${cartItemCount})` : ''}`],
          ['orders', '📦', 'Orders'],
          ['pass', '🏅', 'Pass']
        ].map(([id, icon, label]) => (
          <button
            key={id}
            type="button"
            className={activeTab === id ? 'active' : ''}
            onClick={() => setActiveTab(id)}
            aria-current={activeTab === id ? 'page' : undefined}
          >
            <span className="athlete-mobile-nav-icon" aria-hidden="true">{icon}</span>
            <span className="athlete-mobile-nav-label">{label}</span>
          </button>
        ))}
      </nav>

      <RazorpayModal
        isOpen={showPayment}
        onClose={() => setShowPayment(false)}
        amount={paymentContext.amount}
        title={paymentContext.type === 'subscription' ? `${paymentContext.plan?.name} Checkout` : 'RefuelHub Order Checkout'}
        orderDetails={currentUser}
        onPaymentSuccess={handlePaymentSuccess}
      />
    </div>
  );
}
