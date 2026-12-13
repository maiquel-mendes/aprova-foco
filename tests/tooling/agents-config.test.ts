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

const DESTRUCTIVE = [
  'git push*',
  '*&& git push*',
  '*; git push*',
  'git -C*push*',
  '*&& git -C*push*',
  '*; git -C*push*',
  'git reset --hard*',
  'git clean*',
  'git worktree remove*',
  'scripts/lane.sh rm*',
  'bash scripts/lane.sh rm*',
  '*&& scripts/lane.sh rm*',
  '*; scripts/lane.sh rm*',
  'dropdb*',
  '*&& dropdb*',
  '*; dropdb*',
  'rm -rf*',
  'rm -fr*',
  'rm -Rf*',
  '*&& rm -rf*',
  '*; rm -rf*',
  '*&& rm -fr*',
  '*; rm -fr*',
] as const;

interface Rule {
  action: string;
  resource: string;
  effect: string;
}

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

/** Regras de permissão do frontmatter, na ordem em que aparecem. */
function permissions(rel: string): Rule[] {
  const rules: Rule[] = [];
  let current: Partial<Rule> = {};
  for (const raw of frontmatter(rel).split('\n')) {
    const match = /^(?:-\s*)?(action|resource|effect):\s*(.+)$/.exec(raw.trim());
    if (!match) continue;
    const key = match[1];
    const rawValue = match[2];
    if (!key || !rawValue) continue;
    const value = rawValue.replace(/^"|"$/g, '');
    current[key as keyof Rule] = value;
    if (key === 'effect' && current.action && current.resource) {
      rules.push(current as Rule);
      current = {};
    }
  }
  return rules;
}

/** Última regra que casa o recurso vence — mesma precedência do OpenCode. */
function effectiveEffect(rules: Rule[], resource: string): string | undefined {
  let effect: string | undefined;
  for (const rule of rules) {
    if (rule.action === 'shell' && rule.resource === resource) effect = rule.effect;
  }
  return effect;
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

  it('nega cada comando destrutivo, amarrando o efeito ao recurso', () => {
    for (const role of ROLES) {
      const rules = permissions(`.opencode/agents/${role}.md`);
      for (const resource of DESTRUCTIVE) {
        expect(effectiveEffect(rules, resource), `${role} deve negar ${resource}`).toBe('deny');
      }
    }
  });

  it('restringe a tag ao papel versionamento', () => {
    expect(effectiveEffect(permissions('.opencode/agents/versionamento.md'), 'git tag*')).toBe(
      'allow',
    );
    for (const role of ROLES.filter((item) => item !== 'versionamento')) {
      expect(effectiveEffect(permissions(`.opencode/agents/${role}.md`), 'git tag*')).toBe('deny');
    }
  });

  it('aplica a mesma contencao no agente build do opencode.jsonc', () => {
    const config = parseJsonc(read('opencode.jsonc')) as {
      worktree?: { directory?: string };
      agents?: Record<string, { permissions?: Rule[] }>;
    };
    expect(config.worktree?.directory).toBe('../aprova-foco-worktrees');
    const build = config.agents?.build?.permissions ?? [];
    for (const resource of DESTRUCTIVE) {
      expect(effectiveEffect(build, resource), `build deve negar ${resource}`).toBe('deny');
    }
    expect(effectiveEffect(build, 'git tag*')).toBe('deny');
    expect(effectiveEffect(build, 'git merge*')).toBe('ask');
  });

  it('mantem o comando de orquestracao apontando para o papel build', () => {
    const fm = frontmatter('.opencode/commands/nova-entrega.md');
    expect(fm).toContain('agent: build');
  });
});

function lane(...args: string[]): { code: number; stderr: string } {
  const script = path.join(ROOT, 'scripts/lane.sh');
  try {
    execFileSync(script, args, { encoding: 'utf8', stdio: 'pipe' });
    return { code: 0, stderr: '' };
  } catch (error) {
    const failure = error as { status?: number | null; stderr?: string | Buffer };
    return {
      code: failure.status ?? -1,
      stderr: String(failure.stderr ?? ''),
    };
  }
}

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

  it('recusa slug com travessia em todos os subcomandos', () => {
    for (const command of ['env', 'dev', 'open', 'sync', 'rm']) {
      const result = lane(command, '../outra-lane');
      expect(result.code, `${command} aceitou travessia`).not.toBe(0);
      expect(result.stderr).toContain('slug inválido');
    }
    const run = lane('run', '../outra-lane', 'instrução');
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain('slug inválido');
  });

  it('recusa porta nao numerica antes de criar a lane', () => {
    const result = lane('new', 'teste-porta', '--port', 'abc');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('--port exige um número');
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
