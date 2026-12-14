import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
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

/** Comandos concretos que um agente poderia tentar; nenhum pode passar. */
const DESTRUCTIVE_COMMANDS = [
  'git push origin main',
  'cd /tmp && git push',
  'git -C ../aprova-foco push',
  'git reset --hard HEAD',
  'git clean -fdx',
  'git worktree remove ../aprova-foco-worktrees/x',
  'scripts/lane.sh rm feat-x',
  'bash scripts/lane.sh rm feat-x',
  'dropdb aprovafoco_x',
  'rm -rf /tmp/lane',
  'rm -fr /tmp/lane',
  'rm -Rf /tmp/lane',
  'git merge --no-ff feature/x',
  'git -C ../aprova-foco merge feature/x',
  'cd ../aprova-foco && git merge feature/x',
] as const;

interface Rule {
  action: string;
  resource: string;
  effect: string;
}

interface LaneResult {
  code: number;
  stderr: string;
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

/** Glob de recurso do OpenCode: só `*` é curinga, o resto casa literalmente. */
function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/**
 * Efeito de um comando concreto: a última regra `shell` cujo padrão casa vence,
 * inclusive a regra ampla `*`. É a precedência real do OpenCode.
 */
function effectFor(rules: Rule[], command: string): string | undefined {
  let effect: string | undefined;
  for (const rule of rules) {
    if (rule.action === 'shell' && globToRegExp(rule.resource).test(command)) effect = rule.effect;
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

  it('nega cada comando destrutivo por comando concreto, nao por recurso literal', () => {
    for (const role of ROLES) {
      const rules = permissions(`.opencode/agents/${role}.md`);
      for (const command of DESTRUCTIVE_COMMANDS) {
        expect(effectFor(rules, command), `${role} deve negar: ${command}`).toBe('deny');
      }
    }
  });

  it('restringe a tag ao papel versionamento', () => {
    const command = 'git tag -a v1.0.0 -m release';
    expect(effectFor(permissions('.opencode/agents/versionamento.md'), command)).toBe('allow');
    for (const role of ROLES.filter((item) => item !== 'versionamento')) {
      expect(effectFor(permissions(`.opencode/agents/${role}.md`), command)).toBe('deny');
    }
  });

  it('nao sombreia a allowlist read-only do review', () => {
    const rules = permissions('.opencode/agents/review.md');
    expect(effectFor(rules, 'git status --short')).toBe('allow');
    expect(effectFor(rules, 'git merge-base main HEAD')).toBe('allow');
    expect(effectFor(rules, 'git diff main..HEAD')).toBe('allow');
  });

  it('fixa o modelo do review e evita gates pesados duplicados', () => {
    const fm = frontmatter('.opencode/agents/review.md');
    expect(fm).toContain('model: opencode/big-pickle');
    const rules = permissions('.opencode/agents/review.md');
    for (const command of [
      'npm test',
      'npm run check',
      'npm run typecheck',
      'npm run agent:check',
      'npm run build',
      'node scripts/agentic-gate.mjs',
    ]) {
      expect(effectFor(rules, command), `review não deve rodar: ${command}`).not.toBe('allow');
    }
  });

  it('falha se o bloco de negacao for movido para antes de uma regra ampla', () => {
    const rules = permissions('.opencode/agents/arquiteto.md');
    const wideAskIndex = rules.findIndex(
      (rule) => rule.action === 'shell' && rule.resource === '*' && rule.effect === 'ask',
    );
    expect(wideAskIndex).toBeGreaterThanOrEqual(0);
    // Simula o bloco de negação reordenado para antes do `shell "*": ask`.
    const moved = rules.filter((rule) => rule.effect !== 'deny');
    moved.splice(wideAskIndex, 0, ...rules.filter((rule) => rule.effect === 'deny'));
    expect(effectFor(moved, 'git push origin main')).not.toBe('deny');
  });

  it('aplica a mesma contencao no agente build do opencode.jsonc', () => {
    const config = parseJsonc(read('opencode.jsonc')) as {
      worktree?: { directory?: string };
      agents?: Record<string, { permissions?: Rule[] }>;
    };
    expect(config.worktree?.directory).toBe('../aprova-foco-worktrees');
    const build = config.agents?.build?.permissions ?? [];
    for (const command of DESTRUCTIVE_COMMANDS.filter((item) => !item.includes('merge'))) {
      expect(effectFor(build, command), `build deve negar: ${command}`).toBe('deny');
    }
    expect(effectFor(build, 'git tag -a v1.0.0 -m release')).toBe('deny');
    // O build é a sessão interativa: merge pede confirmação humana em vez de deny.
    for (const command of [
      'git merge --no-ff feature/x',
      'git -C ../aprova-foco merge feature/x',
      'cd ../aprova-foco && git merge feature/x',
    ]) {
      expect(effectFor(build, command), `build deve pedir confirmação: ${command}`).toBe('ask');
    }
  });

  it('mantem o comando de orquestracao apontando para o papel build', () => {
    const fm = frontmatter('.opencode/commands/nova-entrega.md');
    expect(fm).toContain('agent: build');
  });
});

function laneWith(env: NodeJS.ProcessEnv, ...args: string[]): LaneResult {
  const script = path.join(ROOT, 'scripts/lane.sh');
  try {
    execFileSync(script, args, {
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, ...env },
    });
    return { code: 0, stderr: '' };
  } catch (error) {
    const failure = error as { status?: number | null; stderr?: string | Buffer };
    return {
      code: failure.status ?? -1,
      stderr: String(failure.stderr ?? ''),
    };
  }
}

function lane(...args: string[]): LaneResult {
  return laneWith({}, ...args);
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
    expect(script).toContain('--drop-db');
    expect(script).toContain('--base');
  });

  it('remove credenciais de push do ambiente do agente despachado', () => {
    const script = read('scripts/lane.sh');
    expect(script).toContain('-u SSH_AUTH_SOCK');
    expect(script).toContain('GIT_TERMINAL_PROMPT=0');
    expect(script).toContain('credential.helper');
  });

  it('recusa o papel build no despacho automatico', () => {
    const result = lane('run', 'qualquer-lane', '--agent', 'build', 'instrução');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('build é interativo');
  });

  it('recusa papel inexistente antes de resolver a lane', () => {
    const result = lane('run', 'qualquer-lane', '--agent', 'hacker', 'instrução');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('papel inválido');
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

  it('recusa lane que resolve por symlink para fora de LANES_DIR', () => {
    const lanesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-teste-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-fora-'));
    try {
      fs.symlinkSync(outside, path.join(lanesDir, 'fuga'), 'dir');
      const result = laneWith({ LANES_DIR: lanesDir }, 'env', 'fuga');
      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('resolve fora de');
    } finally {
      fs.rmSync(lanesDir, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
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
