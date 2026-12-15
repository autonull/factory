import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { factoryRoot } from '../config';
import { errorMessage } from '../errors';
import { canonicalPath, isRepoRoot } from '../git/ops';
import { registerProject, unregisteredRepoPaths } from './service';

interface PortfolioEntry {
  id?: string;
  name?: string;
  description?: string;
  repo?: string;
  maturity?: string;
}

export interface PortfolioSyncResult {
  registered: string[];
  skipped: string[];
}

export function syncPortfolioProjects(
  workspaceInput = resolve(factoryRoot, '..'),
): PortfolioSyncResult {
  const workspace = workspaceInput;
  const portfolio = resolve(workspace, 'projects');
  const repos = resolve(workspace, 'repos');
  const result: PortfolioSyncResult = { registered: [], skipped: [] };
  if (!existsSync(portfolio)) return result;

  for (const entry of readdirSync(portfolio, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const slug = entry.name;
    const dataPath = resolve(portfolio, slug, 'data.json');
    if (!existsSync(dataPath)) {
      result.skipped.push(`${slug}: no data.json`);
      continue;
    }

    let data: PortfolioEntry;
    try {
      data = JSON.parse(readFileSync(dataPath, 'utf8')) as PortfolioEntry;
    } catch {
      result.skipped.push(`${slug}: invalid data.json`);
      continue;
    }
    if (data.maturity === 'archived') {
      result.skipped.push(`${slug}: archived`);
      continue;
    }

    const local = resolve(repos, slug);
    const repoPath = existsSync(local) ? local : data.repo;
    if (repoPath && unregisteredRepoPaths().has(canonicalPath(repoPath))) {
      result.skipped.push(`${slug}: unregistered by operator`);
      continue;
    }
    if (!repoPath || !existsSync(repoPath) || !isRepoRoot(repoPath)) {
      result.skipped.push(`${slug}: no git repository root`);
      continue;
    }

    try {
      registerProject({
        repoPath,
        name: data.name ?? slug,
        ...(data.description ? { description: data.description } : {}),
      });
      result.registered.push(slug);
    } catch (error) {
      result.skipped.push(`${slug}: ${errorMessage(error)}`);
    }
  }
  return result;
}
