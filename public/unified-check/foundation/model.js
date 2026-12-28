import { occurrence } from './dates.js';
import { assertRaster } from './images.js';

export const STORES = Object.freeze(['profiles', 'records', 'healthEvents', 'photos', 'illustrations', 'settings', 'printJobs']);
export const identifier = id => {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)) throw new Error('IDが不正です。');
  return id;
};
const text = (value, max, required = false) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error('入力値の長さが不正です。');
  return value;
};
const version = value => {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('保存版が不正です。');
  return value;
};
const instant = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw new Error('入力・更新日時が不正です。');
  return value;
};

export function recordFields(input) {
  const result = {
    kind: text(input.kind, 40, true), title: text(input.title, 200, true),
    body: text(input.body ?? '', 30000), occurred: occurrence(input.occurred),
  };
  for (const [field, max] of [['heightCm', 300], ['weightKg', 500]]) {
    if (input[field] === undefined) continue;
    if (!Number.isFinite(input[field]) || input[field] <= 0 || input[field] > max) throw new Error('測定値が範囲外です。');
    result[field] = input[field];
  }
  return result;
}

export function eventFields(input) {
  const result = {
    kind: text(input.kind, 40, true), text: text(input.text ?? '', 4000),
    occurred: occurrence(input.occurred),
  };
  if (input.value !== undefined) {
    if (!Number.isFinite(input.value)) throw new Error('イベントの数値が不正です。');
    result.value = input.value;
  }
  if (input.unit !== undefined) result.unit = text(input.unit, 32);
  return result;
}

export function rowValue(store, row) {
  const id = identifier(row?.id);
  switch (store) {
    case 'profiles': {
      if (id !== 'child') throw new Error('プロフィールは1人分です。');
      const birthDate = row.birthDate == null ? null : occurrence({ precision: 'day', date: row.birthDate }).date;
      return { id, birthDate, name: text(row.name ?? '', 80) };
    }
    case 'records': {
      const stamp = { id, version: version(row.version), enteredAt: instant(row.enteredAt), updatedAt: instant(row.updatedAt) };
      if (row.deleted === true) return { ...stamp, deleted: true };
      if (!Array.isArray(row.photoIds) || row.photoIds.length > 5 || new Set(row.photoIds).size !== row.photoIds.length) throw new Error('添付は異なる写真5枚までです。');
      return { ...stamp, ...recordFields(row), photoIds: row.photoIds.map(identifier) };
    }
    case 'healthEvents':
      return { id, recordId: identifier(row.recordId), enteredAt: instant(row.enteredAt), updatedAt: instant(row.updatedAt), ...eventFields(row) };
    case 'photos':
    case 'illustrations': {
      assertRaster(row, store);
      const image = { id, image: row.image, thumbnail: row.thumbnail, width: row.width, height: row.height };
      return store === 'photos' ? { ...image, recordId: identifier(row.recordId) } : image;
    }
    case 'settings': {
      // Proposal only: this metadata retains old timeline print history separately.
      if(id==='legacy-migration'){
        if(row.sourceVersion!==1||!Array.isArray(row.mappings)||row.mappings.length>128)
          throw Error('旧記録の移行情報が不正です。');
        const byLegacy=new Set(),byRecord=new Set();
        const mappings=row.mappings.map(m=>{
          const legacyId=identifier(m.legacyId),recordId=identifier(m.recordId);
          if(byLegacy.has(legacyId)||byRecord.has(recordId)||!Array.isArray(m.measurements)||m.measurements.length>12)
            throw Error('旧記録の対応が不正です。');
          byLegacy.add(legacyId);byRecord.add(recordId);
          const measurements=m.measurements.map(v=>{
            if(!Array.isArray(v)||v.length!==3||!/^([1-9]|1[012])月$/.test(v[0])||
              !Number.isFinite(v[1])||v[1]<20||v[1]>250||!Number.isFinite(v[2])||v[2]<1||v[2]>200)
              throw Error('旧測定値が不正です。');
            return [...v];
          });
          return {legacyId,recordId,measurements,printedAt:m.printedAt===null?null:instant(m.printedAt)};
        });
        return {id,sourceVersion:1,migratedAt:instant(row.migratedAt),mappings,
          timelinePrintedAt:row.timelinePrintedAt===null?null:instant(row.timelinePrintedAt)};
      }

      if (id !== 'appearance' || !['natural', 'pop', 'colorful'].includes(row.theme) ||
          !Number.isFinite(row.opacity) || row.opacity < 0 || row.opacity > 1 ||
          typeof row.showHeading !== 'boolean' || typeof row.showWatermark !== 'boolean') throw new Error('外観設定が不正です。');
      return { id, theme: row.theme, opacity: row.opacity, showHeading: row.showHeading, showWatermark: row.showWatermark,
        headingId: row.headingId == null ? null : identifier(row.headingId), watermarkId: row.watermarkId == null ? null : identifier(row.watermarkId) };
    }
    case 'printJobs': {
      if (!Array.isArray(row.targets) || !row.targets.length || row.targets.length > 100 ||
        new Set(row.targets.map(target => target.recordId)).size !== row.targets.length) throw new Error('印刷対象が不正です。');
      return { id, confirmedAt: instant(row.confirmedAt),
        targets: row.targets.map(target => ({ recordId: identifier(target.recordId), version: version(target.version) })) };
    }
    default:
      throw new Error('未対応のデータ種別です。');
  }
}

export function checkAbort(signal) {
  if (signal?.aborted) throw new DOMException('処理を中止しました。', 'AbortError');
}
