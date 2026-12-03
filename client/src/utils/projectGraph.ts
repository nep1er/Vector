import type { TaskNode } from '../types';

export const GRAPH_NODE_WIDTH = 220;
export const GRAPH_NODE_HEIGHT = 72;
const COLUMN_GAP = 96;
const ROW_GAP = 26;
const PADDING = 40;

interface GraphNode {
  task: TaskNode;
  parent: GraphNode | null;
  x: number;
  y: number;
}

export function layoutProjectGraph(root: TaskNode) {
  const rootNode: GraphNode = { task: root, parent: null, x: PADDING, y: 0 };
  const nodes = [rootNode];
  const rowStep = GRAPH_NODE_HEIGHT + ROW_GAP;
  let column = nodes;
  let spine = rootNode;
  let minY = 0;
  let maxY = 0;
  let right = PADDING;

  while (true) {
    const next: GraphNode[] = [];
    let anchor = 0;
    for (const parent of column) {
      const { children } = parent.task;
      const middle = Math.floor((children.length - 1) / 2);
      children.forEach((task, index) => {
        const y = parent.y + (index - middle) * rowStep;
        if (parent === spine && index === middle) anchor = next.length;
        next.push({ task, parent, x: right + GRAPH_NODE_WIDTH + COLUMN_GAP, y });
      });
    }
    if (!next.length) break;

    // Уплотняем каждый столбец вокруг продолжения основной линии, сохраняя порядок веток.
    for (let i = anchor - 1; i >= 0; i--) {
      next[i].y = Math.min(next[i].y, next[i + 1].y - rowStep);
    }
    for (let i = anchor + 1; i < next.length; i++) {
      next[i].y = Math.max(next[i].y, next[i - 1].y + rowStep);
    }

    minY = Math.min(minY, next[0].y);
    maxY = Math.max(maxY, next[next.length - 1].y);
    spine = next[anchor];
    column = next;
    right = spine.x;
    for (const node of next) nodes.push(node);
  }

  for (const node of nodes) node.y += PADDING + GRAPH_NODE_HEIGHT / 2 - minY;

  return {
    nodes,
    width: right + GRAPH_NODE_WIDTH + PADDING,
    height: maxY - minY + GRAPH_NODE_HEIGHT + PADDING * 2,
  };
}

export function projectGraphEdge(from: Pick<GraphNode, 'x' | 'y'>, to: Pick<GraphNode, 'x' | 'y'>) {
  const start = from.x + GRAPH_NODE_WIDTH;
  const middle = (start + to.x) / 2;
  return `M ${start} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}`;
}
