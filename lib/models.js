// AI models offered in the app. Request fields follow the endpoint types in @fal-ai/client 1.11.
// To add one: give its endpoints and a build() that returns the request body.

const nearest = (options, want) =>
  options.reduce((best, o) => (Math.abs(o - want) < Math.abs(best - want) ? o : best));
const KLING_RATIOS = ['16:9', '9:16', '1:1'];
const secondsRange = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export const MODELS = [
  {
    // 512P is only offered with a start frame; the text-only endpoint always bills the dearer 768P.
    id: 'hailuo-02-draft', name: 'Hailuo 02 Draft', kind: 'video', seconds: [6, 10], ratios: null, silent: true, needsFrame: true,
    note: 'Lowest cost here. 512P, for test shots.',
    text: null, image: 'fal-ai/minimax/hailuo-02/standard/image-to-video',
    build: (r) => ({ prompt: r.prompt, duration: String(r.seconds), resolution: '512P', image_url: r.image }),
  },
  {
    id: 'kling-3-pro', name: 'Kling 3 Pro', kind: 'video', seconds: secondsRange(3, 15), ratios: KLING_RATIOS,
    note: 'Best at following a described camera move.',
    text: 'fal-ai/kling-video/v3/pro/text-to-video', image: 'fal-ai/kling-video/v3/pro/image-to-video',
    build: (r) => ({
      prompt: r.prompt, duration: String(r.seconds), generate_audio: r.audio,
      ...(r.image ? { start_image_url: r.image } : { aspect_ratio: r.ratio }),
    }),
  },
  {
    id: 'seedance-2-fast', name: 'Seedance 2.0 Fast', kind: 'video', seconds: secondsRange(4, 15),
    ratios: ['16:9', '9:16', '1:1', '21:9'], note: 'Quick drafts at 720p, and the only one here with 21:9.',
    text: 'bytedance/seedance-2.0/fast/text-to-video', image: 'bytedance/seedance-2.0/fast/image-to-video',
    build: (r) => ({
      prompt: r.prompt, duration: String(r.seconds), resolution: '720p', aspect_ratio: r.ratio,
      generate_audio: r.audio, ...(r.image && { image_url: r.image }),
    }),
  },
  {
    id: 'hailuo-2-3', name: 'Hailuo 2.3', kind: 'video', seconds: [6, 10], ratios: null, silent: true,
    note: 'Strong human motion. It picks the frame shape unless you give it a start frame.',
    text: 'fal-ai/minimax/hailuo-2.3/standard/text-to-video', image: 'fal-ai/minimax/hailuo-2.3/standard/image-to-video',
    build: (r) => ({ prompt: r.prompt, duration: String(r.seconds), ...(r.image && { image_url: r.image }) }),
  },
  {
    id: 'nano-banana-2', name: 'Nano Banana 2', kind: 'image', ratios: ['16:9', '9:16', '1:1', '21:9'],
    note: 'Stills. Redraws your frame when you send one.',
    text: 'fal-ai/nano-banana-2', image: 'fal-ai/nano-banana-2/edit',
    build: (r) => ({
      prompt: r.prompt, aspect_ratio: r.ratio, num_images: 1, resolution: '1K',
      ...(r.image && { image_urls: [r.image] }),
    }),
  },
];

export const publicModels = () =>
  MODELS.map(({ id, name, kind, note, seconds, ratios, silent, needsFrame }) => ({ id, name, kind, note, seconds, ratios, silent: Boolean(silent), needsFrame: Boolean(needsFrame) }));

export class BadRequest extends Error {}

/** Checks what the browser sent and returns { endpoint, body } for the provider. */
export function buildRequest(input) {
  const model = MODELS.find((m) => m.id === input?.model);
  if (!model) throw new BadRequest('Unknown model.');
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!prompt) throw new BadRequest('Describe the shot first.');
  if (prompt.length > 2500) throw new BadRequest('Keep the prompt under 2,500 characters.');
  const image = input.image || null;
  if (image && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    throw new BadRequest('The start frame must be a PNG, JPEG or WebP image.');
  }
  // A start frame sets the shape for models that take no ratio alongside one.
  if (model.ratios && !model.ratios.includes(input.ratio)) {
    throw new BadRequest(`${model.name} can't shoot ${input.ratio}. Choose ${model.ratios.join(', ')}.`);
  }
  if (model.needsFrame && !image) throw new BadRequest(`${model.name} needs a start frame.`);
  const seconds = model.seconds ? nearest(model.seconds, Number(input.seconds) || 5) : null;
  const endpoint = image ? model.image : model.text;
  return { endpoint, body: model.build({ prompt, image, ratio: input.ratio, seconds, audio: Boolean(input.audio) }) };
}

/** Which endpoint a saved job used. */
export function endpointFor(modelId, withImage) {
  const model = MODELS.find((m) => m.id === modelId);
  if (!model) throw new BadRequest('Unknown model.');
  return withImage ? model.image : model.text;
}
