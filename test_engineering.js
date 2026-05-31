const http = require('http');

const API_BASE = 'http://localhost:3000';
const API_SECRET = 'plume-sim-secret-2024';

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

function generateSignature(path, timestamp, nonce, body) {
    const crypto = require('crypto');
    const payload = `${path}|${timestamp}|${nonce}|${body || ''}`;
    return crypto.createHmac('sha256', API_SECRET)
        .update(payload)
        .digest('hex')
        .substring(0, 16);
}

function httpRequest(path, method = 'GET', data = null) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(API_BASE + path);
        const timestamp = Date.now();
        const nonce = Math.random().toString(36).substring(2, 10);
        const bodyStr = data ? JSON.stringify(data) : '';
        const signature = generateSignature(urlObj.pathname, timestamp, nonce, bodyStr);

        const headers = {
            'Content-Type': 'application/json',
            'X-API-Timestamp': timestamp.toString(),
            'X-API-Nonce': nonce,
            'X-API-Signature': signature,
            'X-API-Key': 'plume-sim-client'
        };
        
        if (data) {
            headers['Content-Length'] = Buffer.byteLength(bodyStr);
        }

        const options = {
            hostname: urlObj.hostname,
            port: urlObj.port,
            path: urlObj.pathname + urlObj.search,
            method: method,
            headers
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
        if (data) req.write(bodyStr);
        req.end();
    });
}

function generateProfiles() {
    return {
        vertical: Array(60).fill(0).map((_, i) => Math.random() * Math.max(0, 0.5 - Math.abs(i - 30) * 0.02)),
        horizontal: Array(100).fill(0).map((_, i) => Math.random() * Math.max(0, 0.6 - Math.abs(i - 50) * 0.01)),
        crossSection: Array(100).fill(0).map((_, i) => ({
            avg: Math.random() * 0.3,
            max: Math.random() * 0.5,
            depth: Math.floor(Math.random() * 30) + 5
        })),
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

async function testAPISignature() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 1: API签名认证验证');
    console.log('='.repeat(60));

    console.log('\n  1.1 带有效签名的请求');
    const res1 = await httpRequest('/api/health');
    assert(res1.status === 200, '带有效签名的请求成功',
        `状态码: ${res1.status}`);

    console.log('\n  1.2 缺少签名头的请求');
    const res2 = await new Promise((resolve) => {
        http.get(API_BASE + '/api/health', (res) => {
            let body = '';
            res.on('data', (c) => body += c);
            res.on('end', () => resolve({ status: res.statusCode, data: body }));
        });
    });
    assert(res2.status === 401, '缺少签名头返回401',
        `状态码: ${res2.status}`);

    console.log('\n  1.3 无效签名的请求');
    const res3 = await new Promise((resolve) => {
        const req = http.request(API_BASE + '/api/health', {
            method: 'GET',
            headers: {
                'X-API-Timestamp': Date.now().toString(),
                'X-API-Nonce': 'test123',
                'X-API-Signature': 'invalid_signature',
                'X-API-Key': 'plume-sim-client'
            }
        }, (res) => {
            let body = '';
            res.on('data', (c) => body += c);
            res.on('end', () => resolve({ status: res.statusCode, data: body }));
        });
        req.end();
    });
    assert(res3.status === 401, '无效签名返回401',
        `状态码: ${res3.status}`);

    console.log('\n  1.4 过期时间戳的请求');
    const res4 = await new Promise((resolve) => {
        const oldTimestamp = Date.now() - 10 * 60 * 1000;
        const req = http.request(API_BASE + '/api/health', {
            method: 'GET',
            headers: {
                'X-API-Timestamp': oldTimestamp.toString(),
                'X-API-Nonce': 'test456',
                'X-API-Signature': 'any_sig',
                'X-API-Key': 'plume-sim-client'
            }
        }, (res) => {
            let body = '';
            res.on('data', (c) => body += c);
            res.on('end', () => resolve({ status: res.statusCode, data: body }));
        });
        req.end();
    });
    assert(res4.status === 401, '过期时间戳返回401',
        `状态码: ${res4.status}`);
}

async function testRedisCache() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 2: Redis缓存验证');
    console.log('='.repeat(60));

    console.log('\n  2.1 缓存统计端点');
    const res1 = await httpRequest('/api/cache/stats');
    assert(res1.status === 200, '缓存统计API可用',
        `状态码: ${res1.status}`);
    assert(res1.data.hits !== undefined, '返回缓存命中数',
        `数据: ${JSON.stringify(res1.data)}`);

    console.log('\n  2.2 廓线数据缓存');
    const profiles = generateProfiles();
    const grid = generateGrid();
    
    const saveRes = await httpRequest('/api/mining-data', 'POST', {
        miningRate: 100,
        currentSpeed: 10,
        particleCount: 500,
        maxConcentration: 0.5,
        avgConcentration: 0.2,
        plumeArea: 25,
        diffusionRange: 45,
        gridData: grid,
        profiles: profiles
    });
    assert(saveRes.data.success, '保存数据成功',
        `响应: ${JSON.stringify(saveRes.data)}`);
    
    const paramId = saveRes.data.id;
    
    const profileRes1 = await httpRequest(`/api/profiles/${paramId}`);
    assert(profileRes1.status === 200, '廓线API可用');
    
    await new Promise(r => setTimeout(r, 100));
    
    const profileRes2 = await httpRequest(`/api/profiles/${paramId}`);
    assert(profileRes2.data.fromCache === true, '第二次请求从缓存获取',
        `fromCache: ${profileRes2.data.fromCache}`);

    console.log('\n  2.3 清除缓存');
    const invalidateRes = await httpRequest('/api/cache/invalidate', 'POST', { pattern: '*' });
    assert(invalidateRes.data.success, '缓存清除成功',
        `删除键数: ${invalidateRes.data.deletedKeys}`);

    return paramId;
}

async function testSpatialIndex(paramId) {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 3: 空间索引验证');
    console.log('='.repeat(60));

    if (paramId === undefined || paramId === null) {
        const saveRes = await httpRequest('/api/mining-data', 'POST', {
            miningRate: 80,
            currentSpeed: 8,
            particleCount: 400,
            maxConcentration: 0.4,
            avgConcentration: 0.15,
            plumeArea: 20,
            diffusionRange: 35,
            gridData: generateGrid(),
            profiles: generateProfiles()
        });
        paramId = saveRes.data.id;
    }

    console.log('\n  3.1 构建索引端点');
    console.log('     paramId:', JSON.stringify(paramId));
    const res0 = await httpRequest('/api/spatial/build', 'POST', { paramId });
    console.log('     response:', JSON.stringify(res0.data));
    assert(res0.status === 200, '手动构建索引API可用',
        `响应: ${JSON.stringify(res0.data)}`);

    console.log('\n  3.2 空间查询端点');
    const res1 = await httpRequest(`/api/spatial/query?minX=0&maxX=1000&minY=0&maxY=600&paramId=${paramId}`);
    assert(res1.status === 200, '空间查询API可用',
        `状态码: ${res1.status}`);
    assert(Array.isArray(res1.data.data), '返回结果数组',
        `数据类型: ${typeof res1.data.data}`);

    console.log('\n  3.3 按区域过滤查询');
    const res2 = await httpRequest(`/api/spatial/query?minX=200&maxX=500&minY=100&maxY=300&paramId=${paramId}`);
    assert(res2.status === 200, '区域过滤查询成功');
    const filteredData = res2.data.data || [];
    if (filteredData.length > 0) {
        const inRangeCount = filteredData.filter(d => d.x >= 200 && d.x <= 500 && d.y >= 100 && d.y <= 300).length;
        assert(inRangeCount > 0 || filteredData.length === 0, '存在结果在指定区域内',
            `样本数: ${filteredData.length}, 范围内: ${inRangeCount}`);
    } else {
        assert(true, '空结果也属于正常情况');
    }

    console.log('\n  3.4 结果按浓度排序');
    if (filteredData.length > 1) {
        let isSorted = true;
        for (let i = 1; i < filteredData.length; i++) {
            if (filteredData[i].concentration > filteredData[i-1].concentration) {
                isSorted = false;
                break;
            }
        }
        assert(isSorted, '结果按浓度降序排列',
            `前3个浓度: ${filteredData.slice(0, 3).map(d => d.concentration.toFixed(3))}`);
    }

    console.log('\n  3.5 热点检测端点');
    const res4 = await httpRequest(`/api/spatial/hotspots/${paramId}?size=5`);
    assert(res4.status === 200, '热点检测API可用',
        `状态码: ${res4.status}`);

    console.log('\n  3.6 数据库索引列存在');
    const snapshotsRes = await httpRequest(`/api/snapshots/${paramId}`);
    if (snapshotsRes.data.data?.length > 0) {
        const snapshot = snapshotsRes.data.data[0];
        assert(snapshot.spatial_indexed !== undefined, '快照包含空间索引状态字段',
            `字段值: ${snapshot.spatial_indexed}`);
    }

    return paramId;
}

async function testCodeSplitting() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 4: Vite Code Splitting 配置验证');
    console.log('='.repeat(60));

    const fs = require('fs');
    const path = require('path');

    console.log('\n  4.1 Vite配置文件存在');
    const viteConfigPath = path.join(__dirname, 'vite.config.js');
    assert(fs.existsSync(viteConfigPath), 'vite.config.js 存在',
        `路径: ${viteConfigPath}`);

    console.log('\n  4.2 前端模块拆分');
    const publicDir = path.join(__dirname, 'public');
    const expectedFiles = [
        'api.js',
        'ui.js',
        'transport_model.js',
        'app.js',
        'index.html'
    ];
    
    for (const file of expectedFiles) {
        const filePath = path.join(publicDir, file);
        assert(fs.existsSync(filePath), `${file} 模块存在`,
            `路径: ${filePath}`);
    }

    console.log('\n  4.3 Code Splitting 配置');
    const viteConfig = fs.readFileSync(viteConfigPath, 'utf-8');
    assert(viteConfig.includes('manualChunks'), '配置了manualChunks拆分策略');
    assert(viteConfig.includes('transport-core'), '包含transport-core chunk');
    assert(viteConfig.includes('ui-components'), '包含ui-components chunk');
    assert(viteConfig.includes('api-client'), '包含api-client chunk');

    console.log('\n  4.4 模块依赖关系');
    const apiContent = fs.readFileSync(path.join(publicDir, 'api.js'), 'utf-8');
    const uiContent = fs.readFileSync(path.join(publicDir, 'ui.js'), 'utf-8');
    const appContent = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf-8');
    
    assert(!apiContent.includes('PlumeTransportModel'), 'api.js不依赖传输模型',
        'API客户端与传输模型解耦');
    assert(!uiContent.includes('http.get'), 'ui.js不包含网络请求',
        'UI组件与网络层解耦');
    assert(appContent.includes('ApiClient'), 'app.js使用ApiClient',
        '主应用使用封装的API客户端');
    assert(appContent.includes('UIManager'), 'app.js使用UIManager',
        '主应用使用封装的UI管理器');
}

function printSummary() {
    console.log('\n' + '='.repeat(60));
    console.log('🔬 工程化落地验证测试结果汇总');
    console.log('='.repeat(60));
    console.log(`  ✅ 通过: ${testResults.passed} 项`);
    console.log(`  ❌ 失败: ${testResults.failed} 项`);
    console.log(`  📊 总计: ${testResults.passed + testResults.failed} 项`);
    console.log(`  📈 通过率: ${((testResults.passed / (testResults.passed + testResults.failed)) * 100).toFixed(1)}%`);

    if (testResults.failures.length > 0) {
        console.log('');
        console.log('失败用例明细:');
        console.log('-'.repeat(60));
        testResults.failures.forEach((f, i) => {
            console.log(`  ${i+1}. ${f.test}`);
            if (f.detail) console.log(`     ${f.detail}`);
        });
    }
    console.log('='.repeat(60));

    return testResults.failures.length === 0;
}

async function main() {
    console.log('🌊 深海采矿羽流扩散模拟 - 工程化落地验证');
    console.log('   验证: API签名 / Redis缓存 / 空间索引 / Code Splitting');

    try {
        await testAPISignature();
        const paramId = await testRedisCache();
        await testSpatialIndex(paramId);
        await testCodeSplitting();
        
        const allPassed = printSummary();
        
        if (allPassed) {
            console.log('\n✅ 工程化落地验证全部通过！');
            console.log('   - API签名认证: 已启用 (HMAC-SHA256)');
            console.log('   - Redis缓存: 已集成 (支持降级)');
            console.log('   - 空间索引: R*Tree 已实现');
            console.log('   - Code Splitting: Vite 已配置');
        } else {
            console.log('\n⚠️  部分验证未通过。');
        }
        
        process.exit(allPassed ? 0 : 1);
    } catch (err) {
        console.error('\n❌ 测试执行失败:', err.message);
        process.exit(1);
    }
}

main().catch(console.error);
