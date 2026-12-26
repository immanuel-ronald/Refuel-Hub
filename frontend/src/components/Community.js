import React, { useEffect, useState } from 'react';
import { call } from './Operations';

export function VendorApplication({stops}) {
  const [app,setApp]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{ call('/vendor-application').then(setApp).catch(e=>setError(e.message)); },[]);
  async function apply(event) {
    event.preventDefault();
    setBusy(true);setError('');
    try { setApp(await call('/vendor-application',Object.fromEntries(new FormData(event.target)))); }
    catch (e) { setError(e.message); }
    finally {setBusy(false);}
  }
  async function enter() {
    try {await call('/auth/vendor-session',{});window.location.assign('/vendor');}
    catch (e) {setError(e.message);}
  }
  return <section className="section-card ops-stack" id="partner">
    <div className="section-card-title">Become a vendor</div>
    {app && <div role="status">{app.business} · {app.status} {app.reason}</div>}
    {app?.status==='approved' ? <button className="btn btn-primary" onClick={enter}>Enter vendor console</button>
      : app?.status==='pending' ? <p>Our team will review your business details. Check here for the decision.</p>
      : <form className="ops-stack" onSubmit={apply}>
        <label>Business name<input name="business" required maxLength={80} /></label>
        <label>Contact phone<input name="phone" type="tel" required minLength={7} maxLength={24} /></label>
        <label>Food business registration reference<input name="registration" required maxLength={60} /></label>
        <label>Pickup hub<select name="stopId" required>{stops.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>
        <small>Only administrators review these details. Your business name and hub become public on approval.</small>
        <button className="btn btn-primary" disabled={busy || !stops.length}>Submit for review</button>
      </form>}
    {error && <div role="alert">{error}</div>}
  </section>;
}

export function Reviews() {
  const [rows,setRows]=useState([]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const load=()=>call('/vendor-applications').then(setRows).catch(e=>setError(e.message));
  useEffect(()=>{load();},[]);
  async function review(a,decision) {
    const reason=decision==='approved'?'':window.prompt('Reason shown to the applicant');
    if (decision==='approved' && !window.confirm('Have you verified the business registration, contact and pickup hub for '+a.business+'?')) return;
    if (decision!=='approved' && !reason?.trim()) return;
    setBusy(true);setError('');
    try {await call('/vendor-applications/'+a.id,{decision,reason});await load();}
    catch (e) {setError(e.message);}
    finally {setBusy(false);}
  }
  return <div className="ops-stack">
    <div className="ops-actions"><h1 className="page-title">Vendor applications</h1><button className="btn btn-ghost" onClick={load}>Refresh</button></div>
    <p>Verify business details independently. Approved vendors start offline. Assign menu items under Menu &amp; Availability.</p>
    {error && <div role="alert">{error}</div>}
    {!rows.length && !error && <p>No applications yet.</p>}
    {rows.map(a=><section key={a.id} className="section-card ops-stack">
      <strong>{a.business} · {a.status}</strong>
      <div>{a.applicant} · {a.email} · {a.phone}</div>
      <div>{a.stopName} · Registration {a.registration}</div>
      {a.reason && <small>{a.reason}</small>}
      <div className="ops-actions">
        {a.status==='pending' && <>
          <button disabled={busy} className="btn btn-primary" onClick={()=>review(a,'approved')}>Approve</button>
          <button disabled={busy} className="btn btn-ghost" onClick={()=>review(a,'rejected')}>Decline</button>
        </>}
        {a.status==='approved' && <button disabled={busy} className="btn btn-danger" onClick={()=>review(a,'revoked')}>Revoke access</button>}
      </div>
    </section>)}
  </div>;
}

export async function removePush() {
  if (!('serviceWorker' in navigator)) return;
  const registration=await navigator.serviceWorker.getRegistration();
  const subscription=await registration?.pushManager?.getSubscription();
  if (subscription) {
    await subscription.unsubscribe();
    await call('/notifications/unsubscribe',{endpoint:subscription.endpoint});
  }
}

export function Inbox({openOrders}) {
  const [data,setData]=useState({alerts:[]});
  const [open,setOpen]=useState(false);
  const [enabled,setEnabled]=useState(false);
  const [error,setError]=useState('');
  const supported='Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  const load=()=>call('/notifications').then(setData).catch(e=>setError(e.message));
  useEffect(()=>{
    load();
    const timer=setInterval(load,15000);
    if (supported) navigator.serviceWorker.getRegistration().then(r=>r?.pushManager?.getSubscription()).then(s=>setEnabled(!!s)).catch(()=>{});
    return ()=>clearInterval(timer);
  },[supported]);
  async function toggle() {
    setError('');
    try {
      if (enabled) await removePush();
      else {
        if (await Notification.requestPermission()!=='granted') throw Error('Allow notifications in browser settings to enable alerts.');
        await navigator.serviceWorker.register('/push.js');
        const registration=await navigator.serviceWorker.ready;
        const current=await registration.pushManager.getSubscription();
        const subscription=current || await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:data.publicKey});
        const {endpoint,keys}=subscription.toJSON();
        try {await call('/notifications/subscribe',{endpoint,...keys});}
        catch (e) {await subscription.unsubscribe();throw e;}
      }
      setEnabled(!enabled);
    } catch (e) {setError(e.message);}
  }
  const unread=data.alerts.filter(a=>!a.read).length;
  return <>
    <button className="btn btn-ghost btn-sm" aria-expanded={open} onClick={()=>{setOpen(!open);load();}}>Alerts <span aria-live="polite">{unread||''}</span></button>
    {open && <div className="ops-inbox ops-stack">
      <div className="ops-actions"><strong>Order updates</strong><button className="btn btn-ghost btn-sm" onClick={()=>setOpen(false)}>Close</button></div>
      {data.publicKey && supported && <button className="btn btn-primary" onClick={toggle}>{enabled?'Disable device alerts':'Enable device alerts'}</button>}
      {error && <div role="alert">{error}</div>}
      {unread>0 && <button className="btn btn-ghost" onClick={()=>call('/notifications/read',{through:data.alerts[0].at}).then(load).catch(e=>setError(e.message))}>Mark all read</button>}
      {!data.alerts.length && <p>New order updates will appear here.</p>}
      {data.alerts.map(a=><button key={a.id} className="ops-alert" onClick={()=>{setOpen(false);openOrders();}}>
        <strong>{!a.read && '● '}{a.message}</strong>
        <small>#{a.orderId.slice(-6)} · {new Date(a.at).toLocaleString()}</small>
      </button>)}
    </div>}
  </>;
}
