import { statSync } from 'node:fs';
import path from 'node:path';
import { secretFiles } from './task-hash.mjs';

// Dấu của những thứ quyết được kết quả một lệnh test mà mã băm nguồn không thấy đổi. `check` chỉ dùng lại kết
// quả khi dấu này còn y nguyên:
//   - file `.env`: mã băm chỉ giữ cỡ của nó, vì mã băm nội dung làm lộ giá trị (CP-40). Ở đây thêm mtime;
//   - gói đã cài: file mà trình quản lý gói ghi lại sau mỗi lần cài;
//   - bản Node đang chạy Compass.
// Còn lại thì không thấy được: file bị git bỏ qua, một file sửa tay trong `node_modules`, database, dịch vụ ngoài.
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

export function runEnvStamp(root, taskId, dirs) {
  const files = secretFiles(root, taskId).map((rel) => path.join(root, rel));
  for (const dir of new Set([root, ...dirs])) files.push(...INSTALLED.map((f) => path.join(dir, f)));
  return [process.version, ...files.map((f) => [path.relative(root, f), stamp(f)]).filter(([, s]) => s !== null)];
}
