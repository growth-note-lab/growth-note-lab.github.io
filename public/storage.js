const DATABASE = 'growth-notebook-prototype-v1';
let connection;

function openDatabase() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('notebook');
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          connection = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { connection = undefined; throw error; });
  }
  return connection;
}

export async function getState() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('notebook').objectStore('notebook').get('current');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function commitSnapshot(snapshot, expectedRevision, signal) {
  if (signal?.aborted) throw new DOMException('復元を中止しました。', 'AbortError');
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('notebook', 'readwrite');
    const store = tx.objectStore('notebook');
    const read = store.get('current');
    const next = { revision: crypto.randomUUID(), snapshot };
    let failure;
    const abort = () => {
      failure = new DOMException('復元を中止しました。', 'AbortError');
      try { tx.abort(); } catch (error) {
        if (error.name !== 'InvalidStateError') throw error;
      }
    };
    const finish = () => signal?.removeEventListener('abort', abort);
    tx.oncomplete = () => { finish(); resolve(next); };
    tx.onabort = () => { finish(); reject(failure || tx.error || new Error('書き込みを中止しました。')); };
    tx.onerror = event => { failure ||= event.target.error; };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    read.onsuccess = () => {
      if (read.result?.revision !== expectedRevision) {
        failure = new Error('別の画面で記録が更新されました。画面を開き直してからやり直してください。');
        tx.abort();
        return;
      }
      store.put(next, 'current');
    };
  });
}
