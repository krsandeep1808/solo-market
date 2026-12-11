import { useEffect, useState } from 'react';
import { api, explain, money, tokens } from '../api.ts';
import { Login } from './Login.tsx';
import { Icon, ProductArt, initials } from '../ui.tsx';

export function SellerApp() {
  const [signedIn, setSignedIn] = useState(!!tokens.get('seller'));
  if (!signedIn) return <Login role="seller" onDone={() => setSignedIn(true)} />;
  return <Dashboard onSignOut={() => { tokens.set('seller', null); setSignedIn(false); }} />;
}

function Dashboard({ onSignOut }: { onSignOut: () => void }) {
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const load = () => api('/seller/dashboard', { role: 'seller' }).then(setD, (e) => (e.status === 401 ? onSignOut() : setMsg(explain(e))));
  useEffect(() => { load(); }, []);
  const act = async (fn: () => Promise<unknown>) => { setMsg(''); try { await fn(); await load(); } catch (e) { setMsg(explain(e)); } };

  if (!d) return <p>{msg || 'Loading…'}</p>;
  const signOut = <button className="link" onClick={onSignOut} data-testid="sign-out">Sign out</button>;

  if (!d.shop) return <CreateShop onCreated={load} footer={signOut} />;
  const { shop } = d;
  return (
    <>
      <div className="dash-head">
        <span className="avatar big">{initials(shop.name)}</span>
        <div className="grow"><p className="eyebrow">Seller dashboard</p><h1 className="display-sm" data-testid="seller-shop-name">{shop.name}</h1></div>
        {shop.status === 'active' && <a className="button-link secondary" href={`/shops/${shop.slug}`}>View shop</a>}
        {signOut}
      </div>
      {shop.status !== 'active' && <p className="notice" data-testid="shop-status">Shop status: {shop.status}. An admin must approve it before it appears to shoppers.</p>}
      {!shop.payout_account && <PayoutSetup onSave={(acct) => act(() => api('/seller/shop', { method: 'PUT', role: 'seller', body: { payoutAccount: acct } }))} />}

      <div className="payout-hero">
        <div>
          <div className="muted small">Available balance</div>
          <div className="payout-amount" data-testid="stat-balance">{money(d.balance_cents)}</div>
          <div className="muted small">Paid out to {shop.payout_account ?? 'no account yet'}</div>
        </div>
        <button disabled={d.balance_cents <= 0} className="btn-lg" data-testid="request-payout"
                onClick={() => act(() => api('/seller/payouts', { method: 'POST', role: 'seller' }))}>
          <Icon name="wallet" />Pay out {money(d.balance_cents)}
        </button>
      </div>
      <div className="stats">
        <Stat label="Gross sales" value={money(d.sales.gross)} id="gross" icon="chart" />
        <Stat label="Platform fees (10%)" value={money(d.sales.fees)} id="fees" icon="coins" />
        <Stat label="Units sold" value={String(d.sales.units)} id="units" icon="box" />
        <Stat label="Orders" value={String(d.sales.orders)} id="orders" icon="cart" />
      </div>
      {msg && <p className="error" data-testid="error">{msg}</p>}

      <h2>Products</h2>
      <AddProduct onAdd={(body) => act(() => api('/seller/products', { method: 'POST', role: 'seller', body }))} />
      <table className="table stack" data-testid="seller-products">
        <thead><tr><th>Product</th><th className="num">Price</th><th className="num">Stock</th><th></th></tr></thead>
        <tbody>
          {d.products.map((p: any) => (
            <tr key={p.id} data-testid="seller-product-row">
              <td><span className="product-cell"><ProductArt title={p.title} size="mini" />{p.title}{!p.active && <span className="badge">hidden</span>}{p.stock === 0 && <span className="badge red">sold out</span>}</span></td>
              <td className="num" data-label="Price">{money(p.price_cents)}</td>
              <td className="num" data-label="Stock" data-testid="seller-stock">{p.stock}</td>
              <td className="actions">
                <button className="small" data-testid="add-stock"
                        onClick={() => act(() => api(`/seller/products/${p.id}`, { method: 'PATCH', role: 'seller', body: { addStock: 10 } }))}>+10 stock</button>
                <button className="small secondary"
                        onClick={() => act(() => api(`/seller/products/${p.id}`, { method: 'PATCH', role: 'seller', body: { active: !p.active } }))}>
                  {p.active ? 'Hide' : 'Show'}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Recent sales</h2>
      {d.recent_sales.length === 0 ? <p className="muted">No sales yet.</p> : (
        <table className="table"><tbody>
          {d.recent_sales.map((s: any, k: number) => (
            <tr key={k}><td>Order #{s.order_id}</td><td>{s.qty} × {s.title}</td><td className="num">{money(s.seller_net_cents)} net</td></tr>
          ))}
        </tbody></table>
      )}

      <h2>Payouts</h2>
      {d.payouts.length === 0 ? <p className="muted">No payouts yet.</p> : (
        <table className="table stack" data-testid="payouts-table"><tbody>
          {d.payouts.map((p: any) => (
            <tr key={p.id} data-testid="payout-row"><td>#{p.id}</td><td>{new Date(p.created_at).toLocaleString()}</td>
              <td>{p.destination}</td><td className="num">{money(p.amount_cents)}</td></tr>
          ))}
        </tbody></table>
      )}
    </>
  );
}

function Stat({ label, value, id, icon }: { label: string; value: string; id: string; icon: Parameters<typeof Icon>[0]['name'] }) {
  return (
    <div className="card stat">
      <span className="stat-icon"><Icon name={icon} /></span>
      <div><div className="muted small">{label}</div><div className="big-num" data-testid={`stat-${id}`}>{value}</div></div>
    </div>
  );
}

function CreateShop({ onCreated, footer }: { onCreated: () => void; footer: React.ReactNode }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <form className="card narrow" data-testid="create-shop" onSubmit={async (e) => {
      e.preventDefault();
      try { await api('/seller/shop', { method: 'POST', role: 'seller', body: { name, description } }); onCreated(); }
      catch (err) { setMsg(explain(err)); }
    }}>
      <p className="eyebrow">Step 1 of 2</p>
      <h1 className="display-sm">Name your shop</h1>
      <p className="muted small">Next you'll add a payout account. An admin approves new shops before shoppers can see them.</p>
      <label>Shop name<input required value={name} onChange={(e) => setName(e.target.value)} data-testid="shop-name-input" /></label>
      <label>Description<textarea value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <button data-testid="create-shop-submit">Create shop</button>
      {msg && <p className="error">{msg}</p>}
      {footer}
    </form>
  );
}

function PayoutSetup({ onSave }: { onSave: (acct: string) => void }) {
  const [acct, setAcct] = useState('');
  return (
    <form className="card notice" onSubmit={(e) => { e.preventDefault(); onSave(acct.toUpperCase()); }}>
      <b>Step 2 of 2: Add a payout account</b> <span className="muted small">(simulated, e.g. SIM-BANK-1234)</span>
      <div className="row">
        <input value={acct} onChange={(e) => setAcct(e.target.value)} placeholder="SIM-BANK-1234" data-testid="payout-account-input" />
        <button data-testid="payout-account-save">Save</button>
      </div>
    </form>
  );
}

function AddProduct({ onAdd }: { onAdd: (b: { title: string; price_cents: number; stock: number; description: string }) => void }) {
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('10');
  return (
    <form className="row wrap add-product" data-testid="add-product" onSubmit={(e) => {
      e.preventDefault();
      onAdd({ title, description: '', price_cents: Math.round(Number(price) * 100), stock: Number(stock) });
      setTitle(''); setPrice('');
    }}>
      <input required placeholder="Product title" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="new-product-title" />
      <input required placeholder="Price $" inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={price}
             onChange={(e) => setPrice(e.target.value)} data-testid="new-product-price" className="short" />
      <input required type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} data-testid="new-product-stock" className="short" />
      <button data-testid="new-product-submit">Add product</button>
    </form>
  );
}
