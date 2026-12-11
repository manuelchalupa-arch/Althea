import type { ShareFormat } from '@/components/social/ShareCard';

/**
 * html2canvas se carga SOLO al exportar: import dinámico para no tocar el
 * presupuesto de JS inicial. Web Share API con fallback a descarga directa.
 */
export async function shareOrDownloadCard(
  node: HTMLElement,
  format: ShareFormat
): Promise<'shared' | 'downloaded'> {
  const { default: html2canvas } = await import('html2canvas');
  const canvas = await html2canvas(node, {
    backgroundColor: '#F3F0E5',
    scale: 3,
    logging: false,
    useCORS: false,
    width: 360,
    height: format === 'story' ? 640 : 360,
  });
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('No se pudo generar la imagen. Probá de nuevo.');
  }
  const file = new File([blob], `althea-logro-${format}.png`, { type: 'image/png' });
  const shareData = { files: [file], title: 'Mi logro en Althea' } as unknown as ShareData;
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };

  if (typeof nav.share === 'function' && nav.canShare?.(shareData)) {
    await nav.share(shareData);
    return 'shared';
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return 'downloaded';
}
