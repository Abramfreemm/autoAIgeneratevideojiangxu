import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { JiangxuError } from '../shared/errors.ts';

const MAX_XML_BYTES = 16 * 1024 * 1024;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

/**
 * Extracts a named entry from a ZIP buffer using the Central Directory,
 * requiring zero third-party packages. Supports Stored (0) and Deflate (8).
 */
export function extractZipEntry(zipBuffer: Buffer, targetFileName: string): Buffer {
  // Locate End of Central Directory (EOCD) signature: 0x06054b50
  const minEocd = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minEocd; i--) {
    if (
      zipBuffer[i] === 0x50 &&
      zipBuffer[i + 1] === 0x4b &&
      zipBuffer[i + 2] === 0x05 &&
      zipBuffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new JiangxuError('SCRIPT_PARSE_ERROR', '无效的 DOCX 压缩结构（缺少 ZIP 目录尾）');
  }

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  let offset = zipBuffer.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < entryCount; i++) {
    if (offset + 46 > zipBuffer.length || zipBuffer.readUInt32LE(offset) !== 0x02014b50) {
      break;
    }
    const compressionMethod = zipBuffer.readUInt16LE(offset + 10);
    const compressedSize = zipBuffer.readUInt32LE(offset + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(offset + 24);
    const fileNameLen = zipBuffer.readUInt16LE(offset + 28);
    const extraLen = zipBuffer.readUInt16LE(offset + 30);
    const commentLen = zipBuffer.readUInt16LE(offset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(offset + 42);
    const fileName = zipBuffer.subarray(offset + 46, offset + 46 + fileNameLen).toString('utf8');

    offset += 46 + fileNameLen + extraLen + commentLen;

    if (fileName !== targetFileName) continue;
    if (uncompressedSize > MAX_XML_BYTES) {
      throw new JiangxuError('SCRIPT_PARSE_ERROR', 'DOCX 正文 XML 超过 16 MiB 限制');
    }
    if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new JiangxuError('SCRIPT_PARSE_ERROR', 'DOCX 本地文件头损坏');
    }
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = zipBuffer.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      return Buffer.from(compressed);
    }
    if (compressionMethod === 8) {
      const inflated = inflateRawSync(compressed, { maxOutputLength: MAX_XML_BYTES });
      return inflated;
    }
    throw new JiangxuError('SCRIPT_PARSE_ERROR', `不支持的 DOCX 压缩方式: ${compressionMethod}`);
  }

  throw new JiangxuError('SCRIPT_PARSE_ERROR', `DOCX 中未找到 ${targetFileName}`);
}

export function extractLinesFromDocumentXml(xml: string): string[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new JiangxuError('SCRIPT_PARSE_ERROR', '拒绝包含外部实体声明的 DOCX 文档');
  }
  const result: string[] = [];
  const paragraphRe = /<(?:[a-zA-Z0-9_-]+:)?p\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?p>/g;
  const tokenRe = /<(?:[a-zA-Z0-9_-]+:)?(t|br|cr|tab)\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?\1>)/g;

  let pMatch: RegExpExecArray | null;
  while ((pMatch = paragraphRe.exec(xml)) !== null) {
    const inner = pMatch[1] ?? '';
    let buffer = '';
    tokenRe.lastIndex = 0;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tokenRe.exec(inner)) !== null) {
      const tag = tMatch[1];
      if (tag === 't') {
        buffer += decodeXmlEntities(tMatch[2] ?? '');
      } else if (tag === 'br' || tag === 'cr') {
        buffer += '\n';
      } else if (tag === 'tab') {
        buffer += '\t';
      }
    }
    for (const part of buffer.trim().split('\n')) {
      result.push(part);
    }
  }
  return result;
}

export function extractScriptLinesFromBuffer(buffer: Buffer, fileName: string): string[] {
  const ext = extname(fileName).toLowerCase();
  if (ext === '.docx' || (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    const xmlBuf = extractZipEntry(buffer, 'word/document.xml');
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(xmlBuf);
    return extractLinesFromDocumentXml(xml);
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  return text.split(/\r?\n/);
}

export async function extractScriptLines(filePath: string): Promise<string[]> {
  const bytes = await readFile(filePath);
  return extractScriptLinesFromBuffer(bytes, filePath);
}
