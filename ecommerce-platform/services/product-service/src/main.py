from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import Optional, List
import psycopg2
import psycopg2.extras
import os

app = FastAPI(title="Product Service", version="1.0.0")

# DB connection
def get_db():
    return psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=os.getenv("DB_PORT", "5432"),
        dbname=os.getenv("DB_NAME", "productdb"),
        user=os.getenv("DB_USER", "postgres"),
        password=os.getenv("DB_PASSWORD", "postgres"),
    )

# Init table on startup
@app.on_event("startup")
def startup():
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS products (
            id SERIAL PRIMARY KEY,
            name VARCHAR(200) NOT NULL,
            description TEXT,
            price NUMERIC(10,2) NOT NULL,
            stock INTEGER DEFAULT 0,
            category VARCHAR(100),
            created_at TIMESTAMP DEFAULT NOW()
        )
    """)
    # Seed some products if empty
    cur.execute("SELECT COUNT(*) FROM products")
    count = cur.fetchone()[0]
    if count == 0:
        products = [
            ("iPhone 15", "Latest Apple smartphone", 999.99, 50, "Electronics"),
            ("MacBook Pro", "M3 Pro laptop", 1999.99, 20, "Electronics"),
            ("Nike Air Max", "Running shoes", 129.99, 100, "Footwear"),
            ("Levi's Jeans", "Classic 501 jeans", 59.99, 200, "Clothing"),
            ("Coffee Maker", "12-cup drip coffee maker", 49.99, 75, "Kitchen"),
        ]
        cur.executemany(
            "INSERT INTO products (name, description, price, stock, category) VALUES (%s,%s,%s,%s,%s)",
            products
        )
    conn.commit()
    cur.close()
    conn.close()

# Models
class ProductCreate(BaseModel):
    name: str
    description: Optional[str] = None
    price: float
    stock: int = 0
    category: Optional[str] = None

class ProductUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    price: Optional[float] = None
    stock: Optional[int] = None
    category: Optional[str] = None

# Health check
@app.get("/health")
def health():
    return {"status": "ok", "service": "product-service"}

# List all products
@app.get("/api/products")
def list_products(category: Optional[str] = None, limit: int = 20, offset: int = 0):
    conn = get_db()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    if category:
        cur.execute(
            "SELECT * FROM products WHERE category = %s ORDER BY id LIMIT %s OFFSET %s",
            (category, limit, offset)
        )
    else:
        cur.execute("SELECT * FROM products ORDER BY id LIMIT %s OFFSET %s", (limit, offset))
    products = cur.fetchall()
    cur.close()
    conn.close()
    return {"products": [dict(p) for p in products], "count": len(products)}

# Get product by ID
@app.get("/api/products/{product_id}")
def get_product(product_id: int):
    conn = get_db()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute("SELECT * FROM products WHERE id = %s", (product_id,))
    product = cur.fetchone()
    cur.close()
    conn.close()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"product": dict(product)}

# Create product
@app.post("/api/products", status_code=201)
def create_product(product: ProductCreate):
    conn = get_db()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute(
        "INSERT INTO products (name, description, price, stock, category) VALUES (%s,%s,%s,%s,%s) RETURNING *",
        (product.name, product.description, product.price, product.stock, product.category)
    )
    created = cur.fetchone()
    conn.commit()
    cur.close()
    conn.close()
    return {"product": dict(created)}

# Update stock (called by order service)
@app.patch("/api/products/{product_id}/stock")
def update_stock(product_id: int, quantity: int):
    conn = get_db()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute("SELECT stock FROM products WHERE id = %s", (product_id,))
    product = cur.fetchone()
    if not product:
        cur.close()
        conn.close()
        raise HTTPException(status_code=404, detail="Product not found")
    if product["stock"] < quantity:
        cur.close()
        conn.close()
        raise HTTPException(status_code=400, detail="Insufficient stock")
    cur.execute(
        "UPDATE products SET stock = stock - %s WHERE id = %s RETURNING *",
        (quantity, product_id)
    )
    updated = cur.fetchone()
    conn.commit()
    cur.close()
    conn.close()
    return {"product": dict(updated)}
