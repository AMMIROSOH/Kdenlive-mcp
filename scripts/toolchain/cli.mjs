#!/usr/bin/env node
/**
 * Local toolchain entry point.
 *
 * Keeps the token economy rule from AGENTS.md: media analysis, rough cuts,
 * beat detection and environment checks run locally, never through the model.
 *
 * Usage:
 *   node scripts/toolchain/cli.mjs verify
 *   node scripts/toolchain/cli.mjs install [--effects-scope user|system] [--skip-python] [--skip-skills] [--dry-run]
 *   node scripts/toolchain/cli.mjs preprocess <path> [--out <dir>] [--rough-cut] [--beats] [--recurse] [--noise-db -30] [--min-silence 0.5]
 *   node scripts/toolchain/cli.mjs beats <audio> [--out <file>] [--json <file>] [--fps 25] [--bpm 0] [--offset 0:00:00]
 */
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { join } from 'node:path';
import { preprocess, beatGuides } from './probe.mjs';

const here = import.meta.dirname;
const [command, ...rest] = process.argv.slice(2);

const usage = `kdenlive-mcp local toolchain

  verify                       check every local component
  install                      configure env vars, effect wrappers and skills
  preprocess <path>            analyse media (duration, fps, silences, keep ranges)
  beats <audio>                write Kdenlive guide times from audio beats

Options are passed through; run a command with no arguments to see its help.`;

function runPowerShell(script, args) {
  const file = join(here, script);
  const candidates = process.env.PWSH
    ? [process.env.PWSH]
    : ['pwsh', 'powershell'];
  for (const shell of candidates) {
    const result = spawnSync(
      shell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        file,
        ...args,
      ],
      { stdio: 'inherit' },
    );
    if (result.error?.code === 'ENOENT') continue;
    return result.status ?? 1;
  }
  process.stderr.write('PowerShell was not found in PATH.\n');
  return 1;
}

function translateFlags(args, map) {
  return args.map((arg) => {
    const [flag, ...value] = arg.split('=');
    const renamed = map[flag];
    if (!renamed) return arg;
    return value.length > 0 ? `${renamed}=${value.join('=')}` : renamed;
  });
}

const installFlags = {
  '--effects-scope': '-EffectsScope',
  '--skip-python': '-SkipPython',
  '--skip-skills': '-SkipSkills',
  '--skip-env': '-SkipEnv',
  '--dry-run': '-DryRun',
  '--kdenlive-root': '-KdenliveRoot',
};

switch (command) {
  case 'verify': {
    process.exit(
      runPowerShell('verify-local-toolchain.ps1', translateFlags(rest, {})),
    );
    break;
  }
  case 'install': {
    process.exit(
      runPowerShell(
        'install-local-toolchain.ps1',
        translateFlags(rest, installFlags),
      ),
    );
    break;
  }
  case 'preprocess': {
    const code = await preprocess(rest);
    process.exit(code);
    break;
  }
  case 'beats': {
    const code = await beatGuides(here, rest);
    process.exit(code);
    break;
  }
  default: {
    process.stdout.write(`${usage}\n`);
    process.exit(command === undefined || command === 'help' ? 0 : 1);
  }
}
