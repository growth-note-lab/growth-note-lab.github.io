let access;
let offset = 0;
self.onmessage = async ({ data: { command, value } }) => {
  try {
    if (command === 'open') {
      access = await value.createSyncAccessHandle();
    } else if (command === 'write') {
      const bytes = value instanceof Blob ? new Uint8Array(await value.arrayBuffer()) : value;
      const written = access.write(bytes, { at: offset });
      if (written !== bytes.byteLength) throw new DOMException('一時ファイルに書き込めませんでした。', 'QuotaExceededError');
      offset += written;
    } else if (command === 'close') {
      access.flush();
      access.close();
      access = undefined;
    }
    self.postMessage({});
  } catch (error) {
    self.postMessage({ name: error.name, error: error.message });
  }
};
