import React, { useEffect, useRef, useState } from 'react';
import { call } from '../components/Operations';
import { attemptKey } from '../checkout';

const date = ms => new Date(ms).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST';
const pct = (n,d) => d ? Math.round(100*n/d)+'%' : '—';
function usePilot(path) {
  const [data,set] = useState(null);
  const [message,show] = useState('');
  const [busy,lock] = useState(false);
  useEffect(() => { call(path).then(set).catch(e=>show(e.message)); },[path]);
  async function save(body,done) {
    lock(true);
    show('');
    try {
      if (done) { await done(); return; }
      set(await call(path,body));
      show(body ? 'Saved' : 'Updated');
    } catch (e) { show(e.message); }
    finally { lock(false); }
  }
  const banner = <div className="ops-actions"><button className="btn btn-ghost btn-sm" disabled={busy}
    onClick={()=>save()}>Refresh</button><strong role="status">{busy?'Updating…':message || (!data && 'Loading…')}</strong></div>;
  return {data,save,busy,banner};
}

function Form({fields,button,submit,values={},children}) {
  return <form className="ops-stack" onSubmit={e=>{
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    for (const field of e.currentTarget.elements) {
      if (field.type === 'number') body[field.name] = field.valueAsNumber;
      if (field.type === 'checkbox') body[field.name] = field.checked;
    }
    submit(body);
  }}>
    <div className="launch-grid">{fields.map(([key,label,type='text'])=>
      <label key={key}>{label}
        {Array.isArray(type) ? <select name={key} required defaultValue={values[key] ?? ''}>
          <option value="" disabled>Choose…</option>
          {type.map(o=><option key={o.id ?? o} value={o.id ?? o}>{o.name ?? o}</option>)}
        </select> : type==='long' ? <textarea required rows="4" name={key} maxLength={key==='notice'?900:500} defaultValue={values[key]} /> :
          <input name={key} required type={type} min={type==='number'?0:undefined} maxLength={120} defaultValue={values[key]} />}
      </label>)}</div>
    {children}
    <button className="btn btn-primary">{button}</button>
  </form>;
}
function Confirm({name,children}) {
  return <label style={{display:'block'}}><input style={{width:'auto'}} required name={name} type="checkbox" /> {children}</label>;
}
function Tickets({rows,save}) {
  return rows.map(t=><article className="ops-row" key={t.id}>
    <b>{t.category} · {date(t.at)}</b><small>Receipt {t.id}</small><p>{t.message}</p>
    {t.closed ? <p>Closed {date(t.closed)} · {t.response}</p> : save ?
      <Form fields={[['response','Resolution shared with customer','long']]} button="Record resolution"
        submit={b=>save({...b,id:t.id,action:'resolve'})}/> : <strong>Received · awaiting response</strong>}
  </article>);
}
export function Pilot({user,login,done}) {
  const {data,save,busy,banner} = usePilot('/pilot');
  const ref = useRef();
  if (!data) return banner;
  const p = data.profile;
  function book(s) {
    const body = {pilotId:s.id,providerId:s.providerId,items:[{id:s.productId,quantity:1}],version:p.version,expectedTotal:s.price};
    save(null,async ()=>{
      await call('/orders',body,'POST',attemptKey(ref,JSON.stringify(body)));
      done();
    });
  }
  return <fieldset className="ops-stack launch-panel" disabled={busy}>
    <h2>Bengaluru pickup pilot</h2>{banner}
    <p>Join once, reserve one item per window and pay at pickup. Open Orders for status and show your pickup code after payment.</p>
    {p && <section className="section-card ops-stack">
      <h3>Terms, privacy & help</h3>
      <p>{p.operator} · {p.address}</p><p>Grievance officer · {p.officer} · {p.email} · {p.phone}</p>
      <p>Prices include all charges. No pass discounts. Cancel in Orders while pending. After preparation starts, contact support for changes, complaints or refunds.</p>
      <p>We record your account, referral source, agreement and purchases to run and measure this pilot. Joining does not subscribe you to promotions.</p>
      <p style={{whiteSpace:'pre-wrap'}}>{p.notice}</p>
      {!user ? <button className="btn btn-primary" onClick={login}>Sign in or create an account</button> :
        !data.joined ? <Form key={p.version} fields={[['source','How did you hear about us?',['Club','Vendor','Gym','Direct']]]}
          button="Join the pilot" submit={b=>save({...b,action:'join',version:p.version})}>
          <Confirm name="accept">I agree to the pilot terms and have read the privacy notice.</Confirm>
        </Form> : <strong>Joined · choose a pickup below</strong>}
    </section>}
    {!data.sessions.length && <p>No pickup windows are published right now.</p>}
    {data.sessions.map(s=><article key={s.id} className="section-card ops-stack">
      <h3>{s.product} · ₹{s.price}</h3>
      <b>{s.site} · {s.day} · {s.start}–{s.end} IST</b>
      <p>{s.vendor} · {s.seller} · FSSAI {s.licence}</p><p>{s.food}</p>
      <small>Reserve before {s.start} IST · {s.available} available</small>
      {data.joined && <button className="btn btn-primary" disabled={!s.available} onClick={()=>book(s)}>Reserve for ₹{s.price} · pay at pickup</button>}
    </article>)}
    {user && <section className="section-card ops-stack">
      <h3>Help & privacy requests</h3>
      <p>Include the order ID if relevant. Leave out payment details and medical information. Return here for your receipt and response.</p>
      <Form key={data.tickets.length} fields={[['category','Topic',['Privacy','Food safety','Order','Other']],['message','Request','long']]}
        button="Send to support" submit={b=>save({...b,action:'ticket'})}/>
      <Tickets rows={data.tickets}/>
    </section>}
  </fieldset>;
}

const stages = ['Prospect','Contacted','Tasting','Applied','Signed','Lost'];
const leadFields = [['business','Business'],['channel','Source'],['stage','Stage',stages],['next','Next action'],['follow','Follow up','date']];
export function Launch() {
  const {data:d,save,busy,banner} = usePilot('/launch');
  const [tab,select] = useState('Results');
  if (!d) return banner;
  const tabs = ['Results','Schedule','Vendors','Compliance','Support'];
  return <fieldset className="ops-stack launch-panel" disabled={busy}>
    <h1>Bengaluru pilot</h1>
    <div className="ops-actions">{tabs.map(t=><button key={t} className={'btn btn-sm '+(tab===t?'btn-primary':'btn-ghost')} onClick={()=>select(t)}>{t}</button>)}</div>
    {banner}
    {tab==='Results' && <>
      <section className="section-card ops-stack">
        <h2>{d.joined} joined · {d.buyers} paid and collected</h2>
        <p>Conversion {pct(d.buyers,d.joined)} · Repeat buyers {d.repeat} ({pct(d.repeat,d.buyers)}) · {d.tickets.filter(t=>!t.closed).length} unresolved requests</p>
        <div className="launch-grid">{d.sources.map(s=><div key={s.source}><b>{s.source}</b><p>{s.buyers} buyers / {s.joined} joins</p></div>)}</div>
        <small>Only pilot orders count. Revenue and payouts below use paid collections. Contribution subtracts the entered cost estimates.</small>
      </section>
      {!d.sessions.length && <p>Start with Compliance, then schedule a pickup.</p>}
      {d.sessions.map(s=><article className="section-card ops-stack" key={s.id}>
        <h3>{s.product} · ₹{s.price} · {s.vendor}</h3>
        <p>{s.site} · {s.day} · {s.start}–{s.end} IST · {s.cutoff<=Date.now()?'Closed':s.open?'Published':'Paused'} · {s.available} available</p>
        <p>{s.booked} orders · {s.cancelled} cancelled · {s.collected}/{s.capacity} collected ({pct(s.collected,s.capacity)})</p>
        <p>Sales ₹{s.gmv} · Vendor share ₹{s.payout} · Commission ₹{s.commission} · Estimated contribution ₹{s.contribution}</p>
        <p>At {Math.round(s.rate*100)}% commission less ₹{s.cost} per collection, retain ₹{s.unit} each. Break-even on ₹{s.fixed} fixed costs · {s.breakEven===null || s.breakEven>s.capacity?'unreachable at this capacity':s.breakEven+' pickups'}</p>
        <small>{s.seller} · FSSAI {s.licence} · {s.food}</small>
        {s.open ? <button className="btn btn-ghost" onClick={()=>save({action:'release',id:s.id,open:false})}>Pause reservations</button> :
          s.cutoff>Date.now() && <Form fields={[['evidence','Private review record reference']]} button="Publish window"
            submit={b=>save({...b,action:'release',id:s.id,open:true})}>
            <Confirm name="reviewed">I verified operator and seller licences, site permission, vendor agreement, food information, safety plan, price, taxes and customer policies for this date.</Confirm>
          </Form>}
      </article>)}
    </>}
    {tab==='Schedule' && <section className="section-card ops-stack">
      <h2>Plan a pickup window</h2><p>Choose a matching provider and product. Prices are final whole rupees. Review margins and publish in Results.</p>
      <Form key={d.sessions.length} button="Save draft" submit={b=>save({...b,productId:Number(b.productId),action:'schedule'})}
        fields={[['providerId','Provider',d.providers],['productId','Product',d.products],['site','Pickup address'],['day','Date','date'],
          ['start','Start IST / booking cutoff','time'],['end','End IST','time'],['capacity','Maximum orders','number'],
          ['price','Final price ₹','number'],['cost','Platform variable cost ₹ per pickup','number'],['fixed','Fixed session spend ₹','number'],
          ['seller','Seller legal name, address and contact','long'],['licence','Seller FSSAI number'],['food','Serving, ingredients, dietary information and allergens','long']]}/>
    </section>}
    {tab==='Compliance' && <section className="section-card ops-stack"><h2>Public operator notice</h2>
      <p>Use approved public details only. Saving pauses all windows and requires fresh acceptance. Follow the review checklist in PHASE5.md.</p>
      <Form button="Publish notice and pause windows" values={d.profile} submit={b=>save({...b,action:'profile'})}
        fields={[['operator','Legal name and registration'],['address','Registered address'],['officer','Grievance officer'],['phone','Support telephone'],['email','Support email','email'],['notice','Approved terms, refunds, data sharing, retention, rights and escalation','long']]}/>
    </section>}
    {tab==='Vendors' && <section className="section-card ops-stack"><h2>Partner outreach</h2>
      <p>Business names only. Invite interested operators to /athlete?tab=pass. Review actual applications in Vendor applications.</p>
      <p>{stages.map(stage=>stage+' '+d.leads.filter(l=>l.stage===stage).length).join(' · ')}</p>
      <Form key={d.leads.length} fields={leadFields} button="Add prospect" submit={b=>save({...b,action:'lead'})}/>
      {d.leads.map(l=><details key={l.id}><summary>{l.follow} · {l.business} · {l.stage} · {l.next}</summary>
        <Form fields={leadFields} values={l} button="Update prospect" submit={b=>save({...b,id:l.id,action:'lead'})}/></details>)}
    </section>}
    {tab==='Support' && <section className="section-card ops-stack"><h2>Customer requests ({d.tickets.length})</h2><Tickets rows={d.tickets} save={save}/></section>}
  </fieldset>;
}
