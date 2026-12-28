import React, { useEffect, useState } from 'react';
import { API, apiFetch as fetch } from '../config';

const CATEGORIES = [
  'Meals & Bowls',
  'Protein Options & Shakes',
  'Hydration & Electrolytes',
  'Recovery & Quick Bites'
];

export default function MenuManager() {
  const [menu, setMenu] = useState([]);
  const [providers, setProviders] = useState([]);
  const [catFilter, setCatFilter] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    name: '',
    price: 179,
    category: 'Protein Options & Shakes',
    calories: '', protein: '', carbs: '', fat: '', prepTime: '',
    stockCount: 0, dietaryTags: [], providerIds: ['']
  });

  const loadData = () => {
    const jsonOk = r => r.ok ? r.json() : Promise.reject();
    fetch(`${API}/menu`).then(jsonOk).then(d => Array.isArray(d) && setMenu(d)).catch(() => {});
    fetch(`${API}/providers`).then(jsonOk).then(d => Array.isArray(d) && setProviders(d)).catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  const updateItem = async (id, patch) => {
    const res = await fetch(`${API}/menu/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Could not update item');
      return;
    }
    loadData();
  };

  const createItem = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const res = await fetch(`${API}/menu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Could not create item');
      return;
    }
    setShowModal(false);
    setForm(f => ({ ...f, name: '', calories:'', protein:'', carbs:'', fat:'', prepTime:'', stockCount:0 }));
    loadData();
  };

  const filtered = catFilter === 'all' ? menu : menu.filter(m => m.category === catFilter);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">CATALOGUE <span>& STOCK AVAILABILITY</span></h1>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
            Control live availability, stock counts, and nutrition items synced instantly to the Athlete Portal
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          + Add Nutrition Item
        </button>
      </div>

      {/* Category Filter */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        <button className={`btn btn-sm ${catFilter === 'all' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setCatFilter('all')}>
          All ({menu.length})
        </button>
        {CATEGORIES.map(c => (
          <button key={c} className={`btn btn-sm ${catFilter === c ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setCatFilter(c)}>
            {c}
          </button>
        ))}
      </div>

      <div className="section-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Nutrition Item</th>
              <th>Category & Macros</th>
              <th>Price</th>
              <th>Stock</th>
              <th>Availability Status</th>
              <th>Rating</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(item => (
              <tr key={item.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{item.icon || '🥤'} {item.name}</div>
                  <details className="ops-assign">
                    <summary>Providers ({item.providerIds?.length || 0})</summary>
                    {providers.map(provider => (
                      <label key={provider.id}>
                        <input type="checkbox" checked={item.providerIds?.includes(provider.id) || false}
                          onChange={e => updateItem(item.id, {providerIds:e.target.checked
                            ? [...(item.providerIds || []),provider.id]
                            : (item.providerIds || []).filter(id => id !== provider.id)})} />
                        {provider.name}
                      </label>
                    ))}
                  </details>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{(item.dietaryTags || []).join(' · ')}</div>
                </td>
                <td>
                  <div style={{ fontSize: '0.78rem', color: 'var(--orange)' }}>{item.category}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontFamily: 'Space Mono, monospace' }}>
                    {item.protein} P · {item.carbs} C · {item.calories} kcal
                  </div>
                </td>
                <td style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '1.25rem', color: 'var(--green)' }}>
                  ₹{item.price}
                </td>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => updateItem(item.id, { stockCount: Math.max(0, (item.stockCount || 0) - 1) })}
                    >
                      -
                    </button>
                    <span style={{ fontFamily: 'Space Mono, monospace', minWidth: 24, textAlign: 'center' }}>
                      {item.stockCount ?? 0}
                    </span>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => updateItem(item.id, { stockCount: (item.stockCount || 0) + 5 })}
                    >
                      +5
                    </button>
                  </div>
                </td>
                <td>
                  <select
                    value={item.availability || 'available'}
                    onChange={e => updateItem(item.id, { availability: e.target.value })}
                    style={{ width: 'auto', padding: '5px 10px', fontSize: '0.78rem' }}
                  >
                    <option value="available">🟢 Available</option>
                    <option value="low_stock">🟡 Low Stock</option>
                    <option value="sold_out">🔴 Sold Out</option>
                  </select>
                </td>
                <td style={{ fontFamily: 'Space Mono, monospace', fontSize: '0.8rem', color: 'var(--yellow)' }}>
                  ★ {item.rating} ({item.reviewCount})
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && setShowModal(false)}>
          <div className="modal">
            <div className="modal-title">ADD NUTRITION ITEM</div>
            <form onSubmit={createItem} className="form-grid">
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Item Name *</label>
                  <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Mango Whey Isolate" required />
                </div>
                <div className="form-group">
                  <label className="form-label">Category</label>
                  <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                    {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Price (₹) *</label>
                  <input type="number" value={form.price} onChange={e => setForm(f => ({ ...f, price: Number(e.target.value) }))} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Protein</label>
                  <input value={form.protein} onChange={e => setForm(f => ({ ...f, protein: e.target.value }))} />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Calories</label>
                  <input type="number" min="0" value={form.calories} onChange={e => setForm(f => ({ ...f, calories: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Initial Stock</label>
                  <input type="number" value={form.stockCount} onChange={e => setForm(f => ({ ...f, stockCount: Number(e.target.value) }))} />
                </div>
              </div>
              <div className="form-group">
                <div className="form-row">
                  {['carbs','fat','prepTime'].map(k=><label key={k} className="form-label">{k==='prepTime'?'Prep time':k}
                    <input value={form[k]} placeholder="Include units" onChange={e=>setForm(f=>({...f,[k]:e.target.value}))} />
                  </label>)}
                </div>
                <label className="form-label">Primary Provider</label>
                <select required value={form.providerIds[0]} onChange={e => setForm(f => ({ ...f, providerIds: [e.target.value] }))}>
                  <option disabled value="">Choose provider…</option>
                  {providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Nutrition Item</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
