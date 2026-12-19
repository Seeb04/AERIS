export function money(minor, currency = 'PKR') {
  return `${currency} ${((minor ?? 0) / 100).toLocaleString('en-PK')}`;
}
