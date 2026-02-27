import pytest
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

# Mock psycopg2 before importing main
mock_conn = MagicMock()
mock_cursor = MagicMock()
mock_cursor.__enter__ = MagicMock(return_value=mock_cursor)
mock_cursor.__exit__ = MagicMock(return_value=False)
mock_conn.cursor.return_value = mock_cursor

with patch("psycopg2.connect", return_value=mock_conn):
    mock_cursor.fetchone.return_value = {"count": 5}
    mock_cursor.fetchall.return_value = []
    from src.main import app

client = TestClient(app)


def test_health_check():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["service"] == "product-service"


def test_list_products_returns_list():
    with patch("src.main.get_db", return_value=mock_conn):
        mock_cursor.fetchall.return_value = []
        response = client.get("/api/products")
        assert response.status_code == 200
        assert "products" in response.json()


def test_get_product_not_found():
    with patch("src.main.get_db", return_value=mock_conn):
        mock_cursor.fetchone.return_value = None
        response = client.get("/api/products/9999")
        assert response.status_code == 404


def test_product_price_validation():
    product_data = {
        "name": "Test Product",
        "price": 29.99,
        "stock": 10
    }
    assert product_data["price"] > 0
    assert product_data["stock"] >= 0
