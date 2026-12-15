function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Lane URL for a project (plus optional execution deep link). */
export function laneHref(projectId: string, executionId?: string): string {
  return `#/projects/${encodeURIComponent(projectId)}${executionId ? `?execution=${encodeURIComponent(executionId)}` : ''}`;
}

/** Parse a lane route (`/projects/<id>[?execution=<id>]`); ids decoded. */
export function parseProjectRoute(route: string): { projectId: string; executionId?: string } | undefined {
  const match = /^\/projects\/([^/?]+)(?:\?execution=([^&]+))?$/.exec(route);
  if (!match?.[1]) return undefined;
  return {
    projectId: safeDecode(match[1]),
    executionId: match[2] ? safeDecode(match[2]) : undefined,
  };
}
