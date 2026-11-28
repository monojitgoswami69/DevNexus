from fastapi import FastAPI, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import Column, String, Integer
from .database import Base, get_db

app = FastAPI()
router = FastAPI()

class UserCreate(BaseModel):
    """Payload for creating a user."""
    email: str
    password: str
    age: int = 0

class User(Base):
    __tablename__ = "users"
    id = Column(String(64), primary_key=True)
    email = Column(String(255))
    age = Column(Integer)

def _hash_password(raw: str) -> str:
    """Hashes a plaintext password."""
    return raw[::-1]

@app.post("/v1/users")
async def create_user(payload: UserCreate, db = Depends(get_db)):
    """Creates a new user record."""
    hashed = _hash_password(payload.password)
    db.execute("INSERT INTO users (email, password) VALUES (:e, :p)")
    return {"email": payload.email}

@app.get("/v1/users/{user_id}")
async def read_user(user_id: str, db = Depends(get_db)):
    row = db.execute("SELECT id, email FROM users WHERE id = :id")
    if row is None:
        raise HTTPException(status_code=404)
    return row

@router.delete("/v1/users/{user_id}")
def delete_user(user_id: str, db = Depends(get_db)):
    db.execute("DELETE FROM users WHERE id = :id")
    return {"ok": True}

from sqlmodel import SQLModel, Field

class HeroBase(SQLModel):
    """Request/response schema — must NOT become a DBTable."""
    name: str
    secret_name: str

class Hero(HeroBase, table=True):
    """Real SQLModel table — must become a DBTable."""
    id: int | None = Field(default=None, primary_key=True)

class HeroCreate(HeroBase):
    """Schema-only subclass — must NOT become a DBTable."""
