import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { Pool } from "pg";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  age: integer("age"),
});

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function getUser(id: string) {
  const { rows } = await pool.query("SELECT id, email FROM users WHERE id = $1", [id]);
  return rows[0];
}

export async function createUser(email: string) {
  const { rows } = await pool.query(
    "INSERT INTO users (email) VALUES ($1) RETURNING *",
    [email],
  );
  return rows[0];
}
