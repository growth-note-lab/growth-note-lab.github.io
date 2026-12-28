import { appVersion } from './app-version.js';

const display = document.getElementById('build-status');
const workers = navigator.serviceWorker;

function queryVersion(controller) {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    function finish(version) {
      clearTimeout(timeout);
      channel.port1.close();
      channel.port2.close();
      resolve(version);
    }
    const timeout = setTimeout(() => finish(undefined), 2000);
    channel.port1.onmessage = ({ data }) => {
      finish(typeof data === 'string' && /^[0-9a-f]{20}$/.test(data) ? data : undefined);
    };
    try { controller.postMessage('taitai-version', [channel.port2]); }
    catch { finish(undefined); }
  });
}

function show(workerVersion, state) {
  display.textContent = `アプリ版 ${appVersion} ／ Service Worker版 ${workerVersion} ／ ${state}`;
}

async function readController() {
  const controller = workers?.controller;
  if (!controller) {
    show('未制御', '照合できません');
    return;
  }
  show('確認中', '照合中');
  const version = await queryVersion(controller);
  if (workers.controller !== controller) return;
  if (!version) show('確認できません', '応答なし');
  else show(version, version === appVersion ? '版一致' : '版不一致');
}

workers?.addEventListener('controllerchange', readController);
window.addEventListener('pageshow', readController);
readController();
