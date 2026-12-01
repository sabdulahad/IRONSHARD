import type { DestructibleStructure, ModularCell, Vec3 } from './types.ts';

export function buildModularCells(cols: number, rows: number, totalMaxHp: number): ModularCell[] {
  const count = Math.max(1, cols * rows);
  const cellMaxHp = Math.max(25, Math.round(totalMaxHp / count));
  const cells: ModularCell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      cells.push({
        index: row * cols + col,
        col,
        row,
        hp: cellMaxHp,
        maxHp: cellMaxHp,
        deformLevel: 0,
        breached: false,
        dentDepth: 0,
        dentOffsetX: 0,
        dentOffsetY: 0,
      });
    }
  }
  return cells;
}

export function getCellWorldBounds(
  struct: DestructibleStructure,
  cell: ModularCell
): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } {
  const spanAlongX = struct.width >= struct.depth;
  const colW = (spanAlongX ? struct.width : struct.depth) / struct.cols;
  const rowH = struct.height / struct.rows;

  const minY = struct.y + cell.row * rowH;
  const maxY = minY + rowH;

  if (spanAlongX) {
    const startX = struct.x - struct.width * 0.5;
    const minX = startX + cell.col * colW;
    const maxX = minX + colW;
    return {
      minX,
      maxX,
      minY,
      maxY,
      minZ: struct.z - struct.depth * 0.5,
      maxZ: struct.z + struct.depth * 0.5,
    };
  } else {
    const startZ = struct.z - struct.depth * 0.5;
    const minZ = startZ + cell.col * colW;
    const maxZ = minZ + colW;
    return {
      minX: struct.x - struct.width * 0.5,
      maxX: struct.x + struct.width * 0.5,
      minY,
      maxY,
      minZ,
      maxZ,
    };
  }
}

export function mapHitPointToCell(struct: DestructibleStructure, hitPoint: Vec3): ModularCell | null {
  if (struct.cells.length === 0) return null;
  if (struct.cols === 1 && struct.rows === 1) {
    return struct.cells[0].breached ? null : struct.cells[0];
  }

  const spanAlongX = struct.width >= struct.depth;
  const normRow = Math.max(0, Math.min(0.999, (hitPoint.y - struct.y) / Math.max(0.1, struct.height)));
  const row = Math.floor(normRow * struct.rows);

  const axisCoord = spanAlongX
    ? (hitPoint.x - (struct.x - struct.width * 0.5)) / Math.max(0.1, struct.width)
    : (hitPoint.z - (struct.z - struct.depth * 0.5)) / Math.max(0.1, struct.depth);
  const normCol = Math.max(0, Math.min(0.999, axisCoord));
  const col = Math.floor(normCol * struct.cols);

  const cell = struct.cells[row * struct.cols + col];
  return cell ?? null;
}

export function applyDamageToModularCell(
  struct: DestructibleStructure,
  cellIndex: number,
  damage: number,
  impactPoint?: Vec3
): {
  cell: ModularCell;
  newlyBreached: boolean;
  structureDestroyed: boolean;
} | null {
  const cell = struct.cells[cellIndex];
  if (!cell || cell.breached) return null;

  cell.hp = Math.max(0, cell.hp - damage);
  const ratio = cell.hp / cell.maxHp;

  let newlyBreached = false;
  if (cell.hp <= 0) {
    cell.breached = true;
    cell.deformLevel = 3;
    cell.dentDepth = 0.42;
    newlyBreached = true;
  } else if (ratio <= 0.4) {
    cell.deformLevel = 2;
    cell.dentDepth = 0.28;
  } else if (ratio <= 0.8) {
    cell.deformLevel = 1;
    cell.dentDepth = 0.14;
  }

  if (impactPoint) {
    cell.dentOffsetX = Math.max(-0.25, Math.min(0.25, impactPoint.x - struct.x));
    cell.dentOffsetY = Math.max(-0.25, Math.min(0.25, impactPoint.y - (struct.y + struct.height * 0.5)));
  }

  // Recompute aggregate structure HP and collapse state
  let remainingHp = 0;
  let breachedCount = 0;
  for (const c of struct.cells) {
    remainingHp += c.hp;
    if (c.breached) breachedCount += 1;
  }
  struct.hp = remainingHp;

  // Structure collapses completely if all cells breached OR >= 75% of cells breached on multi-cell structures
  const collapseThreshold = struct.cells.length > 2 ? Math.ceil(struct.cells.length * 0.75) : struct.cells.length;
  const structureDestroyed = breachedCount >= collapseThreshold || remainingHp <= 0;
  if (structureDestroyed) {
    struct.destroyed = true;
    struct.hp = 0;
    for (const c of struct.cells) {
      c.hp = 0;
      c.breached = true;
      c.deformLevel = 3;
    }
  }

  return { cell, newlyBreached, structureDestroyed };
}

export function isColumnWalkableBreach(struct: DestructibleStructure, x: number, z: number): boolean {
  if (struct.destroyed) return true;
  if (struct.cols <= 1) return false;
  const spanAlongX = struct.width >= struct.depth;
  const normCol = spanAlongX
    ? (x - (struct.x - struct.width * 0.5)) / Math.max(0.1, struct.width)
    : (z - (struct.z - struct.depth * 0.5)) / Math.max(0.1, struct.depth);
  if (normCol < 0 || normCol >= 1) return true;
  const col = Math.floor(normCol * struct.cols);
  for (let row = 0; row < struct.rows; row++) {
    const cell = struct.cells[row * struct.cols + col];
    if (cell && !cell.breached) return false;
  }
  return true;
}
