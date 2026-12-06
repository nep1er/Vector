import type { TaskNode } from '../types';

const PADDING = 40;
const ROW_STEP = 48;
const FORK_STEP = 56;
const FORK_WIDTH = 40;
const CORNER_RADIUS = 14;

interface ProjectBranch {
  task: TaskNode;
  parent: ProjectBranch | null;
  x: number;
  y: number;
  forkX: number;
  endX: number;
  labelWidth: number;
}

function makeBranch(task: TaskNode, parent: ProjectBranch | null, forkX: number): ProjectBranch {
  const x = parent ? forkX + FORK_WIDTH : PADDING;
  const labelWidth = task.type === 'TODO' ? 164 : 208;
  return { task, parent, x, y: 0, forkX, endX: x + labelWidth, labelWidth };
}

export function layoutProjectBranches(root: TaskNode) {
  const branches: ProjectBranch[] = [];
  const rootBranch = makeBranch(root, null, PADDING);
  const pending = [{ branch: rootBranch, placeRow: false }];
  let right = PADDING;
  let row = 0;

  while (pending.length) {
    const { branch, placeRow } = pending.pop()!;
    if (placeRow) {
      branch.y = PADDING + row * ROW_STEP;
      row += 1;
      continue;
    }

    branches.push(branch);
    const { children } = branch.task;
    const above = Math.ceil(children.length / 2);
    const firstFork = branch.x + branch.labelWidth + 12;

    // На каждой стороне дальние ветки выходят раньше ближних, чтобы линии не пересекались.
    for (let i = children.length - 1; i >= 0; i--) {
      if (i === above - 1) pending.push({ branch, placeRow: true });
      const fork = i < above ? i : above + children.length - 1 - i;
      const child = makeBranch(children[i], branch, firstFork + fork * FORK_STEP);
      pending.push({ branch: child, placeRow: false });
      branch.endX = Math.max(branch.endX, child.x + child.labelWidth + 20);
    }
    if (!children.length) pending.push({ branch, placeRow: true });
    right = Math.max(right, branch.endX);
  }

  rootBranch.endX = right;
  return { nodes: branches, width: right + PADDING, height: PADDING * 2 + (row - 1) * ROW_STEP };
}

export function projectBranchPath(branch: ProjectBranch, endX = branch.endX) {
  if (!branch.parent) return `M ${branch.x} ${branch.y} H ${endX}`;

  const { y } = branch;
  const parentY = branch.parent.y;
  const offset = Math.sign(y - parentY) * CORNER_RADIUS;
  const turnX = branch.forkX + FORK_WIDTH / 2;
  return [
    `M ${branch.forkX} ${parentY}`,
    `H ${turnX - CORNER_RADIUS}`,
    `Q ${turnX} ${parentY} ${turnX} ${parentY + offset}`,
    `V ${y - offset}`,
    `Q ${turnX} ${y} ${turnX + CORNER_RADIUS} ${y}`,
    `H ${endX}`,
  ].join(' ');
}
