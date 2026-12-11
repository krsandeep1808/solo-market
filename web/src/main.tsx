import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import { Home, ShopPage, ProductPage, CartPage, OrderPage } from './pages/Shopper.tsx';
import { SellerApp } from './pages/Seller.tsx';
import { AdminApp } from './pages/Admin.tsx';
import { peekCartCount } from './api.ts';
import { Icon } from './ui.tsx';
import './styles.css';

function CartBadge() {
  const [count, setCount] = useState(0);
  const { pathname } = useLocation();
  useEffect(() => {
    const refresh = () => { peekCartCount().then(setCount); };
    refresh();
    window.addEventListener('cart-changed', refresh);
    return () => window.removeEventListener('cart-changed', refresh);
  }, [pathname]);
  return count > 0 ? <span className="badge-count" data-testid="cart-count">{count}</span> : null;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ScrollToTop />
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand"><span className="brand-mark">S</span>Solo Market</Link>
          <nav>
            <NavLink to="/" end>Shop</NavLink>
            <NavLink to="/cart" data-testid="nav-cart" className="nav-cart"><Icon name="cart" />Cart<CartBadge /></NavLink>
            <NavLink to="/seller">Sell</NavLink>
            <NavLink to="/admin">Admin</NavLink>
          </nav>
        </div>
      </header>
      <main className="container">{children}</main>
      <footer className="footer">
        <div className="footer-inner">
          <div><span className="brand"><span className="brand-mark">S</span>Solo Market</span>
            <p className="muted small">Independent makers, one checkout. Demo store — payments are simulated.</p></div>
          <div className="footer-links">
            <Link to="/">Browse</Link><Link to="/seller">Become a seller</Link><Link to="/admin">Admin</Link>
          </div>
        </div>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/shops/:slug" element={<ShopPage />} />
        <Route path="/products/:id" element={<ProductPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/orders/:id" element={<OrderPage />} />
        <Route path="/seller/*" element={<SellerApp />} />
        <Route path="/admin/*" element={<AdminApp />} />
        <Route path="*" element={<div className="empty-state"><h1>Page not found</h1><Link to="/">Back to the shop</Link></div>} />
      </Routes>
    </Layout>
  </BrowserRouter>,
);
