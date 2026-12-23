import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { evidenceDir } from './paths.mjs';

// Danh sách file đứng sau mã băm nguồn gần nhất mà một gate ghi lại (issue #18): mã băm nói "có gì đó đã
// đổi", danh sách này nói đổi file nào. Chỉ để in ra. Không gate nào phán dựa vào nó, nên nó không cần chữ
// ký, và thiếu hay hỏng thì chỉ mất câu nêu tên file.

const FILE = 'source-files.json.gz';
const fileOf = (root, taskId) => path.join(evidenceDir(root, taskId), FILE);

function read(root, taskId) {
  try {
    const doc = JSON.parse(gunzipSync(readFileSync(fileOf(root, taskId))).toString('utf8'));
    return typeof doc.hash === 'string' && doc.files && typeof doc.files === 'object' ? doc : null;
  } catch {
    return null;
  }
}

export function writeSourceFiles(root, taskId, hash, files) {
  try {
    mkdirSync(evidenceDir(root, taskId), { recursive: true });
    writeFileSync(fileOf(root, taskId), gzipSync(JSON.stringify({ hash, files }), { level: 1 }));
  } catch { /* chỉ để in ra: không ghi được thì thôi */ }
}

// File khác nhau giữa bản ghi mang `hash` và `files` hiện tại, hay null khi danh sách không phải của `hash`.
export function changedFiles(root, taskId, hash, files) {
  const doc = read(root, taskId);
  if (!doc || doc.hash !== hash) return null;
  const names = new Set([...Object.keys(doc.files), ...Object.keys(files)]);
  return [...names].filter((n) => doc.files[n] !== files[n]).sort();
}
