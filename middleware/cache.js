let redis = null;
let isRedisAvailable = false;
let cacheStats = { hits: 0, misses: 0, writes: 0 };

const CACHE_TTL = {
  DEFAULT: 300,
  PROFILES: 600,
  BOUNDARY: 300,
  DEPTH_LAYER: 1800
};

const KEY_PREFIX = 'plume_sim:';

async function initRedis() {
  try {
    const Redis = require('ioredis');
    redis = new Redis({
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: parseInt(process.env.REDIS_PORT) || 6379,
      password: process.env.REDIS_PASSWORD || undefined,
      db: parseInt(process.env.REDIS_DB) || 0,
      retryStrategy(times) {
        if (times > 3) {
          console.log('Redis连接失败，使用内存缓存降级');
          isRedisAvailable = false;
          return null;
        }
        return Math.min(times * 500, 2000);
      }
    });

    redis.on('connect', () => {
      console.log('✅ Redis缓存服务已连接');
      isRedisAvailable = true;
    });

    redis.on('error', (err) => {
      if (err.code === 'ECONNREFUSED') {
        console.log('⚠️  Redis不可用，降级为内存缓存模式');
        isRedisAvailable = false;
      }
    });

    return redis;
  } catch (err) {
    console.log('⚠️  Redis初始化失败，使用内存缓存降级');
    isRedisAvailable = false;
    return null;
  }
}

const memoryCache = new Map();
const memoryCacheTTL = new Map();

function cleanupMemoryCache() {
  const now = Date.now();
  for (const [key, ttl] of memoryCacheTTL.entries()) {
    if (now > ttl) {
      memoryCache.delete(key);
      memoryCacheTTL.delete(key);
    }
  }
}

setInterval(cleanupMemoryCache, 60 * 1000);

async function cacheGet(key) {
  const fullKey = KEY_PREFIX + key;
  
  if (isRedisAvailable && redis) {
    try {
      const data = await redis.get(fullKey);
      if (data) {
        cacheStats.hits++;
        return JSON.parse(data);
      }
      cacheStats.misses++;
      return null;
    } catch (err) {
      console.log('Redis读取失败，使用内存缓存');
    }
  }
  
  if (memoryCache.has(fullKey)) {
    const ttl = memoryCacheTTL.get(fullKey);
    if (Date.now() < ttl) {
      cacheStats.hits++;
      return memoryCache.get(fullKey);
    }
    memoryCache.delete(fullKey);
    memoryCacheTTL.delete(fullKey);
  }
  
  cacheStats.misses++;
  return null;
}

async function cacheSet(key, value, ttl = CACHE_TTL.DEFAULT) {
  const fullKey = KEY_PREFIX + key;
  cacheStats.writes++;
  
  if (isRedisAvailable && redis) {
    try {
      await redis.setex(fullKey, ttl, JSON.stringify(value));
      return true;
    } catch (err) {
      console.log('Redis写入失败，使用内存缓存');
    }
  }
  
  memoryCache.set(fullKey, value);
  memoryCacheTTL.set(fullKey, Date.now() + ttl * 1000);
  return true;
}

async function cacheDelete(pattern) {
  const fullPattern = KEY_PREFIX + pattern;
  
  if (isRedisAvailable && redis) {
    try {
      const keys = await redis.keys(fullPattern);
      if (keys.length > 0) {
        await redis.del(...keys);
      }
      return keys.length;
    } catch (err) {
      console.log('Redis删除失败');
    }
  }
  
  let deleted = 0;
  for (const key of memoryCache.keys()) {
    if (key.includes(pattern.replace(/\*/g, ''))) {
      memoryCache.delete(key);
      memoryCacheTTL.delete(key);
      deleted++;
    }
  }
  return deleted;
}

function getCacheStats() {
  return {
    ...cacheStats,
    hitRate: cacheStats.hits / (cacheStats.hits + cacheStats.misses) * 100 || 0,
    memoryEntries: memoryCache.size,
    redisAvailable: isRedisAvailable
  };
}

function resetCacheStats() {
  cacheStats = { hits: 0, misses: 0, writes: 0 };
}

const keyGenerators = {
  profiles: (paramId) => `profiles:${paramId}`,
  boundary: (paramId) => `boundary:${paramId}`,
  snapshot: (paramId, snapshotId) => `snapshot:${paramId}:${snapshotId}`,
  depthLayer: (paramId, depth) => `depth:${paramId}:${depth}`,
  stats: () => `stats:global`,
  history: (limit, offset) => `history:${limit}:${offset}`,
  spatial: (minX, maxX, minY, maxY) => `spatial:${minX}:${maxX}:${minY}:${maxY}`
};

module.exports = {
  initRedis,
  cacheGet,
  cacheSet,
  cacheDelete,
  getCacheStats,
  resetCacheStats,
  keyGenerators,
  CACHE_TTL,
  isAvailable: () => isRedisAvailable
};
