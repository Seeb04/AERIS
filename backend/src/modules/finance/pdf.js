import PDFDocument from 'pdfkit';

function money(minor, currency) {
  return `${currency} ${(minor / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function dateLabel(value) {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

// A row must grow with a wrapped description, otherwise the next line is
// drawn on top of it.
export function lineRowHeight(doc, description, width) {
  return Math.max(16, doc.heightOfString(String(description ?? ''), { width }) + 6);
}

export function buildInvoicePdf(invoice, payments = []) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const currency = invoice.currency ?? 'PKR';

    doc.fillColor('#0f2a4a').font('Helvetica-Bold').fontSize(20).text('AERIS');
    doc
      .fillColor('#5f6b7a')
      .font('Helvetica')
      .fontSize(9)
      .text('Aircraft maintenance administration');
    doc.moveDown(1.2);

    doc.fillColor('#0b0b0b').font('Helvetica-Bold').fontSize(16).text(`Invoice ${invoice.invoiceNumber}`);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#5f6b7a')
      .text(
        `Issued ${dateLabel(invoice.issueDate)} · Due ${dateLabel(invoice.dueDate)} · ${invoice.status.toUpperCase()}`,
      );
    doc.moveDown(0.8);

    const left = 50;
    const right = 545;

    doc.fillColor('#0b0b0b').font('Helvetica-Bold').fontSize(10).text('Billed to');
    doc.font('Helvetica').fontSize(10).text(invoice.clientId?.displayName ?? '—');
    if (invoice.clientId?.email) {
      doc.fillColor('#5f6b7a').fontSize(9).text(invoice.clientId.email);
    }
    doc.fillColor('#5f6b7a').fontSize(9).text(
      `Work order ${invoice.workOrderId?.code ?? '—'} · ${invoice.workOrderId?.title ?? ''}`,
    );
    doc.moveDown(1);

    let y = doc.y;
    doc
      .moveTo(left, y)
      .lineTo(right, y)
      .strokeColor('#c5ced9')
      .stroke();

    const columns = [
      { label: 'Type', x: left, width: 70 },
      { label: 'Description', x: 125, width: 230 },
      { label: 'Qty', x: 360, width: 45, align: 'right' },
      { label: 'Rate', x: 410, width: 65, align: 'right' },
      { label: 'Total', x: 480, width: 65, align: 'right' },
    ];

    const drawHeader = () => {
      y += 8;
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#5f6b7a');
      for (const column of columns) {
        doc.text(column.label.toUpperCase(), column.x, y, {
          width: column.width,
          align: column.align ?? 'left',
        });
      }
      y += 14;
      doc
        .moveTo(left, y)
        .lineTo(right, y)
        .strokeColor('#dce2e9')
        .stroke();
    };

    drawHeader();

    for (const line of invoice.lines ?? []) {
      doc.font('Helvetica').fontSize(9);
      const rowHeight = lineRowHeight(doc, line.description, columns[1].width);
      if (y + rowHeight > 730) {
        doc.addPage();
        y = 50;
        drawHeader();
        doc.font('Helvetica').fontSize(9);
      }
      y += 8;
      doc.fillColor('#0b0b0b');
      doc.text(line.lineType, columns[0].x, y, { width: columns[0].width });
      doc.text(line.description, columns[1].x, y, { width: columns[1].width });
      doc.text(String(line.quantity), columns[2].x, y, {
        width: columns[2].width,
        align: 'right',
      });
      doc.text(money(line.unitRateMinor, currency), columns[3].x, y, {
        width: columns[3].width,
        align: 'right',
      });
      doc.text(money(line.lineTotalMinor, currency), columns[4].x, y, {
        width: columns[4].width,
        align: 'right',
      });
      y += rowHeight;
    }

    y += 4;
    doc
      .moveTo(left, y)
      .lineTo(right, y)
      .strokeColor('#c5ced9')
      .stroke();

    const totals = [
      ['Total', money(invoice.totalMinor, currency)],
      ['Paid', money(invoice.paidMinor ?? 0, currency)],
      ['Outstanding', money(invoice.outstandingMinor ?? 0, currency)],
    ];
    doc.fontSize(10);
    for (const [label, value] of totals) {
      y += 18;
      doc.font('Helvetica').fillColor('#5f6b7a').text(label, 360, y, { width: 100 });
      doc
        .font('Helvetica-Bold')
        .fillColor('#0b0b0b')
        .text(value, 460, y, { width: 85, align: 'right' });
    }

    if (payments.length) {
      y += 30;
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#0b0b0b').text('Payments recorded', left, y);
      doc.font('Helvetica').fontSize(8).fillColor('#5f6b7a');
      for (const payment of payments) {
        y += 14;
        doc.text(
          `${dateLabel(payment.receivedAt)} · ${payment.method.replace('_', ' ')} · ${money(payment.amountMinor, payment.currency ?? currency)}${payment.reference ? ` · ${payment.reference}` : ''}`,
          left,
          y,
          { width: 480 },
        );
      }
    }

    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#5f6b7a')
      .text(
        'Fictional AERIS demonstration document. This is not an aviation maintenance authorization, tax invoice or proof of payment.',
        50,
        780,
        { width: 495, align: 'center' },
      );

    doc.end();
  });
}
