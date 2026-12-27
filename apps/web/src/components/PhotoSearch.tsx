import { useLanguage } from '@/components/Language';
import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus } from 'lucide-react';
import { Dialog } from './AuthProfileModal';
import type * as Ort from 'onnxruntime-web';

const labels =
  'aloo_gobi aloo_masala bhindi_masala biryani burger chai chapati_roti chicken_curry chole chole_bhature coconut_chutney dabeli dal dhokla dosa dum_aloo fish_curry fried_rice ghevar green_chutney gulab_jamun idli jalebi kathi_roll kebab kheer kofta kulfi lassi modak momos mutton_curry naan pakora palak_paneer paneer_curry pani_puri pav_bhaji pizza poha rajma_curry ras_malai samosa shahi_paneer vada_pav white_rice'.split(
    ' ',
  );
const terms: Record<string, string> = {
  aloo_gobi: 'aloo paratha',
  aloo_masala: 'aloo paratha',
  bhindi_masala: 'veg thali',
  burger: 'vada pav',
  chapati_roti: 'paratha',
  chicken_curry: 'chicken',
  coconut_chutney: 'idli',
  dhokla: 'idli',
  dum_aloo: 'aloo paratha',
  fish_curry: 'fish',
  ghevar: 'dessert',
  green_chutney: 'chaat',
  jalebi: 'dessert',
  kebab: 'tikka',
  kheer: 'dessert',
  kofta: 'paneer',
  kulfi: 'dessert',
  lassi: 'dessert',
  modak: 'dessert',
  momos: 'chinese',
  mutton_curry: 'mutton',
  naan: 'paratha',
  pakora: 'vada',
  palak_paneer: 'paneer',
  paneer_curry: 'paneer',
  poha: 'upma',
  rajma_curry: 'dal',
  ras_malai: 'rasmalai',
  samosa: 'chaat',
  shahi_paneer: 'paneer',
  white_rice: 'rice',
};
let engine: Promise<{ ort: typeof Ort; session: Ort.InferenceSession }> | undefined;
async function loadModel() {
  const win = window as Window & { ort?: typeof Ort };
  if (!win.ort)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vision/ort.wasm.min.js';
      script.onload = () => resolve();
      script.onerror = reject;
      document.head.append(script);
    });
  const ort = win.ort!;
  ort.env.wasm.wasmPaths = location.origin + '/vision/';
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create('/vision/food.onnx', {
    executionProviders: ['wasm'],
  });
  return { ort, session };
}

async function identify(file: File) {
  const image = await createImageBitmap(file, {
    resizeWidth: 224,
    resizeHeight: 224,
    resizeQuality: 'high',
  });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 224;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, 224, 224);
  image.close();
  const pixels = ctx.getImageData(0, 0, 224, 224).data;
  const size = 224 * 224;
  const data = new Float32Array(3 * size);
  for (let c = 0; c < 3; c++)
    for (let i = 0; i < size; i++) data[c * size + i] = pixels[4 * i + c] / 127.5 - 1;
  engine ??= loadModel().catch((e) => {
    engine = undefined;
    throw e;
  });
  const { ort, session } = await engine;
  const output = await session.run({
    [session.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, 224, 224]),
  });
  const logits = output[session.outputNames[0]].data as Float32Array;
  if (logits.length !== labels.length) throw Error('Model labels changed');
  return labels
    .map((label, i) => ({ label, score: logits[i] }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

export function PhotoSearch({ close, search }: { close: () => void; search: (term: string) => void }) {
  const { t } = useLanguage();
  const [custom, setCustom] = useState('');
  const [src, setSrc] = useState('');
  const [error, fail] = useState('');
  const [loading, wait] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  const upload = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src);
    },
    [src],
  );
  async function select(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    setResults([]);
    fail('');
    setSrc('');
    if (file.size > 12 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type))
      return fail('Choose a JPEG, PNG or WebP photo up to 12 MB.');
    wait(true);
    try {
      setSrc(URL.createObjectURL(file));
      setResults((await identify(file)).map((x) => x.label));
    } catch (e) {
      console.warn('Photo recognition failed', e);
      fail('Could not recognize this image. Try another photo or type the dish in chat.');
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog title={t("Snap & Order")} close={close}>
      <p>{t("Your photo stays on this device. The first scan loads about 98 MB of model files.")}</p>
      {src && (
        <img
          className="my-3 h-44 w-full rounded-xl object-contain bg-orange-50"
          src={src}
          alt={t("Your meal")}
        />
      )}
      <input
        hidden
        ref={upload}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => select(e.target)}
      />
      <input
        hidden
        ref={camera}
        type="file"
        capture="environment"
        accept="image/*"
        onChange={(e) => select(e.target)}
      />
      <div className="flex flex-wrap gap-2 my-4">
        <button className="primary" disabled={loading} onClick={() => upload.current?.click()}>
          <ImagePlus size={17} />
          {t("Choose photo")} </button>
        <button className="outline" disabled={loading} onClick={() => camera.current?.click()}>
          <Camera size={17} />
          {t("Camera")} </button>
      </div>
      {loading && <p role="status">{t("Looking for similar dishes…")}</p>}
      {error && <p role="alert">{t(error)}</p>}
      {!!results.length && (
        <>
          <b>{t("Possible matches")}</b>
          <p>{t("Pick a search. Photos cannot verify ingredients or allergens.")}</p>
          {results.map((label) => {
            const name = label.replaceAll('_', ' ');
            if (label === 'chai' || label === 'pizza')
              return (
                <p className="my-3 capitalize" key={label}>
                  {name}  {t("· Outside this menu")} </p>
              );
            const term = terms[label] || name;
            return (
              <button
                className="outline my-2 w-full capitalize"
                key={label}
                onClick={() => search(term)}
              >
                {t(name)}  {t("· Search")} {t(term)} →
              </button>
            );
          })}
        </>
      )}
      {results.length > 0 && (
        <form
          className="flex gap-2 my-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (custom.trim()) search(custom.trim());
          }}
        >
          <input
            className="min-w-0 flex-1 border rounded-lg px-2"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            maxLength={60}
            placeholder={t("Correct the dish name")}
          />
          <button className="outline" disabled={!custom.trim()}>
            {t("Find dishes")} </button>
        </form>
      )}
      <small>
        {t("Model by")}{' '}
        <a
          className="underline"
          href="https://huggingface.co/nitishbheema/vit-indian-food-46"
          target="_blank"
          rel="noreferrer"
        >
          nitishbheema
        </a>{' '}
        · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </small>
    </Dialog>
  );
}
