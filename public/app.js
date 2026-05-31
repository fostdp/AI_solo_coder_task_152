const CONFIG = {
    GRID_COLS: 100,
    GRID_ROWS: 60,
    CELL_SIZE: 10,
    MINING_HEAD: { x: 50, y: 45, width: 80, height: 30 },
    PARTICLE_BASE_SIZE: 2,
    COLORS: {
        water: '#001a33',
        waterGradient: ['#000d1a', '#001a33', '#002244', '#003366'],
        seabed: '#1a472a',
        seabedGradient: ['#0d2818', '#1a472a', '#1f5a35', '#256b40'],
        miningHead: '#8b7355',
        miningHeadAccent: '#a0826d',
        particles: ['#a0a0a0', '#b0b0b0', '#909090', '#c0c0c0', '#888888'],
        flocColors: ['#888888', '#9a9a9a', '#aaaaaa', '#bbbbbb', '#cccccc'],
        concentration: [
            { threshold: 0.0, color: [10, 20, 40] },
            { threshold: 0.2, color: [30, 60, 90] },
            { threshold: 0.4, color: [60, 100, 140] },
            { threshold: 0.6, color: [120, 150, 180] },
            { threshold: 0.8, color: [180, 190, 200] },
            { threshold: 1.0, color: [240, 240, 245] }
        ]
    }
};

const state = {
    particles: [],
    isRunning: false,
    isPaused: false,
    simTime: 0,
    lastTime: 0,
    currentRunId: null,
    transportModel: null,
    params: {
        miningRate: 50,
        currentSpeed: 5.0,
        currentDirection: 'right',
        particleSize: 50,
        diffusionCoeff: 0.5,
        settlingVelocity: 0.5
    }
};

const canvas = document.getElementById('simulationCanvas');
const ctx = canvas.getContext('2d');

function initTransportModel() {
    state.transportModel = new PlumeTransportModel(
        CONFIG.GRID_COLS,
        CONFIG.GRID_ROWS,
        CONFIG.CELL_SIZE
    );
    updateTransportParams();
}

function updateTransportParams() {
    if (!state.transportModel) return;
    
    state.transportModel.setMiningRate(state.params.miningRate);
    state.transportModel.setCurrentFlow(
        state.params.currentSpeed * 0.1,
        state.params.currentDirection
    );
}

function createParticleFromSource() {
    const head = CONFIG.MINING_HEAD;
    const spread = 40 + state.params.miningRate * 0.3;
    const rateFactor = state.params.miningRate / 100;
    
    return {
        x: head.x * CONFIG.CELL_SIZE + (Math.random() - 0.5) * spread,
        y: (head.y - 1) * CONFIG.CELL_SIZE + Math.random() * 10,
        vx: (Math.random() - 0.5) * 1.5 * rateFactor,
        vy: -Math.random() * 3 - 1.5,
        size: CONFIG.PARTICLE_BASE_SIZE + Math.random() * 3 + rateFactor * 2,
        mass: state.params.particleSize / 50,
        life: 1.0,
        settled: false,
        flocSize: 50 + Math.random() * 50,
        color: CONFIG.COLORS.particles[Math.floor(Math.random() * CONFIG.COLORS.particles.length)]
    };
}

function updateParticle(particle, dt) {
    if (particle.settled) return;
    
    const gridX = Math.floor(particle.x / CONFIG.CELL_SIZE);
    const gridY = Math.floor(particle.y / CONFIG.CELL_SIZE);
    
    if (state.transportModel) {
        const vel = state.transportModel.velocityField.getVelocity(gridY, gridX);
        particle.vx += vel.u * dt * 4;
        particle.vy += vel.v * dt * 2;
    }
    
    const localConc = getLocalConcentration(gridX, gridY);
    
    const cfg = TRANSPORT_CONFIG.FLOCCULATION;
    const flocGrowth = localConc * cfg.COLLISION_EFFICIENCY * 20;
    const flocDecay = (particle.flocSize / 50 - 1) * cfg.BREAKUP_COEFF;
    particle.flocSize += dt * (flocGrowth - flocDecay);
    particle.flocSize = Math.max(10, Math.min(500, particle.flocSize));
    
    const flocRatio = particle.flocSize / 50;
    const baseSettling = state.params.settlingVelocity * 0.1 * particle.mass;
    const hindrance = Math.pow(1.0 - Math.min(localConc * 0.8, 0.7), 4.65);
    const flocCorr = Math.pow(flocRatio, 0.3);
    const hinderedSettling = baseSettling * hindrance * flocCorr;
    const buoyancy = -0.05;
    
    particle.vy += (hinderedSettling + buoyancy + 0.045) * dt * 60;
    
    particle.vx *= 0.98;
    particle.vy *= 0.99;
    
    const diffusion = state.params.diffusionCoeff * 0.5;
    particle.vx += (Math.random() - 0.5) * diffusion;
    particle.vy += (Math.random() - 0.5) * diffusion * 0.5;
    
    particle.x += particle.vx * dt * 60;
    particle.y += particle.vy * dt * 60;
    
    particle.life -= dt * 0.03;
    
    const seabedY = (CONFIG.GRID_ROWS - 10) * CONFIG.CELL_SIZE;
    if (particle.y >= seabedY) {
        particle.y = seabedY;
        particle.settled = true;
        particle.vy = 0;
        particle.vx *= 0.2;
    }
    
    particle.x = Math.max(0, Math.min(canvas.width, particle.x));
    particle.y = Math.max(0, Math.min(canvas.height, particle.y));
}

function getLocalConcentration(gridX, gridY) {
    if (!state.transportModel) return 0;
    const C = state.transportModel.getConcentrationGrid();
    const i = Math.max(0, Math.min(CONFIG.GRID_ROWS - 1, gridY));
    const j = Math.max(0, Math.min(CONFIG.GRID_COLS - 1, gridX));
    return C[i][j];
}

function spawnParticles() {
    const rate = state.params.miningRate;
    const particlesPerFrame = Math.floor(rate / 25);
    
    for (let i = 0; i < particlesPerFrame; i++) {
        if (state.particles.push(createParticleFromSource());
        if (state.particles.length > 4000) break;
    }
}

function updateParticles(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
        updateParticle(state.particles[i], dt);
        
        if (state.particles[i].life <= 0) {
            state.particles.splice(i, 1);
        }
    }
}

function drawBackground() {
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, CONFIG.COLORS.waterGradient[0]);
    gradient.addColorStop(0.3, CONFIG.COLORS.waterGradient[1]);
    gradient.addColorStop(0.6, CONFIG.COLORS.waterGradient[2]);
    gradient.addColorStop(1, CONFIG.COLORS.waterGradient[3]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    for (let i = 0; i < 20; i++) {
        const x = (i * 73 + state.simTime * 10) % canvas.width;
        const y = (i * 97) % (canvas.height * 0.7);
        const alpha = 0.05 + Math.sin(state.simTime + i) * 0.02;
        ctx.fillStyle = `rgba(100, 180, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, 30 + Math.sin(state.simTime * 0.5 + i) * 10, 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawSeabed() {
    const seabedY = (CONFIG.GRID_ROWS - 10) * CONFIG.CELL_SIZE;
    
    const gradient = ctx.createLinearGradient(0, seabedY, 0, canvas.height);
    gradient.addColorStop(0, CONFIG.COLORS.seabedGradient[0]);
    gradient.addColorStop(0.3, CONFIG.COLORS.seabedGradient[1]);
    gradient.addColorStop(0.7, CONFIG.COLORS.seabedGradient[2]);
    gradient.addColorStop(1, CONFIG.COLORS.seabedGradient[3]);
    
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(0, seabedY);
    
    for (let x = 0; x <= canvas.width; x += 20) {
        const y = seabedY + Math.sin(x * 0.02 + 1) * 8 + Math.sin(x * 0.05) * 4;
        ctx.lineTo(x, y);
    }
    
    ctx.lineTo(canvas.width, canvas.height);
    ctx.lineTo(0, canvas.height);
    ctx.closePath();
    ctx.fill();
}

function drawConcentrationGrid() {
    if (!state.transportModel) return;
    
    const C = state.transportModel.getConcentrationGrid();
    const cellSize = CONFIG.CELL_SIZE;
    
    for (let i = 0; i < CONFIG.GRID_ROWS; i++) {
        for (let j = 0; j < CONFIG.GRID_COLS; j++) {
            const conc = C[i][j];
            if (conc > 0.01) {
                const color = getConcentrationColor(conc);
                ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${conc * 0.6})`;
                ctx.fillRect(j * cellSize, i * cellSize, cellSize, cellSize);
            }
        }
    }
}

function getConcentrationColor(conc) {
    const colors = CONFIG.COLORS.concentration;
    for (let i = 0; i < colors.length - 1; i++) {
        if (conc >= colors[i].threshold && conc <= colors[i + 1].threshold) {
            const t = (conc - colors[i].threshold) / (colors[i + 1].threshold - colors[i].threshold);
            return [
                Math.round(colors[i].color[0] + (colors[i + 1].color[0] - colors[i].color[0]) * t),
                Math.round(colors[i].color[1] + (colors[i + 1].color[1] - colors[i].color[1]) * t),
                Math.round(colors[i].color[2] + (colors[i + 1].color[2] - colors[i].color[2]) * t)
            ];
        }
    }
    return colors[colors.length - 1].color;
}

function drawFlocSizeOverlay() {
    if (!state.transportModel || !state.isRunning) return;
    
    const flocSize = state.transportModel.flocModel.flocSize;
    const cellSize = CONFIG.CELL_SIZE;
    
    for (let i = 0; i < CONFIG.GRID_ROWS; i += 3) {
        for (let j = 0; j < CONFIG.GRID_COLS; j += 3) {
            const size = flocSize[i][j];
            const C = state.transportModel.getConcentrationGrid()[i][j];
            if (C > 0.1) {
                const normalizedSize = (size - 50) / 450;
                ctx.fillStyle = `rgba(255, ${Math.floor(200 - normalizedSize * 150)}, 100, ${C * 0.3})`;
                ctx.beginPath();
                ctx.arc(
                    j * cellSize + cellSize / 2,
                    i * cellSize + cellSize / 2,
                    2 + normalizedSize * 5,
                    0, Math.PI * 2
                );
                ctx.fill();
            }
        }
    }
}

function drawVelocityVectors() {
    if (!state.transportModel || !state.isRunning) return;
    
    const velField = state.transportModel.velocityField;
    const cellSize = CONFIG.CELL_SIZE;
    const stride = 6;
    
    ctx.strokeStyle = 'rgba(100, 200, 255, 0.4)';
    ctx.lineWidth = 1.5;
    
    for (let i = 0; i < CONFIG.GRID_ROWS; i += stride) {
        for (let j = 0; j < CONFIG.GRID_COLS; j += stride) {
            const vel = velField.getVelocity(i, j);
            const x = j * cellSize + cellSize / 2;
            const y = i * cellSize + cellSize / 2;
            const scale = 8;
            
            const endX = x + vel.u * scale;
            const endY = y + vel.v * scale * 0.5;
            
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(endX, endY);
            ctx.stroke();
            
            const angle = Math.atan2(endY - y, endX - x);
            ctx.beginPath();
            ctx.moveTo(endX, endY);
            ctx.lineTo(
                endX - 4 * Math.cos(angle - Math.PI / 6),
                endY - 4 * Math.sin(angle - Math.PI / 6)
            );
            ctx.moveTo(endX, endY);
            ctx.lineTo(
                endX - 4 * Math.cos(angle + Math.PI / 6),
                endY - 4 * Math.sin(angle + Math.PI / 6)
            );
            ctx.stroke();
        }
    }
}

function drawMiningHead() {
    const head = CONFIG.MINING_HEAD;
    const x = head.x * CONFIG.CELL_SIZE - head.width / 2;
    const y = head.y * CONFIG.CELL_SIZE;
    
    ctx.fillStyle = '#333';
    ctx.fillRect(x + 10, y - 150, 10, 150);
    ctx.fillRect(x + head.width - 20, y - 150, 10, 150);
    
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.moveTo(x + 5, y);
    ctx.lineTo(x + head.width - 5, y);
    ctx.lineTo(x + head.width - 15, y + head.height);
    ctx.lineTo(x + 15, y + head.height);
    ctx.closePath();
    ctx.fill();
    
    const bodyGradient = ctx.createLinearGradient(x, y, x, y + head.height);
    bodyGradient.addColorStop(0, CONFIG.COLORS.miningHeadAccent);
    bodyGradient.addColorStop(0.5, CONFIG.COLORS.miningHead);
    bodyGradient.addColorStop(1, '#6d5a45');
    
    ctx.fillStyle = bodyGradient;
    if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(x + 20, y + 5, head.width - 40, head.height - 10, 8);
        ctx.fill();
    } else {
        ctx.fillRect(x + 20, y + 5, head.width - 40, head.height - 10);
    }
    
    ctx.fillStyle = '#4a3728';
    ctx.beginPath();
    ctx.arc(x + head.width / 2 - 25, y + head.height / 2, 8, 0, Math.PI * 2);
    ctx.arc(x + head.width / 2 + 25, y + head.height / 2, 8, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.fillStyle = '#ff6600';
    ctx.beginPath();
    ctx.arc(x + head.width / 2, y + head.height + 5, 12, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.fillStyle = '#ffcc00';
    ctx.beginPath();
    ctx.arc(x + head.width / 2, y + head.height + 5, 8, 0, Math.PI * 2);
    ctx.fill();
    
    if (state.isRunning && !state.isPaused) {
        const sparkCount = 8;
        for (let i = 0; i < sparkCount; i++) {
            const angle = Math.random() * Math.PI;
            const dist = Math.random() * 20 + 10;
            const sx = x + head.width / 2 + Math.cos(angle + Math.PI / 2) * dist;
            const sy = y + head.height + 5 + Math.sin(angle + Math.PI / 2) * dist * 0.5;
            
            ctx.fillStyle = `rgba(255, ${150 + Math.random() * 100}, 0, ${0.5 + Math.random() * 0.5})`;
            ctx.beginPath();
            ctx.arc(sx, sy, 2 + Math.random() * 3, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    
    ctx.fillStyle = '#ffcc00';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('采矿头', x + head.width / 2, y + head.height / 2 + 4);
}

function drawParticles() {
    for (const particle of state.particles) {
        const alpha = particle.settled ? 0.3 : particle.life * 0.9;
        const sizeRatio = particle.flocSize / 50;
        const size = (particle.settled ? particle.size * 0.8 : particle.size) * Math.sqrt(sizeRatio);
        
        const flocIndex = Math.min(4, Math.floor((sizeRatio - 1) * 2));
        const color = CONFIG.COLORS.flocColors[Math.max(0, Math.min(4, flocIndex))];
        
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, size, 0, Math.PI * 2);
        ctx.fill();
        
        if (!particle.settled && Math.abs(particle.vx) > 0.5) {
            ctx.strokeStyle = color;
            ctx.globalAlpha = alpha * 0.5;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(particle.x, particle.y);
            ctx.lineTo(particle.x - particle.vx * 3, particle.y - particle.vy * 3);
            ctx.stroke();
        }
    }
    ctx.globalAlpha = 1;
}

function drawCurrentArrows() {
    if (state.params.currentSpeed <= 0) return;
    
    const arrowY = 50;
    const arrowCount = 5;
    
    ctx.fillStyle = 'rgba(100, 180, 255, 0.3)';
    ctx.font = '12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('底流速度场 (矢量模式)', canvas.width / 2, 20);
    
    let direction = 1;
    if (state.params.currentDirection === 'left') direction = -1;
    else if (state.params.currentDirection === 'both') {
        direction = Math.sin(state.simTime * 0.5) > 0 ? 1 : -1;
    }
    
    for (let i = 0; i < arrowCount; i++) {
        const x = (i + 0.5) * (canvas.width / arrowCount);
        const offset = Math.sin(state.simTime * 2 + i) * 10;
        
        ctx.strokeStyle = `rgba(100, 180, 255, ${0.3 + Math.sin(state.simTime + i) * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        
        if (direction > 0) {
            ctx.moveTo(x - 20 + offset, arrowY);
            ctx.lineTo(x + 20 + offset, arrowY);
            ctx.lineTo(x + 10 + offset, arrowY - 8);
            ctx.moveTo(x + 20 + offset, arrowY);
            ctx.lineTo(x + 10 + offset, arrowY + 8);
        } else {
            ctx.moveTo(x + 20 + offset, arrowY);
            ctx.lineTo(x - 20 + offset, arrowY);
            ctx.lineTo(x - 10 + offset, arrowY - 8);
            ctx.moveTo(x - 20 + offset, arrowY);
            ctx.lineTo(x - 10 + offset, arrowY + 8);
        }
        
        ctx.stroke();
    }
}

function updateMetrics() {
    if (!state.transportModel) {
        return { maxConc: 0, avgConc: 0, plumeArea: 0, diffusionRange: 0 };
    }
    
    const metrics = state.transportModel.getMetrics();
    
    const activeParticles = state.particles.filter(p => !p.settled).length;
    const settledParticles = state.particles.filter(p => p.settled).length;
    const depositionRate = settledParticles > 0 ? 
        (settledParticles * state.params.particleSize / 1e6) / Math.max(state.simTime, 1) : 0;
    
    UIManager.updateMetrics(metrics, {
        activeParticles,
        particleCount: state.particles.length,
        depositionRate
    });
    
    return metrics;
}

function computeConcentrationProfiles() {
    if (!state.transportModel) {
        return { vertical: [], horizontal: [], crossSection: [], boundary: {} };
    }
    return state.transportModel.getConcentrationProfiles(CONFIG.MINING_HEAD.x);
}

function render() {
    drawBackground();
    drawConcentrationGrid();
    drawSeabed();
    drawMiningHead();
    drawVelocityVectors();
    drawFlocSizeOverlay();
    drawParticles();
    drawCurrentArrows();
}

function gameLoop(timestamp) {
    if (!state.isRunning) return;
    
    if (!state.lastTime) state.lastTime = timestamp;
    const dt = Math.min((timestamp - state.lastTime) / 1000, 0.1);
    state.lastTime = timestamp;
    
    if (!state.isPaused) {
        state.simTime += dt;
        
        if (state.transportModel) {
            state.transportModel.step(dt);
        }
        
        spawnParticles();
        updateParticles(dt);
        
        updateMetrics();
    }
    
    UIManager.updateSimTime(state.simTime);
    
    render();
    
    requestAnimationFrame(gameLoop);
}

async function saveData() {
    const metrics = updateMetrics();
    const profiles = computeConcentrationProfiles();
    
    const data = {
        miningRate: state.params.miningRate,
        currentSpeed: state.params.currentSpeed,
        particleCount: state.particles.length,
        maxConcentration: metrics.maxConcentration,
        avgConcentration: metrics.avgConcentration,
        plumeArea: metrics.plumeArea,
        diffusionRange: metrics.diffusionRange,
        gridData: state.transportModel ? state.transportModel.getConcentrationGrid() : null,
        profiles: profiles
    };
    
    try {
        const result = await ApiClient.saveMiningData(data);
        if (result.success) {
            state.currentRunId = result.id;
            UIManager.showNotification('✅ 数据已保存', 'success');
        }
    } catch (err) {
        console.error('保存失败:', err);
        UIManager.showNotification('❌ 保存失败', 'error');
    }
}

async function takeSnapshot() {
    const profiles = computeConcentrationProfiles();
    
    if (!state.currentRunId) {
        const metrics = updateMetrics();
        const data = {
            miningRate: state.params.miningRate,
            currentSpeed: state.params.currentSpeed,
            particleCount: state.particles.length,
            maxConcentration: metrics.maxConcentration,
            avgConcentration: metrics.avgConcentration,
            plumeArea: metrics.plumeArea,
            diffusionRange: metrics.diffusionRange
        };
        
        try {
            const result = await ApiClient.saveMiningData(data);
            state.currentRunId = result.id;
        } catch (err) {
            UIManager.showNotification('❌ 快照失败', 'error');
            return;
        }
    }
    
    try {
        await ApiClient.saveSnapshot(
            state.currentRunId,
            state.transportModel ? state.transportModel.getConcentrationGrid() : null,
            profiles
        );
        UIManager.showNotification('📸 快照已保存', 'success');
    } catch (err) {
        UIManager.showNotification('❌ 快照保存失败', 'error');
    }
}

async function loadHistory() {
    try {
        const result = await ApiClient.getHistory(20);
        UIManager.renderHistory(
            document.getElementById('historyList'),
            result.data,
            async (id) => {
                if (!confirm('确定删除这条记录吗？')) return;
                await ApiClient.deleteHistory(id);
                loadHistory();
                UIManager.showNotification('✅ 已删除', 'success');
            }
        );
    } catch (err) {
        console.error('加载历史失败:', err);
    }
}

async function loadStats() {
    try {
        const stats = await ApiClient.getStats();
        UIManager.renderStats(document.getElementById('statsContent'), stats);
    } catch (err) {
        console.error('加载统计失败:', err);
    }
}

function openModal(id) {
    UIManager.openModal(id);
    if (id === 'historyModal') loadHistory();
    if (id === 'statsModal') loadStats();
}

function closeModal(id) {
    UIManager.closeModal(id);
}

window.closeModal = closeModal;

function bindEvents() {
    UIManager.bindControlEvents({
        onMiningRateChange: (value) => {
            state.params.miningRate = value;
            updateTransportParams();
        },
        onCurrentSpeedChange: (value) => {
            state.params.currentSpeed = value;
            updateTransportParams();
        },
        onCurrentDirectionChange: (value) => {
            state.params.currentDirection = value;
            updateTransportParams();
        },
        onParticleSizeChange: (value) => {
            state.params.particleSize = value;
        },
        onDiffusionCoeffChange: (value) => {
            state.params.diffusionCoeff = value;
        },
        onSettlingVelocityChange: (value) => {
            state.params.settlingVelocity = value;
        },
        onStart: () => {
            if (!state.isRunning) {
                state.isRunning = true;
                state.isPaused = false;
                state.lastTime = 0;
                requestAnimationFrame(gameLoop);
                UIManager.showNotification('▶ 模拟已开始 - 统一输运框架', 'info');
            }
        },
        onPause: () => {
            state.isPaused = !state.isPaused;
            document.getElementById('btn-pause').textContent = state.isPaused ? '▶ 继续' : '⏸ 暂停';
            UIManager.showNotification(state.isPaused ? '⏸ 已暂停' : '▶ 已继续', 'info');
        },
        onReset: () => {
            state.isRunning = false;
            state.isPaused = false;
            state.simTime = 0;
            state.particles = [];
            state.currentRunId = null;
            initTransportModel();
            document.getElementById('btn-pause').textContent = '⏸ 暂停';
            UIManager.updateSimTime(0);
            render();
            UIManager.showNotification('⟲ 已重置 - 输运模型已重新初始化', 'info');
        },
        onSave: saveData,
        onSnapshot: takeSnapshot,
        onHistory: () => openModal('historyModal'),
        onStats: () => openModal('statsModal'),
        onCloseModal: closeModal
    });
}

function resizeCanvas() {
    const container = canvas.parentElement;
    const rect = container.getBoundingClientRect();
    const aspectRatio = 5 / 3;
    let width = rect.width;
    let height = width / aspectRatio;
    
    if (height > rect.height) {
        height = rect.height;
        width = height * aspectRatio;
    }
    
    canvas.width = width;
    canvas.height = height;
    CONFIG.CELL_SIZE = Math.floor(Math.min(width / CONFIG.GRID_COLS, height / CONFIG.GRID_ROWS));
}

window.addEventListener('resize', () => {
    resizeCanvas();
    render();
});

function init() {
    initTransportModel();
    resizeCanvas();
    render();
    bindEvents();
    
    console.log('🌊 深海采矿羽流扩散模拟系统 - 工程化版本 v2.0.0');
    console.log('   - 统一输运框架 (矢量场 + 絮凝动力学 + 耦合求解器');
    console.log('   - Vite Code Splitting 已配置');
    console.log('   - API签名认证 (HMAC-SHA256)');
    console.log('   - Redis缓存 + 空间索引');
    console.log('📡 请确保后端服务运行在 http://localhost:3000');
}

init();
