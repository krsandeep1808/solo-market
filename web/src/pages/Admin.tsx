import { useEffect, useState } from 'react';
import { api, explain, money, tokens } from '../api.ts';
import { Login } from './Login.tsx';
import { Icon, plural } from '../ui.tsx';

export function AdminApp() {
  const [signedIn, setSignedIn] = useState(!!tokens.get('admin'));
  if (!signedIn) return <Login role="admin" onDone={() => setSignedIn(true)} />;
  return <AdminHome onSignOut={() => { tokens.set('admin', null); setSignedIn(false); }} />;
}

function AdminHome({ onSignOut }: { onSignOut: () => void }) {
  const [shops, setShops] = useState<any[]>([]);
  const [rec, setRec] = useState<any>(null);
  const [an, setAn] = useState<any>(null);
  const [msg, setMsg] = useState('');

  const load = async () => {
    try {
      const [s, r, a] = await Promise.all([
        api('/admin/shops', { role: 'admin' }), api('/admin/reconcile', { role: 'admin' }), api('/admin/analytics', { role: 'admin' })]);
      setShops(s); setRec(r); setAn(a);
    } catch (e: any) { e.status === 401 ? onSignOut() : setMsg(explain(e)); }
  };
  useEffect(() => { load(); }, []);
  const setStatus = async (id: number, status: string) => {
    await api(`/admin/shops/${id}/status`, { method: 'POST', role: 'admin', body: { status } }); load();
  };

  if (!rec) return <p>{msg || 'Loading…'}</p>;
  const f = an.funnel;
  const maxShop = Math.max(1, ...an.by_shop.map((s: any) => s.gmv_cents));
  return (
    <>
      <div className="dash-head">
        <span className="avatar big dark"><Icon name="shield" size={24} /></span>
        <div className="grow"><p className="eyebrow">Marketplace control room</p><h1 className="display-sm">Admin</h1></div>
        <button className="link" onClick={onSignOut}>Sign out</button>
      </div>

      <section className={`card ${rec.ok ? 'ok' : 'bad'}`} data-testid="reconcile">
        <div className="row spread">
          <h2 className="rec-title"><span className="rec-dot" /><span data-testid="reconcile-status">{rec.ok ? 'Books reconcile to the cent' : 'Reconciliation FAILED'}</span></h2>
          <button className="small secondary" onClick={load} data-testid="refresh">Refresh</button>
        </div>
        <ul className="checks">
          {Object.entries(rec.checks).map(([k, v]) => <li key={k} data-testid={`check-${k}`}>{v ? '✔' : '✘'} {k.replaceAll('_', ' ')}</li>)}
        </ul>
        <div className="stats plain">
          <div><div className="muted small">Orders</div><b data-testid="total-orders">{rec.totals.orders}</b></div>
          <div><div className="muted small">GMV</div><b data-testid="total-gmv">{money(rec.totals.gmv_cents)}</b></div>
          <div><div className="muted small">Platform fees</div><b data-testid="total-fees">{money(rec.totals.platform_fees_cents)}</b></div>
          <div><div className="muted small">Paid out</div><b data-testid="total-payouts">{money(rec.totals.payouts_cents)}</b></div>
        </div>
      </section>

      <h2>Shops</h2>
      <table className="table stack" data-testid="admin-shops">
        <thead><tr><th>Shop</th><th>Owner</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {shops.map((s) => (
            <tr key={s.id} data-testid="admin-shop-row">
              <td>{s.name}<div className="muted small">{plural(s.products, 'product')} · {s.payout_account ?? 'no payout account'}</div></td>
              <td>{s.owner_email}</td>
              <td><span className={`badge ${s.status === 'active' ? 'green' : s.status === 'pending' ? 'amber' : 'red'}`} data-testid="admin-shop-status">{s.status}</span></td>
              <td className="actions">
                {s.status !== 'active' && <button className="small" data-testid="approve-shop" onClick={() => setStatus(s.id, 'active')}>Approve</button>}
                {s.status === 'active' && <button className="small secondary" data-testid="suspend-shop" onClick={() => setStatus(s.id, 'suspended')}>Suspend</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Analytics</h2>
      <div className="stats" data-testid="funnel">
        <div className="card stat"><div className="muted small">Product views</div><div className="big-num">{f.views}</div></div>
        <div className="card stat"><div className="muted small">Add to cart</div><div className="big-num">{f.add_to_cart}</div></div>
        <div className="card stat"><div className="muted small">Checkouts</div><div className="big-num">{f.checkouts}</div></div>
        {/* Share of add-to-cart actions that ended in a checkout. Capped at 100%: orders can be
            placed without a tracked add-to-cart (e.g. through the API), which would push it over. */}
        <div className="card stat"><div className="muted small">Cart → buy</div>
          <div className="big-num">{f.add_to_cart ? Math.min(100, (100 * f.checkouts) / f.add_to_cart).toFixed(1) : '0.0'}%</div></div>
      </div>
      <h3>Sales by shop</h3>
      <div className="bars" data-testid="shop-bars">
        {an.by_shop.map((s: any) => (
          <div key={s.name} className="bar-row">
            <span className="bar-label">{s.name}</span>
            <span className="bar"><span style={{ width: `${(100 * s.gmv_cents) / maxShop}%` }} /></span>
            <span className="num">{money(s.gmv_cents)}</span>
          </div>
        ))}
      </div>
      <h3>Top products</h3>
      <table className="table"><tbody>
        {an.top_products.map((p: any) => <tr key={p.id}><td>{p.title}</td><td className="num">{p.units} sold</td><td className="num">{money(p.revenue_cents)}</td></tr>)}
      </tbody></table>
    </>
  );
}
