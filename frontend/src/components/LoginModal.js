import React, { useState } from 'react';
import { API, apiFetch as fetch } from '../config';

export default function LoginModal({ isOpen, onClose, onLoginSuccess }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const endpoint = isRegister ? `${API}/auth/register` : `${API}/auth/login`;
    const payload = isRegister ? { name, email, password, phone } : { email, password };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed');
      }

      setPassword('');
      setLoading(false);
      onLoginSuccess(data.user);

    } catch (err) {
      setLoading(false);
      setError(err.message);
    }
  };

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: '440px' }}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>{isRegister ? 'JOIN REFUELHUB' : 'LOGIN TO REFUELHUB'}</span>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
        </div>

        {error && (
          <div style={{
            background: 'rgba(255,23,68,0.15)',
            border: '1px solid var(--red)',
            color: 'var(--red)',
            padding: '10px 14px',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.8rem',
            marginBottom: '16px'
          }}>
            ⚠️ {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-grid">
          {isRegister && (
            <div className="form-group">
              <label className="form-label">Full Name *</label>
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Arjun Mehta"
                required
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Email Address *</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="e.g. runner@refuelhub.com"
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Password * (15–128 characters)</label>
            <input
              type="password" minLength={15} maxLength={128}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>

          {isRegister && (
            <div className="form-group">
              <label className="form-label">Phone Number</label>
              <input
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="9876543210"
              />
            </div>
          )}

          <div className="modal-actions" style={{ marginTop: '16px' }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setIsRegister(!isRegister)}
            >
              {isRegister ? 'Already have an account?' : 'Need an account?'}
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Authenticating...' : isRegister ? 'Register' : 'Login'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
