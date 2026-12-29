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
    if (typeof window !== 'undefined') {
      const win = window.open('', '_blank', 'width=860,height=920');
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 250);
      }
    }
    return { ok: true };
  } finally {
    printInFlight = false;
  }
}

export async function shareBillPdf(billData, shopProfile = null, overrideSettings = null) {
  return printBill(billData, shopProfile, overrideSettings);
}

export async function pickSystemPrinter() {
  return null;
}
