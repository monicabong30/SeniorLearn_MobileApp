import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  platform: 'android',
  bytes: new Uint8Array(),
  handles: [] as Array<{ closed: boolean }>,
  writeFailure: undefined as Error | undefined,
  shareAvailable: true,
  shareAsync: vi.fn(async (..._args: unknown[]) => undefined),
}));

class MemoryHandle {
  offset: number | null = 0;
  closed = false;

  constructor(private readonly mode: string) { state.handles.push(this); }

  async writeBytes(bytes: Uint8Array) {
    if (state.writeFailure) throw state.writeFailure;
    const offset = this.offset ?? 0;
    const next = new Uint8Array(Math.max(state.bytes.length, offset + bytes.length));
    next.set(state.bytes);
    next.set(bytes, offset);
    state.bytes = next;
    this.offset = offset + bytes.length;
  }

  async readBytes(length: number) {
    const offset = this.offset ?? 0;
    const result = state.bytes.slice(offset, offset + length);
    this.offset = offset + result.length;
    return result;
  }

  close() { this.closed = true; }
}

vi.mock('react-native', () => ({ Platform: { get OS() { return state.platform; } } }));
vi.mock('expo-file-system', () => ({
  FileMode: { Truncate: 'wt', ReadOnly: 'r' },
  Paths: { document: 'file:///documents' },
  File: class {
    uri = 'file:///documents/seniorlearn-enrolments.sle';
    name = 'seniorlearn-enrolments.sle';
    open(mode: string) { if (mode === 'wt') state.bytes = new Uint8Array(); return new MemoryHandle(mode); }
  },
}));
vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(async () => state.shareAvailable),
  shareAsync: state.shareAsync,
}));

import { exportEnrolments, readEnrollmentExport, writeEnrollmentExport } from './localExport';

beforeEach(() => {
  state.platform = 'android';
  state.bytes = new Uint8Array();
  state.handles = [];
  state.writeFailure = undefined;
  state.shareAvailable = true;
  state.shareAsync.mockClear();
  vi.unstubAllGlobals();
});

describe('local enrolment exports', () => {
  it('writes, reads back, verifies, and shares a native export while closing both handles', async () => {
    const result = await exportEnrolments([{ id: 'enrolment-1', status: 'ACTIVE' }]);

    expect(result).toMatchObject({ filename: 'seniorlearn-enrolments.sle', recordCount: 1, deliveryMessage: 'Ready to save or share.' });
    expect(state.shareAsync).toHaveBeenCalledWith(result.uri, expect.objectContaining({ mimeType: 'application/octet-stream' }));
    expect(state.handles).toHaveLength(2);
    expect(state.handles.every(handle => handle.closed)).toBe(true);
  });

  it('supports an empty native export', async () => {
    await expect(exportEnrolments([])).resolves.toMatchObject({ recordCount: 0 });
    expect(state.handles.every(handle => handle.closed)).toBe(true);
  });

  it('rejects incomplete and corrupted binary data', async () => {
    const writer = new MemoryHandle('wt');
    await writeEnrollmentExport(writer, [{ id: 'one' }]);

    await expect(readEnrollmentExport(new MemoryHandle('r'))).resolves.toEqual([{ id: 'one' }]);
    state.bytes = state.bytes.slice(0, 8);
    await expect(readEnrollmentExport(new MemoryHandle('r'))).rejects.toThrow('incomplete');
    state.bytes = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]);
    await expect(readEnrollmentExport(new MemoryHandle('r'))).rejects.toThrow('format is invalid');
  });

  it('closes the native writer when a file operation fails', async () => {
    state.writeFailure = new Error('Disk unavailable');
    await expect(exportEnrolments([{ id: 'one' }])).rejects.toThrow('Disk unavailable');
    expect(state.handles).toHaveLength(1);
    expect(state.handles[0].closed).toBe(true);
    expect(state.shareAsync).not.toHaveBeenCalled();
  });

  it('verifies a Blob and initiates a browser download while releasing its object URL', async () => {
    state.platform = 'web';
    let clicked = false;
    let removed = false;
    let revoked = false;
    const anchor = { href: '', download: '', style: {}, click: () => { clicked = true; }, remove: () => { removed = true; } };
    vi.stubGlobal('document', { createElement: vi.fn(() => anchor), body: { appendChild: vi.fn() } });
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:seniorlearn'), revokeObjectURL: vi.fn(() => { revoked = true; }) });
    vi.stubGlobal('window', { setTimeout: (callback: () => void) => callback() });

    await expect(exportEnrolments([])).resolves.toMatchObject({ recordCount: 0, deliveryMessage: 'Browser download started.' });
    expect(anchor.download).toBe('seniorlearn-enrolments.sle');
    expect(clicked).toBe(true);
    expect(removed).toBe(true);
    expect(revoked).toBe(true);
  });
});
