import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, explain, loadCart, money, resetCart } from '../api.ts';
import { CATEGORY_CHIPS, Icon, ProductArt, cartChanged, initials, plural } from '../ui.tsx';

// Simulated test cards (not real cards), shown in groups of four.
const group4 = (s: string) => s.replace(/(.{4})(?=.)/g, '$1 ');
const TEST_CARD_SHOWN = group4('4242'.repeat(4));
const DECLINED_CARD_SHOWN = group4('4000' + '0'.repeat(8) + '0002');

type Product = { id: number; title: string; price_cents: number; stock: number; shop_name?: string; shop_slug?: string; description?: string };

function StockBadge({ stock }: { stock: number }) {
  if (stock === 0) return <span className="badge red">Sold out</span>;
  if (stock <= 5) return <span className="badge amber">Only {stock} left</span>;
  return null;
}

function ProductCard({ p }: { p: Product }) {
  return (
    <Link to={`/products/${p.id}`} className={`product-card ${p.stock === 0 ? 'is-sold-out' : ''}`} data-testid="product-card">
      <ProductArt title={p.title} />
      <div className="product-card-body">
        <div className="title">{p.title}</div>
        {p.shop_name && <div className="muted small">{p.shop_name}</div>}
        <div className="row spread"><b className="price-sm">{money(p.price_cents)}</b><StockBadge stock={p.stock} /></div>
      </div>
    </Link>
  );
}

function SkeletonGrid() {
  return <div className="grid">{Array.from({ length: 10 }, (_, i) => <div key={i} className="product-card skeleton" />)}</div>;
}

export function Home() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [shops, setShops] = useState<any[]>([]);

  useEffect(() => { api('/shops').then(setShops); }, []);
  useEffect(() => {
    setInput(q);
    setProducts(null);
    api<Product[]>(`/products?limit=24&q=${encodeURIComponent(q)}`).then(setProducts);
  }, [q]);

  return (
    <>
      <section className={`hero ${q ? 'hero-compact' : ''}`}>
        {!q && <>
          <p className="eyebrow">Handmade · Small batch · Independent</p>
          <h1 className="display">Things made by people,<br />not factories.</h1>
          <p className="hero-sub">Mugs, candles, lamps and more from {shops.length || 'independent'} makers — one cart, one checkout.</p>
        </>}
        <form className="search" onSubmit={(e) => { e.preventDefault(); setParams(input.trim() ? { q: input.trim() } : {}); }}>
          <Icon name="search" />
          <input data-testid="search-input" placeholder="Search mugs, candles, lamps…" value={input} onChange={(e) => setInput(e.target.value)} />
          <button data-testid="search-button">Search</button>
        </form>
        <div className="chips">
          {CATEGORY_CHIPS.map(([term, label]) => (
            <Link key={term} to={`/?q=${encodeURIComponent(term)}`} className={`chip ${q === term ? 'active' : ''}`}>{label}</Link>
          ))}
        </div>
      </section>

      {!q && (
        <section>
          <div className="section-head"><h2>Meet the makers</h2><span className="muted small">{shops.length} shops</span></div>
          <div className="shop-strip">
            {shops.map((s) => (
              <Link key={s.id} to={`/shops/${s.slug}`} className="shop-card" data-testid="shop-link">
                <span className="avatar">{initials(s.name)}</span>
                <span><b>{s.name}</b><span className="muted small block">{plural(s.product_count, 'product')}</span></span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>{q ? <>Results for “{q}”</> : 'Fresh from the workshop'}</h2>
          {q && <Link to="/" className="small">Clear search</Link>}
        </div>
        {products === null ? <SkeletonGrid /> : products.length === 0
          ? <div className="empty-state" data-testid="no-results"><Icon name="search" size={36} /><h3>No products found.</h3><p className="muted">Try another word, like “mug” or “lamp”.</p></div>
          : <div className="grid">{products.map((p) => <ProductCard key={p.id} p={p} />)}</div>}
      </section>
    </>
  );
}

export function ShopPage() {
  const { slug } = useParams();
  const [shop, setShop] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/shops/${slug}`).then(setShop, () => setError('Shop not found.')); }, [slug]);
  if (error) return <div className="empty-state"><h2>{error}</h2><Link to="/">Back to the shop</Link></div>;
  if (!shop) return <SkeletonGrid />;
  return (
    <>
      <nav className="crumbs"><Link to="/">Shop</Link><span>/</span><span>{shop.name}</span></nav>
      <section className="shop-banner">
        <span className="avatar big">{initials(shop.name)}</span>
        <div>
          <h1 className="display-sm" data-testid="shop-name">{shop.name}</h1>
          <p className="muted">{shop.description}</p>
          <span className="pill">{plural(shop.products.length, 'product')}</span>
        </div>
      </section>
      <div className="grid">{shop.products.map((p: Product) => <ProductCard key={p.id} p={{ ...p, shop_name: undefined }} />)}</div>
    </>
  );
}

function QtyStepper({ value, onChange, min, max, testId }: { value: number; onChange: (n: number) => void; min: number; max: number; testId: string }) {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  return (
    <div className="stepper">
      <button type="button" aria-label="Decrease" onClick={() => onChange(clamp(value - 1))} disabled={value <= min}><Icon name="minus" size={16} /></button>
      <input type="number" min={min} max={max} value={value} data-testid={testId}
             onChange={(e) => { if (e.target.value !== '') onChange(clamp(Number(e.target.value) || min)); }} />
      <button type="button" aria-label="Increase" onClick={() => onChange(clamp(value + 1))} disabled={value >= max}><Icon name="plus" size={16} /></button>
    </div>
  );
}

export function ProductPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [p, setP] = useState<Product | null>(null);
  const [qty, setQty] = useState(1);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/products/${id}`).then(setP, () => setMsg('Product not found.')); }, [id]);
  if (!p) return msg ? <div className="empty-state"><h2>{msg}</h2><Link to="/">Back to the shop</Link></div> : <div className="product-detail skeleton-block" />;

  async function add() {
    setBusy(true);
    try {
      const cart = await loadCart();
      const current = cart.items.find((i: any) => i.product_id === p!.id)?.qty ?? 0;
      await api(`/carts/${cart.id}/items`, { method: 'PUT', body: { productId: p!.id, qty: current + qty } });
      cartChanged();
      nav('/cart');
    } catch (e) { setMsg(explain(e)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <nav className="crumbs"><Link to="/">Shop</Link><span>/</span><Link to={`/shops/${p.shop_slug}`}>{p.shop_name}</Link><span>/</span><span>{p.title}</span></nav>
      <div className="product-detail">
        <ProductArt title={p.title} size="big" />
        <div className="product-info">
          <Link to={`/shops/${p.shop_slug}`} className="maker"><span className="avatar sm">{initials(p.shop_name ?? '')}</span>{p.shop_name}</Link>
          <h1 className="display-sm" data-testid="product-title">{p.title}</h1>
          <p className="price" data-testid="product-price">{money(p.price_cents)}</p>
          <p className="lead">{p.description}</p>
          <p className={`stock-line ${p.stock === 0 ? 'out' : p.stock <= 5 ? 'low' : ''}`} data-testid="product-stock">
            {p.stock > 0 ? `${p.stock} in stock` : 'Sold out'}
          </p>
          {p.stock > 0 && (
            <div className="buy-row">
              <QtyStepper value={qty} onChange={setQty} min={1} max={Math.min(p.stock, 99)} testId="qty-input" />
              <button onClick={add} disabled={busy} className="btn-lg" data-testid="add-to-cart"><Icon name="cart" />{busy ? 'Adding…' : 'Add to cart'}</button>
            </div>
          )}
          {msg && <p className="error" data-testid="error">{msg}</p>}
          <ul className="perks">
            <li><Icon name="shield" />Secure checkout — never charged twice</li>
            <li><Icon name="truck" />Shipped directly by the maker</li>
            <li><Icon name="heart" />90% of the price goes to {p.shop_name}</li>
          </ul>
        </div>
      </div>
    </>
  );
}

export function CartPage() {
  const nav = useNavigate();
  const [cart, setCart] = useState<any>(null);
  const [email, setEmail] = useState('');
  const [card, setCard] = useState(TEST_CARD_SHOWN);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => crypto.randomUUID());

  const load = async () => setCart(await loadCart());
  useEffect(() => { load(); }, []);

  async function setQty(productId: number, qty: number) {
    try {
      setCart(await api(`/carts/${cart.id}/items`, { method: 'PUT', body: { productId, qty } }));
      setMsg(''); cartChanged();
    } catch (e) { setMsg(explain(e)); }
  }

  async function checkout(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const o = await api('/checkout', { method: 'POST', body: { cartId: cart.id, email, card, idempotencyKey: key } });
      resetCart(); cartChanged();
      nav(`/orders/${o.orderId}`);
    } catch (err) { setMsg(explain(err)); await load(); }
    finally { setBusy(false); }
  }

  if (!cart) return <div className="skeleton-block" />;
  if (cart.items.length === 0) return (
    <div className="empty-state">
      <span className="empty-icon"><Icon name="cart" size={34} /></span>
      <h1 className="display-sm">Your cart</h1>
      <p data-testid="cart-empty">Your cart is empty. <Link to="/">Keep shopping</Link></p>
    </div>
  );
  const units = cart.items.reduce((s: number, i: any) => s + i.qty, 0);
  return (
    <>
      <h1 className="display-sm">Your cart <span className="muted count">({units} {units === 1 ? 'item' : 'items'})</span></h1>
      <div className="cart-layout">
        <table className="cart-table" data-testid="cart-table">
          <tbody>
            {cart.items.map((i: any) => (
              <tr key={i.product_id} data-testid="cart-row">
                <td className="cart-art"><ProductArt title={i.title} size="mini" /></td>
                <td className="cart-name"><Link to={`/products/${i.product_id}`}>{i.title}</Link><div className="muted small">{i.shop_name} · {money(i.price_cents)} each</div>
                  {i.stock < i.qty && <div className="error small">Only {i.stock} left — please lower the quantity</div>}</td>
                <td><QtyStepper value={i.qty} min={0} max={99} testId="cart-qty" onChange={(n) => setQty(i.product_id, n)} /></td>
                <td className="num"><b>{money(i.price_cents * i.qty)}</b></td>
                <td><button className="link" onClick={() => setQty(i.product_id, 0)} data-testid="remove-item">Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>

        <form className="summary" onSubmit={checkout}>
          <h2>Order summary</h2>
          <div className="row spread"><span className="muted">Subtotal</span><span>{money(cart.total_cents)}</span></div>
          <div className="row spread"><span className="muted">Shipping</span><span>Free</span></div>
          <div className="row spread total-row"><span>Total</span><b data-testid="cart-total">{money(cart.total_cents)}</b></div>
          <label>Email<input type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="checkout-email" /></label>
          <label><span>Card number <span className="muted small">(simulated)</span></span><input required value={card} onChange={(e) => setCard(e.target.value)} data-testid="checkout-card" /></label>
          <p className="muted small">Test cards: {TEST_CARD_SHOWN} succeeds, {DECLINED_CARD_SHOWN} is declined.</p>
          <button disabled={busy} className="btn-lg" data-testid="place-order"><Icon name="shield" />{busy ? 'Paying…' : `Pay ${money(cart.total_cents)}`}</button>
          {msg && <p className="error" data-testid="error">{msg}</p>}
        </form>
      </div>
    </>
  );
}

export function OrderPage() {
  const { id } = useParams();
  const [o, setO] = useState<any>(null);
  useEffect(() => { api(`/orders/${id}`).then(setO); }, [id]);
  if (!o) return <div className="skeleton-block" />;
  return (
    <div className="confirm">
      <span className="confirm-check"><Icon name="check" size={34} /></span>
      <h1 className="display-sm" data-testid="order-confirmed">Order #{o.id} confirmed</h1>
      <p className="muted">Thanks! A receipt would be sent to <b>{o.email}</b>.</p>
      <div className="confirm-card">
        {o.items.map((i: any, k: number) => (
          <div key={k} className="confirm-line">
            <ProductArt title={i.title} size="mini" />
            <span className="grow">{i.qty} × {i.title}</span>
            <span>{money(i.line_total_cents)}</span>
          </div>
        ))}
        <div className="row spread total-row"><span>Total paid</span><b data-testid="order-total">{money(o.total_cents)}</b></div>
      </div>
      <Link to="/" className="button-link"><Icon name="arrow" />Continue shopping</Link>
    </div>
  );
}
