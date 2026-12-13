import * as service from './service.js';

export async function list(request, response) {
  const invoices = await service.listInvoices(request.validatedQuery ?? {});
  response.json({ data: invoices, meta: { count: invoices.length } });
}

export async function create(request, response) {
  const invoice = await service.createInvoice(request.body, request.user, request);
  response.status(201).json({ data: invoice });
}

export async function detail(request, response) {
  const invoice = await service.getInvoice(request.validatedParams.id);
  response.json({ data: invoice });
}

export async function update(request, response) {
  const invoice = await service.updateInvoice(
    request.validatedParams.id,
    request.body,
    request.user,
    request,
  );
  response.json({ data: invoice });
}

export async function issue(request, response) {
  const invoice = await service.issueInvoice(
    request.validatedParams.id,
    request.user,
    request,
  );
  response.json({ data: invoice });
}

export async function recordPayment(request, response) {
  const result = await service.recordPayment(
    request.validatedParams.id,
    request.body,
    request.user,
    request,
  );
  response.status(201).json({ data: result });
}

export async function payments(request, response) {
  const items = await service.listPayments();
  response.json({ data: items, meta: { count: items.length } });
}

export async function pdf(request, response) {
  const { buffer, filename } = await service.getInvoicePdf(request.validatedParams.id);
  response.setHeader('Content-Type', 'application/pdf');
  response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  response.send(buffer);
}

export async function suggestions(request, response) {
  const lines = await service.invoiceLineSuggestions(request.validatedQuery.workOrderId);
  response.json({ data: lines });
}
