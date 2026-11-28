import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function getUsers() {
  const { rows } = await pool.query('SELECT id, email FROM users');
  return rows;
}

export async function createUser(email: string) {
  const { rows } = await pool.query('INSERT INTO users (email) VALUES ($1) RETURNING *', [email]);
  return rows[0];
}

export async function getUserById(id: string) {
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
  return rows[0];
}

export async function deleteUser(id: string) {
  await pool.query('DELETE FROM users WHERE id = $1', [id]);
}
