import { compareOccurrence, dateBounds, occurrence } from './dates.js';
import { prepareImage, verifyImage, prepareExactIllustration } from './images.js';
import { STORES, checkAbort, identifier, rowValue, recordFields, eventFields } from './model.js';

export const DATABASE = 'taitai-formal-v1';
const VERSION = 1;
const request = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const id = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();
const groupRange = set => IDBKeyRange.bound([set], [set, []]);
const indexedRange = (set, value) => IDBKeyRange.bound([set, value], [set, value, []]);
const withoutSet = ({ set, dateKey, ...row }) => row;
const stored = (kind, set, row) => kind === 'records' && !row.deleted ? { ...row, set, dateKey: row.occurred.date ?? '' } : { ...row, set };

export async function openFoundation(name = DATABASE) {
  if (!name.startsWith('taitai-')) throw new Error('正式版専用のDB名が必要です。');
  const opening = indexedDB.open(name, VERSION);
  opening.onupgradeneeded = event => {
    if (event.oldVersion !== 0) throw new Error('未対応のDB移行です。');
    const database = opening.result;
    database.createObjectStore('meta');
    database.createObjectStore('restoreSessions', { keyPath: 'id' });
    for (const key of STORES) {
      const store = database.createObjectStore(key, { keyPath: ['set', 'id'] });
      if (key === 'records') {
        store.createIndex('kind', ['set', 'kind', 'id']);
        store.createIndex('date', ['set', 'dateKey', 'id']);
      }
      if (key === 'healthEvents' || key === 'photos') store.createIndex('parent', ['set', 'recordId', 'id']);
    }
    database.createObjectStore('printedVersions', { keyPath: ['set', 'recordId', 'jobId'] });
  };
  opening.onblocked = () => console.warn('別の画面がDBを使用しています。');
  const db = await request(opening);
  db.onversionchange = () => db.close();

  async function transaction(names, mode, work, signal) {
    checkAbort(signal);
    const tx = db.transaction(names, mode, mode==='readwrite' ? {durability:'strict'} : undefined);
    const abort = () => {
      try { tx.abort(); } catch (error) { if (error.name !== 'InvalidStateError') throw error; }
    };
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new DOMException('保存を中止しました。', 'AbortError'));
    });
    // A failing IndexedDB request can abort before the caller reaches the await below.
    done.catch(() => {});
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const result = await work(store => tx.objectStore(store));
      await done;
      return result;
    } catch (error) {
      abort();
      await done.catch(() => {});
      throw error;
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }

  const get = (store, key) => request(store.get(key));
  async function current(stores) {
    const active = await get(stores('meta'), 'active');
    if (!active) throw new Error('作業領域が見つかりません。');
    return active;
  }
  async function write(names, work, signal) {
    return transaction(['meta', ...names], 'readwrite', async stores => {
      const active = await current(stores);
      const value = await work(stores, active.set);
      await request(stores('meta').put({ set: active.set, revision: id() }, 'active'));
      return value;
    }, signal);
  }
  await transaction(['meta'], 'readwrite', async stores => {
    if (!(await get(stores('meta'), 'active'))) await request(stores('meta').add({ set: id(), revision: id() }, 'active'));
  });

  async function rowsFor(stores, store, set, index, value) {
    const target = stores(store);
    return request(index ? target.index(index).getAll(indexedRange(set, value)) : target.getAll(groupRange(set)));
  }
  async function recordAt(stores, set, recordId) {
    const row = await get(stores('records'), [set, identifier(recordId)]);
    return row && !row.deleted ? row : undefined;
  }
  function assertVersion(row, expected) {
    if (!row || row.version !== expected) throw new Error('記録が他の画面で更新または削除されました。');
  }

  async function saveRecord(input, { expectedVersion, dataset, expectedRevision, photos = [], events, signal } = {}) {
    checkAbort(signal);
    const proposed = recordFields(input);
    const recordId = input.id === undefined ? id() : identifier(input.id);
    if (!Array.isArray(photos) || photos.length > 5) throw new Error('添付は5枚までです。');
    const assets = [];
    for (const file of photos) {
      checkAbort(signal);
      assets.push({ id: id(), recordId, ...await prepareImage(file) });
    }
    return write(['records', 'photos', 'healthEvents'], async (stores, set) => {
      if ((input.id !== undefined || dataset !== undefined) && dataset !== set) throw new Error('利用中のデータが切り替わりました。');
      if(expectedRevision!==undefined&&(await current(stores)).revision!==expectedRevision)throw Error('編集を開いた後に記録が変更されました。編集を開き直してください。');
      const existing = await get(stores('records'), [set, recordId]);
      if (input.id !== undefined) assertVersion(existing?.deleted ? undefined : existing, expectedVersion);
      const photoIds = input.photoIds ?? existing?.photoIds ?? [];
      if (!Array.isArray(photoIds) || photoIds.length + assets.length > 5 || new Set(photoIds).size !== photoIds.length) throw new Error('添付は異なる写真5枚までです。');
      for (const photoId of photoIds) {
        const photo = await get(stores('photos'), [set, identifier(photoId)]);
        if (photo?.recordId !== recordId) throw new Error('別の記録の写真は添付できません。');
      }
      const now = stamp();
      const nextPhotos = [...photoIds, ...assets.map(item => item.id)];
      let eventsChanged = false;
      if (events !== undefined) {
        if (!Array.isArray(events) || events.length > 1000) throw new Error('イベント件数が上限を超えています。');
        const previous = await rowsFor(stores, 'healthEvents', set, 'parent', recordId);
        const before = new Map(previous.map(item => [item.id, item]));
        const seen = new Set();
        for (const event of events) {
          const eventId = event.id === undefined ? id() : identifier(event.id);
          const old = before.get(eventId);
          if (seen.has(eventId) || (event.id !== undefined && !old)) throw new Error('別の記録のイベント、または重複IDです。');
          seen.add(eventId);
          const fields = eventFields(event);
          if (old && JSON.stringify(fields) === JSON.stringify(eventFields(old))) continue;
          eventsChanged = true;
          const nextEvent = rowValue('healthEvents', { id: eventId, recordId, ...fields, enteredAt: old?.enteredAt ?? now, updatedAt: now });
          await request(stores('healthEvents').put({ ...nextEvent, set }));
        }
        for (const prior of previous) if (!seen.has(prior.id)) {
          eventsChanged = true;
          await request(stores('healthEvents').delete([set, prior.id]));
        }
      }
      if (existing && !eventsChanged && JSON.stringify(proposed) === JSON.stringify(recordFields(existing)) &&
          JSON.stringify(nextPhotos) === JSON.stringify(existing.photoIds)) {
        return { ...withoutSet(existing), dataset: set };
      }
      const record = rowValue('records', { id: recordId, ...proposed, enteredAt: existing?.enteredAt ?? now,
        updatedAt: now, version: (existing?.version ?? 0) + 1, photoIds: nextPhotos });
      for (const asset of assets) await request(stores('photos').add({ ...rowValue('photos', asset), set }));
      await request(stores('records').put(stored('records', set, record)));
      return { ...record, dataset: set };
    }, signal);
  }

  async function deleteRecord(recordId, expectedVersion, { dataset, signal } = {}) {
    return write(['records', 'healthEvents'], async (stores, set) => {
      if (dataset !== set) throw new Error('利用中のデータが切り替わりました。');
      const prior = await recordAt(stores, set, recordId);
      assertVersion(prior, expectedVersion);
      const events = await rowsFor(stores, 'healthEvents', set, 'parent', recordId);
      for (const event of events) await request(stores('healthEvents').delete([set, event.id]));
      await request(stores('records').put({ set, id: recordId, deleted: true, version: prior.version + 1, enteredAt: prior.enteredAt, updatedAt: stamp() }));
    }, signal);
  }

  async function listRecords({ kind, query = '', from, to, includeUnknown = !from && !to } = {}) {
    const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('ja');
    const needle = normalize(query);
    for (const date of [from, to]) if (date !== undefined) occurrence({precision:'day', date});
    if (from && to && from > to) throw Error('検索期間が逆です。');
    const within = occurred => {
      const bounds=dateBounds(occurred);
      return bounds ? !((from && bounds[1] < from) || (to && bounds[0] > to)) : includeUnknown;
    };
    const match = value => normalize(value).includes(needle);
    const scanEvents=Boolean(needle||from||to);
    return transaction(scanEvents?['meta','records','healthEvents']:['meta','records'],'readonly',async stores=>{
      const {set}=await current(stores);
      const rows=await rowsFor(stores,'records',set,kind===undefined?null:'kind',kind);
      const eventsByRecord=new Map();
      if(scanEvents)for(const e of await rowsFor(stores,'healthEvents',set)){
        if(!eventsByRecord.has(e.recordId))eventsByRecord.set(e.recordId,[]);
        eventsByRecord.get(e.recordId).push(e);
      }
      return rows.filter(r=>{
        if(r.deleted)return false;
        const parentMatches=match(r.title+' '+r.body);
        if(parentMatches&&within(r.occurred))return true;
        return (eventsByRecord.get(r.id)||[]).some(e=>within(e.occurred)&&(parentMatches||match(e.kind+' '+e.text+' '+(e.value??'')+(e.unit??''))));
      }).sort(compareOccurrence).map(r=>({...withoutSet(r),dataset:set}));
    });
  }

  async function getRecord(recordId) {
    return transaction(['meta', 'records', 'healthEvents'], 'readonly', async stores => {
      const { set } = await current(stores);
      const record = await recordAt(stores, set, recordId);
      if (!record) return undefined;
      const events = await rowsFor(stores, 'healthEvents', set, 'parent', recordId);
      return { ...withoutSet(record), dataset: set, events: events.sort(compareOccurrence).map(withoutSet) };
    });
  }

  const checkedReferences = async (stores, set, kind, row) => {
    if (kind === 'records' && !row.deleted) {
      for (const photoId of row.photoIds) if ((await get(stores('photos'), [set, photoId]))?.recordId !== row.id) throw new Error('写真の関連が一致しません。');
    }
    if (kind === 'photos' && !(await get(stores('records'), [set, row.recordId]))) throw new Error('写真の所属記録がありません。');
    if (kind === 'healthEvents' && !(await recordAt(stores, set, row.recordId))) throw new Error('イベントの所属記録がありません。');
    if (kind === 'settings') {
      if(row.id==='legacy-migration'){
        for(const m of row.mappings)if(!(await get(stores('records'),[set,m.recordId])))throw Error('移行元の記録が不足しています。');
      }
      for (const ref of [row.headingId, row.watermarkId]) if (ref && !(await get(stores('illustrations'), [set, ref]))) throw new Error('設定用のイラストがありません。');
    }
    if (kind === 'printJobs') {
      for (const target of row.targets) {
        const record = await get(stores('records'), [set, target.recordId]);
        if (!record || record.version < target.version) throw new Error('印刷対象の版が存在しません。');
      }
    }
  };
  const addPrintIndex = async (stores, set, job) => {
    for (const target of job.targets) await request(stores('printedVersions').add({ set, jobId: job.id, ...target }));
  };

  const handles = new WeakMap();
  async function capturePrint(recordIds) {
    if (!Array.isArray(recordIds) || !recordIds.length || recordIds.length > 100 || new Set(recordIds).size !== recordIds.length) throw new Error('印刷対象は1〜100記録です。');
    return transaction(['meta', 'records', 'healthEvents', 'photos', 'profiles','settings','illustrations'], 'readonly', async stores => {
      const { set, revision } = await current(stores);
      const entries = [];
      let photoBytes = 0;
      for (const recordId of recordIds) {
        const record = await recordAt(stores, set, recordId);
        if (!record) throw new Error('印刷する記録が見つかりません。');
        const events = (await rowsFor(stores, 'healthEvents', set, 'parent', recordId)).sort(compareOccurrence).map(withoutSet);
        const photos = [];
        for (const photoId of record.photoIds) {
          const photo = await get(stores('photos'), [set, photoId]);
          if (photo?.recordId !== record.id) throw new Error('印刷用画像が見つかりません。');
          photoBytes += photo.image.size;
          if (photoBytes > 32 * 1024 * 1024) throw new Error('写真が多すぎます。期間を分けて印刷してください。');
          photos.push(photo.image);
        }
        entries.push({ ...withoutSet(record), events, photos });
      }
      const profile = await get(stores('profiles'), [set, 'child']);
      const capture = { entries, birthDate: profile?.birthDate ?? null, artwork:await artworkAt(stores,set) };
      handles.set(capture, { set, revision, targets: entries.map(r => ({ recordId: r.id, version: r.version })) });
      return capture;
    });
  }

  async function confirmPrint(capture, { confirmed, signal, requireCurrent=false } = {}) {
    const saved = handles.get(capture);
    if (!confirmed || !saved || confirmed !== true || saved.pending) throw new Error('紙面の確認が必要です。');
    saved.pending = true;
    try {
      const job = await write(['records', 'printJobs', 'printedVersions'], async (stores, set) => {
        if (saved.set !== set) throw new Error('利用中のデータが切り替わりました。');
        if(requireCurrent&&(await current(stores)).revision!==saved.revision)throw Error('紙面作成後に記録が変更されました。もう一度PDFを作って確認してください。');
        const row = rowValue('printJobs', { id: id(), confirmedAt: stamp(), targets: saved.targets });
        await checkedReferences(stores, set, 'printJobs', row);
        await request(stores('printJobs').add({ ...row, set }));
        await addPrintIndex(stores, set, row);
        return row;
      }, signal);
      handles.delete(capture);
      return job;
    } finally { saved.pending = false; }
  }

  async function printStatus(recordId) {
    return transaction(['meta', 'records', 'printedVersions'], 'readonly', async stores => {
      const { set } = await current(stores);
      const record = await recordAt(stores, set, recordId);
      if (!record) return undefined;
      const versions = await request(stores('printedVersions').getAll(indexedRange(set, recordId)));
      return versions.some(item => item.version === record.version) ? 'printed' : versions.length ? 'reprint' : 'unprinted';
    });
  }

  async function savePreferences(kind, input, { expectedRevision, signal } = {}) {
    const row = rowValue(kind, input);
    return write(['profiles', 'illustrations', 'settings', 'records'], async (stores, set) => {
      if ((await current(stores)).revision !== expectedRevision) throw new Error('設定が他の画面で変更されました。');
      await checkedReferences(stores, set, kind, row);
      if(kind==='profiles'){
        const prior=await get(stores('profiles'),[set,'child']);
        if((prior?.birthDate??null)!==row.birthDate){
          for(const record of await rowsFor(stores,'records',set))if(!record.deleted){
            const next=rowValue('records',{...record,version:record.version+1,updatedAt:stamp()});
            await request(stores('records').put(stored('records',set,next)));
          }
        }
      }
      await request(stores(kind).put({ ...row, set }));
      return row;
    }, signal);
  }

  async function addIllustration(file, { signal } = {}) {
    const image = { id: id(), ...await prepareImage(file, 'illustrations') };
    return write(['illustrations'], async (stores, set) => {
      await request(stores('illustrations').add({ ...rowValue('illustrations', image), set }));
      return image.id;
    }, signal);
  }

  async function saveAppearance(input,{headingFile,watermarkFile,expectedRevision,expectedSet,signal}={}){
  const assets=[];
  for(const [field,file] of [['headingId',headingFile],['watermarkId',watermarkFile]])if(file){
   const image={id:id(),...await prepareExactIllustration(file)};
   input={...input,[field]:image.id};assets.push(rowValue('illustrations',image));
  }
  const row=rowValue('settings',input);
  return write(['illustrations','settings'],async(stores,set)=>{
   const currentState=await current(stores);
   if(currentState.revision!==expectedRevision||set!==expectedSet)throw Error('保存領域・設定が変わりました。開き直してください。');
   for(const asset of assets)await request(stores('illustrations').add({...asset,set}));
   await checkedReferences(stores,set,'settings',row);
   await request(stores('settings').put({...row,set}));return row;
  },signal);
 }
 async function listIllustrations(){
  return transaction(['meta','illustrations'],'readonly',async stores=>{
   const {set}=await current(stores);
   return (await request(stores('illustrations').getAllKeys(groupRange(set)))).map(key=>key[1]);
  });
 }
 async function appearanceSnapshot(){
  return transaction(['meta','settings','illustrations'],'readonly',async stores=>{
   const {set}=await current(stores);return artworkAt(stores,set);
  });
 }
 async function artworkAt(stores,set){
  const row=await get(stores('settings'),[set,'appearance']);
  if(!row)return {};
  const result={settings:withoutSet(row)};
  for(const [flag,ref,key] of [['showHeading','headingId','heading'],['showWatermark','watermarkId','watermark']])if(row[flag]&&row[ref]){
   const asset=await get(stores('illustrations'),[set,row[ref]]);
   if(!asset)throw Error('設定用の絵がありません。');
   result[key]=asset.image;
  }
  return result;
 }
 async function getPreferences() {
    return transaction(['meta', 'profiles', 'settings'], 'readonly', async stores => {
      const { set, revision } = await current(stores);
      const profile = await get(stores('profiles'), [set, 'child']);
      const settings = await get(stores('settings'), [set, 'appearance']);
      return { revision, profile: profile && withoutSet(profile), settings: settings && withoutSet(settings) };
    });
  }

  async function photoAlbum(recordId,{dataset,expectedVersion}={}){
 return transaction(['meta','records','photos'],'readonly',async stores=>{
  const {set}=await current(stores);
  const record=await recordAt(stores,set,recordId);
  if(set!==dataset||!record||record.version!==expectedVersion)throw Error('記録が他の画面で更新されました。');
  const keys=await request(stores('photos').index('parent').getAllKeys(indexedRange(set,recordId)));
  return keys.map(key=>key[1]);
 });
}
async function getImage(kind, imageId, { thumbnail = false, dataset } = {}) {
    if (!['photos', 'illustrations'].includes(kind)) throw new Error('画像種別が不正です。');
    return transaction(['meta', kind], 'readonly', async stores => {
      const { set } = await current(stores);
      if(dataset!==undefined&&dataset!==set)throw Error('利用中のデータが切り替わりました。');
      const row = await get(stores(kind), [set, identifier(imageId)]);
      return row?.[thumbnail ? 'thumbnail' : 'image'];
    });
  }

  async function describe() {
    return transaction(['meta', ...STORES], 'readonly', async stores => {
      const active = await current(stores);
      const counts = {};
      for (const store of STORES) counts[store] = await request(stores(store).count(groupRange(active.set)));
      return { ...active, counts };
    });
  }

  async function nextRow(kind, set, after, { revision, staged = false } = {}) {
    return transaction(['meta', 'restoreSessions', kind], 'readonly', async stores => {
      if (staged) {
        if (!(await get(stores('restoreSessions'), set))) throw new Error('復元領域が見つかりません。');
      } else {
        const now = await current(stores);
        if (now.set !== set || now.revision !== revision) throw new Error('書き出し中にデータが変更されました。');
      }
      const range = after === undefined ? groupRange(set) : IDBKeyRange.bound([set, after], [set, []], true);
      const cursor = await request(stores(kind).openCursor(range));
      return cursor && withoutSet(cursor.value);
    });
  }

  async function startRestore({ expected, signal } = {}) {
    return transaction(['meta', 'restoreSessions'], 'readwrite', async stores => {
      const base = await current(stores);
      if (expected && (expected.set !== base.set || expected.revision !== base.revision)) {
        throw new Error('復元の開始後に既存データが更新されました。');
      }
      const session = { id: id(), base, createdAt: stamp(), phase: 'staging' };
      await request(stores('restoreSessions').add(session));
      return session;
    }, signal);
  }

  async function stageRow(session, kind, input, signal) {
    const row = rowValue(kind, input);
    await transaction(['restoreSessions', kind], 'readwrite', async stores => {
      if ((await get(stores('restoreSessions'), session.id))?.phase !== 'staging') throw new Error('復元領域は書き込みできません。');
      await request(stores(kind).add(stored(kind, session.id, row)));
    }, signal);
  }

  async function finishRestore(session, counts, signal, {verifyOnly=false}={}) {
    await transaction(['restoreSessions'], 'readwrite', async stores => {
      const row = await get(stores('restoreSessions'), session.id);
      if (row?.phase !== 'staging') throw new Error('復元領域が見つかりません。');
      await request(stores('restoreSessions').put({ ...row, phase: 'validating' }));
    }, signal);
    for (const kind of STORES) {
      let after, count = 0, row;
      while ((row = await nextRow(kind, session.id, after, { staged: true }))) {
        checkAbort(signal);
        // Test the stored representation before making staged data visible.
        if (kind === 'photos' || kind === 'illustrations') await verifyImage(row, kind);
        await transaction([...STORES, 'restoreSessions', 'printedVersions'], 'readwrite', async stores => {
          if ((await get(stores('restoreSessions'), session.id))?.phase !== 'validating') throw new Error('復元領域が見つかりません。');
          await checkedReferences(stores, session.id, kind, row);
          if (kind === 'printJobs') await addPrintIndex(stores, session.id, row);
        }, signal);
        after = row.id;
        count++;
      }
      if (count !== counts[kind]) throw new Error('復元件数が目録と一致しません。');
    }
    await transaction(['meta', 'restoreSessions'], 'readwrite', async stores => {
      const active = await current(stores);
      const row = await get(stores('restoreSessions'), session.id);
      if (row?.phase !== 'validating' || active.set !== row.base.set || active.revision !== row.base.revision) {
        throw new Error('復元中に既存データが更新されました。');
      }
      if(verifyOnly)return;
      await request(stores('meta').add({ set: active.set, retainedAt: stamp() }, 'retained:' + active.set));
      await request(stores('meta').put({ set: session.id, revision: id() }, 'active'));
      await request(stores('restoreSessions').delete(session.id));
    }, signal);
    if(verifyOnly)await discardRestore(session.id);
  }

  async function emptyLab(signal) {
    if (name !== 'taitai-foundation-lab-v1') throw new Error('試験領域だけを切り替えられます。');
    await transaction(['meta'], 'readwrite', async stores => {
      const active = await current(stores);
      await request(stores('meta').add({ set: active.set, retainedAt: stamp() }, 'retained:' + active.set));
      await request(stores('meta').put({ set: id(), revision: id() }, 'active'));
    }, signal);
  }

  const restoreLock = 'taitai:restore:' + name;
  function runRestore(work, signal) {
    return navigator.locks ? navigator.locks.request(restoreLock, { signal }, work) : work();
  }

  async function confirmBackup(snapshot, { confirmed = false } = {}) {
    if (!confirmed) throw new Error('保存先で全ファイルを確認してください。');
    const value = { set: identifier(snapshot.set), revision: identifier(snapshot.revision), confirmedAt: stamp() };
    await transaction(['meta'], 'readwrite', async stores => {
      if ((await current(stores)).set !== value.set) throw new Error('保存確認前に現用データが切り替わりました。');
      await request(stores('meta').put(value, 'lastBackup'));
    });
    return value;
  }

  async function backupStatus() {
    return transaction(['meta'], 'readonly', async stores => {
      const active = await current(stores);
      const last = await get(stores('meta'), 'lastBackup');
      return { last, sameSet: Boolean(last&&last.set===active.set), changed: !last || last.set !== active.set || last.revision !== active.revision };
    });
  }

  async function capacityReport(signal) {
    const scan = async stagingSafe => transaction(['meta', 'restoreSessions', ...STORES], 'readonly', async stores => {
      const active = await current(stores);
      const retained = await request(stores('meta').getAll(IDBKeyRange.bound('retained:', 'retained:\uffff')));
      const pending = await request(stores('restoreSessions').getAll());
      const areas = [{ id: active.set, type: 'active', revision:active.revision },
        ...retained.map(row => ({ id: row.set, type: 'retained', at: row.retainedAt })),
        ...pending.map(row => ({ id: row.id, type: stagingSafe ? 'abandoned' : 'pending', at: row.createdAt }))];
      const encoder = new TextEncoder();
      for (const area of areas) {
        area.bytes = 0;
        area.records = 0;
        area.photos = 0;
        for (const kind of STORES) {
          await new Promise((resolve, reject) => {
            const req = stores(kind).openCursor(groupRange(area.id));
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return resolve();
              const { image, thumbnail, ...metadata } = cursor.value;
              area.bytes += (image?.size ?? 0) + (thumbnail?.size ?? 0) + encoder.encode(JSON.stringify(metadata)).byteLength;
              if (kind === 'records' && !metadata.deleted) area.records++;
              if (kind === 'photos') area.photos++;
              cursor.continue();
            };
          });
        }
      }
      return areas;
    }, signal);
    return navigator.locks ? navigator.locks.request(restoreLock, { ifAvailable: true }, lock => scan(Boolean(lock))) : scan(false);
  }

  async function discardArea(area, confirmed) {
    if (confirmed !== true) throw new Error('削除する領域の確認が必要です。');
    if (area.type === 'retained') return discardRetainedDataset(area.id, { confirmed });
    if (area.type !== 'abandoned' || !navigator.locks) return false;
    return navigator.locks.request(restoreLock, { ifAvailable: true }, lock => lock ? discardRestore(area.id) : false);
  }

  async function listPendingRestores() {
    return transaction(['restoreSessions'], 'readonly', stores => request(stores('restoreSessions').getAll()));
  }

  async function discardRestore(restoreId) {
    return transaction(['meta', 'restoreSessions', ...STORES, 'printedVersions'], 'readwrite', async stores => {
      const entry = await get(stores('restoreSessions'), identifier(restoreId));
      if (!entry || (await current(stores)).set === restoreId) return false;
      for (const kind of [...STORES, 'printedVersions']) await request(stores(kind).delete(groupRange(restoreId)));
      await request(stores('restoreSessions').delete(restoreId));
      return true;
    });
  }

  async function activateRetained(set,{expected,retainedAt,confirmed=false,signal}={}){
 if(confirmed!==true||!expected||typeof retainedAt!=='string')throw Error('切り替える保存領域を確認してください。');
 const target=identifier(set);
 const change=()=>transaction(['meta','restoreSessions'],'readwrite',async stores=>{
  const active=await current(stores),key='retained:'+target,retained=await get(stores('meta'),key);
  if(active.set!==expected.set||active.revision!==expected.revision||!retained||retained.set!==target||retained.retainedAt!==retainedAt||active.set===target)throw Error('確認後に保存領域が変更されました。容量を確認し直してください。');
  if(await request(stores('restoreSessions').count()))throw Error('未確定の復元作業があります。先に状態を確認してください。');
  // Unique active revision invalidates edits opened before a switch, including a round trip.
  await request(stores('meta').add({set:active.set,retainedAt:stamp()},'retained:'+active.set));
  await request(stores('meta').delete(key));
  const next={set:target,revision:id()};
  await request(stores('meta').put(next,'active'));return next;
 },signal);
 if(navigator.locks)return navigator.locks.request(restoreLock,{ifAvailable:true,signal},lock=>{
  if(!lock)throw Error('復元処理中です。終了してから確認してください。');return change();
 });
 return change();
}
async function listRetainedDatasets() {
    return transaction(['meta'], 'readonly', stores => request(stores('meta').getAll(IDBKeyRange.bound('retained:', 'retained:\uffff'))));
  }

  async function discardRetainedDataset(set, { confirmed = false } = {}) {
    if (confirmed !== true) throw new Error('旧データ領域を削除する確認が必要です。');
    return transaction(['meta', ...STORES, 'printedVersions'], 'readwrite', async stores => {
      const key = 'retained:' + identifier(set);
      if (!(await get(stores('meta'), key)) || (await current(stores)).set === set) return false;
      for (const kind of [...STORES, 'printedVersions']) await request(stores(kind).delete(groupRange(set)));
      await request(stores('meta').delete(key));
      return true;
    });
  }

  return { close: () => db.close(), saveRecord, deleteRecord, listRecords, getRecord, capturePrint, confirmPrint,
    printStatus, addIllustration, saveAppearance, appearanceSnapshot, listIllustrations, getPreferences, photoAlbum, getImage, saveProfile: (input, options) => savePreferences('profiles', input, options),
    saveSettings: (input, options) => savePreferences('settings', input, options), describe, nextRow,
    startRestore, stageRow, finishRestore, discardRestore, listPendingRestores, listRetainedDatasets, activateRetained, discardRetainedDataset,
    runRestore, confirmBackup, backupStatus, capacityReport, discardArea, emptyLab };
}
