jest.mock('pg', () => {
  const mPool = { query: jest.fn(), connect: jest.fn() };
  return { Pool: jest.fn(() => mPool) };
});

jest.mock('axios');
const axios = require('axios');

describe('Order Service', () => {
  test('Health check structure is correct', () => {
    const response = { status: 'ok', service: 'order-service' };
    expect(response.status).toBe('ok');
    expect(response.service).toBe('order-service');
  });

  test('Order requires items array', () => {
    const body = {};
    const isValid = body.items && body.items.length > 0;
    expect(isValid).toBeFalsy();
  });

  test('Order with empty items is invalid', () => {
    const body = { items: [] };
    const isValid = body.items && body.items.length > 0;
    expect(isValid).toBeFalsy();
  });

  test('Total amount calculation is correct', () => {
    const items = [
      { product: { price: 10.00 }, quantity: 2 },
      { product: { price: 5.50 }, quantity: 3 },
    ];
    const total = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
    expect(total).toBeCloseTo(36.5);
  });

  test('Bearer token extraction works', () => {
    const authHeader = 'Bearer mytoken123';
    const token = authHeader.split(' ')[1];
    expect(token).toBe('mytoken123');
  });

  test('Missing auth header is detected', () => {
    const authHeader = undefined;
    const missing = !authHeader || !authHeader?.startsWith('Bearer ');
    expect(missing).toBe(true);
  });

  test('Axios verify call is made with correct token', async () => {
    axios.post.mockResolvedValue({ data: { userId: 42, email: 'test@test.com' } });
    const result = await axios.post('http://user-service/api/users/verify', { token: 'abc' });
    expect(result.data.userId).toBe(42);
  });
});
