const salesService = require('../services/sales.service');
const { UUID_REGEX } = require('../utils/schemaHelpers');
const { buildInvoicePdfBuffer, getInvoicePdfFilename } = require('../utils/invoicePdfGenerator');
const { normalizeIndianMobile } = require('../utils/phoneNormalizer');

function getRequestMeta(req) {
  return {
    ipAddress: req.ip || req.socket?.remoteAddress || '127.0.0.1',
    deviceId: String(req.headers['x-device-id'] || req.headers['user-agent'] || 'desktop-app').slice(0, 150),
  };
}

function handleError(res, err, fallbackMessage) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  if (err.code === '23505') {
    return res.status(409).json({
      error: 'Duplicate invoice number or cycle frame already sold',
      detail: err.detail || err.message,
    });
  }
  console.error(`${fallbackMessage}:`, err);
  return res.status(500).json({ error: fallbackMessage });
}

async function getNextNumber(req, res) {
  try {
    const data = await salesService.getNextNumber({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      type: req.query.type || 'RETAIL',
      date: req.query.date || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to generate next invoice/quotation number');
  }
}

async function searchAvailableUnits(req, res) {
  try {
    const data = await salesService.searchAvailableUnits({
      shopId: req.user.shop_id,
      firmId: req.query.firm_id || req.user.firm_id || null,
      userId: req.user.user_id,
      q: req.query.q || '',
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to search available cycle units');
  }
}

async function searchCustomersQuick(req, res) {
  try {
    const data = await salesService.searchCustomersQuick({
      shopId: req.user.shop_id,
      q: req.query.q || '',
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to search customers');
  }
}

async function createInvoice(req, res) {
  try {
    const meta = getRequestMeta(req);
    const invoice = await salesService.createSalesInvoice({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json({ invoice });
  } catch (err) {
    return handleError(res, err, 'Failed to create sales invoice');
  }
}

async function listInvoices(req, res) {
  try {
    const data = await salesService.listSalesInvoices({
      shopId: req.user.shop_id,
      firmId: req.query.firm_id || req.user.firm_id || '',
      q: req.query.q || '',
      invoiceType: req.query.invoice_type || '',
      billingMode: req.query.billing_mode || '',
      paymentStatus: req.query.payment_status || '',
      customerId: req.query.customer_id && UUID_REGEX.test(req.query.customer_id) ? req.query.customer_id : '',
      from: req.query.from || '',
      to: req.query.to || '',
      cursor: req.query.cursor || null,
      limit: req.query.limit || 25,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load sales register');
  }
}

async function getInvoiceById(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid invoice id' });
    }
    const data = await salesService.getSalesInvoiceById({
      shopId: req.user.shop_id,
      invoiceId: id,
      firmId: req.user.firm_id || null,
    });
    if (!data) {
      return res.status(404).json({ error: 'Sales invoice not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load sales invoice');
  }
}

async function downloadInvoicePdf(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid invoice id' });
    }
    const data = await salesService.getSalesInvoiceById({
      shopId: req.user.shop_id,
      invoiceId: id,
      firmId: req.user.firm_id || null,
    });
    if (!data || !data.invoice) {
      return res.status(404).json({ error: 'Sales invoice not found' });
    }
    const inv = { ...data.invoice, items: data.items || data.invoice.items || [] };
    const pdfBuf = buildInvoicePdfBuffer(inv);
    const filename = getInvoicePdfFilename(inv, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(pdfBuf);
  } catch (err) {
    return handleError(res, err, 'Failed to generate invoice PDF');
  }
}

async function sendViaMetaCloudApi({ phoneNumberId, accessToken, toWaPhone, filename, pdfBuf, caption }) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), filename);

  const mediaRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  if (!mediaRes.ok) {
    throw new Error(`WhatsApp media upload failed (${mediaRes.status})`);
  }
  const mediaJson = await mediaRes.json();
  const mediaId = mediaJson?.id;
  if (!mediaId) {
    throw new Error('WhatsApp media upload returned no media id');
  }

  const msgRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: toWaPhone,
      type: 'document',
      document: {
        id: mediaId,
        filename,
        caption,
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!msgRes.ok) {
    throw new Error(`WhatsApp document send failed (${msgRes.status})`);
  }
  const msgJson = await msgRes.json();
  return {
    mediaId,
    messageId: msgJson?.messages?.[0]?.id || null,
  };
}

async function sendInvoiceWhatsApp(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid invoice id' });
    }
    const data = await salesService.getSalesInvoiceById({
      shopId: req.user.shop_id,
      invoiceId: id,
      firmId: req.user.firm_id || null,
    });
    if (!data || !data.invoice) {
      return res.status(404).json({ error: 'Sales invoice not found' });
    }
    const inv = { ...data.invoice, items: data.items || data.invoice.items || [] };
    const rawMobile = req.body?.mobile || inv.customer_mobile || inv.customer_phone || '';
    const norm = normalizeIndianMobile(rawMobile);
    if (!norm) {
      return res.status(400).json({
        error: 'Valid 10-digit Indian customer mobile number (+91) is required',
        code: 'INVALID_MOBILE',
      });
    }

    const pdfBuf = buildInvoicePdfBuffer(inv);
    const invNo = String(inv.invoice_no || inv.invoice_number || id);
    const filename = getInvoicePdfFilename(inv, id);
    const shopName = inv.firm_legal_name || inv.shop_name || 'CyclePro Showroom';
    const grandTotal = Number(inv.grand_total || 0).toFixed(2);
    const paidAmt = Number(inv.paid_amount || 0).toFixed(2);
    const balAmt = Number(inv.balance_amount || 0).toFixed(2);
    const message = [
      `Thank you for shopping at *${shopName}*!`,
      `Tax Invoice: *${invNo}*`,
      `Total: Rs.${grandTotal} | Paid: Rs.${paidAmt}${Number(balAmt) > 0 ? ` | Due: Rs.${balAmt}` : ''}`,
      'Please find your Tax Invoice PDF attached.',
    ].join('\n');
    const waUrl = `https://wa.me/${norm.waPhone}?text=${encodeURIComponent(message)}`;

    // Priority 1: Meta WhatsApp Cloud API (direct PDF document message)
    const cloudPhoneNumberId = String(process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID || '').trim();
    const cloudAccessToken = String(process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || '').trim();
    if (cloudPhoneNumberId && cloudAccessToken) {
      try {
        const sent = await sendViaMetaCloudApi({
          phoneNumberId: cloudPhoneNumberId,
          accessToken: cloudAccessToken,
          toWaPhone: norm.waPhone,
          filename,
          pdfBuf,
          caption: message,
        });
        return res.json({
          ok: true,
          mode: 'CLOUD_API_SENT',
          media_id: sent.mediaId,
          message_id: sent.messageId,
          normalized_mobile: norm.waPhone,
          display_mobile: norm.display,
          filename,
          wa_url: waUrl,
          message,
          pdf_url: `/api/sales/invoices/${id}/pdf`,
        });
      } catch {
        // Never leak token or raw provider payload; fall through to relay / manual fallback
      }
    }

    // Priority 2: Custom WhatsApp relay endpoint
    const relayUrl = String(process.env.WHATSAPP_RELAY_URL || '').trim();
    const relayToken = String(process.env.WHATSAPP_RELAY_TOKEN || '').trim();
    if (relayUrl) {
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (relayToken) headers.Authorization = `Bearer ${relayToken}`;
        const relayRes = await fetch(relayUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            to: norm.waPhone,
            message,
            invoice_no: invNo,
            filename,
            pdf_base64: pdfBuf.toString('base64'),
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (relayRes.ok) {
          return res.json({
            ok: true,
            mode: 'RELAY_SENT',
            normalized_mobile: norm.waPhone,
            display_mobile: norm.display,
            filename,
            wa_url: waUrl,
            message,
            pdf_url: `/api/sales/invoices/${id}/pdf`,
          });
        }
      } catch {
        // fall through to safe manual WhatsApp + PDF fallback
      }
    }

    return res.json({
      ok: true,
      mode: 'MANUAL_FALLBACK',
      normalized_mobile: norm.waPhone,
      display_mobile: norm.display,
      filename,
      wa_url: waUrl,
      message,
      pdf_url: `/api/sales/invoices/${id}/pdf`,
    });
  } catch (err) {
    return handleError(res, err, 'Failed to prepare WhatsApp invoice');
  }
}

async function cancelInvoice(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid invoice id' });
    }
    const meta = getRequestMeta(req);
    const data = await salesService.cancelSalesInvoice({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      invoiceId: id,
      reason: req.body?.reason || '',
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Sales invoice not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to cancel sales invoice');
  }
}

async function listQuotations(req, res) {
  try {
    const data = await salesService.listQuotations({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load quotations');
  }
}

async function createQuotation(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await salesService.createQuotation({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to create quotation');
  }
}

async function convertQuotation(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid quotation id' });
    }
    const meta = getRequestMeta(req);
    const data = await salesService.convertQuotationToInvoice({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      quotationId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Quotation not found' });
    }
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to convert quotation to invoice');
  }
}

async function createReturn(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await salesService.createSalesReturn({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Original sales invoice not found' });
    }
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to process sales return');
  }
}

async function listReturns(req, res) {
  try {
    const data = await salesService.listSalesReturns({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load sales returns');
  }
}

async function checkWarranty(req, res) {
  try {
    const data = await salesService.checkWarrantyByFrame({
      shopId: req.user.shop_id,
      frameNo: req.query.frameNo || '',
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to check warranty');
  }
}

async function listTemplates(req, res) {
  try {
    const data = await salesService.listTemplates({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load invoice templates');
  }
}

async function saveTemplate(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await salesService.saveTemplate({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to save invoice template');
  }
}

async function updateInvoice(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid invoice id' });
    }
    const meta = getRequestMeta(req);
    const data = await salesService.updateSalesInvoice({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      invoiceId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Sales invoice not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update sales invoice');
  }
}

async function deleteInvoice(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid invoice id' });
    }
    const { confirm_step_1, confirm_step_2, reason } = req.body || {};
    if (confirm_step_1 !== true || confirm_step_2 !== true || !String(reason || '').trim()) {
      return res.status(400).json({
        error: 'Dual confirmation (confirm_step_1, confirm_step_2) and reason are required to delete an invoice',
      });
    }
    const meta = getRequestMeta(req);
    const data = await salesService.deleteSalesInvoice({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      invoiceId: id,
      reason: String(reason).trim(),
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Sales invoice not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to delete sales invoice');
  }
}

async function listEstimations(req, res) {
  try {
    const data = await salesService.listEstimations({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load estimations');
  }
}

async function getEstimationById(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid estimation id' });
    const data = await salesService.getEstimationById({ shopId: req.user.shop_id, estimationId: id });
    if (!data) return res.status(404).json({ error: 'Estimation not found' });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load estimation');
  }
}

async function createEstimation(req, res) {
  try {
    const data = await salesService.createEstimation({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to create estimation');
  }
}

async function deleteEstimation(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid estimation id' });
    const data = await salesService.deleteEstimation({ shopId: req.user.shop_id, estimationId: id });
    if (!data) return res.status(404).json({ error: 'Estimation not found' });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to delete estimation');
  }
}

async function convertEstimationToInvoice(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid estimation id' });
    const meta = getRequestMeta(req);
    const data = await salesService.convertEstimationToInvoice({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      estimationId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) return res.status(404).json({ error: 'Estimation not found' });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to convert estimation to invoice');
  }
}

module.exports = {
  getNextNumber,
  searchAvailableUnits,
  searchCustomersQuick,
  createInvoice,
  listInvoices,
  getInvoiceById,
  downloadInvoicePdf,
  sendInvoiceWhatsApp,
  updateInvoice,
  deleteInvoice,
  cancelInvoice,
  listEstimations,
  getEstimationById,
  createEstimation,
  deleteEstimation,
  convertEstimationToInvoice,
  listQuotations,
  createQuotation,
  convertQuotation,
  createReturn,
  listReturns,
  checkWarranty,
  listTemplates,
  saveTemplate,
};
