import { brand } from '../config/brand';

export function BrandMark() {
  return <span className="turno-brand" aria-label={brand.name}>{brand.wordmark}<span aria-hidden="true">.</span></span>;
}
