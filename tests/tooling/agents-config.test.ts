import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ROLES = [
  'arquiteto',
  'design',
  'developer',
  'testing',
  'security',
  'review',
  'versionamento',
] as const;

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function frontmatter(rel: string): string {
  const lines = read(rel).split(/\r?\n/);
  expect(lines[0]).toBe('---');
  const end = lines.indexOf('---', 1);
  expect(end).toBeGreaterThan(0);
  return lines.slice(1, end).join('\n');
}

/** Remove `//` de comentário só fora de string, suficiente para o opencode.jsonc atual. */
function parseJsonc(text: string): unknown {
  const withoutComments = text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
  return JSON.parse(withoutComments);
}

describe('adaptadores OpenCode', () => {
  it('expoem os sete papeis como agentes primarios e subagentes', () => {
    for (const role of ROLES) {
      const fm = frontmatter(`.opencode/agents/${role}.md`);
      expect(fm, `${role} deve declarar mode: all`).toContain('mode: all');
      expect(fm, `${role} nao pode voltar a ser subagent`).not.toContain('mode: subagent');
    }
  });

  it('nega comandos destrutivos em todos os papeis, inclusive sob --auto', () => {
    const forbidden = [
      'resource: "git push*"',
      'resource: "git reset --hard*"',
      'resource: "git clean -f*"',
      'resource: "git worktree remove*"',
    ];
    for (const role of ROLES) {
      const fm = frontmatter(`.opencode/agents/${role}.md`);
      for (const resource of forbidden) {
        expect(fm, `${role} deve negar ${resource}`).toContain(resource);
      }
      expect(fm).toContain('effect: deny');
    }
  });

  it('nega push e reset no agente build do opencode.jsonc', () => {
    const config = parseJsonc(read('opencode.jsonc')) as {
      worktree?: { directory?: string };
      agents?: Record<
        string,
        { permissions?: { action: string; resource: string; effect: string }[] }
      >;
    };
    expect(config.worktree?.directory).toBe('../aprova-foco-worktrees');
    const build = config.agents?.build?.permissions ?? [];
    expect(build).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ resource: 'git push*', effect: 'deny' }),
        expect.objectContaining({ resource: 'git merge*', effect: 'ask' }),
      ]),
    );
  });

  it('mantem o comando de orquestracao apontando para o papel build', () => {
    const fm = frontmatter('.opencode/commands/nova-entrega.md');
    expect(fm).toContain('agent: build');
  });
});

describe('script de lanes', () => {
  it('existe, e executavel e tem sintaxe valida', () => {
    const script = path.join(ROOT, 'scripts/lane.sh');
    expect(fs.existsSync(script)).toBe(true);
    expect(fs.statSync(script).mode & 0o111).toBeGreaterThan(0);
    expect(read('scripts/lane.sh')).toContain('set -euo pipefail');
    expect(() => execFileSync('bash', ['-n', script], { stdio: 'pipe' })).not.toThrow();
  });

  it('implementa os comandos que o runbook usa', () => {
    const script = read('scripts/lane.sh');
    for (const command of ['new', 'list', 'env', 'dev', 'open', 'run', 'sync', 'rm']) {
      expect(script, `função cmd_${command} ausente`).toContain(`cmd_${command}()`);
    }
  });
});

describe('documentacao da decisao', () => {
  it('indexa o ADR-0023', () => {
    expect(fs.existsSync(path.join(ROOT, 'docs/adr/0023-paralelismo-por-lanes.md'))).toBe(true);
    expect(read('docs/adr/README.md')).toContain('./0023-paralelismo-por-lanes.md');
  });

  it('publica o runbook de lanes', () => {
    expect(fs.existsSync(path.join(ROOT, 'docs/runbooks/paralelismo-lanes.md'))).toBe(true);
  });
});
