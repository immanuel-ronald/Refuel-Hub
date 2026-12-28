import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { API, apiFetch } from '../config';
import RouteMap from './RouteMap';

export async function call(path, body, method = body !== undefined ? 'POST' : 'GET', key) {
  const init = { method };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    if (key) init.headers['Idempotency-Key'] = key;
    init.body = JSON.stringify(body);
  }
  const res = await apiFetch(API + path, init);
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }
  if (!res.ok) throw new Error(data?.error || 'Request failed');
  return data;
}

export function PickupPass({order}) {
  const [pass,setPass] = useState(null);
  const [error,setError] = useState('');
  useEffect(()=>{
    if (!pass) return;
    const timer=setTimeout(()=>setPass(null),Math.max(0,pass.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[pass]);
  async function show() {
    setError('');
    try { setPass(await call('/orders/'+order.id+'/pickup-code',{})); }
    catch (e) { setError(e.message); }
  }
  return <div className="pickup-pass">
    {pass ? <>
      <QRCodeSVG size={168} value={pass.code} level="M" marginSize={4} title="One-time pickup code" />
      <strong>{pass.code}</strong>
      <small>Show only to crew · Valid until {new Date(pass.expires).toLocaleTimeString()}</small>
      <button className="btn btn-ghost btn-sm" onClick={()=>setPass(null)}>Hide code</button>
    </> : <button className="btn btn-primary" onClick={show}>Show pickup QR</button>}
    {error && <span role="alert">{error}</span>}
  </div>;
}

export function Scanner({order, close, refresh}) {
  const video=useRef(null);
  const [camera,setCamera]=useState(false);
  const [code,setCode]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if (!camera) return;
    let closed=false, stream, timer;
    const stop=()=>stream?.getTracks().forEach(t=>t.stop());
    async function start() {
      try {
        const {default:decode}=await import('jsqr');
        if (closed) return;
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
        if (closed) return stop();
        const element=video.current;
        if (!element) return stop();
        element.srcObject=stream;
        await element.play();
        if (closed) return stop();
        const canvas=document.createElement('canvas');
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        timer=setInterval(()=>{
          if (!element.videoWidth || !element.videoHeight) return;
          canvas.width=Math.min(element.videoWidth,640);
          canvas.height=Math.round(element.videoHeight*canvas.width/element.videoWidth);
          ctx.drawImage(element,0,0,canvas.width,canvas.height);
          const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
          const result=decode(pixels.data,pixels.width,pixels.height);
          if (result && /^[A-F0-9]{12}$/.test(result.data)) {
            setCode(result.data);
            setCamera(false);
            setMessage('QR read. Confirm the order before handing it over.');
          }
        },250);
      } catch {
        stop();
        if (!closed) { setCamera(false); setMessage('Camera unavailable. Enter the code under the QR instead.'); }
      }
    }
    start();
    return ()=>{closed=true;clearInterval(timer);stop();};
  },[camera]);
  async function verify() {
    setBusy(true);
    try { await call('/orders/'+order.id+'/pickup',{code}); refresh(); close(); }
    catch (e) {setMessage(e.message);setBusy(false);}
  }
  return <div className="modal-backdrop ops-dialog">
    <div className="modal ops-stack" role="dialog" aria-modal="true" aria-label="Verify pickup">
      <h2>Verify pickup</h2>
      <strong>{order.customerName} · ₹{order.total}</strong>
      <div>{order.items.join(', ')}</div>
      {camera && <video ref={video} muted playsInline aria-label="Pickup scanner" />}
      <button className="btn btn-ghost" onClick={()=>setCamera(!camera)}>{camera?'Stop camera':'Scan with camera'}</button>
      <label>Pickup code<input autoComplete="off" maxLength={12} value={code} onChange={e=>setCode(e.target.value.trim().toUpperCase())} /></label>
      <span role="status">{message}</span>
      <button className="btn btn-primary" disabled={busy || !/^[A-F0-9]{12}$/.test(code)} onClick={verify}>Verify and complete pickup</button>
      <button className="btn btn-ghost" disabled={busy} onClick={close}>Close</button>
    </div>
  </div>;
}

export function GPSControl({providerId, externalProvider, onProviderChange}) {
  const [sharing,setSharing]=useState(false);
  const [message,setMessage]=useState('');
  const [provider,setProvider]=useState(null);
  useEffect(()=>{
    if (externalProvider) { setProvider(externalProvider); return; }
    call('/providers').then(rows=>setProvider(rows.find(p=>p.id===providerId))).catch(e=>setMessage(e.message));
  },[providerId, externalProvider]);
  useEffect(()=>{
    if (!sharing) return;
    let closed=false, pending=false;
    function update() {
      if (pending || closed) return;
      pending=true;
      navigator.geolocation.getCurrentPosition(async fix=>{
        if (closed) return;
        const {latitude:lat,longitude:lng,accuracy}=fix.coords;
        try {
          await call('/gps',{providerId,lat,lng,accuracy,timestamp:Math.floor(fix.timestamp)});
          if (!closed) setMessage('Shared at '+new Date().toLocaleTimeString()+' · ±'+Math.ceil(accuracy)+' m');
        } catch (e) {if (!closed) setMessage(e.message);}
        finally {pending=false;}
      },error=>{
        pending=false;
        if (closed) return;
        setMessage(error.code===1?'Location permission denied.':'No GPS fix. Retrying…');
        if (error.code===1) setSharing(false);
      },{enableHighAccuracy:true,maximumAge:0,timeout:12000});
    }
    update();
    const timer=setInterval(update,15000);
    const stop=()=>setSharing(false);
    window.addEventListener('pagehide',stop);
    return ()=>{
      closed=true;clearInterval(timer);window.removeEventListener('pagehide',stop);
      call('/gps',{providerId,stop:true}).catch(()=>{});
    };
  },[providerId,sharing]);
  async function toggle() {
    try {
      const active=!provider.isAvailable;
      if (!active) setSharing(false);
      const updated = await call('/providers/'+providerId,{isAvailable:active,status:active?'Serving':'Offline'},'PATCH');
      setProvider(updated);
      if (onProviderChange) onProviderChange(updated);
    } catch (e) { setMessage(e.message); }
  }
  return <section className="section-card ops-stack">
    <strong>{provider?.name || 'Fleet'} · {provider?.isAvailable?'Serving':'Offline'}</strong>
    <small>Sharing publishes this device’s position on the customer map. Keep this page open during service. Fixes expire after 90 seconds.</small>
    <div className="ops-actions">
      <button className="btn btn-ghost" disabled={!provider} onClick={toggle}>{provider?.isAvailable?'Go offline':'Start service'}</button>
      <button className="btn btn-primary" disabled={!provider?.isAvailable || !navigator.geolocation} onClick={()=>{setMessage(sharing?'Stopped sharing':'Finding GPS…');setSharing(!sharing);}}>
        {sharing?'Stop sharing':'Share live GPS'}
      </button>
    </div>
    <small role="status">{navigator.geolocation?message:'GPS requires a supported browser and HTTPS.'}</small>
  </section>;
}

export function Fleet({orders}) {
  const [rows,setRows]=useState([]);
  const [error,setError]=useState('');
  useEffect(()=>{
    let closed=false;
    const load=()=>call('/location').then(data=>{
      if (!closed) {setRows(data.providers);setError('');}
    }).catch(()=>{if (!closed) {setError('Connection lost. Retrying…');setRows([]);}});
    load();
    const timer=setInterval(load,10000);
    return ()=>{closed=true;clearInterval(timer);};
  },[]);
  const active=orders.filter(o=>!['completed','cancelled'].includes(o.status)).map(o=>o.providerId);
  const matched=active.length?rows.filter(p=>active.includes(p.id)):[];
  const providers=matched.length?matched:rows;
  const live=providers.filter(p=>p.gpsAt && Date.now()-p.gpsAt<90000);
  return <section className="section-card ops-stack">
    <div className="section-card-title">Pickup locations</div>
    {error && <span role="status">{error}</span>}
    {providers.length>0 && <RouteMap providers={providers} height={260} matchedProviderIds={live.map(p=>p.id)} />}
    {providers.map(p=><div key={p.id} className="ops-row">
      <strong>{p.name}</strong>
      <div>{live.includes(p)?'Live GPS · '+new Date(p.gpsAt).toLocaleTimeString()+' · ±'+p.accuracy+' m':'Scheduled stop · GPS unavailable'}</div>
      <small>{p.activeStopName} · {p.status}</small>
    </div>)}
  </section>;
}
