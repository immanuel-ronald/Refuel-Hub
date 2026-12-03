import React, { useEffect, useState } from 'react';
import { API } from '../config';

const CATEGORIES = ['All', 'Meals', 'Protein Options', 'Hydration', 'Recovery Foods'];

export default function VendorInventory() {
  const [providers, setProviders] = useState([]);
  const [selectedProviderId, setSelectedProviderId] = useState('prov-truck-1');
  const [menu, setMenu] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [showAddModal, setShowAddModal] = useState(false);
  const [newItem, setNewItem] = useState({
    name: '',
    price: 149,
    nutritionCategory: 'Protein Options',
    calories: 240,
    protein: '24g',
    carbs: '20g',
    fat: '6g',
    prepTime: '2 min',
    stock: 25
  });

  const loadData = () => {
    fetch(`${API}/providers`).then(r => r.json()).then(setProviders).catch(() => {});
    fetch(`${API}/menu`).then(r => r.json()).then(setMenu).catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  const currentProvider = providers.find(p => p.id === selectedProviderId) || providers[0];

  const updateProviderStatus = async (status) => {
    if (!currentProvider) return;
    await fetch(`${API}/providers/${currentProvider.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    loadData();
  };

  const toggleItemAvailability = async (item) => {
    const nextAvailable = !(item.available !== false);
    await fetch(`${API}/menu/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        available: nextAvailable,
        stock: nextAvailable && (item.stock || 0) === 0 ? 20 : item.stock
      })
    });
    loadData();
  };

  const updateStock = async (item, delta) => {
    const nextStock = Math.max(0, (item.stock ?? 20) + delta);
    await fetch(`${API}/menu/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stock: nextStock, available: nextStock > 0 })
    });
    loadData();
  };

  const createMenuItem = async (e) => {
    e.preventDefault();
    if (!newItem.name.trim()) return;
    await fetch(`${API}/menu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newItem,
        providerIds: [selectedProviderId, 'prov-truck-1']
      })
    });
    setShowAddModal(false);
    setNewItem({
      name: '',
      price: 149,
      nutritionCategory: 'Protein Options',
      calories: 240,
      protein: '24g',
      carbs: '20g',
      fat: '6g',
      prepTime: '2 min',
      stock: 25
    });
    loadData();
  };

  const scopedMenu = menu.filter(item => {
    const matchesProvider = !selectedProviderId || !Array.isArray(item.providerIds) || item.providerIds.includes(selectedProviderId);
    const matchesCat = categoryFilter === 'All' || item.nutritionCategory === categoryFilter;
    return matchesProvider && matchesCat;
  });

  const availableCount = scopedMenu.filter(m => m.available !== false && (m.stock === undefined || m.stock > 0)).length;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">VENDOR AVAILABILITY <span>&amp; CATALOGUE</span></h1>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
            Manage Stop Operating Status, Stock Levels &amp; Live Nutrition Menu
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
          + Add Nutrition Item
        </button>
      </div>

      {/* Provider Selector & Live Status Control */}
      <div className="section-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ minWidth: 260 }}>
            <label className="form-label" style={{ display: 'block', marginBottom: 6 }}>Select Vendor / Hub</label>
            <select value={selectedProviderId} onChange={e => setSelectedProviderId(e.target.value)}>
              {providers.map(p => (
                <option key={p.id} value={p.id}>{p.name} ({p.type})</option>
              ))}
            </select>
          </div>

          {currentProvider && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginRight: 6 }}>
                Availability Status:
              </span>
              {['Serving', 'Open', 'In Transit', 'Offline'].map(st => (
                <button
                  key={st}
                  className={`btn btn-sm ${currentProvider.status === st ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => updateProviderStatus(st)}
                >
                  {st}
                </button>
              ))}
            </div>
          )}
        </div>

        {currentProvider && (
          <div style={{ display: 'flex', gap: 12, marginTop: 14, flexWrap: 'wrap', fontSize: '0.78rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
            <span>📍 {currentProvider.address}</span>
            <span>• Hours: {currentProvider.operatingHours}</span>
            <span>• Commission: {Math.round((currentProvider.commissionRate || 0.12) * 100)}%</span>
            <span>• Cold Chain: {currentProvider.coldChainTemp}</span>
            <span style={{ color: 'var(--green)' }}>• {availableCount}/{scopedMenu.length} items live</span>
          </div>
        )}
      </div>

      {/* Category Filter */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
        {CATEGORIES.map(cat => (
          <button
            key={cat}
            className={`btn btn-sm ${categoryFilter === cat ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setCategoryFilter(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="section-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Nutrition Item</th>
              <th>Category</th>
              <th>Macros</th>
              <th>Price</th>
              <th>Stock</th>
              <th>Availability</th>
            </tr>
          </thead>
          <tbody>
            {scopedMenu.map(item => {
              const isAvailable = item.available !== false && (item.stock === undefined || item.stock > 0);
              return (
                <tr key={item.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{item.icon || '🥗'} {item.name}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{(item.dietary || []).join(' • ')}</div>
                  </td>
                  <td><span className="badge badge-orange">{item.nutritionCategory}</span></td>
                  <td style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.76rem' }}>
                    {item.protein} P | {item.calories} kcal
                  </td>
                  <td style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.25rem', color: 'var(--green)' }}>
                    ₹{item.price}
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button className="btn btn-ghost btn-sm" onClick={() => updateStock(item, -5)}>-5</button>
                      <span style={{ fontFamily: 'Space Mono, monospace', minWidth: 28, textAlign: 'center' }}>{item.stock ?? 20}</span>
                      <button className="btn btn-ghost btn-sm" onClick={() => updateStock(item, 5)}>+5</button>
                    </div>
                  </td>
                  <td>
                    <button
                      className={`btn btn-sm ${isAvailable ? 'btn-green' : 'btn-danger'}`}
                      onClick={() => toggleItemAvailability(item)}
                    >
                      {isAvailable ? '✓ Available' : 'Sold Out (Enable)'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showAddModal && (
        <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && setShowAddModal(false)}>
          <div className="modal">
            <div className="modal-title">ADD NUTRITION ITEM</div>
            <form onSubmit={createMenuItem} className="form-grid">
              <div className="form-group">
                <label className="form-label">Item Name *</label>
                <input value={newItem.name} onChange={e => setNewItem(v => ({ ...v, name: e.target.value }))} placeholder="e.g. Matcha Whey Recovery Shake" required />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Nutrition Category</label>
                  <select value={newItem.nutritionCategory} onChange={e => setNewItem(v => ({ ...v, nutritionCategory: e.target.value }))}>
                    <option value="Meals">Meals</option>
                    <option value="Protein Options">Protein Options</option>
                    <option value="Hydration">Hydration</option>
                    <option value="Recovery Foods">Recovery Foods</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Price (₹)</label>
                  <input type="number" value={newItem.price} onChange={e => setNewItem(v => ({ ...v, price: Number(e.target.value) }))} required />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Protein</label>
                  <input value={newItem.protein} onChange={e => setNewItem(v => ({ ...v, protein: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Calories</label>
                  <input type="number" value={newItem.calories} onChange={e => setNewItem(v => ({ ...v, calories: Number(e.target.value) }))} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Initial Stock</label>
                <input type="number" value={newItem.stock} onChange={e => setNewItem(v => ({ ...v, stock: Number(e.target.value) }))} />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setShowAddModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Item</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
