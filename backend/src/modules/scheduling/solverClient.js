import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { env } from '../../config/env.js';

export class SolverError extends Error {
  constructor(code, message, status = 502, details = undefined) {
    super(message);
    this.name = 'SolverError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const SOLVER_DIR = path.resolve(MODULE_DIR, '../../../../solver');

export function runSolver(payload, options = {}) {
  const pythonBin = options.pythonBin ?? env.PYTHON_BIN;
  const timeoutMs = options.timeoutMs ?? env.SOLVER_TIMEOUT_MS;
  const solverDir = options.solverDir ?? SOLVER_DIR;

  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin, ['-m', 'aeris_solver'], {
      cwd: solverDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const finish = (handler, value) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      handler(value);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (error) => {
      finish(
        reject,
        new SolverError(
          'solver_unavailable',
          `Could not start the Python solver: ${error.message}`,
          503,
        ),
      );
    });

    child.on('close', (code) => {
      if (timedOut) {
        finish(
          reject,
          new SolverError(
            'solver_timeout',
            `The solver exceeded its ${timeoutMs} ms budget`,
            504,
          ),
        );
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(stdout.trim());
      } catch {
        finish(
          reject,
          new SolverError(
            'invalid_solver_output',
            'The solver did not return valid JSON',
            502,
            stderr.trim() || undefined,
          ),
        );
        return;
      }

      if (code === 0) {
        finish(resolve, parsed);
        return;
      }

      if (code === 2) {
        finish(
          reject,
          new SolverError(
            'invalid_solver_input',
            parsed.error?.message ?? 'The solver rejected the request',
            400,
            parsed.error,
          ),
        );
        return;
      }

      finish(
        reject,
        new SolverError(
          'solver_error',
          parsed.error?.message ?? `The solver exited with code ${code}`,
          502,
          stderr.trim() || undefined,
        ),
      );
    });

    child.stdin.on('error', () => {
      // The child may exit before reading stdin; close handling reports the real error.
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}
