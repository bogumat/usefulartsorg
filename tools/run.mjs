// Run arguments verbatim, propagate failures and retain compiler diagnostics.
import { spawn } from 'node:child_process';
import { once } from 'node:events';

export async function run(command, args, cwd = process.cwd()) {
  const child = spawn(command, args, { stdio: 'inherit', cwd });
  const [code, signal] = await once(child, 'close');
  if (code !== 0) throw Error(command + ' ' + args.join(' ') + ' failed (' + (signal ?? code) + ')');
}
