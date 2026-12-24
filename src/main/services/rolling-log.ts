import fs from 'node:fs';
import path from 'node:path';

export class RollingLogWriter {
  constructor(
    private readonly dir: string,
    private readonly maxBytes = 2 * 1024 * 1024,
    private readonly keepFiles = 5,
  ) {
    fs.mkdirSync(dir, { recursive: true });
  }

  append(tunnelId: string, line: string): void {
    const file = path.join(this.dir, `${tunnelId}.log`);
    fs.appendFileSync(file, line.endsWith('\n') ? line : `${line}\n`);
    this.rotateIfNeeded(file);
  }

  private rotateIfNeeded(file: string): void {
    if (!fs.existsSync(file)) return;
    const size = fs.statSync(file).size;
    if (size < this.maxBytes) return;
    for (let i = this.keepFiles - 1; i >= 1; i -= 1) {
      const src = `${file}.${i}`;
      const dest = `${file}.${i + 1}`;
      if (fs.existsSync(src)) {
        if (i + 1 >= this.keepFiles) fs.rmSync(src, { force: true });
        else fs.renameSync(src, dest);
      }
    }
    fs.renameSync(file, `${file}.1`);
  }

  purgeOlderThan(cutoffMs: number): void {
    if (!fs.existsSync(this.dir)) return;
    for (const name of fs.readdirSync(this.dir)) {
      const file = path.join(this.dir, name);
      const stat = fs.statSync(file);
      if (stat.mtimeMs < cutoffMs) fs.rmSync(file, { force: true });
    }
  }
}
