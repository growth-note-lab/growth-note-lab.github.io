import {startPair, rootKey, pairLock, assertPair, trialMode} from './backup-route.js';
const DATABASE = 'taitai-paired-check-base-20261222-'+trialMode;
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

export async function getState(pair=startPair) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('notebook').objectStore('notebook').get(rootKey(pair));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function commitSnapshot(snapshot, expectedRevision, signal) {
  return pairLock(() => {
    assertPair(startPair);
    return writePairSnapshot(snapshot, expectedRevision, signal, startPair);
  },signal);
}

// Caller holds the pair lock; staged generations are not visible until activation.
export async function writePairSnapshot(snapshot, expectedRevision, signal, pair) {
  if (signal?.aborted) throw new DOMException('復元を中止しました。', 'AbortError');
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('notebook', 'readwrite', {durability:'strict'});
    const store = tx.objectStore('notebook');
    const read = store.get(rootKey(pair));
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
      try { store.put(next, rootKey(pair)); } catch (error) { failure=error; tx.abort(); }
    };
  });
}

export async function discardPairSnapshot(pair) {
  if (!pair || pair===startPair) throw Error('使用中の保存先は変更しません。');
  const db=await openDatabase();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('notebook','readwrite');
    tx.oncomplete=()=>resolve(); tx.onabort=()=>reject(tx.error);
    tx.objectStore('notebook').delete(rootKey(pair));
  });
}
