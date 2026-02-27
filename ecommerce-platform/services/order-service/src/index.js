const express = require('express');
const axios = require('axios');
const { Pool } = require('pg');

const app = express();
app.use(express.json());

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'orderdb',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
});

const USER_SERVICE_URL = process.env.USER_SERVICE_URL || 'http://localhost:3001';
const PRODUCT_SERVICE_URL = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002';

// Init DB tables
pool.query(`
  CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    status VARCHAR(50) DEFAULT 'pending',
    total_amount NUMERIC(10,2) DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
  )
`).then(() => pool.query(`
  CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL,
    product_name VARCHAR(200),
    quantity INTEGER NOT NULL,
    unit_price NUMERIC(10,2) NOT NULL
  )
`)).catch(console.error);

// Middleware: verify JWT with user service
async function authenticate(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer '))
    return res.status(401).json({ error: 'Authorization header required' });

  const token = authHeader.split(' ')[1];
  try {
    const response = await axios.post(`${USER_SERVICE_URL}/api/users/verify`, { token });
    req.userId = response.data.userId;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'order-service' });
});

// Create order
app.post('/api/orders', authenticate, async (req, res) => {
  const { items } = req.body;
  // items: [{ productId, quantity }]
  if (!items || !items.length)
    return res.status(400).json({ error: 'items array required' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Fetch product details and validate stock
    let totalAmount = 0;
    const enrichedItems = [];

    for (const item of items) {
      const productRes = await axios.get(`${PRODUCT_SERVICE_URL}/api/products/${item.productId}`);
      const product = productRes.data.product;

      if (product.stock < item.quantity)
        throw new Error(`Insufficient stock for product: ${product.name}`);

      totalAmount += product.price * item.quantity;
      enrichedItems.push({ ...item, product });
    }

    // Create order
    const orderResult = await client.query(
      'INSERT INTO orders (user_id, total_amount, status) VALUES ($1, $2, $3) RETURNING *',
      [req.userId, totalAmount.toFixed(2), 'confirmed']
    );
    const order = orderResult.rows[0];

    // Insert order items
    for (const item of enrichedItems) {
      await client.query(
        'INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price) VALUES ($1,$2,$3,$4,$5)',
        [order.id, item.productId, item.product.name, item.quantity, item.product.price]
      );

      // Deduct stock in product service
      await axios.patch(
        `${PRODUCT_SERVICE_URL}/api/products/${item.productId}/stock`,
        null,
        { params: { quantity: item.quantity } }
      );
    }

    await client.query('COMMIT');

    // Return full order
    const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
    res.status(201).json({ order: { ...order, items: itemsResult.rows } });

  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Get all orders for logged-in user
app.get('/api/orders', authenticate, async (req, res) => {
  try {
    const ordersResult = await pool.query(
      'SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC',
      [req.userId]
    );
    const orders = ordersResult.rows;

    // Attach items to each order
    for (const order of orders) {
      const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
      order.items = itemsResult.rows;
    }

    res.json({ orders });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get single order
app.get('/api/orders/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
      [req.params.id, req.userId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Order not found' });

    const order = result.rows[0];
    const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
    order.items = itemsResult.rows;

    res.json({ order });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3003;
app.listen(PORT, () => console.log(`Order service running on port ${PORT}`));
