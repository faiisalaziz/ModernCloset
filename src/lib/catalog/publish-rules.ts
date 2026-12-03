// What a product needs before it can go live. One function, used by the product form,
// bulk publish and the tests.

export type PublishFacts = {
  imageCount: number;
  activeVariantCount: number;
  sizeGuideId: string | null | undefined;
  sizeGuideNote: string | null | undefined;
  hsnCode: string | null | undefined;
};

export function publishProblems(f: PublishFacts): string[] {
  const problems: string[] = [];
  if (f.imageCount < 1) problems.push('Add at least one image.');
  if (f.activeVariantCount < 1) problems.push('Add at least one active variant.');
  if (!f.sizeGuideId && !f.sizeGuideNote?.trim()) {
    problems.push('Choose a size guide, or add a note saying none applies (e.g. "One size").');
  }
  if (!f.hsnCode?.trim()) problems.push('Add the HSN code (needed on GST invoices).');
  return problems;
}
