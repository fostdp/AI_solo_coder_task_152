const TRANSPORT_CONFIG = {
    GRID_COLS: 100,
    GRID_ROWS: 60,
    CELL_SIZE: 10,
    DIFFUSION_HORIZONTAL: 0.5,
    DIFFUSION_VERTICAL: 0.1,
    FLOCCULATION: {
        COLLISION_EFFICIENCY: 0.45,
        BREAKUP_COEFF: 0.08,
        FRACTAL_DIMENSION: 2.3,
        MAX_FLOC_SIZE: 500,
        MIN_FLOC_SIZE: 10
    },
    SETTLING: {
        STOKES_COEFF: 2.15e-5,
        RICHARDSON_ZAKI_N: 4.65,
        DENSITY_CORRECTION: 1.65
    },
    ADVECTION: {
        SHEAR_PROFILE_EXP: 0.14,
        TURBULENCE_INTENSITY: 0.08,
        EKMAN_DEPTH: 50
    },
    SOURCE: {
        EMISSION_RATE_COEFF: 0.002,
        INITIAL_BUOYANCY: 0.08,
        JET_SPREAD_ANGLE: 0.4
    }
};

class VelocityField {
    constructor(cols, rows) {
        this.cols = cols;
        this.rows = rows;
        this.u = Array(rows).fill(null).map(() => Array(cols).fill(0));
        this.v = Array(rows).fill(null).map(() => Array(cols).fill(0));
        this.baseSpeed = 0;
        this.direction = 1;
        this.time = 0;
    }

    setBaseFlow(speed, direction = 'right') {
        this.baseSpeed = speed;
        this.direction = direction === 'left' ? -1 : (direction === 'both' ? 0 : 1);
    }

    update(dt, simTime) {
        this.time = simTime;
        const shearExp = TRANSPORT_CONFIG.ADVECTION.SHEAR_PROFILE_EXP;
        const turbIntensity = TRANSPORT_CONFIG.ADVECTION.TURBULENCE_INTENSITY;

        for (let i = 0; i < this.rows; i++) {
            const zNorm = i / this.rows;
            const shearFactor = Math.pow(1.0 - zNorm, shearExp);

            for (let j = 0; j < this.cols; j++) {
                let baseU = this.baseSpeed * shearFactor;
                if (this.direction === 0) {
                    baseU *= Math.sin(simTime * 0.3);
                } else {
                    baseU *= this.direction;
                }

                const turbU = (Math.random() - 0.5) * turbIntensity * this.baseSpeed;
                const turbV = (Math.random() - 0.5) * turbIntensity * this.baseSpeed * 0.3;

                const xWave = Math.sin(simTime * 0.8 + j * 0.2 + zNorm * 3) * 0.15;
                const vInternalWave = Math.cos(simTime * 0.6 + j * 0.15) * 0.05 * Math.sin(zNorm * Math.PI);

                this.u[i][j] = baseU + turbU + xWave * this.baseSpeed;
                this.v[i][j] = turbV + vInternalWave * this.baseSpeed;
            }
        }
    }

    getVelocity(i, j) {
        const ci = Math.max(0, Math.min(this.rows - 1, Math.floor(i)));
        const cj = Math.max(0, Math.min(this.cols - 1, Math.floor(j)));
        return { u: this.u[ci][cj], v: this.v[ci][cj] };
    }
}

class FlocculationModel {
    constructor(cols, rows) {
        this.cols = cols;
        this.rows = rows;
        this.flocSize = Array(rows).fill(null).map(() => Array(cols).fill(50));
        this.flocNumber = Array(rows).fill(null).map(() => Array(cols).fill(1000));
        this.effectiveDiffusivity = Array(rows).fill(null).map(() => Array(cols).fill(0.5));
    }

    getSettlingVelocity(conc, flocSize, particleDiameter = 50e-6) {
        const cfg = TRANSPORT_CONFIG.FLOCCULATION;
        const cfgS = TRANSPORT_CONFIG.SETTLING;

        const stokesVel = cfgS.STOKES_COEFF * particleDiameter * particleDiameter;
        const sizeRatio = flocSize / particleDiameter;
        const fractalCorr = Math.pow(sizeRatio, cfg.FRACTAL_DIMENSION - 2);
        const baseVel = stokesVel * sizeRatio * fractalCorr * cfgS.DENSITY_CORRECTION;

        const phi = Math.min(conc * 0.8, 0.7);
        const hindrance = Math.pow(1.0 - phi, cfgS.RICHARDSON_ZAKI_N);

        return baseVel * hindrance * 100;
    }

    update(concentrationGrid, dt) {
        const cfg = TRANSPORT_CONFIG.FLOCCULATION;
        const collisionFreq = cfg.COLLISION_EFFICIENCY * Math.PI;
        const breakupCoeff = cfg.BREAKUP_COEFF;

        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                const C = concentrationGrid[i][j];
                if (C < 0.001) {
                    this.flocSize[i][j] = 50;
                    this.flocNumber[i][j] = 1000;
                    continue;
                }

                const d0 = 50;
                const concFactor = C / (1 + C * 2);
                const growthRate = collisionFreq * concFactor * d0;
                const decayRate = breakupCoeff * (this.flocSize[i][j] / d0 - 1);

                this.flocSize[i][j] += dt * (growthRate - decayRate);
                this.flocSize[i][j] = Math.max(cfg.MIN_FLOC_SIZE, Math.min(cfg.MAX_FLOC_SIZE, this.flocSize[i][j]));

                this.flocNumber[i][j] = 1e6 * Math.exp(-C * 3) / (this.flocSize[i][j] / d0);

                const peclet = C * 10;
                this.effectiveDiffusivity[i][j] = 0.5 * (1 + peclet / (1 + peclet));
            }
        }
    }

    getFlocSize(i, j) {
        const ci = Math.max(0, Math.min(this.rows - 1, i));
        const cj = Math.max(0, Math.min(this.cols - 1, j));
        return this.flocSize[ci][cj];
    }

    getEffectiveDiffusivity(i, j) {
        const ci = Math.max(0, Math.min(this.rows - 1, i));
        const cj = Math.max(0, Math.min(this.cols - 1, j));
        return this.effectiveDiffusivity[ci][cj];
    }
}

class AdvectionDiffusionSolver {
    constructor(cols, rows, cellSize) {
        this.cols = cols;
        this.rows = rows;
        this.cellSize = cellSize;
        this.C = Array(rows).fill(null).map(() => Array(cols).fill(0));
        this.C_new = Array(rows).fill(null).map(() => Array(cols).fill(0));
        this.source = Array(rows).fill(null).map(() => Array(cols).fill(0));
    }

    setSource(sourceX, sourceY, rate, simTime) {
        const cfg = TRANSPORT_CONFIG.SOURCE;
        const sx = Math.floor(sourceX / this.cellSize);
        const sy = Math.floor(sourceY / this.cellSize);
        const spread = Math.floor(3 + rate * 0.02);

        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                this.source[i][j] = 0;
            }
        }

        const emission = rate * cfg.EMISSION_RATE_COEFF;
        for (let di = -spread; di <= spread; di++) {
            for (let dj = -spread; dj <= spread; dj++) {
                const dist = Math.sqrt(di * di + dj * dj) / spread;
                if (dist <= 1) {
                    const i = sy + di;
                    const j = sx + dj;
                    if (i >= 0 && i < this.rows && j >= 0 && j < this.cols) {
                        const radial = Math.cos(dist * Math.PI / 2);
                        const buoyancy = cfg.INITIAL_BUOYANCY * (1 - dist) * Math.sin(simTime * 3);
                        this.source[i][j] = emission * radial * (0.7 + buoyancy);
                    }
                }
            }
        }
    }

    advect(velocityField, dt) {
        const h = this.cellSize;
        const dtOverH = dt / h * 15;

        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                const { u, v } = velocityField.getVelocity(i, j);
                
                const x = j - u * dtOverH;
                const y = i - v * dtOverH * 0.5;

                const x0 = Math.floor(x);
                const y0 = Math.floor(y);
                const x1 = x0 + 1;
                const y1 = y0 + 1;

                const fx = x - x0;
                const fy = y - y0;

                const clampedX0 = Math.max(0, Math.min(this.cols - 1, x0));
                const clampedX1 = Math.max(0, Math.min(this.cols - 1, x1));
                const clampedY0 = Math.max(0, Math.min(this.rows - 1, y0));
                const clampedY1 = Math.max(0, Math.min(this.rows - 1, y1));

                const c00 = this.C[clampedY0][clampedX0];
                const c01 = this.C[clampedY1][clampedX0];
                const c10 = this.C[clampedY0][clampedX1];
                const c11 = this.C[clampedY1][clampedX1];

                this.C_new[i][j] = (1 - fy) * ((1 - fx) * c00 + fx * c10) +
                                   fy * ((1 - fx) * c01 + fx * c11);
            }
        }

        [this.C, this.C_new] = [this.C_new, this.C];
    }

    diffuse(flocModel, dt) {
        const cfg = TRANSPORT_CONFIG;
        const h = this.cellSize;
        const dtOverH2 = dt / (h * h) * 5;

        for (let i = 1; i < this.rows - 1; i++) {
            for (let j = 1; j < this.cols - 1; j++) {
                const Deff = flocModel.getEffectiveDiffusivity(i, j);
                const Dh = Deff * cfg.DIFFUSION_HORIZONTAL * 2;
                const Dv = Deff * cfg.DIFFUSION_VERTICAL * 2;

                const laplacianH = Dh * (this.C[i][j-1] + this.C[i][j+1] - 2 * this.C[i][j]);
                const laplacianV = Dv * (this.C[i-1][j] + this.C[i+1][j] - 2 * this.C[i][j]);

                this.C_new[i][j] = this.C[i][j] + dtOverH2 * (laplacianH + laplacianV);
            }
        }

        for (let j = 0; j < this.cols; j++) {
            this.C_new[0][j] = this.C[0][j];
            this.C_new[this.rows - 1][j] = this.C[this.rows - 1][j];
        }
        for (let i = 0; i < this.rows; i++) {
            this.C_new[i][0] = this.C[i][0];
            this.C_new[i][this.cols - 1] = this.C[i][this.cols - 1];
        }

        [this.C, this.C_new] = [this.C_new, this.C];
    }

    settle(flocModel, dt) {
        const h = this.cellSize;
        const seabedY = this.rows - 10;

        for (let j = 0; j < this.cols; j++) {
            for (let i = this.rows - 2; i >= 1; i--) {
                const C = this.C[i][j];
                if (C < 0.001) continue;

                const flocSize = flocModel.getFlocSize(i, j);
                const Ws = flocModel.getSettlingVelocity(C, flocSize);
                const CFL = Ws * dt / h;

                if (CFL > 0) {
                    const amount = C * Math.min(CFL, 0.9);
                    this.C[i][j] -= amount;

                    if (i >= seabedY) {
                        this.C[i][j] += amount * 0.7;
                        this.C[i][j] = Math.min(1.0, this.C[i][j]);
                    } else {
                        const below = i + 1;
                        this.C[below][j] += amount;
                        this.C[below][j] = Math.min(1.0, this.C[below][j]);
                    }
                }
            }
        }
    }

    addSource(dt) {
        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                this.C[i][j] += this.source[i][j] * dt;
                this.C[i][j] = Math.min(1.0, this.C[i][j]);
            }
        }
    }

    decay(rate = 0.998) {
        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                this.C[i][j] *= rate;
            }
        }
    }

    step(velocityField, flocModel, dt) {
        this.advect(velocityField, dt);
        this.diffuse(flocModel, dt);
        this.settle(flocModel, dt);
        this.addSource(dt);
        this.decay();
    }

    getConcentration() {
        return this.C;
    }
}

class PlumeTransportModel {
    constructor(cols, rows, cellSize) {
        this.cols = cols;
        this.rows = rows;
        this.cellSize = cellSize;

        this.velocityField = new VelocityField(cols, rows);
        this.flocModel = new FlocculationModel(cols, rows);
        this.solver = new AdvectionDiffusionSolver(cols, rows, cellSize);

        this.sourceX = cols * cellSize / 2;
        this.sourceY = (rows - 15) * cellSize;
        this.miningRate = 50;
        this.currentTime = 0;
    }

    setMiningRate(rate) {
        this.miningRate = rate;
    }

    setCurrentFlow(speed, direction) {
        this.velocityField.setBaseFlow(speed, direction);
    }

    step(dt) {
        this.currentTime += dt;

        this.velocityField.update(dt, this.currentTime);

        this.solver.setSource(this.sourceX, this.sourceY, this.miningRate, this.currentTime);

        this.flocModel.update(this.solver.getConcentration(), dt);

        this.solver.step(this.velocityField, this.flocModel, dt);
    }

    getConcentrationGrid() {
        return this.solver.getConcentration();
    }

    getFlocSizeGrid() {
        return this.flocModel.flocSize;
    }

    getVelocityField() {
        return this.velocityField;
    }

    getPlumeBoundary(threshold = 0.005) {
        const C = this.solver.C;
        let left = this.cols, right = 0, top = this.rows, bottom = 0;
        let found = false;

        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                if (C[i][j] > threshold) {
                    found = true;
                    left = Math.min(left, j);
                    right = Math.max(right, j);
                    top = Math.min(top, i);
                    bottom = Math.max(bottom, i);
                }
            }
        }

        return {
            found,
            left: found ? left : -1,
            right: found ? right : -1,
            top: found ? top : -1,
            bottom: found ? bottom : -1,
            width: found ? (right - left + 1) * this.cellSize / 100 : 0,
            height: found ? (bottom - top + 1) * this.cellSize / 100 : 0,
            area: found ? (right - left + 1) * (bottom - top + 1) * this.cellSize * this.cellSize / 10000 : 0
        };
    }

    getConcentrationProfiles(sourceCol = 50) {
        const C = this.solver.getConcentration();
        const seabedRow = this.rows - 10;

        const vertical = [];
        const startCol = Math.max(0, sourceCol - 5);
        const endCol = Math.min(this.cols - 1, sourceCol + 5);
        for (let i = 0; i < this.rows; i++) {
            let sum = 0, count = 0;
            for (let j = startCol; j <= endCol; j++) {
                sum += C[i][j];
                count++;
            }
            vertical.push(count > 0 ? sum / count : 0);
        }

        const horizontal = [];
        const sampleRow = Math.max(0, seabedRow - 3);
        for (let j = 0; j < this.cols; j++) {
            let sum = 0, count = 0;
            for (let i = sampleRow; i <= seabedRow; i++) {
                sum += C[i][j];
                count++;
            }
            horizontal.push(count > 0 ? sum / count : 0);
        }

        const crossSection = [];
        for (let j = 0; j < this.cols; j++) {
            const vals = [];
            for (let i = 0; i < this.rows; i++) {
                if (C[i][j] > 0.01) vals.push(C[i][j]);
            }
            crossSection.push({
                avg: vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0,
                max: vals.length > 0 ? Math.max(...vals) : 0,
                depth: vals.length
            });
        }

        const boundary = this.getPlumeBoundary(0.05);

        return { vertical, horizontal, crossSection, boundary };
    }

    getMetrics() {
        const C = this.solver.getConcentration();
        let maxConc = 0, totalConc = 0, concCount = 0;

        for (let i = 0; i < this.rows; i++) {
            for (let j = 0; j < this.cols; j++) {
                if (C[i][j] > 0.01) {
                    maxConc = Math.max(maxConc, C[i][j]);
                    totalConc += C[i][j];
                    concCount++;
                }
            }
        }

        const boundary = this.getPlumeBoundary(0.05);
        const avgConc = concCount > 0 ? totalConc / concCount : 0;

        return {
            maxConcentration: maxConc,
            avgConcentration: avgConc,
            plumeArea: boundary.area,
            diffusionRange: Math.sqrt(boundary.width * boundary.width + boundary.height * boundary.height),
            activeCells: concCount
        };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        TRANSPORT_CONFIG,
        VelocityField,
        FlocculationModel,
        AdvectionDiffusionSolver,
        PlumeTransportModel
    };
}
