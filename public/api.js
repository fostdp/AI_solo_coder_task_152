const API_BASE = window.location.origin.includes('localhost:5173') 
  ? 'http://localhost:3000/api' 
  : '/api';

const API_SECRET = 'plume-sim-secret-2024';
const MAX_SIGNATURE_AGE = 5 * 60 * 1000;

async function generateSignature(path, timestamp, nonce, body) {
  const payload = `${path}|${timestamp}|${nonce}|${body || ''}`;
  const encoder = new TextEncoder();
  const keyData = encoder.encode(API_SECRET);
  const messageData = encoder.encode(payload);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageData);
  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .substring(0, 16);
}

async function signedRequest(path, options = {}) {
  const timestamp = Date.now();
  const nonce = Math.random().toString(36).substring(2, 10);
  const bodyStr = options.body ? JSON.stringify(options.body) : '';
  const signature = await generateSignature(path, timestamp, nonce, bodyStr);

  const headers = {
    'Content-Type': 'application/json',
    'X-API-Timestamp': timestamp.toString(),
    'X-API-Nonce': nonce,
    'X-API-Signature': signature,
    'X-API-Key': 'plume-sim-client'
  };

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      body: bodyStr || undefined
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error(`API请求失败 [${path}]:`, error);
    throw error;
  }
}

async function saveMiningData(data) {
  return signedRequest('/mining-data', {
    method: 'POST',
    body: data
  });
}

async function saveSnapshot(paramId, gridData, profiles) {
  return signedRequest('/snapshot', {
    method: 'POST',
    body: { paramId, gridData, profiles }
  });
}

async function getHistory(limit = 20, offset = 0) {
  return signedRequest(`/history?limit=${limit}&offset=${offset}`);
}

async function getSnapshots(paramId) {
  return signedRequest(`/snapshots/${paramId}`);
}

async function getProfiles(paramId) {
  return signedRequest(`/profiles/${paramId}`);
}

async function getPlumeBoundary(paramId) {
  return signedRequest(`/plume-boundary/${paramId}`);
}

async function getSpatialQuery(minX, maxX, minY, maxY) {
  return signedRequest(`/spatial/query?minX=${minX}&maxX=${maxX}&minY=${minY}&maxY=${maxY}`);
}

async function getStats() {
  return signedRequest('/stats');
}

async function deleteHistory(id) {
  return signedRequest(`/history/${id}`, {
    method: 'DELETE'
  });
}

async function checkHealth() {
  try {
    return await signedRequest('/health');
  } catch {
    return { status: 'error' };
  }
}

async function invalidateCache(pattern = '*') {
  return signedRequest('/cache/invalidate', {
    method: 'POST',
    body: { pattern }
  });
}

async function getCacheStats() {
  return signedRequest('/cache/stats');
}

if (typeof window !== 'undefined') {
  window.ApiClient = {
    saveMiningData,
    saveSnapshot,
    getHistory,
    getSnapshots,
    getProfiles,
    getPlumeBoundary,
    getSpatialQuery,
    getStats,
    deleteHistory,
    checkHealth,
    invalidateCache,
    getCacheStats
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    generateSignature,
    signedRequest,
    saveMiningData,
    saveSnapshot,
    getHistory,
    getSnapshots,
    getProfiles,
    getPlumeBoundary,
    getSpatialQuery,
    getStats,
    deleteHistory,
    checkHealth,
    invalidateCache,
    getCacheStats
  };
}
