import { spawn, type ChildProcessByStdio } from 'child_process';
import type { Readable, Writable } from 'stream';
import type { WindowRect } from '../shared/types';

type WinWorkerProcess = ChildProcessByStdio<Writable, Readable, null>;

export interface GetDesktopWindowsOptions {
  excludePid?: number;
  scaleFactor?: number;
  workAreaX?: number;
  workAreaY?: number;
}

const WORKER_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class AiraWinEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public static string List(uint excludePid) {
    var sb = new StringBuilder();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
      int cloaked = 0;
      if (DwmGetWindowAttribute(hWnd, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (excludePid != 0 && pid == excludePid) return true;
      RECT r;
      if (DwmGetWindowAttribute(hWnd, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) {
        if (!GetWindowRect(hWnd, out r)) return true;
      }
      int w = r.Right - r.Left;
      int h = r.Bottom - r.Top;
      if (w < 180 || h < 120) return true;
      var t = new StringBuilder(len + 1);
      GetWindowText(hWnd, t, t.Capacity);
      string title = t.ToString().Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ');
      sb.Append(hWnd.ToInt64()).Append('\t')
        .Append(r.Left).Append('\t')
        .Append(r.Top).Append('\t')
        .Append(r.Right).Append('\t')
        .Append(r.Bottom).Append('\t')
        .Append(title).Append('\n');
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
}
"@
[Console]::Out.WriteLine("---READY---")
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line -eq "QUIT") { break }
  if ($line -match '^LIST\s+(\d+)$') {
    $pidArg = [uint32]$Matches[1]
    $out = [AiraWinEnum]::List($pidArg)
    if ($out.Length -gt 0) {
      [Console]::Out.Write($out)
    }
    [Console]::Out.WriteLine("---END---")
    [Console]::Out.Flush()
  }
}
`;

let worker: WinWorkerProcess | null = null;
let workerReady = false;
let stdoutBuf = '';
let cachedWindows: WindowRect[] = [];
let lastFetchAt = 0;
let pendingResolve: ((stdout: string) => void) | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function clearPending(fallback = ''): void {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  const fn = pendingResolve;
  pendingResolve = null;
  fn?.(fallback);
}

function ensureWorker(): WinWorkerProcess | null {
  if (process.platform !== 'win32') return null;
  if (worker && !worker.killed) return worker;

  const encoded = Buffer.from(WORKER_SCRIPT, 'utf16le').toString('base64');
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
  );

  workerReady = false;
  stdoutBuf = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdoutBuf += chunk;
    if (!workerReady) {
      const readyIdx = stdoutBuf.indexOf('---READY---');
      if (readyIdx >= 0) {
        workerReady = true;
        stdoutBuf = stdoutBuf.slice(readyIdx + '---READY---'.length);
      }
      return;
    }
    const endIdx = stdoutBuf.indexOf('---END---');
    if (endIdx >= 0) {
      const payload = stdoutBuf.slice(0, endIdx);
      stdoutBuf = stdoutBuf.slice(endIdx + '---END---'.length);
      clearPending(payload);
    }
  });

  const onStop = () => {
    if (worker === child) {
      worker = null;
      workerReady = false;
    }
    clearPending('');
  };
  child.on('exit', onStop);
  child.on('error', onStop);
  worker = child;
  return child;
}

export function stopDesktopWindowsWorker(): void {
  clearPending('');
  const child = worker;
  worker = null;
  workerReady = false;
  if (!child) return;
  try {
    child.stdin.write('QUIT\n');
  } catch {
    /* ignore */
  }
  try {
    child.kill();
  } catch {
    /* ignore */
  }
}

function parseWindowsOutput(
  stdout: string,
  scaleFactor: number,
  workAreaX: number,
  workAreaY: number
): WindowRect[] {
  const results: WindowRect[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 6) continue;
    const hwnd = Number(parts[0]);
    const rawLeft = Number(parts[1]);
    const rawTop = Number(parts[2]);
    const rawRight = Number(parts[3]);
    const rawBottom = Number(parts[4]);
    const title = parts.slice(5).join('\t').trim();
    if (!Number.isFinite(hwnd) || !Number.isFinite(rawLeft) || !Number.isFinite(rawTop)) continue;
    results.push({
      hwnd,
      title,
      left: Math.round(rawLeft / scaleFactor - workAreaX),
      top: Math.round(rawTop / scaleFactor - workAreaY),
      right: Math.round(rawRight / scaleFactor - workAreaX),
      bottom: Math.round(rawBottom / scaleFactor - workAreaY),
    });
  }
  return results;
}

/**
 * Daftar jendela desktop Windows menggunakan 1 persistent PowerShell worker
 * (Add-Type hanya dicompile 1×; query berikutnya < 5ms tanpa CPU spike!).
 */
export async function getDesktopWindows(
  opts: GetDesktopWindowsOptions = {}
): Promise<WindowRect[]> {
  if (process.platform !== 'win32') return [];
  const now = Date.now();
  if (now - lastFetchAt < 450 || pendingResolve) return cachedWindows;

  const proc = ensureWorker();
  if (!proc) return cachedWindows;
  if (!workerReady) {
    // Biarkan worker menyelesaikan kompilasi Add-Type pertama tanpa memblokir UI
    return cachedWindows;
  }

  const excludePid = Math.max(0, Math.floor(opts.excludePid ?? process.pid));
  const scaleFactor = opts.scaleFactor && opts.scaleFactor > 0 ? opts.scaleFactor : 1;
  const workAreaX = opts.workAreaX ?? 0;
  const workAreaY = opts.workAreaY ?? 0;

  return new Promise((resolve) => {
    pendingResolve = (stdout: string) => {
      lastFetchAt = Date.now();
      if (stdout) {
        cachedWindows = parseWindowsOutput(stdout, scaleFactor, workAreaX, workAreaY);
      }
      resolve(cachedWindows);
    };
    pendingTimer = setTimeout(() => {
      clearPending('');
    }, 2000);
    try {
      proc.stdin.write(`LIST ${excludePid}\n`);
    } catch {
      clearPending('');
    }
  });
}
