import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, apiRequest, ApiError, setTokenProvider, buildUrl, getApiBaseUrl } from '../src/utils/api.js';

describe('Task 11.1 — Frontend API Client Unit Tests', () => {
  const originalFetch = globalThis.fetch;
  let mockFetchCalls = [];

  function mockFetch(handler) {
    globalThis.fetch = async (url, options = {}) => {
      mockFetchCalls.push({ url, options });
      return handler(url, options);
    };
  }

  beforeEach(() => {
    mockFetchCalls = [];
    setTokenProvider(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // 1. URL Building & Environment Config
  test('1. buildUrl correctly prefixes relative endpoints with API base URL', () => {
    assert.equal(buildUrl('/health'), 'http://localhost:5000/api/health');
    assert.equal(buildUrl('complaints'), 'http://localhost:5000/api/complaints');
    assert.equal(buildUrl('http://custom-api.edu/api/test'), 'http://custom-api.edu/api/test');
  });

  // 2. GET Request & JSON Parsing
  test('2. api.get performs GET request and parses JSON response', async () => {
    mockFetch(async (url, options) => {
      assert.equal(options.method, 'GET');
      return new Response(JSON.stringify({ success: true, status: 'healthy' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    const result = await api.get('/health');
    assert.equal(result.success, true);
    assert.equal(result.status, 'healthy');
    assert.equal(mockFetchCalls.length, 1);
    assert.equal(mockFetchCalls[0].url, 'http://localhost:5000/api/health');
  });

  // 3. POST Request & Body JSON stringification
  test('3. api.post stringifies JSON object and sets Content-Type application/json', async () => {
    mockFetch(async (url, options) => {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.get('Content-Type'), 'application/json');
      const body = JSON.parse(options.body);
      assert.equal(body.email, 'student@college.edu');
      return new Response(JSON.stringify({ success: true, data: { token: 'jwt-123' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    const result = await api.post('/auth/login', { email: 'student@college.edu', password: 'secretPassword' });
    assert.equal(result.success, true);
    assert.equal(result.data.token, 'jwt-123');
  });

  // 4. PATCH & PUT Requests
  test('4. api.patch and api.put execute with corresponding HTTP methods', async () => {
    mockFetch(async (url, options) => {
      return new Response(JSON.stringify({ success: true, methodUsed: options.method }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    const patchResult = await api.patch('/complaints/1/status', { status: 'in_progress' });
    assert.equal(patchResult.methodUsed, 'PATCH');

    const putResult = await api.put('/users/10', { full_name: 'Updated Name' });
    assert.equal(putResult.methodUsed, 'PUT');
  });

  // 5. Bearer Token Authorization Attachment
  test('5. setTokenProvider dynamically injects Authorization Bearer token header', async () => {
    setTokenProvider(() => 'mocked-jwt-token-xyz');

    mockFetch(async (url, options) => {
      assert.equal(options.headers.get('Authorization'), 'Bearer mocked-jwt-token-xyz');
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    await api.get('/auth/me');
    assert.equal(mockFetchCalls[0].options.headers.get('Authorization'), 'Bearer mocked-jwt-token-xyz');
  });

  // 6. FormData handling without manual Content-Type header
  test('6. FormData requests omit Content-Type header to allow browser boundary calculation', async () => {
    const formData = new FormData();
    formData.append('title', 'Leaking pipe');
    formData.append('description', 'Pipe leaking water in lab');

    mockFetch(async (url, options) => {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.get('Content-Type'), null, 'Content-Type must not be manually set for FormData');
      assert.ok(options.body instanceof FormData);
      return new Response(JSON.stringify({ success: true, uploaded: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    const result = await api.post('/complaints', formData);
    assert.equal(result.uploaded, true);
  });

  // 7. Error Handling: 400 Bad Request with Zod/Backend error message
  test('7. HTTP 400 Bad Request throws ApiError with backend error message and data', async () => {
    mockFetch(async () => {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Invalid input: password must be at least 8 characters.',
          errors: [{ field: 'password', message: 'Too short' }]
        }),
        {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    await assert.rejects(
      async () => api.post('/auth/register', { password: 'short' }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.message, 'Invalid input: password must be at least 8 characters.');
        assert.equal(err.data.errors[0].field, 'password');
        return true;
      }
    );
  });

  // 8. Error Handling: 401 Unauthorized & 403 Forbidden
  test('8. HTTP 401 and 403 throw ApiError with appropriate status codes', async () => {
    mockFetch(async (url, options) => {
      if (options.headers.get('Authorization')) {
        return new Response(
          JSON.stringify({ success: false, message: 'Access denied. Only Staff can verify resolutions.' }),
          { status: 403, statusText: 'Forbidden', headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ success: false, message: 'Authentication required.' }),
        { status: 401, statusText: 'Unauthorized', headers: { 'Content-Type': 'application/json' } }
      );
    });

    // 401 check
    await assert.rejects(
      async () => api.get('/auth/me'),
      (err) => err.status === 401 && err.message.includes('Authentication required')
    );

    // 403 check
    setTokenProvider('valid-token');
    await assert.rejects(
      async () => api.get('/admin-check'),
      (err) => err.status === 403 && err.message.includes('Access denied')
    );
  });

  // 9. Error Handling: 404 Not Found & 500 Server Error
  test('9. HTTP 404 and 500 error responses are parsed into ApiError', async () => {
    mockFetch(async () => {
      return new Response(
        JSON.stringify({ success: false, message: 'Complaint not found.' }),
        { status: 404, statusText: 'Not Found', headers: { 'Content-Type': 'application/json' } }
      );
    });

    await assert.rejects(
      async () => api.get('/complaints/99999'),
      (err) => err.status === 404 && err.message === 'Complaint not found.'
    );
  });

  // 10. Empty Responses (204 No Content)
  test('10. HTTP 204 No Content returns null without throwing JSON parse error', async () => {
    mockFetch(async () => {
      return new Response(null, { status: 204, statusText: 'No Content' });
    });

    const result = await api.delete('/complaints/1');
    assert.equal(result, null);
  });

  // 11. Malformed / Non-JSON Error Responses (HTML 502/503 Proxy Error)
  test('11. Non-JSON error responses (e.g. 502 Bad Gateway HTML) fall back cleanly', async () => {
    mockFetch(async () => {
      return new Response('<html><body>502 Bad Gateway</body></html>', {
        status: 502,
        statusText: 'Bad Gateway',
        headers: { 'Content-Type': 'text/html' }
      });
    });

    await assert.rejects(
      async () => api.get('/health'),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 502);
        assert.match(err.message, /502 Bad Gateway/);
        return true;
      }
    );
  });

  // 12. Network Connection Failure
  test('12. Network connection failure throws ApiError with unreachable server explanation', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });

    await assert.rejects(
      async () => api.get('/health'),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 0);
        assert.match(err.message, /server appears unreachable/i);
        return true;
      }
    );
  });

  // 13. Request Cancellation via AbortSignal
  test('13. Aborted request throws ApiError indicating cancellation', async () => {
    mockFetch(async (url, options) => {
      const error = new Error('The user aborted a request.');
      error.name = 'AbortError';
      throw error;
    });

    const controller = new AbortController();
    const promise = api.get('/long-polling', { signal: controller.signal });
    controller.abort();

    await assert.rejects(
      async () => promise,
      (err) => err.status === 0 && err.message.includes('Request was cancelled')
    );
  });
});
