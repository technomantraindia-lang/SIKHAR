import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Opens a base64 data: URL in another app on the phone, for example a PDF viewer. */
export async function openDataFile(dataUrl) {
  const [, mimeType, base64] = dataUrl.match(/^data:([^;,]+)[^,]*;base64,(.+)$/s);
  const file = new File(Paths.cache, `document.${mimeType === 'application/pdf' ? 'pdf' : mimeType.split('/')[1].replace(/\W.*/, '')}`);
  file.create({ overwrite: true });
  file.write(base64, { encoding: 'base64' });
  await Sharing.shareAsync(file.uri, { mimeType });
}
