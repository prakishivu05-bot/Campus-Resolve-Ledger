/**
 * Campus Resolve Ledger - Frontend API Client
 *
 * Enterprise HTTP client with automatic token injection, FormData support,
 * robust error parsing, and configurable base URL.
 */

export class ApiError extends Error {
  constructor(message, status = 500, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

// Configurable token provider: function that returns token string, or null
let tokenProvider = null;

/**
 * Registers an authentication token provider callback or static token string.
 * Used by the authentication context to supply the current user's JWT.
 * @param {Function|string|null} provider
 */
export function setTokenProvider(provider) {
  tokenProvider = typeof provider === 'function' ? provider : () => provider;
}

/**
 * Retrieves the current authentication token from the registered provider.
 * @returns {string|null}
 */
export function getToken() {
  if (typeof tokenProvider === 'function') {
    try {
      const token = tokenProvider();
      return typeof token === 'string' && token.trim() ? token.trim() : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Resolves the API base URL from Vite environment variables or defaults to backend port 5000.
 * @returns {string}
 */
export function getApiBaseUrl() {
  const envUrl =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
    (typeof process !== 'undefined' && process.env?.VITE_API_BASE_URL) ||
    'http://localhost:5000/api';

  return envUrl.replace(/\/+$/, '');
}

/**
 * Builds a fully qualified URL for an API endpoint.
 * @param {string} endpoint
 * @returns {string}
 */
export function buildUrl(endpoint) {
  if (/^https?:\/\//i.test(endpoint)) {
    return endpoint;
  }
  const base = getApiBaseUrl();
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${base}${cleanEndpoint}`;
}

/**
 * Core network dispatcher for all API requests.
 *
 * @param {string} endpoint - API route (e.g. '/auth/login', '/complaints')
 * @param {object} [options] - Fetch configuration options
 * @returns {Promise<any>} Parsed response data
 */
export async function apiRequest(endpoint, options = {}) {
  const url = buildUrl(endpoint);
  const {
    method = 'GET',
    headers = {},
    body,
    signal,
    token: customToken,
    ...restOptions
  } = options;

  const requestHeaders = new Headers(headers);

  // 1. Bearer Token Authorization Injection
  const token = customToken || getToken();
  if (token && !requestHeaders.has('Authorization')) {
    requestHeaders.set('Authorization', `Bearer ${token}`);
  }

  // 2. Request Body Formatting (JSON vs FormData)
  let requestBody = body;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  if (body !== undefined && body !== null && !isFormData) {
    if (typeof body === 'object') {
      if (!requestHeaders.has('Content-Type')) {
        requestHeaders.set('Content-Type', 'application/json');
      }
      requestBody = JSON.stringify(body);
    } else {
      requestBody = String(body);
    }
  }

  // For FormData uploads, omit Content-Type header so fetch sets boundary automatically
  if (isFormData) {
    requestHeaders.delete('Content-Type');
  }

  // 3. Network Execution
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: requestBody,
      signal,
      ...restOptions
    });
  } catch (networkError) {
    if (networkError.name === 'AbortError') {
      throw new ApiError('Request was cancelled.', 0, null);
    }
    throw new ApiError(
      'Network connection failed. The backend server appears unreachable. Please ensure the server is running.',
      0,
      null
    );
  }

  // 4. Response Parsing
  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  let responseData = null;
  if (response.status !== 204 && response.status !== 205) {
    try {
      if (response.ok && restOptions.responseType === 'blob') {
        responseData = await response.blob();
      } else if (isJson) {
        responseData = await response.json();
      } else {
        const text = await response.text();
        responseData = text ? { raw: text } : null;
      }
    } catch {
      responseData = null;
    }
  }

  // 5. Error Handling
  if (!response.ok) {
    const errorMsg =
      responseData?.message ||
      responseData?.error ||
      (typeof responseData?.raw === 'string' && responseData.raw.length < 200 ? responseData.raw : null) ||
      `HTTP Error ${response.status}: ${response.statusText || 'Request failed'}`;

    throw new ApiError(errorMsg, response.status, responseData);
  }

  return responseData;
}

/**
 * Reusable HTTP method helpers.
 */
export const api = {
  get: (endpoint, options = {}) => apiRequest(endpoint, { ...options, method: 'GET' }),
  getBlob: (endpoint, options = {}) => apiRequest(endpoint, { ...options, method: 'GET', responseType: 'blob' }),
  post: (endpoint, body, options = {}) => apiRequest(endpoint, { ...options, method: 'POST', body }),
  patch: (endpoint, body, options = {}) => apiRequest(endpoint, { ...options, method: 'PATCH', body }),
  put: (endpoint, body, options = {}) => apiRequest(endpoint, { ...options, method: 'PUT', body }),
  delete: (endpoint, options = {}) => apiRequest(endpoint, { ...options, method: 'DELETE' }),
  del: (endpoint, options = {}) => apiRequest(endpoint, { ...options, method: 'DELETE' })
};

export default api;
