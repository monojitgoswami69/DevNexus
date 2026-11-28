from sqlalchemy.orm import declarative_base
Base = declarative_base()
def get_db():
    """Yields a database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
