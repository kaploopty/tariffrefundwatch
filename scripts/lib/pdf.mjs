// PDF bytes -> plain text, using pdfjs-dist (pure JavaScript, no native code).
export async function pdfToText(bytes) {
  const head = Buffer.from(bytes.slice(0, 5)).toString('latin1');
  if (head !== '%PDF-') throw new Error('not a PDF (the server may have returned an error page)');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, disableFontFace: true, isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let s = '';
      for (const it of content.items) if (typeof it.str === 'string') s += it.str + (it.hasEOL ? '\n' : '');
      pages.push(s);
    }
  } finally {
    await task.destroy();
  }
  return pages.join('\n\n');
}
