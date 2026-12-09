import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { formatDateTime, formatINR, formatIndianDate } from '../../utils/formatters';
import {
  amountToIndianWords,
  normalizeTemplateState,
} from '../../utils/invoiceTemplateDefaults';

function getFontFamilyCss(key) {
  if (key === 'SERIF') return 'Georgia, Cambria, "Times New Roman", Times, serif';
  if (key === 'MONO') return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  return 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
}

function getBaseFontPx(paperSize, fontScale) {
  const isThermal = ['THERMAL_80MM', '80MM', '58MM'].includes(paperSize);
  const isA5 = paperSize === 'A5';
  if (isThermal) {
    if (fontScale === 'LARGE') return '11.5px';
    if (fontScale === 'SMALL') return '9.5px';
    return '10.5px';
  }
  if (isA5) {
    if (fontScale === 'LARGE') return '11.5px';
    if (fontScale === 'SMALL') return '9.5px';
    return '10.5px';
  }
  if (fontScale === 'LARGE') return '13px';
  if (fontScale === 'SMALL') return '10.5px';
  return '11.5px';
}

function LogoBadge({ logoUrl, firmName, accentColor, compact = false }) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={firmName}
        style={{
          height: compact ? '34px' : '48px',
          width: 'auto',
          maxWidth: compact ? '100px' : '140px',
          objectFit: 'contain',
        }}
      />
    );
  }
  const initials = String(firmName || 'CP')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'CP';
  return (
    <div
      style={{
        width: compact ? '34px' : '46px',
        height: compact ? '34px' : '46px',
        borderRadius: '8px',
        backgroundColor: accentColor,
        color: '#ffffff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 800,
        fontSize: compact ? '13px' : '16px',
        letterSpacing: '0.5px',
        flexShrink: 0,
      }}
    >
      {initials}
    </div>
  );
}

export default function DynamicInvoiceRenderer({
  invoice,
  templateConfig,
  paperSizeOverride = null,
  printable = true,
  previewZoom = 1,
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');

  const normalizedTpl = useMemo(
    () => normalizeTemplateState(templateConfig || invoice?.default_template || invoice?.invoice_template || {}),
    [templateConfig, invoice]
  );

  const paperSize = (paperSizeOverride || normalizedTpl.paper_size || 'A4').toUpperCase();
  const layoutStyle = normalizedTpl.layout_style || 'CLASSIC_BOXED';
  const cfg = normalizedTpl.config_json;
  const { branding, header_fields, customer_fields, columns, footer } = cfg;

  const isThermal = paperSize === 'THERMAL_80MM' || paperSize === '80MM' || paperSize === '58MM';
  const is58mm = paperSize === '58MM';
  const isA5 = paperSize === 'A5';
  const isVyapari = layoutStyle === 'TRADITIONAL_VYAPARI';

  const firmName = invoice?.firm_legal_name || invoice?.shop_legal_name || invoice?.shop_name || 'CyclePro Showroom';
  const accent = branding.accent_color || '#0F3D91';
  const effectiveUpiId = (footer.upi_id || invoice?.firm_upi_id || '').trim();
  const qrPayAmount = Number(invoice?.balance_amount) > 0 ? Number(invoice.balance_amount) : Number(invoice?.grand_total || 0);

  useEffect(() => {
    let active = true;
    if (!footer.show_upi_qr || !effectiveUpiId) {
      setQrDataUrl('');
      return () => {
        active = false;
      };
    }
    const upiUri = `upi://pay?pa=${encodeURIComponent(effectiveUpiId)}&pn=${encodeURIComponent(
      firmName
    )}&am=${qrPayAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Inv ${invoice?.invoice_no || ''}`)}`;

    QRCode.toDataURL(upiUri, {
      width: 112,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [footer.show_upi_qr, effectiveUpiId, firmName, qrPayAmount, invoice?.invoice_no]);

  if (!invoice) return null;

  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const minFillerRows = isThermal ? 0 : Math.max(0, Number(columns.min_filler_rows || 0));
  const fillerCount = Math.max(0, minFillerRows - items.length);

  const visibleColumnsList = [
    { key: 'sr_no', cfg: columns.sr_no, align: 'center', width: '28px' },
    { key: 'description', cfg: columns.description, align: 'left' },
    { key: 'hsn_code', cfg: columns.hsn_code, align: 'center' },
    { key: 'frame_number', cfg: columns.frame_number, align: 'left' },
    { key: 'ecycle_serials', cfg: columns.ecycle_serials, align: 'left' },
    { key: 'mrp', cfg: columns.mrp, align: 'right' },
    { key: 'qty', cfg: columns.qty, align: 'center' },
    { key: 'rate', cfg: columns.rate, align: 'right' },
    { key: 'discount', cfg: columns.discount, align: 'right' },
    { key: 'taxable_value', cfg: columns.taxable_value, align: 'right' },
    { key: 'gst_split', cfg: columns.gst_split, align: 'right' },
    { key: 'line_total', cfg: columns.line_total, align: 'right' },
  ].filter((c) => c.cfg?.visible);

  // Aggregate HSN Summary dynamically from line items
  const hsnGroups = useMemo(() => {
    const map = new Map();
    const isIgst = Number(invoice.igst_amount || 0) > 0;
    items.forEach((it) => {
      const hsn = it.hsn_code || '87120010';
      const rate = Number(it.gst_rate || 0);
      const key = `${hsn}-${rate}`;
      const lineTotal = Number(it.line_total || 0);
      const gstAmt = Number(it.gst_amount || 0);
      const taxable = Math.max(0, lineTotal - gstAmt);
      if (!map.has(key)) {
        map.set(key, { hsn, rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 });
      }
      const grp = map.get(key);
      grp.taxable += taxable;
      grp.totalTax += gstAmt;
      if (isIgst) grp.igst += gstAmt;
      else {
        grp.cgst += gstAmt / 2;
        grp.sgst += gstAmt / 2;
      }
    });
    return Array.from(map.values());
  }, [items, invoice.igst_amount]);

  const outerBorderCss =
    branding.border_style === 'NONE'
      ? 'none'
      : branding.border_style === 'DOUBLE'
      ? `4px double ${isVyapari ? accent : '#1e293b'}`
      : `1.5px solid ${layoutStyle === 'MODERN_CLEAN' ? '#cbd5e1' : '#334155'}`;

  const tableCellBorder =
    branding.border_style === 'NONE'
      ? '1px solid #e2e8f0'
      : branding.border_style === 'DOUBLE'
      ? '1px solid #475569'
      : '1px solid #94a3b8';

  const sheetWidthCss = is58mm ? '58mm' : isThermal ? '80mm' : isA5 ? '148mm' : '210mm';
  const sheetMinHeightCss = isThermal ? 'auto' : isA5 ? '195mm' : '278mm';
  const logoUrlToRender = branding.logo_url || invoice.shop_logo_url || '';

  const pageCssRule = is58mm
    ? '@page { size: 58mm auto; margin: 2mm; }'
    : isThermal
    ? '@page { size: 80mm auto; margin: 2.5mm; }'
    : isA5
    ? '@page { size: A5 portrait; margin: 5mm; }'
    : '@page { size: A4 portrait; margin: 6mm; }';

  const phoneLine = [
    invoice.shop_phone ? `Ph: ${invoice.shop_phone}` : '',
    header_fields.show_second_phone && invoice.shop_whatsapp_no ? `Alt/WA: ${invoice.shop_whatsapp_no}` : '',
    header_fields.show_email && invoice.shop_email ? invoice.shop_email : '',
  ]
    .filter(Boolean)
    .join(' • ');

  const taxIdLine = [
    header_fields.show_gstin && (invoice.firm_gstin || invoice.shop_gstin)
      ? `GSTIN: ${invoice.firm_gstin || invoice.shop_gstin}`
      : '',
    header_fields.show_pan && invoice.firm_pan ? `PAN: ${invoice.firm_pan}` : '',
    header_fields.show_state_code && (invoice.firm_state || invoice.shop_state)
      ? `State: ${invoice.firm_state || invoice.shop_state}${
          invoice.firm_state_code || invoice.shop_state_code
            ? ` (${invoice.firm_state_code || invoice.shop_state_code})`
            : ''
        }`
      : '',
  ]
    .filter(Boolean)
    .join('  |  ');

  const paymentModesStr = (invoice.payments || [])
    .map((p) => `${p.payment_mode}: ${formatINR(p.amount)}`)
    .join(', ');

  const termsList = Array.isArray(footer.terms_lines)
    ? footer.terms_lines.filter((line) => String(line || '').trim())
    : String(invoice.terms_snapshot || '')
        .split(/\r?\n/)
        .filter(Boolean);

  // ============================================================================
  // THERMAL RECEIPT LAYOUT (80mm / 58mm)
  // ============================================================================
  if (isThermal) {
    return (
      <div
        data-invoice-print-root={printable ? 'true' : undefined}
        data-invoice-sheet="true"
        style={{
          width: sheetWidthCss,
          maxWidth: '100%',
          backgroundColor: '#ffffff',
          color: '#0f172a',
          fontFamily: getFontFamilyCss(branding.font_family),
          fontSize: getBaseFontPx(paperSize, branding.font_scale),
          lineHeight: 1.35,
          padding: is58mm ? '8px' : '11px',
          border: outerBorderCss === 'none' ? '1px dashed #cbd5e1' : outerBorderCss,
          boxSizing: 'border-box',
          transform: previewZoom !== 1 ? `scale(${previewZoom})` : undefined,
          transformOrigin: 'top center',
        }}
      >
        {printable && <style media="print">{pageCssRule}</style>}

        {/* Thermal Header */}
        <div style={{ textAlign: 'center', borderBottom: '1px dashed #334155', paddingBottom: '6px', marginBottom: '6px' }}>
          {branding.logo_position !== 'NONE' && (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '4px' }}>
              <LogoBadge logoUrl={logoUrlToRender} firmName={firmName} accentColor={accent} compact />
            </div>
          )}
          <div style={{ fontWeight: 800, fontSize: '1.18em', color: accent, letterSpacing: '0.4px' }}>
            {header_fields.invoice_title}
          </div>
          <div style={{ fontWeight: 800, fontSize: '1.12em', marginTop: '2px' }}>{firmName}</div>
          {branding.dealer_subtitle && <div style={{ fontSize: '0.88em', color: '#475569' }}>{branding.dealer_subtitle}</div>}
          {(invoice.shop_address || invoice.shop_city) && (
            <div style={{ fontSize: '0.85em', color: '#334155', marginTop: '2px' }}>
              {invoice.shop_address || invoice.shop_city}
              {invoice.shop_pincode ? ` - ${invoice.shop_pincode}` : ''}
            </div>
          )}
          {phoneLine && <div style={{ fontSize: '0.85em', color: '#334155' }}>{phoneLine}</div>}
          {taxIdLine && <div style={{ fontSize: '0.82em', fontWeight: 600, marginTop: '2px' }}>{taxIdLine}</div>}
        </div>

        {/* Thermal Invoice & Customer Meta */}
        <div style={{ borderBottom: '1px dashed #334155', paddingBottom: '5px', marginBottom: '6px', fontSize: '0.9em' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
            <span>Bill: {invoice.invoice_no}</span>
            <span>{invoice.invoice_type}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
            <span>{formatDateTime(invoice.invoice_date)}</span>
            {customer_fields.show_salesman && invoice.salesman_name && <span>By: {invoice.salesman_name}</span>}
          </div>
          <div style={{ marginTop: '3px' }}>
            <span style={{ fontWeight: 700 }}>Cust: {invoice.customer_name}</span>{' '}
            {invoice.customer_mobile && <span>({invoice.customer_mobile})</span>}
          </div>
          {customer_fields.show_customer_address && (invoice.customer_address || invoice.customer_city) && (
            <div style={{ fontSize: '0.88em', color: '#475569' }}>
              {[invoice.customer_address, invoice.customer_city].filter(Boolean).join(', ')}
            </div>
          )}
          {customer_fields.show_customer_gstin && invoice.customer_gstin && (
            <div style={{ fontSize: '0.86em' }}>Cust GSTIN: {invoice.customer_gstin}</div>
          )}
        </div>

        {/* Thermal Items */}
        <div style={{ borderBottom: '1px dashed #334155', paddingBottom: '5px', marginBottom: '6px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontWeight: 700,
              fontSize: '0.86em',
              borderBottom: '1px solid #cbd5e1',
              paddingBottom: '2px',
              marginBottom: '4px',
            }}
          >
            <span>{columns.description?.label || 'Item'}</span>
            <span>{columns.line_total?.label || 'Amt'}</span>
          </div>
          {items.map((it, idx) => (
            <div key={it.id || idx} style={{ marginBottom: '5px', borderBottom: '1px dotted #e2e8f0', paddingBottom: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span>
                  {columns.sr_no?.visible ? `${idx + 1}. ` : ''}
                  {columns.description?.visible !== false ? `${it.brand_name ? `${it.brand_name} ` : ''}${it.model_name}` : ''}
                </span>
                {columns.line_total?.visible !== false && <span>{formatINR(it.line_total)}</span>}
              </div>
              <div style={{ fontSize: '0.84em', color: '#334155', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                {columns.qty?.visible && <span>{it.qty || 1} PCS</span>}
                {columns.rate?.visible && <span>@ {formatINR(it.selling_price)}</span>}
                {columns.mrp?.visible && Number(it.mrp) > 0 && <span>MRP:{formatINR(it.mrp)}</span>}
                {columns.discount?.visible && Number(it.item_discount) > 0 && <span>Disc:{formatINR(it.item_discount)}</span>}
                {columns.hsn_code?.visible && it.hsn_code && <span>HSN:{it.hsn_code}</span>}
                {columns.gst_split?.visible && Number(it.gst_rate) > 0 && <span>GST:{it.gst_rate}%</span>}
              </div>
              {columns.frame_number?.visible && it.frame_number_snapshot && (
                <div style={{ fontSize: '0.84em', fontWeight: 600, color: accent }}>
                  {columns.frame_number?.label || 'Frame'}: {it.frame_number_snapshot}
                </div>
              )}
              {columns.ecycle_serials?.visible && it.e_cycle_serials_json && (
                <div style={{ fontSize: '0.82em', color: '#475569' }}>
                  {[
                    it.e_cycle_serials_json.battery_no && `Bat:${it.e_cycle_serials_json.battery_no}`,
                    it.e_cycle_serials_json.motor_no && `Mot:${it.e_cycle_serials_json.motor_no}`,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Thermal Totals */}
        <div style={{ fontSize: '0.92em', spaceY: '2px', borderBottom: '1px dashed #334155', paddingBottom: '5px', marginBottom: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Subtotal</span>
            <span>{formatINR(invoice.subtotal)}</span>
          </div>
          {Number(invoice.discount_amount) > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Discount (-)</span>
              <span>{formatINR(invoice.discount_amount)}</span>
            </div>
          )}
          {Number(invoice.additional_charges) > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Fitting/Charges</span>
              <span>{formatINR(invoice.additional_charges)}</span>
            </div>
          )}
          {Number(invoice.cgst_amount) + Number(invoice.sgst_amount) + Number(invoice.igst_amount) > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Total GST</span>
              <span>{formatINR(Number(invoice.cgst_amount) + Number(invoice.sgst_amount) + Number(invoice.igst_amount))}</span>
            </div>
          )}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontWeight: 800,
              fontSize: '1.12em',
              borderTop: '1px solid #334155',
              paddingTop: '3px',
              marginTop: '3px',
              color: accent,
            }}
          >
            <span>GRAND TOTAL</span>
            <span>{formatINR(invoice.grand_total)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2px' }}>
            <span>Paid</span>
            <span>{formatINR(invoice.paid_amount)}</span>
          </div>
          {Number(invoice.balance_amount) > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#b91c1c' }}>
              <span>Balance (Udhar)</span>
              <span>{formatINR(invoice.balance_amount)}</span>
            </div>
          )}
          {footer.show_previous_udhar && Number(invoice.customer_current_balance) > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88em', color: '#7f1d1d' }}>
              <span>Total Cust Udhar</span>
              <span>{formatINR(invoice.customer_current_balance)}</span>
            </div>
          )}
          {customer_fields.show_payment_mode && paymentModesStr && (
            <div style={{ fontSize: '0.82em', color: '#475569', marginTop: '2px' }}>Mode: {paymentModesStr}</div>
          )}
        </div>

        {/* Thermal QR & Footer */}
        {footer.show_upi_qr && effectiveUpiId && qrDataUrl && (
          <div style={{ textAlign: 'center', marginBottom: '6px' }}>
            <img src={qrDataUrl} alt="UPI QR" style={{ width: '88px', height: '88px', margin: '0 auto' }} />
            <div style={{ fontSize: '0.82em', fontWeight: 700 }}>Scan &amp; Pay: {effectiveUpiId}</div>
          </div>
        )}
        {termsList.length > 0 && (
          <div style={{ fontSize: '0.8em', color: '#475569', marginBottom: '4px' }}>
            {termsList.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}
        {footer.show_auth_sign && (
          <div style={{ textAlign: 'right', fontSize: '0.84em', fontWeight: 600, marginTop: '10px' }}>
            {footer.auth_sign_label}
          </div>
        )}
        {footer.footer_greeting && (
          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '0.86em', borderTop: '1px dashed #cbd5e1', paddingTop: '4px', marginTop: '4px' }}>
            {footer.footer_greeting}
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // A4 & A5 STRUCTURED STATIONERY / GST INVOICE LAYOUT
  // ============================================================================
  const paddingCss = isA5 ? '10px 12px' : '16px 18px';
  const totalColsCount = visibleColumnsList.length;

  return (
    <div
      data-invoice-print-root={printable ? 'true' : undefined}
      data-invoice-sheet="true"
      style={{
        width: sheetWidthCss,
        minHeight: sheetMinHeightCss,
        maxWidth: '100%',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        fontFamily: getFontFamilyCss(branding.font_family),
        fontSize: getBaseFontPx(paperSize, branding.font_scale),
        lineHeight: 1.4,
        padding: paddingCss,
        border: outerBorderCss,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        transform: previewZoom !== 1 ? `scale(${previewZoom})` : undefined,
        transformOrigin: 'top center',
      }}
    >
      {printable && <style media="print">{pageCssRule}</style>}

      <div>
        {/* TOP HEADER BANNER */}
        {isVyapari && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.82em',
              fontWeight: 600,
              color: accent,
              marginBottom: '4px',
            }}
          >
            <span>{invoice.firm_jurisdiction_city ? `Subject to ${invoice.firm_jurisdiction_city} Jurisdiction` : ''}</span>
            <span>|| Shree ||</span>
            <span>Original for Recipient</span>
          </div>
        )}

        <div
          style={{
            borderBottom: `2px solid ${accent}`,
            paddingBottom: isA5 ? '7px' : '10px',
            marginBottom: isA5 ? '7px' : '10px',
          }}
        >
          {branding.logo_position === 'CENTER' ? (
            <div style={{ textAlign: 'center' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '4px' }}>
                <LogoBadge logoUrl={logoUrlToRender} firmName={firmName} accentColor={accent} compact={isA5} />
              </div>
              <div style={{ fontSize: '0.9em', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px', color: accent }}>
                {header_fields.invoice_title}
              </div>
              <h1 style={{ fontSize: isA5 ? '1.35em' : '1.65em', fontWeight: 900, margin: '2px 0', color: '#0f172a' }}>
                {firmName}
              </h1>
              {branding.dealer_subtitle && <div style={{ fontSize: '0.92em', color: '#475569' }}>{branding.dealer_subtitle}</div>}
              {(invoice.firm_address || invoice.shop_address) && (
                <div style={{ fontSize: '0.88em', color: '#334155', marginTop: '2px' }}>
                  {invoice.firm_address || invoice.shop_address}
                  {invoice.shop_city ? `, ${invoice.shop_city}` : ''}
                  {invoice.shop_pincode ? ` - ${invoice.shop_pincode}` : ''}
                </div>
              )}
              {phoneLine && <div style={{ fontSize: '0.88em', color: '#334155' }}>{phoneLine}</div>}
              {taxIdLine && <div style={{ fontSize: '0.86em', fontWeight: 700, marginTop: '2px' }}>{taxIdLine}</div>}
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flex: 1 }}>
                {branding.logo_position === 'LEFT' && (
                  <LogoBadge logoUrl={logoUrlToRender} firmName={firmName} accentColor={accent} compact={isA5} />
                )}
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      display: 'inline-block',
                      fontSize: '0.84em',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.8px',
                      color: '#ffffff',
                      backgroundColor: accent,
                      padding: '2px 8px',
                      borderRadius: '3px',
                      marginBottom: '4px',
                    }}
                  >
                    {header_fields.invoice_title}
                  </div>
                  <h1 style={{ fontSize: isA5 ? '1.3em' : '1.55em', fontWeight: 900, margin: 0, color: '#0f172a' }}>
                    {firmName}
                  </h1>
                  {branding.dealer_subtitle && <div style={{ fontSize: '0.9em', color: '#475569' }}>{branding.dealer_subtitle}</div>}
                  {(invoice.firm_address || invoice.shop_address) && (
                    <div style={{ fontSize: '0.86em', color: '#334155', marginTop: '2px' }}>
                      {invoice.firm_address || invoice.shop_address}
                      {invoice.shop_city ? `, ${invoice.shop_city}` : ''}
                      {invoice.shop_pincode ? ` - ${invoice.shop_pincode}` : ''}
                    </div>
                  )}
                  {phoneLine && <div style={{ fontSize: '0.86em', color: '#334155' }}>{phoneLine}</div>}
                  {taxIdLine && <div style={{ fontSize: '0.85em', fontWeight: 700, marginTop: '2px', color: '#0f172a' }}>{taxIdLine}</div>}
                </div>
              </div>
              {branding.logo_position === 'RIGHT' && (
                <LogoBadge logoUrl={logoUrlToRender} firmName={firmName} accentColor={accent} compact={isA5} />
              )}
            </div>
          )}
        </div>

        {/* CUSTOMER & INVOICE METADATA GRID */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.35fr 1fr',
            border: tableCellBorder,
            marginBottom: isA5 ? '8px' : '10px',
            backgroundColor: layoutStyle === 'CLASSIC_BOXED' ? '#f8fafc' : '#ffffff',
          }}
        >
          <div style={{ padding: isA5 ? '6px 8px' : '8px 10px', borderRight: tableCellBorder }}>
            <div style={{ fontSize: '0.78em', fontWeight: 700, textTransform: 'uppercase', color: accent }}>
              Bill To / Customer Details
            </div>
            <div style={{ fontWeight: 800, fontSize: '1.08em', marginTop: '2px' }}>{invoice.customer_name}</div>
            <div style={{ fontSize: '0.9em', color: '#334155' }}>
              Mobile: <strong>{invoice.customer_mobile || 'N/A'}</strong>
            </div>
            {customer_fields.show_customer_address &&
              (invoice.customer_address || invoice.customer_city || invoice.customer_state) && (
                <div style={{ fontSize: '0.88em', color: '#334155', marginTop: '1px' }}>
                  {[invoice.customer_address, invoice.customer_city, invoice.customer_state].filter(Boolean).join(', ')}
                </div>
              )}
            {customer_fields.show_customer_gstin && invoice.customer_gstin && (
              <div style={{ fontSize: '0.86em', fontWeight: 600, marginTop: '1px' }}>
                Customer GSTIN: {invoice.customer_gstin}
                {invoice.customer_state_code ? ` (State Code: ${invoice.customer_state_code})` : ''}
              </div>
            )}
            {customer_fields.show_delivery_note && invoice.delivery_details_json?.note && (
              <div style={{ fontSize: '0.84em', color: '#475569', marginTop: '2px' }}>
                Delivery Note: {invoice.delivery_details_json.note}
              </div>
            )}
          </div>

          <div style={{ padding: isA5 ? '6px 8px' : '8px 10px', fontSize: '0.9em' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
              <span style={{ color: '#475569' }}>Invoice No:</span>
              <strong style={{ color: accent, fontSize: '1.05em' }}>{invoice.invoice_no}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
              <span style={{ color: '#475569' }}>Date:</span>
              <strong>{formatDateTime(invoice.invoice_date)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
              <span style={{ color: '#475569' }}>Bill Type:</span>
              <strong>
                {invoice.invoice_type} ({invoice.billing_mode})
              </strong>
            </div>
            {customer_fields.show_salesman && invoice.salesman_name && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                <span style={{ color: '#475569' }}>Salesman:</span>
                <strong>{invoice.salesman_name}</strong>
              </div>
            )}
            {customer_fields.show_payment_mode && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#475569' }}>Status:</span>
                <strong style={{ color: invoice.payment_status === 'PAID' ? '#047857' : '#b45309' }}>
                  {invoice.payment_status}
                  {paymentModesStr ? ` (${paymentModesStr})` : ''}
                </strong>
              </div>
            )}
          </div>
        </div>

        {/* LINE ITEMS TABLE WITH FILLER ROWS */}
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            border: tableCellBorder,
            marginBottom: isA5 ? '8px' : '10px',
          }}
        >
          <thead>
            <tr
              style={{
                backgroundColor: isVyapari ? '#fff7ed' : '#f1f5f9',
                color: '#0f172a',
                borderBottom: `1.5px solid ${accent}`,
              }}
            >
              {visibleColumnsList.map((col) => (
                <th
                  key={col.key}
                  style={{
                    border: tableCellBorder,
                    padding: isA5 ? '4px 4px' : '6px 6px',
                    textAlign: col.align,
                    fontSize: '0.86em',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    width: col.width,
                  }}
                >
                  {col.cfg.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => {
              const lineTotal = Number(it.line_total || 0);
              const gstAmt = Number(it.gst_amount || 0);
              const taxableVal = Math.max(0, lineTotal - gstAmt);
              const isIgst = Number(invoice.igst_amount || 0) > 0;
              const serials = it.e_cycle_serials_json || {};

              return (
                <tr key={it.id || idx}>
                  {visibleColumnsList.map((col) => {
                    const tdStyle = {
                      borderLeft: tableCellBorder,
                      borderRight: tableCellBorder,
                      borderBottom: fillerCount > 0 || idx < items.length - 1 ? '1px solid #e2e8f0' : tableCellBorder,
                      padding: isA5 ? '4px 4px' : '6px 6px',
                      textAlign: col.align,
                      verticalAlign: 'top',
                    };

                    if (col.key === 'sr_no') return <td key={col.key} style={tdStyle}>{idx + 1}</td>;

                    if (col.key === 'description') {
                      return (
                        <td key={col.key} style={tdStyle}>
                          <div style={{ fontWeight: 700 }}>
                            {it.brand_name ? `${it.brand_name} ` : ''}
                            {it.model_name}
                          </div>
                          <div style={{ fontSize: '0.85em', color: '#475569' }}>
                            {[it.size, it.color, it.sku].filter(Boolean).join(' • ')}
                          </div>
                        </td>
                      );
                    }

                    if (col.key === 'hsn_code') {
                      return (
                        <td key={col.key} style={{ ...tdStyle, fontFamily: 'monospace', fontSize: '0.9em' }}>
                          {it.hsn_code || '87120010'}
                        </td>
                      );
                    }

                    if (col.key === 'frame_number') {
                      return (
                        <td key={col.key} style={{ ...tdStyle, fontFamily: 'monospace', fontWeight: 700, color: accent, fontSize: '0.9em' }}>
                          {it.frame_number_snapshot || '—'}
                        </td>
                      );
                    }

                    if (col.key === 'ecycle_serials') {
                      const parts = [
                        serials.battery_no ? `Bat: ${serials.battery_no}` : '',
                        serials.motor_no ? `Mot: ${serials.motor_no}` : '',
                        serials.charger_no ? `Chg: ${serials.charger_no}` : '',
                      ].filter(Boolean);
                      return (
                        <td key={col.key} style={{ ...tdStyle, fontFamily: 'monospace', fontSize: '0.84em' }}>
                          {parts.length > 0 ? parts.join(' | ') : '—'}
                        </td>
                      );
                    }

                    if (col.key === 'mrp') {
                      return <td key={col.key} style={tdStyle}>{formatINR(it.mrp || it.selling_price)}</td>;
                    }

                    if (col.key === 'qty') {
                      return <td key={col.key} style={tdStyle}>{it.qty || 1} PCS</td>;
                    }

                    if (col.key === 'rate') {
                      return <td key={col.key} style={tdStyle}>{formatINR(it.selling_price)}</td>;
                    }

                    if (col.key === 'discount') {
                      return <td key={col.key} style={tdStyle}>{formatINR(it.item_discount || 0)}</td>;
                    }

                    if (col.key === 'taxable_value') {
                      return <td key={col.key} style={tdStyle}>{formatINR(taxableVal, { decimals: 2 })}</td>;
                    }

                    if (col.key === 'gst_split') {
                      if (invoice.billing_mode !== 'GST' || Number(it.gst_rate || 0) === 0) {
                        return <td key={col.key} style={tdStyle}>0%</td>;
                      }
                      return (
                        <td key={col.key} style={{ ...tdStyle, fontSize: '0.88em' }}>
                          <div>{it.gst_rate}% ({formatINR(gstAmt, { decimals: 2 })})</div>
                          {!isIgst ? (
                            <div style={{ fontSize: '0.82em', color: '#475569' }}>
                              {(Number(it.gst_rate) / 2).toFixed(1)}%+{(Number(it.gst_rate) / 2).toFixed(1)}%
                            </div>
                          ) : (
                            <div style={{ fontSize: '0.82em', color: '#475569' }}>IGST</div>
                          )}
                        </td>
                      );
                    }

                    return (
                      <td key={col.key} style={{ ...tdStyle, fontWeight: 800 }}>
                        {formatINR(lineTotal, { decimals: 2 })}
                      </td>
                    );
                  })}
                </tr>
              );
            })}

            {/* Filler Rows to retain traditional full stationery height */}
            {Array.from({ length: fillerCount }).map((_, fIdx) => (
              <tr key={`filler-${fIdx}`} style={{ height: isA5 ? '20px' : '24px' }}>
                {visibleColumnsList.map((col, cIdx) => (
                  <td
                    key={cIdx}
                    style={{
                      borderLeft: tableCellBorder,
                      borderRight: tableCellBorder,
                      borderBottom: fIdx === fillerCount - 1 ? tableCellBorder : '1px dashed #f1f5f9',
                      padding: '4px 6px',
                    }}
                  >
                    &nbsp;
                  </td>
                ))}
              </tr>
            ))}

            {totalColsCount > 0 && (
              <tr style={{ backgroundColor: '#f8fafc', fontWeight: 700, borderTop: tableCellBorder }}>
                <td colSpan={Math.max(1, totalColsCount - 1)} style={{ border: tableCellBorder, padding: '5px 8px', textAlign: 'right' }}>
                  Total ({items.length} {items.length === 1 ? 'Cycle' : 'Cycles'} &bull; PCS)
                </td>
                <td style={{ border: tableCellBorder, padding: '5px 8px', textAlign: 'right' }}>
                  {formatINR(invoice.subtotal, { decimals: 2 })}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {/* SUMMARY + WORDS + HSN TAX SUMMARY + PAYMENT RECONCILIATION */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.3fr 1fr',
            gap: isA5 ? '8px' : '12px',
            marginBottom: isA5 ? '8px' : '10px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {footer.show_amount_in_words && (
              <div style={{ border: tableCellBorder, padding: '6px 8px', backgroundColor: '#f8fafc' }}>
                <div style={{ fontSize: '0.78em', fontWeight: 700, textTransform: 'uppercase', color: '#475569' }}>
                  Amount Chargeable (In Words)
                </div>
                <div style={{ fontWeight: 700, color: '#0f172a', marginTop: '1px' }}>
                  {amountToIndianWords(invoice.grand_total)}
                </div>
              </div>
            )}

            {footer.show_hsn_summary && hsnGroups.length > 0 && invoice.billing_mode === 'GST' && (
              <table style={{ width: '100%', borderCollapse: 'collapse', border: tableCellBorder, fontSize: '0.84em' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f1f5f9' }}>
                    <th style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'left' }}>HSN</th>
                    <th style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>Taxable</th>
                    <th style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>CGST</th>
                    <th style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>SGST</th>
                    <th style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>IGST</th>
                  </tr>
                </thead>
                <tbody>
                  {hsnGroups.map((g, gi) => (
                    <tr key={gi}>
                      <td style={{ border: tableCellBorder, padding: '3px 5px', fontFamily: 'monospace' }}>{g.hsn}</td>
                      <td style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>{formatINR(g.taxable, { decimals: 2 })}</td>
                      <td style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>{formatINR(g.cgst, { decimals: 2 })}</td>
                      <td style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>{formatINR(g.sgst, { decimals: 2 })}</td>
                      <td style={{ border: tableCellBorder, padding: '3px 5px', textAlign: 'right' }}>{formatINR(g.igst, { decimals: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {(invoice.warranties || []).length > 0 && (
              <div style={{ border: tableCellBorder, padding: '5px 8px', fontSize: '0.84em', color: '#334155' }}>
                <strong style={{ color: accent }}>Warranty:</strong>{' '}
                {invoice.warranties
                  .map(
                    (w) =>
                      `${w.frame_number} (${String(w.warranty_type || '').replace(/_/g, ' ')} till ${formatIndianDate(
                        w.end_date || w.expiry_date
                      )})`
                  )
                  .join(' • ')}
              </div>
            )}
          </div>

          {/* Right Totals Box */}
          <div style={{ border: tableCellBorder, padding: '7px 10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
              <span>Subtotal:</span>
              <span>{formatINR(invoice.subtotal, { decimals: 2 })}</span>
            </div>
            {Number(invoice.discount_amount) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#047857', marginBottom: '2px' }}>
                <span>Bill / Item Discount (-):</span>
                <span>{formatINR(invoice.discount_amount, { decimals: 2 })}</span>
              </div>
            )}
            {Number(invoice.additional_charges) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                <span>Fitting / Delivery (+):</span>
                <span>{formatINR(invoice.additional_charges, { decimals: 2 })}</span>
              </div>
            )}
            {Number(invoice.cgst_amount) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                <span>CGST + SGST:</span>
                <span>{formatINR(Number(invoice.cgst_amount) + Number(invoice.sgst_amount), { decimals: 2 })}</span>
              </div>
            )}
            {Number(invoice.igst_amount) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                <span>IGST:</span>
                <span>{formatINR(invoice.igst_amount, { decimals: 2 })}</span>
              </div>
            )}
            {Number(invoice.round_off) !== 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                <span>Round Off:</span>
                <span>{Number(invoice.round_off).toFixed(2)}</span>
              </div>
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontWeight: 900,
                fontSize: '1.16em',
                borderTop: `1.5px solid ${accent}`,
                borderBottom: `1.5px solid ${accent}`,
                padding: '4px 0',
                margin: '4px 0',
                color: accent,
              }}
            >
              <span>Grand Total:</span>
              <span>{formatINR(invoice.grand_total, { decimals: 2 })}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#047857', fontWeight: 700 }}>
              <span>Paid / Received:</span>
              <span>{formatINR(invoice.paid_amount, { decimals: 2 })}</span>
            </div>
            {Number(invoice.balance_amount) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c', fontWeight: 700 }}>
                <span>Bill Balance (Udhar):</span>
                <span>{formatINR(invoice.balance_amount, { decimals: 2 })}</span>
              </div>
            )}
            {footer.show_previous_udhar && Number(invoice.customer_current_balance) > 0 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: '3px',
                  paddingTop: '3px',
                  borderTop: '1px dashed #cbd5e1',
                  color: '#991b1b',
                  fontWeight: 700,
                  fontSize: '0.92em',
                }}
              >
                <span>Total Customer Udhar:</span>
                <span>{formatINR(invoice.customer_current_balance, { decimals: 2 })}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* BOTTOM BANK / UPI QR / TERMS / SIGNATURES */}
      <div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr auto',
            gap: '12px',
            borderTop: tableCellBorder,
            paddingTop: '8px',
            marginBottom: '8px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {footer.show_bank_details && (invoice.firm_bank_name || invoice.firm_account_no) && (
              <div style={{ fontSize: '0.88em', color: '#334155' }}>
                <strong style={{ color: '#0f172a' }}>Bank Details:</strong> {invoice.firm_bank_name} &bull; A/c:{' '}
                <strong>{invoice.firm_account_no}</strong> &bull; IFSC: <strong>{invoice.firm_ifsc_code}</strong>
                {effectiveUpiId ? ` • UPI: ${effectiveUpiId}` : ''}
              </div>
            )}
            {termsList.length > 0 && (
              <div style={{ fontSize: '0.84em', color: '#475569' }}>
                <strong style={{ color: '#0f172a' }}>Terms &amp; Conditions:</strong>
                {termsList.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            )}
          </div>

          {footer.show_upi_qr && effectiveUpiId && qrDataUrl && (
            <div style={{ textAlign: 'center', border: tableCellBorder, padding: '5px', backgroundColor: '#ffffff' }}>
              <img src={qrDataUrl} alt="Scan UPI QR" style={{ width: isA5 ? '64px' : '78px', height: isA5 ? '64px' : '78px' }} />
              <div style={{ fontSize: '0.78em', fontWeight: 700, marginTop: '2px' }}>Pay via UPI</div>
              <div style={{ fontSize: '0.72em', color: '#475569' }}>{effectiveUpiId}</div>
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            paddingTop: isA5 ? '14px' : '22px',
            borderTop: '1px solid #e2e8f0',
          }}
        >
          <div>
            {footer.show_customer_sign && (
              <div style={{ borderTop: '1px solid #64748b', paddingTop: '3px', minWidth: '140px', fontSize: '0.88em', fontWeight: 600 }}>
                Customer&apos;s Signature
              </div>
            )}
          </div>
          {footer.footer_greeting && (
            <div style={{ textAlign: 'center', fontSize: '0.88em', fontWeight: 600, color: accent, padding: '0 10px' }}>
              {footer.footer_greeting}
            </div>
          )}
          <div style={{ textAlign: 'right' }}>
            {footer.show_auth_sign && (
              <div>
                <div style={{ fontSize: '0.82em', color: '#475569', marginBottom: isA5 ? '16px' : '22px' }}>
                  For <strong>{firmName}</strong>
                </div>
                <div style={{ borderTop: '1px solid #64748b', paddingTop: '3px', minWidth: '150px', fontSize: '0.88em', fontWeight: 700 }}>
                  {footer.auth_sign_label || 'Authorized Signatory'}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
