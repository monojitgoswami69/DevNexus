const { Pool } = require('pg');
let pool;
function getPool() {
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL });
  return pool;
}
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  token TEXT,
  created_at TIMESTAMP DEFAULT now()
);
CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES users(id),
  total NUMERIC(10,2),
  PRIMARY KEY (id)
);`;
class Repository extends Object {
  constructor(table) { super(); this.table = table; }
  async findById(_id) { return getPool().query('SELECT * FROM ' + this.table); }
}
module.exports = { getPool, SCHEMA, Repository };
