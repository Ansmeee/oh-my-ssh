import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';

export interface ManagedProcess {
  id: string;
  child: ChildProcess;
  startedAt: number;
}

export interface SpawnOptions {
  env?: NodeJS.ProcessEnv;
}

function isAlive(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null && !child.killed;
}

async function killWindowsTree(pid: number): Promise<void> {
  await new Promise<void>((resolve) => {
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
    killer.on('exit', () => resolve());
    killer.on('error', () => resolve());
  });
}

export class ProcessManager extends EventEmitter {
  private processes = new Map<string, ManagedProcess>();

  start(id: string, executable: string, args: string[], options: SpawnOptions = {}): ManagedProcess {
    if (this.processes.has(id)) {
      throw new Error(`Process already exists: ${id}`);
    }

    const child = spawn(executable, args, {
      shell: false,
      windowsHide: true,
      detached: false,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: options.env,
    });

    const item: ManagedProcess = { id, child, startedAt: Date.now() };
    this.processes.set(id, item);

    child.stderr?.on('data', (chunk: Buffer) => {
      this.emit('stderr', { id, message: chunk.toString('utf8') });
    });

    child.on('error', (error) => {
      this.processes.delete(id);
      this.emit('process-error', { id, error });
    });

    const onDone = (code: number | null, signal: NodeJS.Signals | null) => {
      if (!this.processes.has(id)) return;
      this.processes.delete(id);
      this.emit('exit', { id, code, signal });
    };

    child.on('exit', onDone);
    child.on('close', (code, signal) => onDone(code, signal));

    return item;
  }

  get(id: string): ManagedProcess | undefined {
    return this.processes.get(id);
  }

  list(): ManagedProcess[] {
    return [...this.processes.values()];
  }

  async stop(id: string, timeoutMs = 5000): Promise<void> {
    const item = this.processes.get(id);
    if (!item) return;

    const child = item.child;
    if (!isAlive(child)) {
      this.processes.delete(id);
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.removeListener('exit', finish);
        child.removeListener('close', finish);
        this.processes.delete(id);
        resolve();
      };

      const timer = setTimeout(() => {
        void (async () => {
          if (isAlive(child) && child.pid) {
            if (process.platform === 'win32') {
              await killWindowsTree(child.pid);
            } else {
              child.kill('SIGKILL');
            }
          }
          const killWait = setTimeout(finish, 1000);
          child.once('exit', () => {
            clearTimeout(killWait);
            finish();
          });
        })();
      }, timeoutMs);

      child.once('exit', finish);
      child.once('close', finish);
      if (process.platform === 'win32' && child.pid) {
        void killWindowsTree(child.pid);
      } else {
        child.kill('SIGTERM');
      }
    });
  }

  async stopAll(timeoutMs = 8000): Promise<void> {
    const ids = [...this.processes.keys()];
    await Promise.race([
      Promise.all(ids.map((id) => this.stop(id))),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
    for (const item of this.processes.values()) {
      if (item.child.pid && isAlive(item.child)) {
        if (process.platform === 'win32') {
          await killWindowsTree(item.child.pid);
        } else {
          item.child.kill('SIGKILL');
        }
      }
    }
    this.processes.clear();
  }
}
