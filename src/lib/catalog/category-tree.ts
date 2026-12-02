// Category tree rules (pure functions, used by the server and the tests).

export const MAX_CATEGORY_DEPTH = 3; // e.g. Bottoms › Jeans › Slim

export type TreeNode = { id: string; parentId: string | null };

function childrenMap(nodes: TreeNode[]) {
  const map = new Map<string | null, string[]>();
  for (const n of nodes) map.set(n.parentId, [...(map.get(n.parentId) ?? []), n.id]);
  return map;
}

/** 1 for a top-level category, 2 for its children, … */
export function depthOf(id: string, nodes: TreeNode[]): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let depth = 0;
  const seen = new Set<string>();
  for (let cur = byId.get(id); cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
    if (seen.has(cur.id)) break; // corrupt data: stop instead of looping forever
    seen.add(cur.id);
    depth++;
  }
  return depth;
}

/** Every category below `id` (children, grandchildren…). */
export function descendantsOf(id: string, nodes: TreeNode[]): Set<string> {
  const kids = childrenMap(nodes);
  const out = new Set<string>();
  const stack = [...(kids.get(id) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (out.has(next)) continue;
    out.add(next);
    stack.push(...(kids.get(next) ?? []));
  }
  return out;
}

/** Levels in the subtree starting at `id`, counting itself (a leaf is 1). */
export function subtreeHeight(id: string, nodes: TreeNode[]): number {
  const kids = childrenMap(nodes);
  const height = (n: string, seen: Set<string>): number => {
    if (seen.has(n)) return 0;
    seen.add(n);
    return 1 + Math.max(0, ...(kids.get(n) ?? []).map((k) => height(k, seen)));
  };
  return height(id, new Set());
}

/**
 * Why `id` (null for a new category) can't go under `parentId`, or null when it can.
 * Blocks: itself as parent, one of its own descendants (a loop), and trees deeper than MAX_CATEGORY_DEPTH.
 */
export function parentProblem(id: string | null, parentId: string | null, nodes: TreeNode[]): string | null {
  if (!parentId) return null;
  if (!nodes.some((n) => n.id === parentId)) return 'That parent category no longer exists.';
  if (id && parentId === id) return 'A category can’t be its own parent.';
  if (id && descendantsOf(id, nodes).has(parentId)) return 'A category can’t be moved under one of its own subcategories.';
  const height = id ? subtreeHeight(id, nodes) : 1;
  if (depthOf(parentId, nodes) + height > MAX_CATEGORY_DEPTH) {
    return `Categories can be at most ${MAX_CATEGORY_DEPTH} levels deep (e.g. Bottoms › Jeans › Slim).`;
  }
  return null;
}

/**
 * Categories in tree order (each parent followed by its subcategories), with a
 * label indented by depth: "Bottoms", "— Jeans", "— — Slim". For dropdowns.
 */
export function categoryOptions<T extends TreeNode & { sortOrder: number; name: string }>(nodes: T[]): (T & { depth: number; label: string })[] {
  const out: (T & { depth: number; label: string })[] = [];
  const walk = (items: TreeItem<T>[]) => {
    for (const { children, ...item } of items) {
      out.push({ ...(item as unknown as T), depth: item.depth, label: `${'— '.repeat(item.depth - 1)}${item.name}` });
      walk(children);
    }
  };
  walk(buildTree(nodes));
  return out;
}

export type TreeItem<T> = T & { depth: number; children: TreeItem<T>[] };

/** Nested tree in display order (sortOrder, then name). */
export function buildTree<T extends TreeNode & { sortOrder: number; name: string }>(nodes: T[]): TreeItem<T>[] {
  const sorted = [...nodes].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const ids = new Set(nodes.map((n) => n.id));
  const build = (parentId: string | null, depth: number, seen: Set<string>): TreeItem<T>[] =>
    sorted
      .filter((n) => (parentId === null ? !n.parentId || !ids.has(n.parentId) : n.parentId === parentId) && !seen.has(n.id))
      .map((n) => ({ ...n, depth, children: build(n.id, depth + 1, new Set([...seen, n.id])) }));
  return build(null, 1, new Set());
}
