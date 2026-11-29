import { File, FileMode, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';

const MAGIC = new TextEncoder().encode('SLE1');
const HEADER_BYTES = 8;

/** Minimal contract shared by Expo file handles and the in-memory test handle. */
export type RandomAccessHandle = { offset: number | null; readBytes(length: number): Promise<Uint8Array>; writeBytes(bytes: Uint8Array): Promise<void>; close(): void };

function enrollmentBytes(enrolments: unknown[]) {
  const body = new TextEncoder().encode(JSON.stringify(enrolments));
  const bytes = new Uint8Array(HEADER_BYTES + body.length);
  bytes.set(MAGIC, 0);
  new DataView(bytes.buffer).setUint32(4, body.length, false);
  bytes.set(body, HEADER_BYTES);
  return bytes;
}

function decodeEnrollmentBytes(bytes: Uint8Array): unknown[] {
  if (bytes.length < HEADER_BYTES || !MAGIC.every((value, index) => bytes[index] === value)) throw new Error('Local export format is invalid');
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, false);
  if (bytes.length !== HEADER_BYTES + length) throw new Error('Local export file is incomplete');
  const parsed = JSON.parse(new TextDecoder().decode(bytes.slice(HEADER_BYTES)));
  if (!Array.isArray(parsed)) throw new Error('Local export validation failed');
  return parsed;
}

/** Writes a length-prefixed export through an explicit seekable file handle. */
export async function writeEnrollmentExport(handle: RandomAccessHandle, enrolments: unknown[]) {
  const bytes = enrollmentBytes(enrolments);
  handle.offset = 0;
  await handle.writeBytes(bytes.slice(0, HEADER_BYTES));
  handle.offset = HEADER_BYTES;
  await handle.writeBytes(bytes.slice(HEADER_BYTES));
}

/** Reads only the fixed header first, seeks to the payload, then validates the saved JSON. */
export async function readEnrollmentExport(handle: RandomAccessHandle): Promise<unknown[]> {
  handle.offset = 0;
  const header = await handle.readBytes(HEADER_BYTES);
  if (header.length !== HEADER_BYTES || !MAGIC.every((value, index) => header[index] === value)) throw new Error('Local export format is invalid');
  const length = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(4, false);
  handle.offset = HEADER_BYTES;
  const body = await handle.readBytes(length);
  if (body.length !== length) throw new Error('Local export file is incomplete');
  const bytes = new Uint8Array(HEADER_BYTES + body.length);
  bytes.set(header, 0);
  bytes.set(body, HEADER_BYTES);
  return decodeEnrollmentBytes(bytes);
}

/** Creates and validates a private export using Expo SDK 58 random-access File handles. */
export type EnrollmentExportResult = { uri?: string; filename: string; recordCount: number; deliveryMessage: string };

const filename = 'seniorlearn-enrolments.sle';

async function exportBrowserEnrolments(enrolments: unknown[], expected: string): Promise<EnrollmentExportResult> {
  // Offset writes produce the same SLE1 byte layout as the native seekable file.
  const bytes = enrollmentBytes(enrolments);
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const readBack = new Uint8Array(await blob.arrayBuffer());
  if (JSON.stringify(decodeEnrollmentBytes(readBack)) !== expected) throw new Error('Browser export validation failed');

  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // The click has already initiated the download; release the temporary Blob URL afterwards.
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return { filename, recordCount: enrolments.length, deliveryMessage: 'Browser download started.' };
}

/** Writes with explicit byte offsets, then verifies the exact saved payload through a new read handle. */
export async function exportEnrolments(enrolments: unknown[]): Promise<EnrollmentExportResult> {
  const expected = JSON.stringify(enrolments);
  if (Platform.OS === 'web') return exportBrowserEnrolments(enrolments, expected);

  const file = new File(Paths.document, filename);
  const writer = file.open(FileMode.Truncate);
  try { await writeEnrollmentExport(writer, enrolments); } finally { writer.close(); }
  const reader = file.open(FileMode.ReadOnly);
  try {
    const parsed = await readEnrollmentExport(reader);
    if (JSON.stringify(parsed) !== expected) throw new Error('Local export validation failed');
  } finally { reader.close(); }
  if (!await Sharing.isAvailableAsync()) throw new Error('Saving or sharing exports is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Save or share enrolments' });
  return { uri: file.uri, filename: file.name, recordCount: enrolments.length, deliveryMessage: 'Ready to save or share.' };
}
