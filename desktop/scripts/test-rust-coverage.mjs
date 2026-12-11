import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const manifest = 'src-tauri/Cargo.toml';
const executableSuffix = process.platform === 'win32' ? '.exe' : '';
const targetLib = execFileSync('rustc', ['--print', 'target-libdir'], { encoding: 'utf8' }).trim();
const llvm = (name) => join(dirname(targetLib), 'bin', name + executableSuffix);
const output = resolve('coverage/rust');
mkdirSync(output, { recursive: true });

const compilation = spawnSync('cargo', [
  'rustc', '--locked', '--manifest-path', manifest, '--lib', '--profile', 'test',
  '--message-format=json', '--', '-C', 'instrument-coverage',
], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 8 * 1024 * 1024 });
if (compilation.error) throw compilation.error;
const messages = compilation.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
for (const item of messages) {
  if (item.message?.rendered) process.stderr.write(item.message.rendered);
}
if (compilation.status !== 0) process.exit(compilation.status ?? 1);
const binary = messages
  .find(item => item.reason === 'compiler-artifact' && item.target.name === 'vector' && item.profile.test)?.executable;
if (!binary) throw new Error('Cargo did not produce the instrumented Vector test executable.');

const raw = mkdtempSync(join(output, 'run-'));
try {
  execFileSync(binary, [], {
    stdio: 'inherit',
    env: { ...process.env, LLVM_PROFILE_FILE: join(raw, '%p.profraw') },
  });
  const profile = join(output, 'vector.profdata');
  const samples = readdirSync(raw).map(file => join(raw, file));
  execFileSync(llvm('llvm-profdata'), ['merge', '-sparse', '-o', profile, ...samples]);
  const options = [binary, `-instr-profile=${profile}`, '-ignore-filename-regex=[\\/]rustc[\\/]|[\\/]registry[\\/]|[\\/]tests[\\/]'];
  const summary = execFileSync(llvm('llvm-cov'), ['report', ...options], { encoding: 'utf8' });
  const lcov = execFileSync(llvm('llvm-cov'), ['export', '-format=lcov', ...options], { encoding: 'utf8' });
  const json = execFileSync(llvm('llvm-cov'), ['export', '-summary-only', ...options], { encoding: 'utf8' });
  writeFileSync(join(output, 'summary.txt'), summary);
  writeFileSync(join(output, 'lcov.info'), lcov);
  process.stdout.write(summary);
  const { count, covered } = JSON.parse(json).data[0].totals.lines;
  if (!count || covered * 100 < count * 90) {
    process.stderr.write('Rust line coverage is below 90%.\n');
    process.exitCode = 1;
  }
} finally {
  for (const sample of readdirSync(raw)) unlinkSync(join(raw, sample));
  rmdirSync(raw);
}
