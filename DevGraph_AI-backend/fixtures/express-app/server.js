const express = require('express');
const { getPool } = require('./db');
const app = express();
app.use(express.json());

/** Authenticates the incoming request against the session store. */
async function authenticateRequest(req, res, next) {
  const token = req.headers.authorization;
  if (!token) { return res.status(401).json({ error: 'no token' }); }
  const pool = getPool();
  const result = await pool.query('SELECT id, email FROM users WHERE token = $1', [token]);
  if (!result.rows.length) return res.status(401).end();
  req.user = result.rows[0];
  next();
}

const listOrders = async (req, res) => {
  const pool = getPool();
  const rows = await pool.query('SELECT * FROM orders JOIN users ON orders.user_id = users.id');
  res.json(rows);
};

function createOrder(req, res) {
  const pool = getPool();
  pool.query('INSERT INTO orders (user_id, total) VALUES ($1, $2)', [req.user.id, req.body.total]);
  res.status(201).json({ ok: true });
}

app.get('/v1/orders', authenticateRequest, listOrders);
app.post('/v1/orders', authenticateRequest, createOrder);
app.delete('/v1/orders/:id', authenticateRequest, (req, res) => res.status(204).end());

module.exports = { app, authenticateRequest };
