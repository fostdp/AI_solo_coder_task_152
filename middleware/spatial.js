class SpatialIndex {
  constructor(maxEntries = 9) {
    this.maxEntries = maxEntries;
    this.minEntries = Math.floor(maxEntries / 2);
    this.root = this.createNode(true);
    this.totalEntries = 0;
  }

  createNode(isLeaf = false) {
    return {
      isLeaf,
      entries: [],
      children: [],
      boundingBox: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    };
  }

  calculateBoundingBox(entries) {
    return entries.reduce((bbox, entry) => ({
      minX: Math.min(bbox.minX, entry.minX),
      minY: Math.min(bbox.minY, entry.minY),
      maxX: Math.max(bbox.maxX, entry.maxX),
      maxY: Math.max(bbox.maxY, entry.maxY)
    }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  }

  insert(id, minX, minY, maxX, maxY, data = null) {
    const entry = { id, minX, minY, maxX, maxY, data };
    this.root = this.insertEntry(this.root, entry);
    this.totalEntries++;
    
    if (this.root.entries.length > this.maxEntries) {
      const splitResult = this.splitNode(this.root);
      const newRoot = this.createNode(false);
      newRoot.children.push(splitResult.left, splitResult.right);
      newRoot.boundingBox = this.calculateBoundingBox([
        splitResult.left.boundingBox,
        splitResult.right.boundingBox
      ]);
      this.root = newRoot;
    }
    
    return entry;
  }

  insertEntry(node, entry) {
    if (node.isLeaf) {
      node.entries.push(entry);
      node.boundingBox = this.calculateBoundingBox(node.entries);
      return node;
    }
    
    let bestChild = null;
    let bestAreaIncrease = Infinity;
    
    for (const child of node.children) {
      const enlargedBBox = {
        minX: Math.min(child.boundingBox.minX, entry.minX),
        minY: Math.min(child.boundingBox.minY, entry.minY),
        maxX: Math.max(child.boundingBox.maxX, entry.maxX),
        maxY: Math.max(child.boundingBox.maxY, entry.maxY)
      };
      
      const originalArea = this.calculateArea(child.boundingBox);
      const enlargedArea = this.calculateArea(enlargedBBox);
      const areaIncrease = enlargedArea - originalArea;
      
      if (areaIncrease < bestAreaIncrease) {
        bestAreaIncrease = areaIncrease;
        bestChild = child;
      }
    }
    
    if (bestChild) {
      this.insertEntry(bestChild, entry);
      node.boundingBox = this.calculateBoundingBox(node.children.map(c => c.boundingBox));
      
      if (bestChild.entries.length > this.maxEntries) {
        const splitResult = this.splitNode(bestChild);
        const index = node.children.indexOf(bestChild);
        node.children.splice(index, 1, splitResult.left, splitResult.right);
        node.boundingBox = this.calculateBoundingBox(node.children.map(c => c.boundingBox));
      }
    }
    
    return node;
  }

  splitNode(node) {
    const entries = node.entries;
    const sorted = [...entries].sort((a, b) => {
      const centerA = (a.minX + a.maxX) / 2;
      const centerB = (b.minX + b.maxX) / 2;
      return centerA - centerB;
    });
    
    const mid = Math.ceil(sorted.length / 2);
    const leftEntries = sorted.slice(0, mid);
    const rightEntries = sorted.slice(mid);
    
    const left = this.createNode(node.isLeaf);
    left.entries = leftEntries;
    left.boundingBox = this.calculateBoundingBox(leftEntries);
    
    const right = this.createNode(node.isLeaf);
    right.entries = rightEntries;
    right.boundingBox = this.calculateBoundingBox(rightEntries);
    
    return { left, right };
  }

  calculateArea(bbox) {
    return (bbox.maxX - bbox.minX) * (bbox.maxY - bbox.minY);
  }

  query(minX, minY, maxX, maxY) {
    const results = [];
    this.queryNode(this.root, { minX, minY, maxX, maxY }, results);
    return results;
  }

  queryNode(node, queryBBox, results) {
    if (!this.intersects(node.boundingBox, queryBBox)) {
      return;
    }
    
    if (node.isLeaf) {
      for (const entry of node.entries) {
        if (this.intersects(entry, queryBBox)) {
          results.push(entry);
        }
      }
    } else {
      for (const child of node.children) {
        this.queryNode(child, queryBBox, results);
      }
    }
  }

  intersects(a, b) {
    return a.minX <= b.maxX && a.maxX >= b.minX &&
           a.minY <= b.maxY && a.maxY >= b.minY;
  }

  delete(id) {
    const deleted = this.deleteEntry(this.root, id);
    if (deleted) this.totalEntries--;
    return deleted;
  }

  deleteEntry(node, id) {
    if (node.isLeaf) {
      const index = node.entries.findIndex(e => e.id === id);
      if (index !== -1) {
        const deleted = node.entries.splice(index, 1)[0];
        node.boundingBox = this.calculateBoundingBox(node.entries);
        return deleted;
      }
      return null;
    }
    
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (this.intersects(child.boundingBox, { minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity })) {
        const deleted = this.deleteEntry(child, id);
        if (deleted) {
          node.boundingBox = this.calculateBoundingBox(node.children.map(c => c.boundingBox));
          return deleted;
        }
      }
    }
    return null;
  }

  getStats() {
    return {
      totalEntries: this.totalEntries,
      height: this.getHeight(this.root)
    };
  }

  getHeight(node) {
    if (node.isLeaf) return 1;
    return 1 + Math.max(...node.children.map(c => this.getHeight(c)));
  }

  clear() {
    this.root = this.createNode(true);
    this.totalEntries = 0;
  }
}

class PlumeSpatialIndex extends SpatialIndex {
  constructor() {
    super(12);
    this.gridSize = 10;
  }

  indexConcentration(paramId, gridData, cellSize = 10) {
    this.clear();
    
    if (!gridData || !Array.isArray(gridData) || gridData.length === 0) return;
    
    const rows = gridData.length;
    const cols = gridData[0].length;
    const threshold = 0.01;
    let indexedCount = 0;
    
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const conc = gridData[i][j];
        if (conc > threshold) {
          const minX = j * cellSize;
          const minY = i * cellSize;
          const maxX = (j + 1) * cellSize;
          const maxY = (i + 1) * cellSize;
          
          this.insert(
            `${paramId}_${i}_${j}`,
            minX, minY, maxX, maxY,
            { concentration: conc, row: i, col: j, paramId }
          );
          indexedCount++;
        }
      }
    }
    
    return indexedCount;
  }

  queryRegion(paramId, minX, maxX, minY, maxY) {
    const prefix = `${paramId}_`;
    return this.query(minX, minY, maxX, maxY)
      .filter(e => e.id.startsWith(prefix))
      .map(e => ({
        id: e.id,
        x: (e.minX + e.maxX) / 2,
        y: (e.minY + e.maxY) / 2,
        concentration: e.data.concentration,
        row: e.data.row,
        col: e.data.col
      }))
      .sort((a, b) => b.concentration - a.concentration);
  }

  getMaxConcentrationRegion(paramId, regionSize = 5) {
    const prefix = `${paramId}_`;
    const entries = this.query(-Infinity, -Infinity, Infinity, Infinity)
      .filter(e => e.id.startsWith(prefix));
    
    if (entries.length === 0) return null;
    
    const grid = {};
    for (const entry of entries) {
      const { row, col, concentration } = entry.data;
      if (!grid[row]) grid[row] = {};
      grid[row][col] = concentration;
    }
    
    let maxAvg = 0;
    let maxRegion = null;
    
    for (const row of Object.keys(grid)) {
      for (const col of Object.keys(grid[row])) {
        let sum = 0;
        let count = 0;
        
        for (let di = -regionSize; di <= regionSize; di++) {
          for (let dj = -regionSize; dj <= regionSize; dj++) {
            const r = parseInt(row) + di;
            const c = parseInt(col) + dj;
            if (grid[r] && grid[r][c]) {
              sum += grid[r][c];
              count++;
            }
          }
        }
        
        const avg = count > 0 ? sum / count : 0;
        if (avg > maxAvg) {
          maxAvg = avg;
          maxRegion = {
            centerRow: parseInt(row),
            centerCol: parseInt(col),
            averageConcentration: avg,
            sampleCount: count
          };
        }
      }
    }
    
    return maxRegion;
  }
}

module.exports = {
  SpatialIndex,
  PlumeSpatialIndex
};
