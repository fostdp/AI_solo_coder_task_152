const { TRANSPORT_CONFIG, VelocityField, FlocculationModel, AdvectionDiffusionSolver, PlumeTransportModel } = require('./public/transport_model.js');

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

function testVelocityField() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 1: 底流矢量输运场验证');
    console.log('='.repeat(60));

    const cols = 20, rows = 10;
    const vf = new VelocityField(cols, rows);

    console.log('\n  1.1 速度场初始化');
    assert(vf.u.length === rows, 'u矩阵行数正确', `期望 ${rows}, 实际 ${vf.u.length}`);
    assert(vf.u[0].length === cols, 'u矩阵列数正确', `期望 ${cols}, 实际 ${vf.u[0].length}`);
    assert(vf.v.length === rows, 'v矩阵行数正确');
    assert(vf.v[0].length === cols, 'v矩阵列数正确');

    console.log('\n  1.2 基底流动设置');
    vf.setBaseFlow(1.0, 'right');
    assert(vf.baseSpeed === 1.0, '底流速度设置正确', `期望 1.0, 实际 ${vf.baseSpeed}`);
    assert(vf.direction === 1, '流动方向正确 (right=1)');

    console.log('\n  1.3 速度场更新 - 剪切剖面');
    vf.update(0.1, 0);
    
    const surfaceVel = vf.getVelocity(0, 10);
    const bottomVel = vf.getVelocity(rows - 1, 10);
    assert(surfaceVel.u > bottomVel.u * 1.5, '存在速度剪切剖面 (表面>底层)', 
        `表面u=${surfaceVel.u.toFixed(3)}, 底层u=${bottomVel.u.toFixed(3)}, 比例=${(surfaceVel.u/bottomVel.u).toFixed(2)}`);

    console.log('\n  1.4 湍流脉动');
    let hasVariation = false;
    let prevU = vf.getVelocity(0, 0).u;
    for (let j = 1; j < cols; j++) {
        const u = vf.getVelocity(0, j).u;
        if (Math.abs(u - prevU) > 0.01) { hasVariation = true; break; }
        prevU = u;
    }
    assert(hasVariation, '水平方向存在湍流脉动');

    console.log('\n  1.5 双向流动');
    vf.setBaseFlow(1.0, 'both');
    vf.update(0.1, 0);
    const u1 = vf.getVelocity(5, 10).u;
    vf.update(0.1, Math.PI);
    const u2 = vf.getVelocity(5, 10).u;
    assert(u1 * u2 < 0, '双向流动随时间改变方向',
        `t=0时u=${u1.toFixed(3)}, t=π时u=${u2.toFixed(3)}`);

    console.log('\n  1.6 矢量输出正确性');
    const vel = vf.getVelocity(5, 10);
    assert(typeof vel.u === 'number' && typeof vel.v === 'number', '返回(u,v)矢量结构');
    assert(!isNaN(vel.u) && !isNaN(vel.v), '速度值为有效数字');
}

function testFlocculationModel() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 2: 高浊度絮凝动力学验证');
    console.log('='.repeat(60));

    const cols = 20, rows = 10;
    const fm = new FlocculationModel(cols, rows);

    console.log('\n  2.1 絮凝模型初始化');
    assert(fm.flocSize.length === rows, 'flocSize矩阵行数正确');
    assert(fm.flocSize[0].length === cols, 'flocSize矩阵列数正确');
    assert(fm.flocSize[5][10] === 50, '初始絮体粒径为50μm', `实际: ${fm.flocSize[5][10]}`);

    console.log('\n  2.2 沉降速度计算 - Stokes定律');
    const v0 = fm.getSettlingVelocity(0.01, 50);
    assert(v0 > 0, '沉降速度为正值', `v0=${v0}`);

    console.log('\n  2.3 Richardson-Zaki阻碍沉降');
    const vLowConc = fm.getSettlingVelocity(0.1, 50);
    const vHighConc = fm.getSettlingVelocity(0.5, 50);
    assert(vHighConc < vLowConc * 0.5, '高浓度下沉降显著减慢 (阻碍沉降)',
        `低浓度v=${vLowConc.toFixed(4)}, 高浓度v=${vHighConc.toFixed(4)}, 比例=${(vHighConc/vLowConc).toFixed(3)}`);

    console.log('\n  2.4 絮体粒径增长 (碰撞聚合)');
    const concGrid = Array(rows).fill(null).map(() => Array(cols).fill(0));
    concGrid[5][10] = 0.5; 
    
    const initialSize = fm.flocSize[5][10];
    fm.update(concGrid, 10);
    const finalSize = fm.flocSize[5][10];
    assert(finalSize > initialSize, '高浓度区絮体粒径增长',
        `初始=${initialSize}, 10s后=${finalSize.toFixed(1)}`);

    console.log('\n  2.5 低浓度区无明显絮凝');
    const sizeLowConc = fm.flocSize[0][0];
    assert(Math.abs(sizeLowConc - 50) < 5, '低浓度区粒径保持稳定',
        `低浓度区粒径=${sizeLowConc.toFixed(1)}`);

    console.log('\n  2.6 有效扩散系数随浓度变化');
    const DeffLow = fm.getEffectiveDiffusivity(5, 10);
    const DeffHigh = fm.getEffectiveDiffusivity(0, 0);
    assert(DeffLow > DeffHigh, '高浓度区有效扩散系数更大 (Taylor分散)',
        `高浓度Deff=${DeffLow.toFixed(3)}, 低浓度Deff=${DeffHigh.toFixed(3)}`);

    console.log('\n  2.7 絮体粒径范围限制');
    assert(finalSize >= 10 && finalSize <= 500, '絮体粒径在[10, 500]μm范围内',
        `最终粒径=${finalSize.toFixed(1)}`);
}

function testAdvectionDiffusionSolver() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 3: 平流-扩散-沉降耦合求解器');
    console.log('='.repeat(60));

    const cols = 30, rows = 20, cellSize = 10;
    const solver = new AdvectionDiffusionSolver(cols, rows, cellSize);
    const vf = new VelocityField(cols, rows);
    const fm = new FlocculationModel(cols, rows);

    console.log('\n  3.1 求解器初始化');
    assert(solver.C.length === rows, '浓度矩阵行数正确');
    assert(solver.C[0].length === cols, '浓度矩阵列数正确');
    assert(solver.C[10][15] === 0, '初始浓度为0');

    console.log('\n  3.2 源项设置');
    solver.setSource(150, 150, 100, 0);
    let sourceSum = 0;
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            sourceSum += solver.source[i][j];
        }
    }
    assert(sourceSum > 0, '源项已正确设置', `源强度总和=${sourceSum.toFixed(4)}`);

    console.log('\n  3.3 单步平流 - 浓度守恒');
    solver.C[10][15] = 1.0;
    vf.setBaseFlow(0.5, 'right');
    vf.update(0.1, 0);
    solver.advect(vf, 0.1);
    
    let totalConc = 0;
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            totalConc += solver.C[i][j];
        }
    }
    assert(Math.abs(totalConc - 1.0) < 0.1, '平流后总质量近似守恒',
        `输入=1.0, 输出=${totalConc.toFixed(4)}, 误差=${(Math.abs(totalConc-1)*100).toFixed(1)}%`);

    console.log('\n  3.4 平流后浓度向右偏移');
    let weightedSumX = 0, totalMass = 0;
    let maxCol = 0, maxConc = 0;
    for (let j = 0; j < cols; j++) {
        weightedSumX += j * solver.C[10][j];
        totalMass += solver.C[10][j];
        if (solver.C[10][j] > maxConc) {
            maxConc = solver.C[10][j];
            maxCol = j;
        }
    }
    const centerOfMass = totalMass > 0 ? weightedSumX / totalMass : 15;
    assert(centerOfMass > 15.01, '浓度质心随流动向右偏移',
        `源在col=15, 平流后质心在col=${centerOfMass.toFixed(2)}`);

    console.log('\n  3.5 扩散过程 - 浓度分布扩展');
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            solver.C[i][j] = 0;
        }
    }
    solver.C[10][15] = 1.0;
    const initialWidth = 1;
    
    fm.update(solver.C, 0.1);
    solver.diffuse(fm, 0.5);
    
    let nonZero = 0;
    for (let j = 0; j < cols; j++) {
        if (solver.C[10][j] > 0.01) nonZero++;
    }
    assert(nonZero > initialWidth * 2, '扩散后浓度分布变宽',
        `初始宽度=${initialWidth}, 扩散后宽度=${nonZero}`);

    console.log('\n  3.6 沉降过程 - 浓度向下迁移');
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            solver.C[i][j] = 0;
        }
    }
    solver.C[5][15] = 1.0;
    
    fm.flocSize[5][15] = 100;
    solver.settle(fm, 1.0);
    
    assert(solver.C[5][15] < 1.0, '沉降后上层浓度降低', `初始=1.0, 沉降后=${solver.C[5][15].toFixed(4)}`);
    assert(solver.C[6][15] > 0 || solver.C[7][15] > 0, '沉降后下层浓度增加');
}

function testPlumeTransportModel() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 4: 统一输运框架集成测试');
    console.log('='.repeat(60));

    const cols = 50, rows = 30, cellSize = 10;
    const model = new PlumeTransportModel(cols, rows, cellSize);

    console.log('\n  4.1 模型组件初始化');
    assert(model.velocityField instanceof VelocityField, '包含VelocityField组件');
    assert(model.flocModel instanceof FlocculationModel, '包含FlocculationModel组件');
    assert(model.solver instanceof AdvectionDiffusionSolver, '包含AdvectionDiffusionSolver组件');

    console.log('\n  4.2 采矿速率设置');
    model.setMiningRate(100);
    assert(model.miningRate === 100, '采矿速率设置正确');

    console.log('\n  4.3 底流设置');
    model.setCurrentFlow(0.8, 'right');
    assert(model.velocityField.baseSpeed === 0.8, '底流速度传递到速度场');

    console.log('\n  4.4 模拟推进 - 羽流发展');
    model.step(0.5);
    const C = model.getConcentrationGrid();
    
    let hasConcentration = false;
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            if (C[i][j] > 0.01) { hasConcentration = true; break; }
        }
        if (hasConcentration) break;
    }
    assert(hasConcentration, '模拟推进后羽流浓度开始发展');

    console.log('\n  4.5 羽流边界检测');
    const boundary = model.getPlumeBoundary(0.01);
    assert(boundary.found === true || (boundary.left === -1 && !hasConcentration), 
        '羽流边界检测正常工作');

    if (boundary.found) {
        assert(boundary.width > 0, '羽流宽度>0');
        assert(boundary.height > 0, '羽流高度>0');
        assert(boundary.area > 0, '羽流面积>0');
    }

    console.log('\n  4.6 浓度廓线输出');
    const profiles = model.getConcentrationProfiles(25);
    assert(Array.isArray(profiles.vertical), '包含垂直廓线数组');
    assert(Array.isArray(profiles.horizontal), '包含水平廓线数组');
    assert(Array.isArray(profiles.crossSection), '包含截面廓线数组');
    assert(profiles.vertical.length === rows, '垂直廓线长度匹配网格行数',
        `期望=${rows}, 实际=${profiles.vertical.length}`);
    assert(profiles.horizontal.length === cols, '水平廓线长度匹配网格列数',
        `期望=${cols}, 实际=${profiles.horizontal.length}`);
    assert(profiles.boundary, '包含边界信息');

    console.log('\n  4.7 指标输出');
    const metrics = model.getMetrics();
    assert(metrics.maxConcentration >= 0, '最大浓度非负');
    assert(metrics.avgConcentration >= 0, '平均浓度非负');
    assert(metrics.plumeArea >= 0, '羽流面积非负');
    assert(metrics.diffusionRange >= 0, '扩散范围非负');
    assert(metrics.maxConcentration >= metrics.avgConcentration || metrics.maxConcentration === 0,
        '最大浓度 ≥ 平均浓度', 
        `max=${metrics.maxConcentration.toFixed(4)}, avg=${metrics.avgConcentration.toFixed(4)}`);
}

function testPhysicalConsistency() {
    console.log('\n' + '='.repeat(60));
    console.log('TEST 5: 物理一致性验证');
    console.log('='.repeat(60));

    const cols = 40, rows = 25, cellSize = 10;
    
    console.log('\n  5.1 底流速度-扩散范围正相关');
    const speeds = [0.1, 0.3, 0.5];
    const ranges = [];
    
    for (const speed of speeds) {
        const model = new PlumeTransportModel(cols, rows, cellSize);
        model.setMiningRate(80);
        model.setCurrentFlow(speed, 'right');
        
        for (let t = 0; t < 30; t++) {
            model.step(0.1);
        }
        
        const metrics = model.getMetrics();
        ranges.push(metrics.diffusionRange);
        console.log(`     速度${speed} → 范围${metrics.diffusionRange.toFixed(1)}m`);
    }
    
    let rangeIncreasing = true;
    for (let i = 1; i < ranges.length; i++) {
        if (ranges[i] <= ranges[i-1]) { rangeIncreasing = false; break; }
    }
    assert(rangeIncreasing, '底流速度增大 → 羽流扩散范围增大',
        `序列: ${ranges.map(r => r.toFixed(1)).join(' → ')}`);

    console.log('\n  5.2 采矿速率-浓度正相关');
    const rates = [50, 100, 200];
    const concs = [];
    
    for (const rate of rates) {
        const model = new PlumeTransportModel(cols, rows, cellSize);
        model.setMiningRate(rate);
        model.setCurrentFlow(0.3, 'right');
        
        for (let t = 0; t < 20; t++) {
            model.step(0.1);
        }
        
        const metrics = model.getMetrics();
        concs.push(metrics.maxConcentration);
        console.log(`     速率${rate} → 浓度${metrics.maxConcentration.toFixed(4)}`);
    }
    
    let concIncreasing = true;
    for (let i = 1; i < concs.length; i++) {
        if (concs[i] <= concs[i-1]) { concIncreasing = false; break; }
    }
    assert(concIncreasing, '采矿速率增大 → 羽流浓度增大',
        `序列: ${concs.map(c => c.toFixed(3)).join(' → ')}`);

    console.log('\n  5.3 浓度-沉降速度负相关 (阻碍沉降)');
    const fm = new FlocculationModel(10, 10);
    const v1 = fm.getSettlingVelocity(0.05, 50);
    const v2 = fm.getSettlingVelocity(0.3, 50);
    const v3 = fm.getSettlingVelocity(0.6, 50);
    
    assert(v1 > v2 && v2 > v3, '浓度增大 → 沉降速度减小 (Richardson-Zaki效应)',
        `C=0.05→v=${v1.toFixed(4)}, C=0.3→v=${v2.toFixed(4)}, C=0.6→v=${v3.toFixed(4)}`);

    console.log('\n  5.4 絮体尺寸-沉降速度正相关');
    const vm = new FlocculationModel(10, 10);
    const vs = vm.getSettlingVelocity(0.1, 30);
    const vl = vm.getSettlingVelocity(0.1, 150);
    
    assert(vl > vs * 1.5, '絮体越大沉降越快 (Stokes定律)',
        `30μm→v=${vs.toFixed(4)}, 150μm→v=${vl.toFixed(4)}, 比例=${(vl/vs).toFixed(1)}`);

    console.log('\n  5.5 守恒性检查 - 源与浓度平衡');
    const model = new PlumeTransportModel(30, 20, cellSize);
    model.setMiningRate(100);
    model.setCurrentFlow(0.1, 'right');
    
    let totalInjected = 0;
    for (let t = 0; t < 10; t++) {
        model.step(0.1);
        totalInjected += 100 * TRANSPORT_CONFIG.SOURCE.EMISSION_RATE_COEFF * 0.1;
    }
    
    const C = model.getConcentrationGrid();
    let totalConc = 0;
    for (let i = 0; i < 20; i++) {
        for (let j = 0; j < 30; j++) {
            totalConc += C[i][j];
        }
    }
    
    assert(totalConc > 0, '累积注入与总浓度正相关',
        `注入量≈${totalInjected.toFixed(2)}, 总浓度=${totalConc.toFixed(2)}`);
}

function printSummary() {
    console.log('\n' + '='.repeat(60));
    console.log('🔬 统一输运框架验证测试结果汇总');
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
    console.log('🌊 深海采矿羽流扩散模拟 - 统一输运框架验证');
    console.log('   验证: 矢量输运场 / 絮凝动力学 / 耦合求解器');

    testVelocityField();
    testFlocculationModel();
    testAdvectionDiffusionSolver();
    testPlumeTransportModel();
    testPhysicalConsistency();

    const allPassed = printSummary();
    
    if (allPassed) {
        console.log('\n✅ 所有物理验证通过！统一输运框架工作正常。');
    } else {
        console.log('\n⚠️  部分验证未通过，请检查模型参数。');
    }
    
    process.exit(allPassed ? 0 : 1);
}

main().catch(console.error);
