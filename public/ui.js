const UIManager = {
    notifications: [],

    showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        const colors = {
            success: 'linear-gradient(135deg, #43a047, #2e7d32)',
            error: 'linear-gradient(135deg, #e53935, #b71c1c)',
            info: 'linear-gradient(135deg, #1e88e5, #1565c0)',
            warning: 'linear-gradient(135deg, #fb8c00, #e65100)'
        };
        
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 15px 25px;
            border-radius: 10px;
            font-size: 14px;
            z-index: 2000;
            animation: slideIn 0.3s ease;
            background: ${colors[type] || colors.info};
            color: white;
            box-shadow: 0 4px 15px rgba(0, 0, 0, 0.3);
        `;
        notification.textContent = message;
        document.body.appendChild(notification);
        
        this.notifications.push(notification);
        
        setTimeout(() => {
            notification.style.animation = 'slideOut 0.3s ease forwards';
            setTimeout(() => {
                notification.remove();
                const idx = this.notifications.indexOf(notification);
                if (idx > -1) this.notifications.splice(idx, 1);
            }, 300);
        }, 3000);
    },

    openModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.classList.remove('hidden');
    },

    closeModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.classList.add('hidden');
    },

    renderHistory(container, items, onDelete) {
        if (!items || items.length === 0) {
            container.innerHTML = '<p style="text-align:center;color:#90caf9;padding:20px;">暂无历史数据</p>';
            return;
        }
        
        container.innerHTML = items.map(item => `
            <div class="history-item">
                <div class="history-item-header">
                    <span class="history-item-time">${new Date(item.timestamp).toLocaleString('zh-CN')}</span>
                    <button class="history-item-delete" data-id="${item.id}">删除</button>
                </div>
                <div class="history-item-data">
                    <span>采矿速率: <strong>${item.mining_rate} kg/s</strong></span>
                    <span>底流速度: <strong>${item.current_speed} cm/s</strong></span>
                    <span>颗粒数: <strong>${item.particle_count}</strong></span>
                    <span>最大浓度: <strong>${item.max_concentration.toFixed(4)} kg/m³</strong></span>
                    <span>平均浓度: <strong>${item.avg_concentration.toFixed(4)} kg/m³</strong></span>
                    <span>羽流面积: <strong>${item.plume_area.toFixed(1)} m²</strong></span>
                    ${item.diffusion_range !== undefined ? `<span>扩散范围: <strong>${item.diffusion_range.toFixed(1)} m</strong></span>` : ''}
                </div>
            </div>
        `).join('');
        
        container.querySelectorAll('.history-item-delete').forEach(btn => {
            btn.addEventListener('click', () => {
                if (onDelete) onDelete(parseInt(btn.dataset.id));
            });
        });
    },

    renderStats(container, stats) {
        container.innerHTML = `
            <div class="stats-card">
                <h3>总运行次数</h3>
                <div class="stats-card-value">${stats.totalRuns}</div>
            </div>
            <div class="stats-card">
                <h3>平均采矿速率</h3>
                <div class="stats-card-value">${stats.avgMiningRate?.toFixed(1) || 0} kg/s</div>
            </div>
            <div class="stats-card">
                <h3>平均底流速度</h3>
                <div class="stats-card-value">${stats.avgCurrentSpeed?.toFixed(1) || 0} cm/s</div>
            </div>
            <div class="stats-card">
                <h3>最大羽流面积</h3>
                <div class="stats-card-value">${stats.maxPlumeArea?.toFixed(1) || 0} m²</div>
            </div>
            <div class="stats-card">
                <h3>平均扩散范围</h3>
                <div class="stats-card-value">${stats.avgDiffusionRange?.toFixed(1) || 0} m</div>
            </div>
            <div class="stats-card stats-recent">
                <h3>最近运行记录</h3>
                ${stats.recent?.map(item => `
                    <div style="padding:10px 0;border-bottom:1px solid #3949ab40;font-size:13px;">
                        <div style="color:#90caf9;margin-bottom:5px;">${new Date(item.timestamp).toLocaleString('zh-CN')}</div>
                        <div style="display:flex;gap:20px;flex-wrap:wrap;">
                            <span>速率: ${item.mining_rate} kg/s</span>
                            <span>底流: ${item.current_speed} cm/s</span>
                            <span>颗粒: ${item.particle_count}</span>
                            <span>浓度: ${item.max_concentration?.toFixed(4) || 0} kg/m³</span>
                        </div>
                    </div>
                `).join('') || '<p style="color:#90caf9;">暂无记录</p>'}
            </div>
        `;
    },

    updateMetrics(metrics, particleStats) {
        document.getElementById('maxConc').textContent = metrics.maxConcentration.toFixed(4);
        document.getElementById('avgConc').textContent = metrics.avgConcentration.toFixed(4);
        document.getElementById('plumeArea').textContent = metrics.plumeArea.toFixed(1);
        document.getElementById('diffusionRange').textContent = metrics.diffusionRange.toFixed(1);
        
        if (particleStats) {
            document.getElementById('depositionRate').textContent = particleStats.depositionRate.toFixed(4);
            document.getElementById('activeParticles').textContent = particleStats.activeParticles;
            document.getElementById('particleCount').textContent = particleStats.particleCount;
        }
    },

    updateSimTime(time) {
        document.getElementById('simTime').textContent = `模拟时间: ${time.toFixed(1)}s`;
    },

    bindControlEvents(handlers) {
        if (handlers.onMiningRateChange) {
            document.getElementById('miningRate').addEventListener('input', (e) => {
                document.getElementById('miningRateValue').textContent = e.target.value;
                handlers.onMiningRateChange(parseFloat(e.target.value));
            });
        }
        
        if (handlers.onCurrentSpeedChange) {
            document.getElementById('currentSpeed').addEventListener('input', (e) => {
                document.getElementById('currentSpeedValue').textContent = e.target.value;
                handlers.onCurrentSpeedChange(parseFloat(e.target.value));
            });
        }
        
        if (handlers.onCurrentDirectionChange) {
            document.getElementById('currentDirection').addEventListener('change', (e) => {
                handlers.onCurrentDirectionChange(e.target.value);
            });
        }
        
        if (handlers.onParticleSizeChange) {
            document.getElementById('particleSize').addEventListener('input', (e) => {
                document.getElementById('particleSizeValue').textContent = e.target.value;
                handlers.onParticleSizeChange(parseFloat(e.target.value));
            });
        }
        
        if (handlers.onDiffusionCoeffChange) {
            document.getElementById('diffusionCoeff').addEventListener('input', (e) => {
                document.getElementById('diffusionCoeffValue').textContent = e.target.value;
                handlers.onDiffusionCoeffChange(parseFloat(e.target.value));
            });
        }
        
        if (handlers.onSettlingVelocityChange) {
            document.getElementById('settlingVelocity').addEventListener('input', (e) => {
                document.getElementById('settlingVelocityValue').textContent = e.target.value;
                handlers.onSettlingVelocityChange(parseFloat(e.target.value));
            });
        }

        if (handlers.onStart) document.getElementById('btn-start').addEventListener('click', handlers.onStart);
        if (handlers.onPause) document.getElementById('btn-pause').addEventListener('click', handlers.onPause);
        if (handlers.onReset) document.getElementById('btn-reset').addEventListener('click', handlers.onReset);
        if (handlers.onSave) document.getElementById('btn-save').addEventListener('click', handlers.onSave);
        if (handlers.onSnapshot) document.getElementById('btn-snapshot').addEventListener('click', handlers.onSnapshot);
        if (handlers.onHistory) document.getElementById('btn-history').addEventListener('click', handlers.onHistory);
        if (handlers.onStats) document.getElementById('btn-stats').addEventListener('click', handlers.onStats);

        document.querySelectorAll('.modal').forEach(modal => {
            modal.addEventListener('click', (e) => {
                if (e.target === modal && handlers.onCloseModal) {
                    handlers.onCloseModal(modal.id);
                }
            });
        });
    }
};

if (typeof window !== 'undefined') {
    window.UIManager = UIManager;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = UIManager;
}
