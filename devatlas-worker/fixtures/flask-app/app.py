from flask import Flask, request, jsonify
import psycopg2

app = Flask(__name__)


def get_db():
    """Returns a Postgres connection."""
    return psycopg2.connect("dbname=test user=postgres")


def list_users():
    """Fetch all users from the database."""
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT id, email FROM users")
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return rows


@app.route("/v1/users", methods=["GET"])
def get_users():
    """List all users."""
    users = list_users()
    return jsonify(users)


@app.route("/v1/users", methods=["POST"])
def create_user():
    """Create a new user."""
    data = request.get_json()
    conn = get_db()
    cur = conn.cursor()
    cur.execute("INSERT INTO users (email) VALUES (%s) RETURNING id", (data["email"],))
    user_id = cur.fetchone()[0]
    conn.commit()
    cur.close()
    conn.close()
    return jsonify({"id": user_id, "email": data["email"]}), 201


@app.route("/v1/users/<int:user_id>", methods=["DELETE"])
def delete_user(user_id):
    """Delete a user by ID."""
    conn = get_db()
    cur = conn.cursor()
    cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
    conn.commit()
    cur.close()
    conn.close()
    return "", 204
