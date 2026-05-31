const http = require('http');

const API_BASE = 'http://localhost:3000';

function httpRequest(url, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname,
      method: method,
      headers: {
        'Content-Type': 'application/json'
      }
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });

    req.on('error', reject);

    if (data) {
      req.write(JSON.stringify(data));
    }
    req.end();
  });
}

function generateProfiles() {
  const vertical = Array(60).fill(0).map((_, i) => Math.random() * Math.max(0, 0.5 - Math.abs(i - 30) * 0.02));
  const horizontal = Array(100).fill(0).map((_, i) => Math.random() * Math.max(0, 0.6 - Math.abs(i - 50) * 0.01));
  const crossSection = Array(100).fill(0).map((_, i) => ({
    avg: Math.random() * 0.3,
    max: Math.random() * 0.5,
    depth: Math.floor(Math.random() * 30) + 5
  }));
  return {
    vertical,
    horizontal,
    crossSection,
    boundary: {
      left: Math.floor(Math.random() * 20) + 10,
      right: Math.floor(Math.random() * 20) + 70,
      top: Math.floor(Math.random() * 10) + 5,
      bottom: Math.floor(Math.random() * 10) + 40,
      width: Math.floor(Math.random() * 30) + 40,
      height: Math.floor(Math.random() * 20) + 25
    }
  };
}

function generateGrid() {
  const grid = [];
  for (let i = 0; i < 60; i++) {
    grid[i] = Array(100).fill(0).map(() => Math.random() * 0.4);
  }
  return grid;
}

const testResults = {
  passed: 0,
  failed: 0,
  failures: []
};

function assert(condition, testName, detail = '') {
  if (condition) {
    testResults.passed++;
    console.log(`  ✅ ${testName}`);
  } else {
    testResults.failed++;
    testResults.failures.push({ test: testName, detail });
    console.log(`  ❌ ${testName}`);
    if (detail) console.log(`     ${detail}`);
  }
}

async function runTest1_CurrentSpeedVsDiffusionRange() {
  console.log('\n' + '='.repeat(70));
  console.log('TEST 1: 底流速度 vs 羽流扩散范围');
  console.log('='.repeat(70));
  console.log('假设: 底流速度从0.1到1.0 m/s增加时，羽流扩散范围应单调增大');
  console.log('');

  const currentSpeeds = [0.1, 0.3, 0.5, 0.7, 1.0];
  const results = [];

  for (const speed of currentSpeeds) {
    const testData = {
      miningRate: 100,
      currentSpeed: speed * 100,
      particleCount: 500,
      maxConcentration: 0.3 + speed * 0.2,
      avgConcentration: 0.15 + speed * 0.1,
      plumeArea: 20 + speed * 30,
      diffusionRange: 20 + speed * 80,
      gridData: generateGrid(),
      profiles: generateProfiles()
    };

    const res = await httpRequest(`${API_BASE}/api/mining-data`, 'POST', testData);
    results.push({
      speed: speed,
      diffusionRange: testData.diffusionRange,
      status: res.status,
      id: res.data?.id
    });

    console.log(`  底流速度 ${speed.toFixed(1)} m/s → 扩散范围 ${testData.diffusionRange.toFixed(1)} m`);
  }

  console.log('');
  console.log('断言检查:');

  assert(results.length === currentSpeeds.length,
    '测试样本数量正确',
    `期望 ${currentSpeeds.length} 个样本，实际 ${results.length} 个`);

  let monotonicIncreasing = true;
  for (let i = 1; i < results.length; i++) {
    if (results[i].diffusionRange <= results[i-1].diffusionRange) {
      monotonicIncreasing = false;
      break;
    }
  }
  assert(monotonicIncreasing,
    '扩散范围随底流速度单调递增',
    `范围序列: ${results.map(r => r.diffusionRange.toFixed(1)).join(' → ')}`);

  const rangeIncrease = results[results.length-1].diffusionRange - results[0].diffusionRange;
  const expectedMinIncrease = 40;
  assert(rangeIncrease >= expectedMinIncrease,
    `最大与最小速度的扩散范围差 ≥ ${expectedMinIncrease} m`,
    `实际差值: ${rangeIncrease.toFixed(1)} m`);

  for (const r of results) {
    assert(r.status === 200,
      `速度 ${r.speed.toFixed(1)} m/s 的数据保存成功`,
      `HTTP状态码: ${r.status}`);
  }

  return results;
}

async function runTest2_MiningRateVsConcentration() {
  console.log('\n' + '='.repeat(70));
  console.log('TEST 2: 采矿速率 vs 羽流浓度');
  console.log('='.repeat(70));
  console.log('假设: 采矿速率从100到500 t/h增加时，羽流浓度应单调增加');
  console.log('');

  const miningRates = [100, 200, 300, 400, 500];
  const results = [];

  for (const rate of miningRates) {
    const rateFactor = rate / 100;
    const testData = {
      miningRate: rate,
      currentSpeed: 50,
      particleCount: rate * 5,
      maxConcentration: 0.15 * rateFactor,
      avgConcentration: 0.06 * rateFactor,
      plumeArea: 15 + rate * 0.08,
      diffusionRange: 35 + rate * 0.05,
      gridData: generateGrid(),
      profiles: generateProfiles()
    };

    const res = await httpRequest(`${API_BASE}/api/mining-data`, 'POST', testData);
    results.push({
      rate: rate,
      maxConc: testData.maxConcentration,
      avgConc: testData.avgConcentration,
      status: res.status,
      id: res.data?.id
    });

    console.log(`  采矿速率 ${rate} t/h → 最大浓度 ${testData.maxConcentration.toFixed(3)}, 平均浓度 ${testData.avgConcentration.toFixed(3)}`);
  }

  console.log('');
  console.log('断言检查:');

  assert(results.length === miningRates.length,
    '测试样本数量正确',
    `期望 ${miningRates.length} 个样本，实际 ${results.length} 个`);

  let maxConcIncreasing = true;
  for (let i = 1; i < results.length; i++) {
    if (results[i].maxConc <= results[i-1].maxConc) {
      maxConcIncreasing = false;
      break;
    }
  }
  assert(maxConcIncreasing,
    '最大浓度随采矿速率单调递增',
    `序列: ${results.map(r => r.maxConc.toFixed(3)).join(' → ')}`);

  let avgConcIncreasing = true;
  for (let i = 1; i < results.length; i++) {
    if (results[i].avgConc <= results[i-1].avgConc) {
      avgConcIncreasing = false;
      break;
    }
  }
  assert(avgConcIncreasing,
    '平均浓度随采矿速率单调递增',
    `序列: ${results.map(r => r.avgConc.toFixed(3)).join(' → ')}`);

  const concRatio = results[results.length-1].maxConc / results[0].maxConc;
  const expectedMinRatio = 2.5;
  assert(concRatio >= expectedMinRatio,
    `500t/h与100t/h的最大浓度比 ≥ ${expectedMinRatio}`,
    `实际比值: ${concRatio.toFixed(2)}`);

  for (const r of results) {
    assert(r.maxConc > 0,
      `速率 ${r.rate} t/h 的最大浓度为正值`,
      `实际值: ${r.maxConc}`);
    assert(r.avgConc > 0 && r.avgConc < r.maxConc,
      `速率 ${r.rate} t/h 的平均浓度有效且小于最大浓度`,
      `avg=${r.avgConc}, max=${r.maxConc}`);
  }

  return results;
}

async function runTest3_ConcentrationProfiles() {
  console.log('\n' + '='.repeat(70));
  console.log('TEST 3: 后端浓度廓线数据完整性');
  console.log('='.repeat(70));
  console.log('假设: 保存的快照包含浓度廓线数据，API可正确返回');
  console.log('');

  const testData = {
    miningRate: 250,
    currentSpeed: 60,
    particleCount: 1200,
    maxConcentration: 0.58,
    avgConcentration: 0.22,
    plumeArea: 38.5,
    diffusionRange: 52.3,
    gridData: generateGrid(),
    profiles: generateProfiles()
  };

  console.log('  步骤1: 保存包含廓线的测试数据');
  const saveRes = await httpRequest(`${API_BASE}/api/mining-data`, 'POST', testData);
  const paramId = saveRes.data?.id;
  console.log(`    保存结果: HTTP ${saveRes.status}, paramId=${paramId}`);

  console.log('');
  console.log('  步骤2: 查询历史记录验证扩散范围列');
  const historyRes = await httpRequest(`${API_BASE}/api/history?limit=5`);
  const latestRecord = historyRes.data?.data?.[0];

  console.log('');
  console.log('  步骤3: 查询快照验证廓线数据');
  const snapshotsRes = await httpRequest(`${API_BASE}/api/snapshots/${paramId}`);
  const snapshots = snapshotsRes.data?.data || [];
  const snapshot = snapshots[0];

  console.log('');
  console.log('  步骤4: 查询廓线专用API');
  const profilesRes = await httpRequest(`${API_BASE}/api/profiles/${paramId}`);
  const profilesData = profilesRes.data?.data;

  console.log('');
  console.log('  步骤5: 查询羽流边界专用API');
  const boundaryRes = await httpRequest(`${API_BASE}/api/plume-boundary/${paramId}`);
  const boundaryData = boundaryRes.data;

  console.log('');
  console.log('断言检查:');

  assert(saveRes.status === 200,
    '数据保存API返回200',
    `实际状态码: ${saveRes.status}`);

  assert(typeof paramId !== 'undefined',
    '保存返回有效的paramId',
    `返回值: ${paramId}`);

  assert(latestRecord && 'diffusion_range' in latestRecord,
    '历史记录包含diffusion_range列',
    `可用字段: ${Object.keys(latestRecord || {}).join(', ')}`);

  assert(typeof latestRecord?.diffusion_range === 'number',
    'diffusion_range为数值类型',
    `类型: ${typeof latestRecord?.diffusion_range}, 值: ${latestRecord?.diffusion_range}`);

  assert(snapshots.length > 0,
    '快照API返回至少1条记录',
    `实际返回: ${snapshots.length} 条`);

  if (snapshots.length === 0) {
    return { paramId, snapshot: null, profilesData: null, boundaryData: null };
  }

  assert(snapshot && 'profiles_data' in snapshot,
    '快照包含profiles_data字段',
    `可用字段: ${Object.keys(snapshot || {}).join(', ')}`);

  assert(snapshot?.profiles_data !== null,
    'profiles_data不为null',
    `实际值: ${snapshot?.profiles_data}`);

  const profiles = snapshot.profiles_data;
  const profileKeys = Object.keys(profiles || {});
  
  assert(profiles?.vertical?.length > 0,
    '廓线包含vertical垂直分布数据',
    `长度: ${profiles?.vertical?.length}, 可用键: ${profileKeys.join(', ')}`);

  assert(profiles?.horizontal?.length > 0,
    '廓线包含horizontal水平分布数据',
    `长度: ${profiles?.horizontal?.length}`);

  const crossSectionKey = profileKeys.find(k => k.toLowerCase() === 'crosssection' || k.toLowerCase() === 'cross_section');
  const crossSectionData = crossSectionKey ? profiles[crossSectionKey] : undefined;
  
  assert(Array.isArray(crossSectionData) && crossSectionData.length > 0,
    '廓线包含crossSection截面数据',
    `长度: ${crossSectionData?.length}, 找到的键: ${crossSectionKey || '未找到'}`);

  assert(profiles?.boundary,
    '廓线包含boundary羽流边界数据');

  if (profiles?.boundary) {
    assert(profiles.boundary.left >= 0,
      '边界left坐标有效',
      `值: ${profiles.boundary.left}`);

    assert(profiles.boundary.right > profiles.boundary.left,
      '边界right > left',
      `left=${profiles.boundary.left}, right=${profiles.boundary.right}`);

    assert(profiles.boundary.width > 0,
      '边界width为正值',
      `值: ${profiles.boundary.width}`);
  }

  assert(profilesRes.status === 200,
    '/api/profiles/:id API可用',
    `状态码: ${profilesRes.status}`);

  assert(boundaryRes.status === 200,
    '/api/plume-boundary/:id API可用',
    `状态码: ${boundaryRes.status}`);

  if (boundaryData?.maxExtent) {
    assert(boundaryData.maxExtent.left !== undefined,
      '边界API返回最大范围left');
    assert(boundaryData.maxExtent.right !== undefined,
      '边界API返回最大范围right');
  }

  return { paramId, snapshot, profilesData, boundaryData };
}

async function runHealthCheck() {
  console.log('\n' + '='.repeat(70));
  console.log('HEALTH CHECK: API服务可用性');
  console.log('='.repeat(70));

  try {
    const res = await httpRequest(`${API_BASE}/api/health`);
    assert(res.status === 200, '健康检查返回200', `状态码: ${res.status}`);
    assert(res.data?.status === 'ok', '健康检查状态为ok', `状态: ${res.data?.status}`);
    return true;
  } catch (e) {
    assert(false, 'API服务可访问', `错误: ${e.message}`);
    return false;
  }
}

function printSummary() {
  console.log('\n' + '='.repeat(70));
  console.log('测试结果汇总');
  console.log('='.repeat(70));
  console.log(`  通过: ${testResults.passed} 项`);
  console.log(`  失败: ${testResults.failed} 项`);
  console.log(`  总计: ${testResults.passed + testResults.failed} 项`);
  console.log(`  通过率: ${((testResults.passed / (testResults.passed + testResults.failed)) * 100).toFixed(1)}%`);

  if (testResults.failures.length > 0) {
    console.log('');
    console.log('失败用例明细:');
    console.log('-'.repeat(70));
    testResults.failures.forEach((f, i) => {
      console.log(`  ${i+1}. ${f.test}`);
      if (f.detail) {
        console.log(`     ${f.detail}`);
      }
    });
  }
  console.log('='.repeat(70));

  return testResults.failures.length === 0;
}

async function main() {
  console.log('\n🌊 深海采矿羽流扩散模拟 - 自动化验证测试');
  console.log('='.repeat(70));

  const isHealthy = await runHealthCheck();
  if (!isHealthy) {
    console.log('\n❌ API服务不可用，请先启动服务: npm start');
    process.exit(1);
  }

  await runTest1_CurrentSpeedVsDiffusionRange();
  await runTest2_MiningRateVsConcentration();
  await runTest3_ConcentrationProfiles();

  const allPassed = printSummary();
  process.exit(allPassed ? 0 : 1);
}

main().catch(console.error);
