import type pg from 'pg';

// Deterministic demo data: 1 admin, 8 sellers with active shops, 25 products each.
const adjectives = ['Handmade', 'Organic', 'Vintage', 'Minimal', 'Classic', 'Rustic', 'Bright', 'Cozy'];
const nouns = ['Mug', 'Notebook', 'Candle', 'Tote Bag', 'Lamp', 'Scarf', 'Plant Pot', 'Poster', 'Soap', 'Coaster'];
const shopNames = ['Clay & Co', 'Paper Trail', 'Wick House', 'Loom Studio', 'Bright Lights', 'Green Corner', 'Print Shed', 'Suds Lab'];

const stock = Number(process.env.SEED_STOCK ?? 500);

export async function seedDemoData(pool: pg.Pool) {
  await pool.query(`INSERT INTO users (email, name, role) VALUES ('admin@market.test', 'Admin', 'admin')`);

  for (let s = 0; s < shopNames.length; s++) {
    const { rows: [u] } = await pool.query(
      `INSERT INTO users (email, name, role) VALUES ($1, $2, 'seller') RETURNING id`,
      [`seller${s + 1}@market.test`, `Seller ${s + 1}`]);
    const slug = shopNames[s].toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const { rows: [shop] } = await pool.query(
      `INSERT INTO shops (owner_id, name, slug, description, status, payout_account)
       VALUES ($1, $2, $3, $4, 'active', $5) RETURNING id`,
      [u.id, shopNames[s], slug, `Independent goods from ${shopNames[s]}.`, `SIM-BANK-${1000 + s}`]);
    for (let p = 0; p < 25; p++) {
      const title = `${adjectives[(s + p) % adjectives.length]} ${nouns[p % nouns.length]} #${p + 1}`;
      const price = 299 + ((s * 37 + p * 113) % 4700);   // $2.99 – $49.98, odd cents on purpose
      await pool.query(
        `INSERT INTO products (shop_id, title, description, price_cents, stock, units_received)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [shop.id, title, `A ${title.toLowerCase()} made by ${shopNames[s]}.`, price, stock]);
    }
  }
  console.log(`Seeded ${shopNames.length} shops, ${shopNames.length * 25} products, stock ${stock} each.`);
}
