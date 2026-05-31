const express = require('express');
const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');
const cors = require('cors');

const { verifySignature, optionalSignature } = require('./middleware/auth');
const cache = require('./middleware/cache');
const { PlumeSpatialIndex } = require('./middleware/spatial');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'mining_plume.db');

let db;
const spatialIndex = new PlumeSpatialIndex();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    return verifySignature(req, res, next);
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/assets', express.static(path.join(__dirname, 'dist', 'assets')));

app.get('/', (req, res) => {
  const distPath = path.join(__dirname, 'dist', 'index.html');
  const publicPath = path.join(__dirname, 'public', 'index.html');
  
  if (fs.existsSync(distPath)) {
    res.sendFile(distPath);
  } else {
    res.sendFile(publicPath);
  }
});

function saveDatabase() {
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function loadDatabase(SQL) {
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }
}

function tableExists(tableName) {
  const result = query(
    `SELECT name FROM sqlite_master WHERE type='table' AND name=?`,
    [tableName]
  );
  return result.length > 0;
}

function columnExists(tableName, columnName) {
  const cols = query(`PRAGMA table_info(${tableName})`);
  return cols.some(c => c.name === columnName);
}

async function initDatabase() {
  const SQL = await initSqlJs();
  loadDatabase(SQL);

  db.run(`
    CREATE TABLE IF NOT EXISTS mining_params (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      mining_rate REAL NOT NULL,
      current_speed REAL NOT NULL,
      particle_count INTEGER NOT NULL,
      max_concentration REAL NOT NULL,
      avg_concentration REAL NOT NULL,
      plume_area REAL NOT NULL
    );
  `);

  if (tableExists('mining_params') && !columnExists('mining_params', 'diffusion_range')) {
    db.run(`ALTER TABLE mining_params ADD COLUMN diffusion_range REAL DEFAULT 0`);
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS concentration_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      param_id INTEGER NOT NULL,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      grid_data TEXT NOT NULL,
      FOREIGN KEY (param_id) REFERENCES mining_params(id)
    );
  `);

  if (tableExists('concentration_snapshots') && !columnExists('concentration_snapshots', 'profiles_data')) {
    db.run(`ALTER TABLE concentration_snapshots ADD COLUMN profiles_data TEXT`);
  }

  if (tableExists('concentration_snapshots') && !columnExists('concentration_snapshots', 'spatial_indexed')) {
    db.run(`ALTER TABLE concentration_snapshots ADD COLUMN spatial_indexed INTEGER DEFAULT 0`);
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS sim_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
      end_time DATETIME,
      total_snapshots INTEGER DEFAULT 0,
      status TEXT DEFAULT 'running'
    );
  `);

  db.run(`CREATE INDEX IF NOT EXISTS idx_param_id ON concentration_snapshots(param_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_mining_rate ON mining_params(mining_rate)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_current_speed ON mining_params(current_speed)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_timestamp ON mining_params(timestamp)`);

  saveDatabase();
  return SQL;
}

function query(sql, params = []) {
  const stmt = db.prepare(sql);
  if (params.length > 0) {
    stmt.bind(params);
  }
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

function execute(sql, params = []) {
  db.run(sql, params);
  saveDatabase();
}

function buildSpatialIndexForSnapshot(snapshot) {
  if (!snapshot.grid_data) return 0;
  
  try {
    const gridData = JSON.parse(snapshot.grid_data);
    const count = spatialIndex.indexConcentration(snapshot.id, gridData);
    
    if (count > 0) {
      execute('UPDATE concentration_snapshots SET spatial_indexed = 1 WHERE id = ?', [snapshot.id]);
    }
    
    return count;
  } catch (err) {
    console.error('构建空间索引失败:', err);
    return 0;
  }
}

app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    message: '深海采矿羽流扩散模拟服务运行中',
    version: '2.0.0',
    features: ['spatial-index', 'redis-cache', 'api-signing']
  });
});

app.post('/api/mining-data', (req, res) => {
  const { miningRate, currentSpeed, particleCount, maxConcentration, 
          avgConcentration, plumeArea, diffusionRange, gridData, profiles } = req.body;
  
  if (miningRate === undefined || currentSpeed === undefined) {
    return res.status(400).json({ error: '缺少必填参数: miningRate, currentSpeed' });
  }

  try {
    execute(
      `INSERT INTO mining_params (mining_rate, current_speed, particle_count, 
                                  max_concentration, avg_concentration, plume_area, diffusion_range)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [miningRate, currentSpeed, particleCount || 0,
       maxConcentration || 0, avgConcentration || 0, plumeArea || 0,
       diffusionRange || 0]
    );
    
    const result = query('SELECT last_insert_rowid() as id');
    const paramId = result[0].id;
    
    if (gridData) {
      const profilesJson = profiles ? JSON.stringify(profiles) : null;
      execute(
        'INSERT INTO concentration_snapshots (param_id, grid_data, profiles_data, spatial_indexed) VALUES (?, ?, ?, 0)',
        [paramId, JSON.stringify(gridData), profilesJson]
      );

      const snapshotId = query('SELECT last_insert_rowid() as id')[0].id;
      const count = buildSpatialIndexForSnapshot({
        id: snapshotId,
        grid_data: JSON.stringify(gridData)
      });
      
      if (profiles) {
        cache.cacheSet(cache.keyGenerators.profiles(paramId), profiles, cache.CACHE_TTL.PROFILES);
      }
    }
    
    cache.cacheDelete(cache.keyGenerators.stats());
    
    res.json({ success: true, id: paramId });
  } catch (err) {
    console.error('保存数据失败:', err);
    res.status(500).json({ error: '保存数据失败' });
  }
});

app.post('/api/snapshot', (req, res) => {
  const { paramId, gridData, profiles } = req.body;
  
  if (!paramId || !gridData) {
    return res.status(400).json({ error: '缺少 paramId 或 gridData' });
  }

  try {
    const profilesJson = profiles ? JSON.stringify(profiles) : null;
    execute(
      'INSERT INTO concentration_snapshots (param_id, grid_data, profiles_data, spatial_indexed) VALUES (?, ?, ?, 0)',
      [paramId, JSON.stringify(gridData), profilesJson]
    );

    const snapshotId = query('SELECT last_insert_rowid() as id')[0].id;
    buildSpatialIndexForSnapshot({
      id: snapshotId,
      grid_data: JSON.stringify(gridData)
    });

    if (profiles) {
      cache.cacheSet(cache.keyGenerators.profiles(paramId), profiles, cache.CACHE_TTL.PROFILES);
    }
    
    res.json({ success: true });
  } catch (err) {
    console.error('保存快照失败:', err);
    res.status(500).json({ error: '保存快照失败' });
  }
});

app.get('/api/history', async (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const offset = parseInt(req.query.offset) || 0;
  const cacheKey = cache.keyGenerators.history(limit, offset);
  
  try {
    const cached = await cache.cacheGet(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const rows = query(
      `SELECT * FROM mining_params ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
      [limit, offset]
    );
    
    const total = query('SELECT COUNT(*) as count FROM mining_params');
    
    const result = {
      data: rows,
      total: total[0].count,
      limit,
      offset
    };
    
    cache.cacheSet(cacheKey, result, cache.CACHE_TTL.DEFAULT);
    res.json(result);
  } catch (err) {
    console.error('查询历史失败:', err);
    res.status(500).json({ error: '查询历史失败' });
  }
});

app.get('/api/snapshots/:paramId', async (req, res) => {
  try {
    const snapshots = query(
      `SELECT id, param_id, timestamp, grid_data, profiles_data, spatial_indexed
       FROM concentration_snapshots 
       WHERE param_id = ? ORDER BY timestamp ASC`,
      [req.params.paramId]
    );
    
    const data = snapshots.map(s => ({
      id: s.id,
      param_id: s.param_id,
      timestamp: s.timestamp,
      grid_data: s.grid_data ? JSON.parse(s.grid_data) : null,
      profiles_data: s.profiles_data ? JSON.parse(s.profiles_data) : null,
      spatial_indexed: s.spatial_indexed === 1
    }));
    
    res.json({ data });
  } catch (err) {
    console.error('查询快照失败:', err);
    res.status(500).json({ error: '查询快照失败' });
  }
});

app.get('/api/profiles/:paramId', async (req, res) => {
  const paramId = req.params.paramId;
  const cacheKey = cache.keyGenerators.profiles(paramId);
  
  try {
    const cached = await cache.cacheGet(cacheKey);
    if (cached) {
      return res.json({ data: cached, fromCache: true });
    }

    const snapshots = query(
      `SELECT id, timestamp, profiles_data 
       FROM concentration_snapshots 
       WHERE param_id = ? AND profiles_data IS NOT NULL 
       ORDER BY timestamp ASC`,
      [paramId]
    );
    
    if (snapshots.length === 0) {
      return res.json({ data: [], message: '该记录暂无廓线数据' });
    }
    
    const latestProfiles = JSON.parse(snapshots[snapshots.length - 1].profiles_data);
    
    const profileSummary = {
      paramId,
      snapshotCount: snapshots.length,
      latestSnapshot: snapshots[snapshots.length - 1].timestamp,
      boundary: latestProfiles.boundary,
      verticalProfile: latestProfiles.vertical,
      horizontalProfile: latestProfiles.horizontal,
      crossSectionProfile: latestProfiles.crossSection,
      allSnapshots: snapshots.map(s => ({
        id: s.id,
        timestamp: s.timestamp,
        boundary: JSON.parse(s.profiles_data).boundary
      }))
    };
    
    cache.cacheSet(cacheKey, profileSummary, cache.CACHE_TTL.PROFILES);
    res.json({ data: profileSummary });
  } catch (err) {
    console.error('查询廓线失败:', err);
    res.status(500).json({ error: '查询廓线失败' });
  }
});

app.get('/api/plume-boundary/:paramId', async (req, res) => {
  const paramId = req.params.paramId;
  const cacheKey = cache.keyGenerators.boundary(paramId);
  
  try {
    const cached = await cache.cacheGet(cacheKey);
    if (cached) {
      return res.json({ ...cached, fromCache: true });
    }

    const snapshots = query(
      `SELECT timestamp, profiles_data 
       FROM concentration_snapshots 
       WHERE param_id = ? AND profiles_data IS NOT NULL 
       ORDER BY timestamp ASC`,
      [paramId]
    );
    
    if (snapshots.length === 0) {
      return res.json({ data: [], message: '暂无边界数据' });
    }
    
    const boundaryData = snapshots.map(s => {
      const profiles = JSON.parse(s.profiles_data);
      return {
        timestamp: s.timestamp,
        boundary: profiles.boundary
      };
    });
    
    const maxExtent = boundaryData.reduce((max, b) => ({
      left: Math.min(max.left, b.boundary.left),
      right: Math.max(max.right, b.boundary.right),
      top: Math.min(max.top, b.boundary.top === -1 ? 999 : b.boundary.top),
      bottom: Math.max(max.bottom, b.boundary.bottom),
      width: Math.max(max.width, b.boundary.width),
      height: Math.max(max.height, b.boundary.height)
    }), boundaryData[0].boundary);
    
    const result = {
      data: boundaryData,
      maxExtent: maxExtent.top === 999 ? { ...maxExtent, top: -1 } : maxExtent
    };
    
    cache.cacheSet(cacheKey, result, cache.CACHE_TTL.BOUNDARY);
    res.json(result);
  } catch (err) {
    console.error('查询边界失败:', err);
    res.status(500).json({ error: '查询边界失败' });
  }
});

app.get('/api/spatial/query', (req, res) => {
  const { minX, maxX, minY, maxY, paramId } = req.query;
  
  if (!minX || !maxX || !minY || !maxY) {
    return res.status(400).json({ error: '缺少空间查询参数: minX, maxX, minY, maxY' });
  }

  try {
    const results = paramId 
      ? spatialIndex.queryRegion(paramId, parseFloat(minX), parseFloat(maxX), parseFloat(minY), parseFloat(maxY))
      : spatialIndex.query(parseFloat(minX), parseFloat(minY), parseFloat(maxX), parseFloat(maxY))
          .map(e => ({
            id: e.id,
            x: (e.minX + e.maxX) / 2,
            y: (e.minY + e.maxY) / 2,
            concentration: e.data?.concentration || 0
          }));

    res.json({
      data: results.slice(0, 1000),
      total: results.length,
      stats: spatialIndex.getStats()
    });
  } catch (err) {
    console.error('空间查询失败:', err);
    res.status(500).json({ error: '空间查询失败' });
  }
});

app.get('/api/spatial/hotspots/:paramId', (req, res) => {
  const { paramId } = req.params;
  const regionSize = parseInt(req.query.size) || 5;

  try {
    const hotspot = spatialIndex.getMaxConcentrationRegion(paramId, regionSize);
    
    if (hotspot) {
      res.json({
        found: true,
        data: {
          centerRow: hotspot.centerRow,
          centerCol: hotspot.centerCol,
          averageConcentration: hotspot.averageConcentration,
          sampleCount: hotspot.sampleCount,
          centerX: hotspot.centerCol * 10,
          centerY: hotspot.centerRow * 10
        }
      });
    } else {
      res.json({ found: false, data: null });
    }
  } catch (err) {
    console.error('热点查询失败:', err);
    res.status(500).json({ error: '热点查询失败' });
  }
});

app.post('/api/spatial/build', (req, res) => {
  const { paramId } = req.body;
  
  if (paramId === undefined || paramId === null) {
    return res.status(400).json({ error: '缺少 paramId' });
  }

  try {
    const snapshots = query(
      'SELECT id, grid_data FROM concentration_snapshots WHERE param_id = ? AND spatial_indexed = 0',
      [paramId]
    );
    
    let totalIndexed = 0;
    for (const snapshot of snapshots) {
      totalIndexed += buildSpatialIndexForSnapshot(snapshot);
    }
    
    res.json({ 
      success: true, 
      indexedCount: totalIndexed,
      processedSnapshots: snapshots.length
    });
  } catch (err) {
    console.error('构建空间索引失败:', err);
    res.status(500).json({ error: '构建空间索引失败' });
  }
});

app.get('/api/stats', async (req, res) => {
  const cacheKey = cache.keyGenerators.stats();
  
  try {
    const cached = await cache.cacheGet(cacheKey);
    if (cached) {
      return res.json({ ...cached, fromCache: true });
    }

    const totalRuns = query(`SELECT COUNT(*) as count FROM mining_params`);
    const avgMiningRate = query(`SELECT AVG(mining_rate) as avg FROM mining_params`);
    const avgCurrentSpeed = query(`SELECT AVG(current_speed) as avg FROM mining_params`);
    const maxPlumeArea = query(`SELECT MAX(plume_area) as max FROM mining_params`);
    const avgDiffusionRange = query(`SELECT AVG(diffusion_range) as avg FROM mining_params WHERE diffusion_range > 0`);
    const recent = query(`SELECT * FROM mining_params ORDER BY timestamp DESC LIMIT 10`);
    
    const stats = {
      totalRuns: totalRuns[0].count,
      avgMiningRate: avgMiningRate[0].avg,
      avgCurrentSpeed: avgCurrentSpeed[0].avg,
      maxPlumeArea: maxPlumeArea[0].max,
      avgDiffusionRange: avgDiffusionRange.length > 0 ? avgDiffusionRange[0].avg : 0,
      recent
    };
    
    cache.cacheSet(cacheKey, stats, cache.CACHE_TTL.DEFAULT);
    res.json(stats);
  } catch (err) {
    console.error('查询统计失败:', err);
    res.status(500).json({ error: '查询统计失败' });
  }
});

app.post('/api/cache/invalidate', (req, res) => {
  const { pattern } = req.body;
  
  try {
    const deleted = cache.cacheDelete(pattern || '*');
    res.json({ success: true, deletedKeys: deleted });
  } catch (err) {
    console.error('缓存清除失败:', err);
    res.status(500).json({ error: '缓存清除失败' });
  }
});

app.get('/api/cache/stats', (req, res) => {
  res.json(cache.getCacheStats());
});

app.delete('/api/history/:id', async (req, res) => {
  try {
    execute(`DELETE FROM concentration_snapshots WHERE param_id = ?`, [req.params.id]);
    execute(`DELETE FROM mining_params WHERE id = ?`, [req.params.id]);
    
    cache.cacheDelete(`*${req.params.id}*`);
    cache.cacheDelete(cache.keyGenerators.stats());
    
    res.json({ success: true });
  } catch (err) {
    console.error('删除记录失败:', err);
    res.status(500).json({ error: '删除记录失败' });
  }
});

async function startServer() {
  try {
    await initDatabase();
    await cache.initRedis();

    app.listen(PORT, () => {
      console.log(`\n🚀 深海采矿羽流扩散模拟服务 v2.0.0`);
      console.log(`📡 服务地址: http://localhost:${PORT}`);
      console.log(`💾 数据库: mining_plume.db`);
      console.log(`📐 空间索引: ${spatialIndex.getStats().totalEntries} 条`);
      console.log(`🔐 API签名: 已启用`);
      console.log(`📦 Redis缓存: ${cache.isAvailable() ? '已连接' : '内存降级模式'}`);
      console.log(`\n📖 新增端点:`);
      console.log(`   - GET  /api/spatial/query?minX=&maxX=&minY=&maxY=  空间查询`);
      console.log(`   - GET  /api/spatial/hotspots/:paramId            热点检测`);
      console.log(`   - POST /api/spatial/build                         构建索引`);
      console.log(`   - GET  /api/cache/stats                          缓存统计`);
      console.log(`   - POST /api/cache/invalidate                     清除缓存\n`);
    });
  } catch (err) {
    console.error('服务器启动失败:', err);
    process.exit(1);
  }
}

startServer();
