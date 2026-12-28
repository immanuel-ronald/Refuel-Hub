import { Scanner, GPSControl, call } from '../components/Operations';
import { attemptKey, orderAction } from "../checkout";
import React, { useRef, useState, useEffect } from 'react';
import { API, apiFetch as fetch } from '../config';

function CalendarView({ selectedDate, onSelectDate, orderDates }) {
  const [viewMonth, setViewMonth] = useState(new Date());

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const monthStr = viewMonth.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  const dateStr = (d) => {
    if (!d) return '';
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };

  return (
    <div style={{ background: 'var(--surface2)', borderRadius: 'var(--radius)', padding: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
        <button className="btn btn-ghost btn-sm" onClick={() => setViewMonth(new Date(year, month - 1, 1))} title="Previous month">‹</button>
        <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.1rem', letterSpacing: '2px' }}>{monthStr.toUpperCase()}</div>
        <button className="btn btn-ghost btn-sm" onClick={() => setViewMonth(new Date(year, month + 1, 1))} title="Next month">›</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', marginBottom: '8px' }}>
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => (
          <div key={d} style={{ textAlign: 'center', fontFamily: 'Space Mono, monospace', fontSize: '0.65rem', color: 'var(--text-muted)', padding: '4px' }}>{d}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
        {cells.map((d, i) => {
          const ds = dateStr(d);
          const hasOrders = d && orderDates.has(ds);
          const isSelected = ds === selectedDate;
          const isToday = ds === new Date().toISOString().split('T')[0];
          return (
            <button
              key={i}
              onClick={() => d && onSelectDate(ds)}
              disabled={!d}
              title={d ? `Select date ${ds}` : ''}
              style={{
                padding: '8px 0',
                border: isSelected ? '2px solid var(--orange)' : isToday ? '1px solid rgba(255,92,0,0.4)' : '1px solid transparent',
                borderRadius: '6px',
                background: isSelected ? 'var(--orange-glow)' : 'transparent',
                color: d ? (isSelected ? 'var(--orange)' : 'var(--text)') : 'transparent',
                fontSize: '0.82rem',
                fontFamily: 'Space Mono, monospace',
                cursor: d ? 'pointer' : 'default',
                position: 'relative',
                transition: 'all 0.15s',
              }}
            >
              {d}
              {hasOrders && (
                <span style={{
                  position: 'absolute', bottom: '2px', left: '50%', transform: 'translateX(-50%)',
                  width: '5px', height: '5px', borderRadius: '50%',
                  background: 'var(--orange)', display: 'block'
                }} />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function Orders({ providerId, autoOpenModal, resetModalFlag }) {
  const [scan, setScan] = useState(null);
  const [orders, setOrders] = useState([]);
  const [menu, setMenu] = useState([]);
  const [providers, setProviders] = useState([]);
  const [selectedDate, setSelectedDate] = useState('ALL');
  const [showModal, setShowModal] = useState(false);
  const [filterType, setFilterType] = useState('all');

  const [form, setForm] = useState({
    customerName: '',
    phone: '',
    providerId: providerId || 'prov-truck-1',
    fulfillmentMode: 'hub_pickup',
    items: [],
    date: new Date().toISOString().split('T')[0],
    time: '06:30',
    type: 'preorder',
    pickupTime: '06:45 AM',
    isGroupOrder: false,
    groupName: '',
    paymentMethod: 'Pay at collection'
  });

  const fetchOrders = () => {
    const jsonOk = r => r.ok ? r.json() : Promise.reject();
    fetch(`${API}/orders`).then(jsonOk).then(d => Array.isArray(d) && setOrders(d)).catch(() => {});
    fetch(`${API}/menu`).then(jsonOk).then(d => Array.isArray(d) && setMenu(d)).catch(() => {});
    fetch(`${API}/providers`).then(jsonOk).then(d => Array.isArray(d) && setProviders(d)).catch(() => {});
  };

  useEffect(() => {
    fetchOrders();
    const timer = setInterval(() => call('/orders').then(setOrders).catch(() => {}), 10000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (autoOpenModal) {
      setShowModal(true);
      if (resetModalFlag) resetModalFlag();
    }
  }, [autoOpenModal, resetModalFlag]);

  const orderDates = new Set(orders.map(o => o.date));
  let filteredOrders = selectedDate === 'ALL' ? orders : orders.filter(o => o.date === selectedDate);
  if (filterType === 'preorder') filteredOrders = filteredOrders.filter(o => o.type === 'preorder');
  if (filterType === 'group') filteredOrders = filteredOrders.filter(o => o.isGroupOrder);
  if (filterType === 'delivery') filteredOrders = filteredOrders.filter(o => o.fulfillmentMode === 'route_handoff');

  const paidOrders = filteredOrders.filter(o => o.paymentStatus === "paid" && o.status !== "cancelled");
  const dayRevenue = paidOrders.reduce((s, o) => s + (o.total || 0), 0);
  const netVendorEarnings = paidOrders.reduce((s, o) => s + (o.vendorNetEarnings ?? Math.round((o.total || 0) * 0.88)), 0);

  const toggleItem = (itemName) => {
    setForm(f => ({
      ...f,
      items: f.items.includes(itemName) ? f.items.filter(i => i !== itemName) : [...f.items, itemName]
    }));
  };

  const getItemPrice = (itemName) => {
    const found = menu.find(m => m.name === itemName && m.providerIds?.includes(form.providerId));
    return found ? found.price : 100;
  };

  const calcSubtotal = () => form.items.reduce((s, itemName) => s + getItemPrice(itemName), 0);
  const selectedProviderObj = providers.find(p => p.id === form.providerId);
  const estDeliveryFee = form.fulfillmentMode === 'route_handoff' ? (selectedProviderObj?.deliveryFee ?? 25) : 0;
  const calcEstimatedTotal = () => calcSubtotal() + estDeliveryFee;

  const attempt = useRef(null);
  const submitOrder = async () => {
    if (!form.customerName || form.items.length === 0) return alert('Please enter customer name and select at least 1 menu item.');
    const resolvedItems = form.items
      .map(name => ({ id: menu.find(m => m.name === name && m.providerIds?.includes(form.providerId))?.id, quantity: 1 }))
      .filter(line => line.id !== undefined);
    if (!resolvedItems.length) return alert('Selected items are not valid for this provider.');
    const body = JSON.stringify({ ...form, items: resolvedItems });
    const response = await fetch(API + '/orders', {
      method: 'POST', body,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attemptKey(attempt, body) }
    }).catch(() => null);
    if (!response) return alert('Network error. Retry the same order to check its status.');
    if (!response.ok) return alert((await response.json()).error || "Unable to place order");
    attempt.current = null;
    setShowModal(false);
    setForm({
      customerName: '', phone: '', providerId: providerId || 'prov-truck-1', fulfillmentMode: 'hub_pickup',
      items: [], date: new Date().toISOString().split('T')[0], time: '06:30',
      type: 'preorder', pickupTime: '06:45 AM', isGroupOrder: false, groupName: '', paymentMethod: 'Pay at collection'
    });
    fetchOrders();
  };

  const updateStatus = async (id, status) => {
    const response = await fetch(`${API}/orders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (!response.ok) alert((await response.json()).error);
    fetchOrders();
  };

  const settlement = async (order, action) => {
    const message = action === 'collect' ? 'Confirm payment received' : 'Process or check full refund';
    if (!window.confirm(message + ' for INR ' + order.total + '?')) return;
    try { await orderAction(order.id, action); }
    catch (error) { alert(error.message); }
    fetchOrders();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">ORDERS <span>&amp; FULFILLMENT</span></h1>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
            Pre-Orders, Route-Side Deliveries, Commission Split &amp; Status Pipeline
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          + New Order / Pre-Order
        </button>
      </div>

      {providerId && <GPSControl providerId={providerId} />}
      {scan && <Scanner order={scan} close={() => setScan(null)} refresh={fetchOrders} />}
      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <button
          onClick={() => setSelectedDate('ALL')}
          className={`btn btn-sm ${selectedDate === 'ALL' ? 'btn-primary' : 'btn-ghost'}`}
        >
          All Dates ({orders.length})
        </button>
        <button
          onClick={() => setSelectedDate(new Date().toISOString().split('T')[0])}
          className={`btn btn-sm ${selectedDate === new Date().toISOString().split('T')[0] ? 'btn-primary' : 'btn-ghost'}`}
        >
          Today Only
        </button>
        {[
          { id: 'all', label: 'All Types' },
          { id: 'preorder', label: '⏰ Pre-Orders' },
          { id: 'delivery', label: '🛵 Route Delivery' },
          { id: 'group', label: '👥 Run Club Group' },
        ].map(ft => (
          <button
            key={ft.id}
            onClick={() => setFilterType(ft.id)}
            className={`btn btn-sm ${filterType === ft.id ? 'btn-primary' : 'btn-ghost'}`}
          >
            {ft.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '20px', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <CalendarView
            selectedDate={selectedDate === 'ALL' ? '' : selectedDate}
            onSelectDate={setSelectedDate}
            orderDates={orderDates}
          />

          <div className="section-card" style={{ padding: '16px' }}>
            <div style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px' }}>
              {selectedDate === 'ALL' ? 'All Recorded Orders' : `Summary: ${selectedDate}`}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '12px' }}>
              <div>
                <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.8rem', color: 'var(--orange)' }}>{filteredOrders.length}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'Space Mono, monospace' }}>ORDERS</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.8rem', color: 'var(--green)' }}>₹{dayRevenue}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'Space Mono, monospace' }}>NET PAYOUT: ₹{netVendorEarnings}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="section-card">
          <div className="section-card-header">
            <div className="section-card-title">ORDER QUEUE ({filteredOrders.length})</div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">📭</div>
              <div className="empty-text">No orders matched this filter</div>
            </div>
          ) : (
            <table className="data-table ops-orders">
              <thead>
                <tr>
                  <th>Time &amp; Stop</th>
                  <th>Athlete</th>
                  <th>Items</th>
                  <th>Business Split</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map(o => (
                  <tr key={o.id}>
                    <td>
                      <div style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.78rem' }}>{o.date} • {o.pickupTime || o.time}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{o.pickupStop || o.providerName || 'Cubbon Park'}</div>
                      <span className={`badge ${o.fulfillmentMode === 'route_handoff' ? 'badge-blue' : 'badge-orange'}`} style={{ fontSize: '0.62rem', marginTop: 4 }}>
                        {o.fulfillmentMode === 'route_handoff' ? '🛵 Route Delivery' : '📍 Hub Pickup'}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{o.customerName}</div>
                      {o.isGroupOrder && <div style={{ fontSize: '0.72rem', color: 'var(--orange)' }}>👥 {o.groupName || 'Group Order'}</div>}
                      {o.phone && <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>📞 {o.phone}</div>}
                    </td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-dim)', maxWidth: '200px' }}>
                      {(o.items || []).join(', ')}
                    </td>
                    <td>
                      <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.25rem', color: 'var(--green)' }}>₹{o.total}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
                        Payout ₹{o.vendorNetEarnings ?? Math.round((o.total || 0) * 0.88)} | Fee ₹{o.platformCommission ?? Math.round((o.total || 0) * 0.12)}
                      </div>
                    </td>
                    <td>
                      <select
                        value={o.status}
                        onChange={e => updateStatus(o.id, e.target.value)}
                        style={{ width: 'auto', padding: '4px 8px', fontSize: '0.75rem', background: 'var(--surface3)' }}
                      >
                        <option value="pending">⏳ Pending</option>
                        <option value="preparing">🥤 Preparing</option>
                        <option value="ready">🔔 Ready</option>
                        <option value="completed" disabled={!!o.userId}>✅ Completed</option>
                        <option value="cancelled">❌ Cancelled</option>
                      </select>
                    </td>
                    <td>
                      {o.userId && o.status === 'ready' && o.paymentStatus === 'paid' &&
                        <button className="btn btn-primary btn-sm" onClick={() => setScan(o)}>Verify pickup</button>}
                      <div>{o.paymentStatus?.replaceAll('_', ' ')}</div>
                      {!o.online && (!o.pilotId || o.status === 'ready') && o.paymentStatus === 'unpaid' && o.status !== 'cancelled' &&
                        <button className="btn btn-primary btn-sm" onClick={() => settlement(o, 'collect')}>Record payment</button>}
                      {!providerId && ['refund_due', 'refund_pending'].includes(o.paymentStatus) &&
                        <button className="btn btn-danger btn-sm" onClick={() => settlement(o, 'refund')}>{o.paymentStatus === 'refund_due' ? 'Full refund' : 'Check refund'}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {showModal && (
        <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && setShowModal(false)}>
          <div className="modal" style={{ maxWidth: '600px' }}>
            <div className="modal-title">NEW ORDER / PRE-ORDER</div>
            <div className="form-grid">
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Provider / Stop</label>
                  <select value={form.providerId} onChange={e => setForm(f => ({ ...f, items: [], providerId: e.target.value }))}>
                    {providers.filter(p => !providerId || p.id === providerId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Fulfillment Mode</label>
                  <select value={form.fulfillmentMode} onChange={e => setForm(f => ({ ...f, fulfillmentMode: e.target.value }))}>
                    <option value="hub_pickup">Hub Self-Pickup (₹0)</option>
                    <option value="route_handoff">Route-Side Delivery</option>
                  </select>
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Customer Name *</label>
                  <input value={form.customerName} onChange={e => setForm(f => ({ ...f, customerName: e.target.value }))} placeholder="Athlete / Captain name" />
                </div>
                <div className="form-group">
                  <label className="form-label">Phone Number</label>
                  <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="9876543210" />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Order Mode</label>
                  <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                    <option value="preorder">⏰ Pre-Order</option>
                    <option value="instant">⚡ Instant Order</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Pickup Time</label>
                  <input value={form.pickupTime} onChange={e => setForm(f => ({ ...f, pickupTime: e.target.value }))} />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Select Nutrition Items *</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                  {menu.filter(item => item.providerIds?.includes(form.providerId)).map(item => {
                    const isSelected = form.items.includes(item.name);
                    const soldOut = item.availability === 'sold_out' || Number(item.stockCount ?? 0) <= 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={soldOut}
                        onClick={() => toggleItem(item.name)}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '0.76rem',
                          textAlign: 'left',
                          opacity: soldOut ? 0.5 : 1,
                          border: isSelected ? '1px solid var(--orange)' : '1px solid var(--border)',
                          background: isSelected ? 'var(--orange-glow)' : 'var(--surface3)',
                          color: isSelected ? 'var(--orange)' : 'var(--text)'
                        }}
                      >
                        <div style={{ fontWeight: 'bold' }}>{item.icon || '🥗'} {item.name}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>₹{item.price} • {item.protein} P • {soldOut ? 'Sold out' : `${item.stockCount} left`}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setShowModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={submitOrder}>Submit Order (₹{calcEstimatedTotal()})</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
