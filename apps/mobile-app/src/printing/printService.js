import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { buildBillHtml } from './billTemplate';
import { getPrintSettings, resolveActiveTemplate } from './printSettings';
import { getCachedInvoiceTemplates } from '../db/sqlite';

let printInFlight = false;

async function buildEffectiveSettings(overrideSettings = null) {
  const [saved, syncedTemplates] = await Promise.all([
    getPrintSettings(),
    getCachedInvoiceTemplates().catch(() => []),
  ]);
  const settings = overrideSettings ? { ...saved, ...overrideSettings } : saved;
  if (!settings.templateConfig) {
    settings.templateConfig = resolveActiveTemplate(settings, syncedTemplates);
  }
  return settings;
}

export async function printBill(billData, shopProfile = null, overrideSettings = null) {
  if (printInFlight) {
    return { ok: false, skipped: true, reason: 'Print dialog is already open.' };
  }
  printInFlight = true;
  try {
    const settings = await buildEffectiveSettings(overrideSettings);
    const html = buildBillHtml(billData, shopProfile, settings);
    const options = { html };
    if (Platform.OS === 'ios' && settings.selectedPrinter?.url) {
      options.printerUrl = settings.selectedPrinter.url;
    }
    await Print.printAsync(options);
    return { ok: true };
  } finally {
    printInFlight = false;
  }
}

export async function shareBillPdf(billData, shopProfile = null, overrideSettings = null) {
  const settings = await buildEffectiveSettings(overrideSettings);
  const html = buildBillHtml(billData, shopProfile, settings);
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `Invoice ${billData?.invoiceNo || billData?.invoice_no || ''}`,
    });
  }
  return uri;
}

export async function pickSystemPrinter() {
  if (Platform.OS === 'ios' && typeof Print.selectPrinterAsync === 'function') {
    const printer = await Print.selectPrinterAsync();
    return printer?.url ? { name: printer.name || 'Printer', url: printer.url } : null;
  }
  return null;
}
