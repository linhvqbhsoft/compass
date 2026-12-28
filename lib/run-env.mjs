import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { SECRET_FILE } from './secrets-scan.mjs';
import { isState, unseenBySource } from './task-hash.mjs';

// Dấu của những thứ quyết được kết quả một lệnh test mà mã băm nguồn không thấy đổi. `check` chỉ dùng lại kết
// quả khi dấu này còn y nguyên:
//   - file `.env`: mã băm chỉ giữ cỡ của nó, vì mã băm nội dung làm lộ giá trị (CP-40). Ở đây thêm mtime;
//   - file git biết mà mã băm không đọc: trong `build/`, `dist/`…, sau một symlink, hay lớn hơn 5 MB;
//   - gói đã cài: file mà trình quản lý gói ghi lại sau mỗi lần cài, cạnh mọi `package.json` và `composer.json`;
//   - file git bỏ qua từng cái một, như cấu hình riêng của máy;
//   - thư mục trong `.compass/` mà lệnh gọi tới, trừ thứ Compass ghi ra, spec và config;
//   - bản Node đang chạy Compass.
// Null khi có code của task mà không cách nào biết đã đổi chưa (repo là worktree liên kết…): khi đó không dùng lại.
// Còn lại thì không thấy được: file trong một thư mục bị git bỏ qua, một file sửa tay trong `node_modules`, database, dịch vụ ngoài.
const INSTALLED = [
  'node_modules/.package-lock.json', // npm
  'node_modules/.yarn-integrity', 'node_modules/.yarn-state.yml', '.pnp.cjs', // yarn
  'node_modules/.modules.yaml', // pnpm
  'vendor/composer/installed.json', // composer
];

const stamp = (file) => {
  try {
    const s = statSync(file, { throwIfNoEntry: false });
    return s ? `${s.size}:${s.mtimeMs}` : null;
  } catch (err) {
    return `lỗi ${err.code}`;
  }
};

const listOf = (dir) => { try { return readdirSync(dir); } catch { return []; } };

export function runEnvStamp(root, taskId, dirs, commands = []) {
  const unseen = unseenBySource(root, taskId);
  if (unseen.blind) return null;
  const files = unseen.files.map((rel) => path.join(root, rel));
  const places = new Set([root, ...dirs, ...unseen.packageDirs.map((rel) => path.join(root, rel))]);
  // Ngoài git thì một file bí mật là symlink không nằm trong danh sách nào: hỏi thẳng thư mục.
  for (const dir of places) files.push(...[...listOf(dir).filter((n) => SECRET_FILE.test(n)), ...INSTALLED].map((f) => path.join(dir, f)));
  files.push(...compassFiles(root, commands));
  const rows = [...new Set(files)].map((f) => [path.relative(root, f), stamp(f)]);
  rows.push(...unseen.loose.map((rel) => [rel, stamp(path.join(root, rel)), 'loose']));
  return [[process.version], ...rows.filter(([, s]) => s !== null)];
}

// File git bỏ qua mà chính lần chạy vừa ghi lại (báo cáo test, cache): so nó ở lần sau thì không bao giờ dùng lại
// được. Bản ghi giữ tên chúng, và lần so sau bỏ chúng ra.
export const selfWritten = (root, rows) => (rows ?? [])
  .filter(([rel, was, kind]) => kind === 'loose' && stamp(path.join(root, rel)) !== was).map(([rel]) => rel);
export const withoutSelfWritten = (rows, names) => rows.filter(([rel, , kind]) => !(kind === 'loose' && names.includes(rel)));

// File nằm cùng thư mục `.compass/<tên>/` với script mà lệnh gọi. Mã băm có script của lệnh test, nhưng không có
// file script đó đọc, và không có script của lệnh mutation.
function compassFiles(root, commands) {
  const compass = path.join(root, '.compass');
  const out = [];
  const visit = (rel) => {
    const full = path.join(compass, rel);
    let entries;
    try { entries = readdirSync(full, { withFileTypes: true }); } catch { out.push(full); return; }
    for (const e of entries) {
      const at = `${rel}/${e.name}`;
      if (isState(at) || ['node_modules', '.git'].includes(e.name) || /^[^/]+\/(spec\.md|config\.json|output)$/.test(at)) continue;
      if (e.isDirectory()) visit(at);
      else out.push(path.join(compass, at));
    }
  };
  for (const name of new Set(commands.flatMap((c) => [...c.matchAll(/\.compass\/([^/\s'"]+)/g)].map((m) => m[1])))) visit(name);
  return out;
}

// Test có đọc spec hay thứ khác trong `.compass/`, `.knowledge/` không: khi đó spec đổi là kết quả có thể đổi, nên
// phải chạy thật. Có, khi code của task nhắc tới hai thư mục đó ngoài comment, hay một script trong `.compass/` mà lệnh
// gọi nhắc tới `spec.md`. Tài liệu, dữ liệu và config của công cụ (nơi hay khai "bỏ qua .compass") không tính. Git
// không trả lời được thì coi như có.
const NOT_READERS = ['*.md', '*.json', '*.yml', '*.yaml', '*.xml', '*.config.*'].map((g) => `:(exclude)${g}`);
export function readsCompass(root, dirs, commands = []) {
  const named = (line) => line.trim() && !/^\s*(?:\/\/|#|\*|\/\*|<!--)/.test(line);
  return dirs.some((dir) => {
    try {
      return execFileSync('git', ['grep', '--untracked', '-hIE', '\\.(compass|knowledge)([/\'"`]|$)', '--', '.', ...NOT_READERS, ':(exclude,glob)**/.*'],
        { cwd: dir, encoding: 'utf8', maxBuffer: 50_000_000, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').some(named);
    } catch (err) {
      return err.status !== 1; // 1: không dòng nào khớp
    }
  }) || compassFiles(root, commands).some((file) => {
    try { return readFileSync(file, 'utf8').split('\n').some((line) => line.includes('spec.md') && named(line)); } catch { return false; }
  });
}
