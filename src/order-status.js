export const ORDER_STATUSES = [
  ['blocked', 'Blocked'], ['queued', 'Queued'], ['preparing', 'Preparing'], ['awaiting_qc', 'Awaiting QC'],
  ['ready_to_print', 'Ready to print'], ['submitted', 'Submitted to printer'], ['fulfilled', 'Fulfilled'], ['cancelled', 'Cancelled'],
];

// Grouped orders keep all their portraits and actions if any portrait matches the selected stage.
export const matchesOrderStatus = (order, status) => status === 'all' || (order.items || [order]).some(item => item.production === status);
