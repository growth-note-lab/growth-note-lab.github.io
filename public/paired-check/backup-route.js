// Non-public trial. One pointer selects the pair; no existing database is overwritten.
const mode=new URLSearchParams(location.search).get('mode')==='restore'?'target':'source';
export const trialMode=mode;
const key='taitai-paired-check-20261222-'+mode;
export function currentPair() {
  if (!location.pathname.startsWith('/paired-check/') || !['growth-note-lab.github.io','localhost','127.0.0.1','[::1]'].includes(location.hostname)) throw Error('開発用の画面です。');
  const pair=localStorage.getItem(key);
  if (pair!==null && !/^[a-f0-9-]{36}$/.test(pair)) throw Error('保存先を確認できません。');
  return pair;
}
export function pairLock(work,signal) {
  if (!navigator.locks) throw Error('この環境では安全に保存先を確認できません。');
  return navigator.locks.request(key,signal ? {signal} : {},work);
}
export function assertPair(expected) {
  if (expected!==currentPair()) throw Error('別の画面で復元されました。このページを開き直してください。');
}
export function activatePair(pair,expected) {
  assertPair(expected);
  localStorage.setItem(key,pair);
}
export function rootKey(pair) { return pair ? 'pair:'+pair : 'current'; }
export function growthName(pair) { return 'taitai-paired-check-growth-20261222-'+mode+(pair?'-'+pair:''); }
export const startPair=currentPair();
