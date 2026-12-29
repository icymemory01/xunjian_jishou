'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { HttpError } = require('../http');

const execFileAsync = promisify(execFile);

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function docxXmlToText(xml) {
  return decodeXmlEntities(
    String(xml || '')
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:tc\b[^>]*>/g, '\t')
      .replace(/<[^>]+>/g, '')
  ).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function runTool(command, args, timeout = 20000) {
  try {
    const { stdout } = await execFileAsync(command, args, {
      timeout,
      maxBuffer: 12 * 1024 * 1024,
      encoding: 'utf8',
      windowsHide: true
    });
    return stdout;
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new HttpError(500, `服务器未安装 ${command}，暂时无法解析该格式，可改为粘贴标书文本`);
    }
    throw new HttpError(400, `文件解析失败：${(err && err.message) || '未知错误'}`);
  }
}

/**
 * 从上传的标书文件中提取纯文本。支持 txt/md/docx/pdf。
 * docx 依赖 unzip，pdf 依赖 pdftotext；缺失时会给出明确提示。
 */
async function extractTextFromFile(filePath, originalName) {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (ext === '.txt' || ext === '.md' || ext === '.csv') {
    const text = fs.readFileSync(filePath, 'utf8');
    return { text: text.slice(0, 60000), extractor: 'text' };
  }
  if (ext === '.docx') {
    const xml = await runTool('unzip', ['-p', filePath, 'word/document.xml']);
    return { text: docxXmlToText(xml).slice(0, 60000), extractor: 'unzip' };
  }
  if (ext === '.pdf') {
    const text = await runTool('pdftotext', ['-layout', filePath, '-']);
    return { text: String(text || '').slice(0, 60000), extractor: 'pdftotext' };
  }
  if (ext === '.doc') {
    throw new HttpError(400, '暂不支持旧版 .doc，请另存为 .docx 或 PDF 后再上传');
  }
  throw new HttpError(400, '标书仅支持 PDF、Word(.docx)、TXT 或 Markdown 格式');
}

module.exports = { extractTextFromFile, docxXmlToText, decodeXmlEntities };
