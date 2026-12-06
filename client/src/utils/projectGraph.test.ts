import { describe, expect, it } from 'vitest';
import type { TaskNode, TaskType } from '../types';
import { layoutProjectBranches, projectBranchPath } from './projectBranches';
import { GRAPH_NODE_HEIGHT, layoutProjectGraph } from './projectGraph';

function task(id: number, type: TaskType, children: TaskNode[] = []): TaskNode {
  return {
    id,
    type,
    children,
    title: String(id),
    project_id: 1,
    parent_roadmap_id: null,
    start_date: null,
    end_date: null,
    status_id: 1,
    tags: [],
    visible_roles: [],
  };
}

describe('layoutProjectGraph', () => {
  it('keeps nearby branches visible when a central branch has many levels', () => {
    let chain = task(100, 'TODO');
    for (let id = 99; id >= 10; id--) {
      chain = task(id, 'ROADMAP', [chain, task(id + 100, 'TODO')]);
    }

    const graph = layoutProjectGraph(task(1, 'ROADMAP', [task(2, 'TODO'), chain, task(3, 'TODO')]));
    const byId = new Map(graph.nodes.map((node) => [node.task.id, node]));
    const root = byId.get(1)!;
    const end = byId.get(100)!;

    expect(graph.nodes).toHaveLength(184);
    expect(end.x).toBeGreaterThan(20_000);
    expect(end.y).toBe(root.y);
    expect(end.parent?.task.id).toBe(99);
    expect(byId.get(2)!.y).toBeLessThan(root.y);
    expect(byId.get(3)!.y).toBeGreaterThan(root.y);
    expect(graph.height).toBeLessThan(450);
  });

  it('keeps crowded sibling groups ordered and separated in each column', () => {
    const { nodes } = layoutProjectGraph(task(1, 'ROADMAP', [
      task(2, 'ROADMAP', [task(5, 'TODO'), task(6, 'TODO'), task(7, 'TODO')]),
      task(3, 'ROADMAP', [task(8, 'TODO'), task(9, 'TODO'), task(10, 'TODO')]),
      task(4, 'ROADMAP', [task(11, 'TODO'), task(12, 'TODO')]),
    ]));
    const leaves = nodes.filter(({ task: node }) => node.type === 'TODO');

    expect(leaves.map(({ task: node }) => node.id)).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
    for (let i = 1; i < leaves.length; i++) {
      expect(leaves[i].x).toBe(leaves[0].x);
      expect(leaves[i].y - leaves[i - 1].y).toBeGreaterThan(GRAPH_NODE_HEIGHT);
    }
  });
});

describe('layoutProjectBranches', () => {
  it('reserves separate rows and offsets forks so sibling lines do not cross', () => {
    const graph = layoutProjectBranches(task(1, 'ROADMAP', [
      task(2, 'ROADMAP', [task(6, 'TODO')]),
      task(3, 'ROADMAP'),
      task(4, 'TODO'),
      task(5, 'ROADMAP'),
    ]));
    const byId = new Map(graph.nodes.map((node) => [node.task.id, node]));
    const root = byId.get(1)!;
    const upperFar = byId.get(2)!;
    const upperNear = byId.get(3)!;
    const lowerNear = byId.get(4)!;
    const lowerFar = byId.get(5)!;
    const nestedTodo = byId.get(6)!;

    expect(new Set(graph.nodes.map(({ y }) => y)).size).toBe(graph.nodes.length);
    expect(nestedTodo.y).toBeLessThan(upperFar.y);
    expect(upperFar.y).toBeLessThan(upperNear.y);
    expect(upperNear.y).toBeLessThan(root.y);
    expect(root.y).toBeLessThan(lowerNear.y);
    expect(lowerNear.y).toBeLessThan(lowerFar.y);
    expect(upperFar.x).toBeLessThan(upperNear.forkX);
    expect(lowerFar.x).toBeLessThan(lowerNear.forkX);
    expect(root.endX).toBeGreaterThan(lowerNear.forkX);
    expect(root.endX).toBe(Math.max(...graph.nodes.map(({ endX }) => endX)));
    expect(projectBranchPath(nestedTodo)).toBe([
      `M ${nestedTodo.forkX} ${upperFar.y}`,
      `H ${nestedTodo.forkX + 6}`,
      `Q ${nestedTodo.forkX + 20} ${upperFar.y} ${nestedTodo.forkX + 20} ${upperFar.y - 14}`,
      `V ${nestedTodo.y + 14}`,
      `Q ${nestedTodo.forkX + 20} ${nestedTodo.y} ${nestedTodo.forkX + 34} ${nestedTodo.y}`,
      `H ${nestedTodo.endX}`,
    ].join(' '));
    expect(projectBranchPath(lowerNear)).toContain(`V ${lowerNear.y - 14}`);
  });
});
