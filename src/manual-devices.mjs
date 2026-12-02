/**
 * 手动添加的设备持久化。
 *
 * Docker Desktop（macOS/Windows）的 bridge 网络既不转发 SSDP 组播，也不转发广播，
 * 只能靠单播 TCP 拉设备描述。用户手动加一次后存到数据目录，重启容器自动带上，
 * 不用每次重新填 IP。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

function unique(list) {
  return [...new Set((list || []).map((s) => String(s || '').trim()).filter(Boolean))];
}

export async function loadManualDevices(file) {
  if (!file) return [];
  try {
    const text = await readFile(file, 'utf8');
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : data && Array.isArray(data.devices) ? data.devices : [];
    return unique(list);
  } catch {
    return [];
  }
}

export async function saveManualDevice(file, url) {
  if (!file || !url) return [];
  const list = unique([...(await loadManualDevices(file)), url]);
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify({ devices: list }, null, 2)}\n`, 'utf8');
  } catch {
    /* 数据目录只读时忽略，设备本次运行仍然有效 */
  }
  return list;
}

export default { loadManualDevices, saveManualDevice };
