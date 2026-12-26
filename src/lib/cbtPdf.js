import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseCbtQuestionText } from './cbtQuestionParser.js';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_PDF_SIZE = 15 * 1024 * 1024;
const MAX_PDF_PAGES = 80;
const MAX_EXTRACTED_CHARACTERS = 150000;

export async function extractCbtQuestionsFromPdf(file) {
  if (!file || (!file.name?.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf')) {
    throw new Error('Choose a PDF exam file.');
  }
  if (file.type && file.type !== 'application/pdf') {
    throw new Error('Choose a PDF exam file.');
  }
  if (file.size > MAX_PDF_SIZE) throw new Error('Choose a PDF smaller than 15 MB.');

  const loadingTask = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`This PDF has ${pdf.numPages} pages. Upload a text-based PDF with ${MAX_PDF_PAGES} pages or fewer.`);
    }

    const pageLines = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let line = '';
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        const text = item.str.replace(/\s+/g, ' ');
        if (text) {
          if (line && !/\s$/.test(line) && !/^\s/.test(text)) line += ' ';
          line += text;
        }
        if (item.hasEOL) {
          if (line.trim()) pageLines.push(line.trim());
          line = '';
        }
      }
      if (line.trim()) pageLines.push(line.trim());
      pageLines.push('');
    }

    const text = pageLines.join('\n');
    if (text.replace(/\s/g, '').length < 30) {
      throw new Error('No selectable text was found. Scanned/image-only PDFs are not supported; upload a text-based PDF.');
    }
    if (text.length > MAX_EXTRACTED_CHARACTERS) {
      throw new Error('The extracted PDF text is too large. Split the exam into smaller files.');
    }

    return {
      ...parseCbtQuestionText(text),
      pageCount: pdf.numPages,
    };
  } finally {
    await loadingTask.destroy();
  }
}
