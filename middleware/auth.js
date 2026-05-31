const crypto = require('crypto');

const API_SECRET = process.env.API_SECRET || 'plume-sim-secret-2024';
const MAX_TIMESTAMP_DRIFT = 5 * 60 * 1000;
const nonceCache = new Map();
const NONCE_TTL = 5 * 60 * 1000;

function cleanupNonceCache() {
  const now = Date.now();
  for (const [nonce, timestamp] of nonceCache.entries()) {
    if (now - timestamp > NONCE_TTL) {
      nonceCache.delete(nonce);
    }
  }
}

setInterval(cleanupNonceCache, 60 * 1000);

function generateServerSignature(path, timestamp, nonce, body) {
  const payload = `${path}|${timestamp}|${nonce}|${body || ''}`;
  return crypto.createHmac('sha256', API_SECRET)
    .update(payload)
    .digest('hex')
    .substring(0, 16);
}

function verifySignature(req, res, next) {
  const timestamp = parseInt(req.headers['x-api-timestamp']);
  const nonce = req.headers['x-api-nonce'];
  const clientSignature = req.headers['x-api-signature'];
  const apiKey = req.headers['x-api-key'];

  if (!timestamp || !nonce || !clientSignature || !apiKey) {
    return res.status(401).json({ 
      error: '缺少必要的认证头',
      required: ['X-API-Timestamp', 'X-API-Nonce', 'X-API-Signature', 'X-API-Key']
    });
  }

  const now = Date.now();
  if (Math.abs(now - timestamp) > MAX_TIMESTAMP_DRIFT) {
    return res.status(401).json({ 
      error: '请求已过期',
      serverTime: now,
      clientTime: timestamp
    });
  }

  if (nonceCache.has(nonce)) {
    return res.status(401).json({ 
      error: '重放攻击检测：Nonce已被使用'
    });
  }
  nonceCache.set(nonce, timestamp);

  let bodyStr = '';
  if (req.body && Object.keys(req.body).length > 0) {
    bodyStr = JSON.stringify(req.body);
  }
  const serverSignature = generateServerSignature(req.path, timestamp, nonce, bodyStr);

  if (serverSignature !== clientSignature) {
    console.log(`签名不匹配: 客户端=${clientSignature}, 服务器=${serverSignature}`);
    return res.status(401).json({ 
      error: '签名验证失败',
      debug: process.env.NODE_ENV === 'development' ? {
        path: req.path,
        timestamp,
        nonce,
        bodyPreview: bodyStr.substring(0, 100)
      } : undefined
    });
  }

  req.requestTime = timestamp;
  next();
}

function optionalSignature(req, res, next) {
  const timestamp = req.headers['x-api-timestamp'];
  if (timestamp) {
    return verifySignature(req, res, next);
  }
  next();
}

module.exports = {
  verifySignature,
  optionalSignature,
  generateServerSignature,
  cleanupNonceCache
};
