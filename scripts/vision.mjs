import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const dest = 'apps/web/public/vision/';
await mkdir(dest, { recursive: true });
for (const name of ['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile('node_modules/onnxruntime-web/dist/' + name, dest + name);
}
const checksum = '87422c20368a33487adf0304cc799b9184b6597ad534b64fb0d40dcd0dfb8e4d';
const valid = (data) => data && createHash('sha256').update(data).digest('hex') === checksum;
const file = dest + 'food.onnx';
if (!valid(await readFile(file).catch(() => null))) {
  let bytes = await readFile('.data/vision/food.onnx').catch(() => null);
  if (!valid(bytes)) {
    const response = await fetch(
      'https://huggingface.co/nitishbheema/vit-indian-food-46/resolve/35fea4a0a45fcc0ee42b85e6139a0f88e87dc83d/onnx/model_quantized.onnx',
      { signal: AbortSignal.timeout(180000) },
    );
    if (!response.ok) throw Error('Food model download failed: ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (!valid(bytes)) throw Error('Unexpected food model checksum');
  await writeFile(file, bytes);
}
