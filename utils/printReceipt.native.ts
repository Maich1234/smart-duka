import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

export const printHtml = async (html: string): Promise<void> => {
  await Print.printAsync({ html });
};

export const shareHtmlPdf = async (html: string): Promise<void> => {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is unavailable on this device');
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share receipt' });
};
