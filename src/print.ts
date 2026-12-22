import { printAsync } from 'expo-print';

// Sistemin yazdırma penceresi; "PDF olarak kaydet" oradadır. Web karşılığı print.web.ts.
export const printHtml = (html: string): Promise<void> => printAsync({ html });
