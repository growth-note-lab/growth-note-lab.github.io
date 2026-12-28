import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const root = new URL('./public/', import.meta.url);
const vendor = JSON.parse(await readFile(new URL('./vendor-lock.json', import.meta.url), 'utf8'));
const cacheFiles = new Set([
  'app.js', 'app-version.js', 'version-status.js', 'app.webmanifest', 'archive.js', 'index.html', 'print.js', 'records.js',
  'foundation-lab.html',
  ...['dates', 'images', 'image-source', 'jpeg', 'model', 'database', 'backup', 'printing', 'lab', 'volumes', 'volume-writer', 'fixtures'].map(name => `foundation/${name}.js`),
  'storage.js', 'style.css', 'viewer.js', 'assets/icon-192.png', 'assets/icon-512.png',
  ...Array.from({ length: 5 }, (_, i) => `assets/sample-${i + 1}.jpg`),
  'vendor/fontkit.umd.min.js', 'vendor/noto-sans-jp.ttf', 'vendor/pdf-lib.min.js',
  'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs',
]);

// iPhone sample only. Independently pinned; excluded from the installed app version and cache.
const trialFiles = {
  "growth-check/assets/sample-1.jpg": "a430ae5e5ce67d2e202d3ac446564a9024a20d841c4d6d7821b2deca04357774",
  "growth-check/foundation/backup.js": "67c16c4af30e7ad70b04ce306da7325031eb483a0d059f16386b198ac1a7149a",
  "growth-check/foundation/database.js": "c93d94d8c74442f4818269e2de53029acba2273a16448462981176957693cd58",
  "growth-check/foundation/dates.js": "9b83849ac55c8af09dd51f3dd2c347f9e80e19c9d4e5d8ce8bb2380d67542bbf",
  "growth-check/foundation/image-source.js": "f65066d2681a5a0be9dd8aca776e932c11c601a7b0963b942553bc75b4adde54",
  "growth-check/foundation/images.js": "ba0d643556c764e49dab1b417f35124b7be184e8f1cf0e1f951744de9b90ab3e",
  "growth-check/foundation/jpeg.js": "352504d4e680ae6d82387ffde3bd122719de480616d99acff40e1a65b76ed1a7",
  "growth-check/foundation/model.js": "9b7fe6783b5719dc4a03f3740846c3738bc9864fbb2546ab9101886367a9a463",
  "growth-check/foundation/volume-writer.js": "61772734cc378be6801e3d0fe2d56c6909311cebe4cc02367ebc83f27661c8e4",
  "growth-check/foundation/volumes.js": "43445f9c6b1deea515511afcd73951d1281e9d17dbac1e33d7cb3be86de66ac2",
  "growth-check/growth-series.js": "eb552c9e45740b46d98c4a9c915d5455228c17db2a88e98d48e50480867a39bf",
  "growth-check/growth-trial.css": "702303c044dea271c727e651b97ac8daf9103b93189ef2ae160acd6e48b60e95",
  "growth-check/growth-trial.js": "50ad32381282036928bea6bd1d3276d6f6ff35098b6a7eb4682ec7bc66c809aa",
  "growth-check/index.html": "6ebb98dbc15b659f50bde89bc402801b5e66c0e915bcf09c4a08fc331db95779",
  "growth-check/print.js": "45363adc2ed6ba4d03511dac5c4e7c18dd735b7c51769a7771ce601d8a7ebd90",
  "growth-check/records.js": "f34d5fa6cfc3437956b7fae77ffc45730ee1c269881c8de7aeb430548688bf78",
  "growth-check/sw.js": "d997388f799e9767064b9493cbd790f52a9f19fe3701771b59a75098bef1d26e",
  "growth-check/vendor/NotoSansJP-OFL.txt": "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9",
  "growth-check/vendor/fontkit-LICENSE": "cf22b8198f0886a8d4626121579114f23141070e1fceab02ab3c1c361e163440",
  "growth-check/vendor/fontkit.umd.min.js": "d8df561b9fba98e24f2e5130e40948809281bbbc55a20c412359f1a0a5eb35a6",
  "growth-check/vendor/noto-sans-jp.ttf": "ec7f2a1d1ec1079939b00fa6a753a443abd27631b4c185351f11f05955b05f96",
  "growth-check/vendor/pdf-lib-LICENSE.md": "f2c9fc00fdb66eb99ac156ba52d734af66d8d309f65753ae809ad34ee2883bcb",
  "growth-check/vendor/pdf-lib.min.js": "0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f"
};
Object.assign(trialFiles, {
  "restore-check/assets/sample-1.jpg": "a430ae5e5ce67d2e202d3ac446564a9024a20d841c4d6d7821b2deca04357774",
  "restore-check/foundation/backup.js": "67c16c4af30e7ad70b04ce306da7325031eb483a0d059f16386b198ac1a7149a",
  "restore-check/foundation/database.js": "c93d94d8c74442f4818269e2de53029acba2273a16448462981176957693cd58",
  "restore-check/foundation/dates.js": "9b83849ac55c8af09dd51f3dd2c347f9e80e19c9d4e5d8ce8bb2380d67542bbf",
  "restore-check/foundation/image-source.js": "f65066d2681a5a0be9dd8aca776e932c11c601a7b0963b942553bc75b4adde54",
  "restore-check/foundation/images.js": "ba0d643556c764e49dab1b417f35124b7be184e8f1cf0e1f951744de9b90ab3e",
  "restore-check/foundation/jpeg.js": "352504d4e680ae6d82387ffde3bd122719de480616d99acff40e1a65b76ed1a7",
  "restore-check/foundation/model.js": "9b7fe6783b5719dc4a03f3740846c3738bc9864fbb2546ab9101886367a9a463",
  "restore-check/foundation/volume-writer.js": "61772734cc378be6801e3d0fe2d56c6909311cebe4cc02367ebc83f27661c8e4",
  "restore-check/foundation/volumes.js": "43445f9c6b1deea515511afcd73951d1281e9d17dbac1e33d7cb3be86de66ac2",
  "restore-check/growth-series.js": "eb552c9e45740b46d98c4a9c915d5455228c17db2a88e98d48e50480867a39bf",
  "restore-check/growth-trial.css": "702303c044dea271c727e651b97ac8daf9103b93189ef2ae160acd6e48b60e95",
  "restore-check/growth-trial.js": "c1d6e20c740a300e5a53ab1d7195e74fbaeb46bf6119a643ba8a06aa9a5bd091",
  "restore-check/index.html": "a1b85896bb7c0c9de82ed482aadca3cecc11bdc4cc5163578946f8370e492dbf",
  "restore-check/print.js": "45363adc2ed6ba4d03511dac5c4e7c18dd735b7c51769a7771ce601d8a7ebd90",
  "restore-check/records.js": "f34d5fa6cfc3437956b7fae77ffc45730ee1c269881c8de7aeb430548688bf78",
  "restore-check/sw.js": "02605ed5649601c88df6065a0c834c270a2bd68bd928bd86f44049da05ee3400",
  "restore-check/taitai-restore-sample.taitai": "1549e57040d079996142b8f295fe2a1296e69d5c775fd67e9fb5461b2bf72668",
  "restore-check/vendor/NotoSansJP-OFL.txt": "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9",
  "restore-check/vendor/fontkit-LICENSE": "cf22b8198f0886a8d4626121579114f23141070e1fceab02ab3c1c361e163440",
  "restore-check/vendor/fontkit.umd.min.js": "d8df561b9fba98e24f2e5130e40948809281bbbc55a20c412359f1a0a5eb35a6",
  "restore-check/vendor/noto-sans-jp.ttf": "ec7f2a1d1ec1079939b00fa6a753a443abd27631b4c185351f11f05955b05f96",
  "restore-check/vendor/pdf-lib-LICENSE.md": "f2c9fc00fdb66eb99ac156ba52d734af66d8d309f65753ae809ad34ee2883bcb",
  "restore-check/vendor/pdf-lib.min.js": "0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f"
});
Object.assign(trialFiles, {
  "iphone-flow-check/foundation/backup.js": "67c16c4af30e7ad70b04ce306da7325031eb483a0d059f16386b198ac1a7149a",
  "iphone-flow-check/foundation/database.js": "c93d94d8c74442f4818269e2de53029acba2273a16448462981176957693cd58",
  "iphone-flow-check/foundation/dates.js": "9b83849ac55c8af09dd51f3dd2c347f9e80e19c9d4e5d8ce8bb2380d67542bbf",
  "iphone-flow-check/foundation/image-source.js": "f65066d2681a5a0be9dd8aca776e932c11c601a7b0963b942553bc75b4adde54",
  "iphone-flow-check/foundation/images.js": "ba0d643556c764e49dab1b417f35124b7be184e8f1cf0e1f951744de9b90ab3e",
  "iphone-flow-check/foundation/jpeg.js": "352504d4e680ae6d82387ffde3bd122719de480616d99acff40e1a65b76ed1a7",
  "iphone-flow-check/foundation/model.js": "9b7fe6783b5719dc4a03f3740846c3738bc9864fbb2546ab9101886367a9a463",
  "iphone-flow-check/foundation/volume-writer.js": "61772734cc378be6801e3d0fe2d56c6909311cebe4cc02367ebc83f27661c8e4",
  "iphone-flow-check/foundation/volumes.js": "43445f9c6b1deea515511afcd73951d1281e9d17dbac1e33d7cb3be86de66ac2",
  "iphone-flow-check/growth-series.js": "eb552c9e45740b46d98c4a9c915d5455228c17db2a88e98d48e50480867a39bf",
  "iphone-flow-check/growth-trial.css": "702303c044dea271c727e651b97ac8daf9103b93189ef2ae160acd6e48b60e95",
  "iphone-flow-check/growth-trial.js": "31a37cbf38646d12c7d9a9c8568beafec38bae98eafa7ee0ec5da50bb55caa1e",
  "iphone-flow-check/index.html": "6da2db164012f804406755d8b408b96b8b47fc712e8ed36e2702ca6e7bfca5be",
  "iphone-flow-check/print.js": "45363adc2ed6ba4d03511dac5c4e7c18dd735b7c51769a7771ce601d8a7ebd90",
  "iphone-flow-check/records.js": "f34d5fa6cfc3437956b7fae77ffc45730ee1c269881c8de7aeb430548688bf78",
  "iphone-flow-check/sample-1.jpg": "a430ae5e5ce67d2e202d3ac446564a9024a20d841c4d6d7821b2deca04357774",
  "iphone-flow-check/sw.js": "c0b635c37ce593fed42342e4f7d82acbd80bb4136b8f572a2adfe9c99cebbbe4",
  "iphone-flow-check/trial-files.js": "805c3b114fca40b82791f0091b1970a2f5e4d66b44dff69eeeecbe690fcd6980",
  "iphone-flow-check/vendor/NotoSansJP-OFL.txt": "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9",
  "iphone-flow-check/vendor/fontkit-LICENSE": "cf22b8198f0886a8d4626121579114f23141070e1fceab02ab3c1c361e163440",
  "iphone-flow-check/vendor/fontkit.umd.min.js": "d8df561b9fba98e24f2e5130e40948809281bbbc55a20c412359f1a0a5eb35a6",
  "iphone-flow-check/vendor/noto-sans-jp.ttf": "ec7f2a1d1ec1079939b00fa6a753a443abd27631b4c185351f11f05955b05f96",
  "iphone-flow-check/vendor/pdf-lib-LICENSE.md": "f2c9fc00fdb66eb99ac156ba52d734af66d8d309f65753ae809ad34ee2883bcb",
  "iphone-flow-check/vendor/pdf-lib.min.js": "0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f"
});
Object.assign(trialFiles, {
  "paired-check/archive.js": "e84d09366e28ba0c5069551dd109243c9bbe8de8d43e4c897d6c57abb803d574",
  "paired-check/assets/icon-192.png": "3945cfc0fa228e5dfca7edacb4c3a433561d7738ec32ac6c7ac4f1776da94346",
  "paired-check/assets/icon-512.png": "4060a02e5b0403ae9122d0c59700f2296cd318a0156d18f7b9490ec2482b6ff0",
  "paired-check/assets/sample-1.jpg": "a430ae5e5ce67d2e202d3ac446564a9024a20d841c4d6d7821b2deca04357774",
  "paired-check/assets/sample-2.jpg": "934babf8bcb6f3e800c02dbdc33b697fae3bb219d68db40b1c741489bfca600f",
  "paired-check/assets/sample-3.jpg": "22bcbef0750e09ff513717b2560c8ed5025d4f3934da6111de3a7177d055c54d",
  "paired-check/assets/sample-4.jpg": "5ff7a478ea12a3b25e301ad8abecc01b020321ec63cf8a42127183c5858fc732",
  "paired-check/assets/sample-5.jpg": "7d9361e8adda46e2d15955f81ae96e751e148fde571c6f18563f758188ea8ca6",
  "paired-check/backup-route.js": "7dc927dcb579d4926d1a0c736b668e3d44e7c63624bd9a9154dcbc755b60f8ab",
  "paired-check/foundation/backup.js": "f32154fdfd21c0d953a1a5bc85d95c7a94400e418338737cbf47856fff142055",
  "paired-check/foundation/database.js": "fa635d715571a26359350b4e66820c50304f3d0c00a201411599bea1ab0b3d74",
  "paired-check/foundation/dates.js": "9b83849ac55c8af09dd51f3dd2c347f9e80e19c9d4e5d8ce8bb2380d67542bbf",
  "paired-check/foundation/fixtures.js": "1e00cc5a6dcf7d9da64780dccaeab6b990d8df1e3f9c2f91a9943908c3088695",
  "paired-check/foundation/image-source.js": "f65066d2681a5a0be9dd8aca776e932c11c601a7b0963b942553bc75b4adde54",
  "paired-check/foundation/images.js": "ba0d643556c764e49dab1b417f35124b7be184e8f1cf0e1f951744de9b90ab3e",
  "paired-check/foundation/jpeg.js": "352504d4e680ae6d82387ffde3bd122719de480616d99acff40e1a65b76ed1a7",
  "paired-check/foundation/lab.js": "33b40ccbe425d621af7d83f6a7d37346ace6c4683b7634406350dc0e56552d6d",
  "paired-check/foundation/model.js": "9b7fe6783b5719dc4a03f3740846c3738bc9864fbb2546ab9101886367a9a463",
  "paired-check/foundation/printing.js": "59efa0bb8ce09336994ab4f549f7b3aac4ab7209c701dd08660b32fbfc324ead",
  "paired-check/foundation/volume-writer.js": "61772734cc378be6801e3d0fe2d56c6909311cebe4cc02367ebc83f27661c8e4",
  "paired-check/foundation/volumes.js": "bc35888318eb644e929bf5f3a5a4040ae197a5dfb5663d99bcd8fce55936f69a",
  "paired-check/index.html": "7464c827df3fdd1842e34bb1ce899595e2867202e1ee251a2d6c1c512e0c34f6",
  "paired-check/paired-backup.js": "149b035b713680faced2924abef151a4fd96aae0373504083a6382c92308df6f",
  "paired-check/paired-ui.js": "3295301b7e14cb6dfd119bf6ba8c3ddadb019ba0b026639123d3a20dd1d0624a",
  "paired-check/records.js": "f34d5fa6cfc3437956b7fae77ffc45730ee1c269881c8de7aeb430548688bf78",
  "paired-check/storage.js": "c71ca8c2a05fbe8a2a81272b1fea90b98f05ee3f29314a71cc547fc7e30050b2",
  "paired-check/style.css": "640b98382d2432150b5462a9aee1351226cce26398b727d1ff824e7aa9bf76cc",
  "paired-check/trial-init.js": "2d7ece13fb0c11c15a571fa56313241a8c8ad1a78706ed84c8fb6fbda4501657"
});
// Independently pinned synthetic-only integrated iPhone test. Not part of the installed app cache.
Object.assign(trialFiles, {
  "unified-check/app-version.js": "4decc5fc8117818f28e44992944997c41e912daaf5be0a27bc18a21c46a3f751",
  "unified-check/app.webmanifest": "dbcad36a8b2103edd50e8399b6635288f9cad63fb7aaab61b65389ef11d6654e",
  "unified-check/appearance.js": "c758110542ecfc1a45b69acb846375efbfd9345733b9ee53ccccc8fa73db5680",
  "unified-check/assets/icon-192.png": "3945cfc0fa228e5dfca7edacb4c3a433561d7738ec32ac6c7ac4f1776da94346",
  "unified-check/assets/icon-512.png": "4060a02e5b0403ae9122d0c59700f2296cd318a0156d18f7b9490ec2482b6ff0",
  "unified-check/assets/sample-1.jpg": "a430ae5e5ce67d2e202d3ac446564a9024a20d841c4d6d7821b2deca04357774",
  "unified-check/category-fields.js": "83ba23e37c1b08aca87bbad013aa0d09946dce61576af0bea84caa2ee36d291f",
  "unified-check/foundation/backup.js": "686632ef1a32e675e53ac4f20db9638420bb28ce4252f3821c8081f2757544e0",
  "unified-check/foundation/database.js": "0c0a5ab7bc428f20357806a078169e530788c4c6765262babcc2adb5e427af1a",
  "unified-check/foundation/dates.js": "9b83849ac55c8af09dd51f3dd2c347f9e80e19c9d4e5d8ce8bb2380d67542bbf",
  "unified-check/foundation/image-source.js": "f65066d2681a5a0be9dd8aca776e932c11c601a7b0963b942553bc75b4adde54",
  "unified-check/foundation/images.js": "bfb45a0aae9b481f58e886ea53ad53fb0f161236a423919220642256128c9bf0",
  "unified-check/foundation/jpeg.js": "352504d4e680ae6d82387ffde3bd122719de480616d99acff40e1a65b76ed1a7",
  "unified-check/foundation/model.js": "af2e0e3c9202496486b61fc47cbb8dea2f7db09e569f6d77399d182621ce3070",
  "unified-check/foundation/volume-writer.js": "61772734cc378be6801e3d0fe2d56c6909311cebe4cc02367ebc83f27661c8e4",
  "unified-check/foundation/volumes.js": "7e0fd67b71521ea65b3758eafd51fdb0209616aaf39a98f09f38e85db751a916",
  "unified-check/illness-timeline.js": "e332c05dd5e70d23f6d4789e88669533f9a0e425bdf79291d8b22a5091544f5b",
  "unified-check/index.html": "e398edc8ff1f4e955e9319bd593aede435569632c6d650be1e800064e77f5891",
  "unified-check/offline-register.js": "8c0eafb838d720fc04af242ddb619af8950fab692e14a5494ecab2e6cd31b25e",
  "unified-check/paper-preview.js": "a0807333115163486f32053eb2ebb30bc90558820aaacaa153595807ea396c73",
  "unified-check/photo-keeper.js": "7b5313e52e6e710251c19c9b1e6ed719b28e1297573771ed637074372c006531",
  "unified-check/print.js": "d46b3cc2fd6cde6aa60aa2c64a820778d263565f117e00c90f24adbfccc84d23",
  "unified-check/private-growth/growth-series.js": "eb552c9e45740b46d98c4a9c915d5455228c17db2a88e98d48e50480867a39bf",
  "unified-check/private-growth/print.js": "f433a685928fee6765c35b2f368fb97be887f7f36ba31da487fa5fd64314f2e3",
  "unified-check/private-growth/records.js": "f34d5fa6cfc3437956b7fae77ffc45730ee1c269881c8de7aeb430548688bf78",
  "unified-check/private-growth/vendor/noto-sans-jp.ttf": "ec7f2a1d1ec1079939b00fa6a753a443abd27631b4c185351f11f05955b05f96",
  "unified-check/records-home.css": "91c25114d9b324da7f5f9379f3ef41d90b5b881575226da29abaa5370a4ed615",
  "unified-check/records-home.html": "e398edc8ff1f4e955e9319bd593aede435569632c6d650be1e800064e77f5891",
  "unified-check/records-home.js": "e994dc94b946369a66620d3dc4dc8ef0a3eb6a9b2dfbd3f3e5a4f56f1a439383",
  "unified-check/records.js": "f34d5fa6cfc3437956b7fae77ffc45730ee1c269881c8de7aeb430548688bf78",
  "unified-check/style.css": "640b98382d2432150b5462a9aee1351226cce26398b727d1ff824e7aa9bf76cc",
  "unified-check/sw.js": "4c89617407e1eb030f40e189412f8bc4cdfc2e30995723c8b9fc0a5c9cc4ef4b",
  "unified-check/unified-print.js": "3efb7c232d7179af4333a3e175d9b9590f703ab0415e7c429022e16e59797ec0",
  "unified-check/vendor/NotoSansJP-OFL.txt": "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9",
  "unified-check/vendor/fontkit-LICENSE": "cf22b8198f0886a8d4626121579114f23141070e1fceab02ab3c1c361e163440",
  "unified-check/vendor/fontkit.umd.min.js": "d8df561b9fba98e24f2e5130e40948809281bbbc55a20c412359f1a0a5eb35a6",
  "unified-check/vendor/noto-sans-jp.ttf": "ec7f2a1d1ec1079939b00fa6a753a443abd27631b4c185351f11f05955b05f96",
  "unified-check/vendor/pdf-lib-LICENSE.md": "f2c9fc00fdb66eb99ac156ba52d734af66d8d309f65753ae809ad34ee2883bcb",
  "unified-check/vendor/pdf-lib.min.js": "0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f",
  "unified-check/vendor/pdf.min.mjs": "522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42",
  "unified-check/vendor/pdf.worker.min.mjs": "b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31",
  "unified-check/vendor/pdfjs-LICENSE": "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594",
  "unified-check/version-status.js": "2ca7fd8be327b854d8d727e7302fef31ddba10f1520030b4ea19154cb6654028",
  "unified-check/viewer.js": "199c5f44c44f2bfeceb7cdcb8c47149ac546ad7e5e3f06f7c6c9680ad9e5bb7a"
} );
const allowed = new Set([...cacheFiles, ...Object.keys(trialFiles), '.nojekyll', 'sw.js', ...Object.keys(vendor.files).map(name => 'vendor/' + name)]);
const tree = new Map();

async function list(prefix = '') {
  for (const entry of await readdir(new URL(prefix, root), { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory() && [...allowed].some(path => path.startsWith(name + '/'))) await list(name + '/');
    else {
      if (!entry.isFile() || !allowed.has(name)) throw new Error(`公開対象外のファイルがあります: ${name}`);
      tree.set(name, await readFile(new URL(name, root)));
    }
  }
}

await list();
const checkOnly = process.argv.includes('--check');
for (const name of allowed) {
  if ((!checkOnly && ['sw.js', 'app-version.js'].includes(name)) || tree.has(name)) continue;
  throw new Error(`公開資材がありません: ${name}`);
}
for (const [name, entry] of Object.entries(vendor.files)) {
  if (createHash('sha256').update(tree.get('vendor/' + name)).digest('hex') !== entry.sha256) {
    throw new Error(`同梱資材のハッシュが一致しません: ${name}`);
  }
}
for (const [name, hash] of Object.entries(trialFiles)) {
  if (createHash('sha256').update(tree.get(name)).digest('hex') !== hash) throw new Error('iPhone試験用ファイルが一致しません: ' + name);
}
const template = await readFile(new URL('./sw-template.js', import.meta.url), 'utf8');
const integrity = name => 'sha256-' + createHash('sha256').update(tree.get(name)).digest('base64');
const sourceAssets = [...cacheFiles].sort().filter(name => name !== 'app-version.js')
  .map(name => [name, integrity(name)]);
// The generated version module is excluded from its own input digest and verified below.
const version = createHash('sha256').update(JSON.stringify(sourceAssets)).update(template).digest('hex').slice(0, 20);
const versionModule = `export const appVersion = '${version}';\n`;
if (!checkOnly) await writeFile(new URL('./app-version.js', root), versionModule);
else if (tree.get('app-version.js').toString('utf8') !== versionModule) throw new Error('npm run build を実行してください。');
tree.set('app-version.js', Buffer.from(versionModule));
const assets = [...cacheFiles].sort().map(name => [name, integrity(name)]);
const worker = template.replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(assets));
if (!checkOnly) await writeFile(new URL('./sw.js', root), worker);
else if (tree.get('sw.js').toString('utf8') !== worker) throw new Error('npm run build を実行してください。');
console.log(`public: ${allowed.size} files; cache: ${assets.length} assets; version: ${version}`);
