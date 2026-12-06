'use strict';

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Use only with a page token resolved by the caller from the tenant's linked page.
async function publishFlyerPhoto({
  pageId,
  pageAccessToken,
  image,
  caption = '',
  graphVersion = process.env.META_GRAPH_VERSION || 'v22.0',
  fetchImpl = fetch
}) {
  if (!/^\d+$/.test(String(pageId)) || !pageAccessToken) {
    throw new Error('Selecciona una página de Facebook vinculada.');
  }
  if (!/^v\d+\.\d+$/.test(graphVersion)) {
    throw new Error('La versión de Meta Graph API no es válida.');
  }
  if (!Buffer.isBuffer(image) || image.length <= PNG_SIGNATURE.length ||
      image.length > MAX_PHOTO_BYTES ||
      !image.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error('Se requiere un flyer PNG de hasta 10 MB.');
  }

  const body = new FormData();
  body.set('source', new Blob([image], { type: 'image/png' }), 'flyer.png');
  body.set('message', String(caption).trim());
  body.set('published', 'true');

  const endpoint = new URL(`https://graph.facebook.com/${graphVersion}/${pageId}/photos`);
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pageAccessToken}` },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(25_000)
    });
  } catch {
    throw new Error('No se pudo confirmar el envío del flyer a Facebook.');
  }

  const result = await response.json().catch(() => null);
  if (!response.ok || result?.error) {
    const code = result?.error?.code;
    const error = new Error('Facebook rechazó la publicación del flyer.');
    if (Number.isInteger(code)) error.metaCode = code;
    throw error;
  }
  if (typeof result?.id !== 'string' || !result.id) {
    throw new Error('Facebook no devolvió un identificador de la foto.');
  }
  return { photoId: result.id, postId: result.post_id || null };
}

module.exports = { publishFlyerPhoto };
