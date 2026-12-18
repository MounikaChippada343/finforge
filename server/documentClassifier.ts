import zlib from 'node:zlib';
import { GoogleGenAI } from '@google/genai';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

export const DOCUMENT_CATEGORIES = [
  'Aadhaar Demo Document',
  'PAN Demo Document',
  'Address Proof',
  'Income Proof',
  'Bank Statement',
  'Employment Proof',
  'Student ID',
  'Admission or Fee Document',
  'Screenshot / Unrelated Content',
  'Blank or Unreadable Document',
  'Other / Uncertain Document',
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export type ClassificationResultCode =
  | 'VERIFIED'
  | 'WRONG_DOCUMENT'
  | 'SCREENSHOT_UNRELATED'
  | 'UNREADABLE'
  | 'MANUAL_REVIEW_REQUIRED';

export interface DocumentClassificationOutcome {
  classificationResult: ClassificationResultCode;
  status: 'Verified' | 'Rejected' | 'Under Review';
  requiredCategory: string;
  detectedCategory: DocumentCategory;
  aiConfidence: number;
  ocrStatus: string;
  ocrTextPreview: string;
  rejectionReason: string;
  analysisSummary: string;
}

function parsePngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null;
  if (buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

function isBlankSolidPng(buffer: Buffer): boolean {
  try {
    const idatChunks: Buffer[] = [];
    let offset = 8;
    while (offset + 8 <= buffer.length) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      if (offset + 12 + length > buffer.length) break;
      if (type === 'IDAT') {
        idatChunks.push(buffer.subarray(offset + 8, offset + 8 + length));
      }
      offset += 12 + length;
      if (type === 'IEND') break;
    }
    if (idatChunks.length === 0) return true;
    const raw = zlib.inflateSync(Buffer.concat(idatChunks), { maxOutputLength: 2 * 1024 * 1024 });
    if (raw.length < 16) return true;
    // Sample up to 4000 payload bytes (skipping row filter bytes probabilistically) to detect uniform/solid blank images
    const distinct = new Set<number>();
    const step = Math.max(1, Math.floor(raw.length / 4000));
    for (let i = 1; i < raw.length; i += step) {
      distinct.add(raw[i]);
      if (distinct.size > 4) return false;
    }
    return distinct.size <= 3;
  } catch {
    return false;
  }
}

function parseJpegDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    if (offset + 4 >= buffer.length) break;
    const len = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3 && offset + 9 < buffer.length) {
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      return { width, height };
    }
    if (len < 2) break;
    offset += 2 + len;
  }
  return null;
}

async function extractPdfTextSignals(buffer: Buffer): Promise<{
  readable: boolean;
  pageCount: number;
  extractedText: string;
  hasVisualOperators: boolean;
  error?: string;
}> {
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;
    const pageCount = pdfDoc.numPages;
    if (!pageCount || pageCount < 1) {
      return { readable: false, pageCount: 0, extractedText: '', hasVisualOperators: false, error: 'PDF contains zero pages.' };
    }

    const maxPages = Math.min(pageCount, 4);
    const chunks: string[] = [];
    let hasVisualOperators = false;
    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => (typeof item?.str === 'string' ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) chunks.push(pageText);
      const opList = await page.getOperatorList().catch(() => null);
      if (opList && Array.isArray(opList.fnArray) && opList.fnArray.length > 4) {
        hasVisualOperators = true;
      }
    }

    const extractedText = chunks.join('\n').trim();
    return { readable: true, pageCount, extractedText, hasVisualOperators };
  } catch (err: any) {
    return {
      readable: false,
      pageCount: 0,
      extractedText: '',
      hasVisualOperators: false,
      error: err?.message || 'Unable to parse PDF structure.',
    };
  }
}

export function getClassificationThreshold(): number {
  const raw = Number(process.env.DOC_CLASSIFICATION_THRESHOLD || 0.75);
  if (!Number.isFinite(raw)) return 0.75;
  return Math.min(0.98, Math.max(0.5, raw));
}

function doesCategoryMatch(requiredCategory: string, detectedCategory: DocumentCategory): boolean {
  if (requiredCategory === detectedCategory) return true;
  // Generic KYC demo document slot accepts Aadhaar Demo, PAN Demo, or Address Proof
  if (requiredCategory === 'KYC Identity Demo Document') {
    return (
      detectedCategory === 'Aadhaar Demo Document' ||
      detectedCategory === 'PAN Demo Document' ||
      detectedCategory === 'Address Proof'
    );
  }
  return false;
}

export async function classifyUploadedDocument(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  requiredCategory: string;
  docKey: string;
}): Promise<DocumentClassificationOutcome> {
  const normalizedMime = params.mimeType === 'image/jpg' ? 'image/jpeg' : params.mimeType;
  let ocrStatus = 'Pending';
  let ocrTextPreview = '';
  let pageCount = 1;

  if (normalizedMime === 'application/pdf') {
    const pdfSig = await extractPdfTextSignals(params.buffer);
    if (!pdfSig.readable) {
      return {
        classificationResult: 'UNREADABLE',
        status: 'Rejected',
        requiredCategory: params.requiredCategory,
        detectedCategory: 'Blank or Unreadable Document',
        aiConfidence: 0.96,
        ocrStatus: 'PDF Parse Failed',
        ocrTextPreview: '',
        rejectionReason: pdfSig.error || 'PDF document is corrupt or unreadable.',
        analysisSummary: 'PDF decoding failed.',
      };
    }
    if (pdfSig.extractedText.length === 0 && !pdfSig.hasVisualOperators) {
      return {
        classificationResult: 'UNREADABLE',
        status: 'Rejected',
        requiredCategory: params.requiredCategory,
        detectedCategory: 'Blank or Unreadable Document',
        aiConfidence: 0.97,
        ocrStatus: 'Blank PDF Detected',
        ocrTextPreview: '',
        rejectionReason: 'Uploaded PDF appears completely blank with no extractable text or visual document graphics.',
        analysisSummary: 'Blank PDF rejected prior to OCR.',
      };
    }
    pageCount = pdfSig.pageCount;
    ocrTextPreview = pdfSig.extractedText.slice(0, 1200);
    ocrStatus = pdfSig.extractedText.length >= 20 ? 'PDF Text + Vision OCR' : 'Scanned/Image PDF (AI Vision OCR)';
  } else {
    const dims =
      normalizedMime === 'image/png' ? parsePngDimensions(params.buffer) : parseJpegDimensions(params.buffer);
    if (dims && (dims.width < 40 || dims.height < 40)) {
      return {
        classificationResult: 'UNREADABLE',
        status: 'Rejected',
        requiredCategory: params.requiredCategory,
        detectedCategory: 'Blank or Unreadable Document',
        aiConfidence: 0.97,
        ocrStatus: 'Image Too Small',
        ocrTextPreview: '',
        rejectionReason: `Image resolution (${dims.width}x${dims.height}px) is too low or blank to verify document fields.`,
        analysisSummary: 'Image rejected prior to OCR due to insufficient dimensions.',
      };
    }
    if (normalizedMime === 'image/png' && isBlankSolidPng(params.buffer)) {
      return {
        classificationResult: 'UNREADABLE',
        status: 'Rejected',
        requiredCategory: params.requiredCategory,
        detectedCategory: 'Blank or Unreadable Document',
        aiConfidence: 0.98,
        ocrStatus: 'Blank Image Detected',
        ocrTextPreview: '',
        rejectionReason: 'Uploaded PNG image is blank or uniform solid color with no readable document content.',
        analysisSummary: 'Uniform solid PNG rejected prior to OCR.',
      };
    }
    ocrStatus = 'AI Multimodal Vision OCR';
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return {
      classificationResult: 'MANUAL_REVIEW_REQUIRED',
      status: 'Under Review',
      requiredCategory: params.requiredCategory,
      detectedCategory: 'Other / Uncertain Document',
      aiConfidence: 0,
      ocrStatus: `${ocrStatus} (AI Service Unconfigured)`,
      ocrTextPreview,
      rejectionReason: 'Automated AI document classifier could not run; queued for lender manual review.',
      analysisSummary: 'GEMINI_API_KEY missing on server.',
    };
  }

  const ai = new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const mediaBlock =
    normalizedMime === 'application/pdf'
      ? {
          type: 'document' as const,
          mime_type: 'application/pdf',
          data: params.buffer.toString('base64'),
        }
      : {
          type: 'image' as const,
          mime_type: normalizedMime,
          data: params.buffer.toString('base64'),
        };

  const promptText = [
    `Inspect the attached ${normalizedMime} file visually AND via text/OCR.`,
    `Do NOT trust the filename ("${params.fileName}") or requested slot ("${params.requiredCategory}"). Determine what the document ACTUALLY IS from its content and layout.`,
    `PDF Page Count: ${pageCount}.`,
    ocrTextPreview
      ? `PDF.js Extracted Text:\n"""\n${ocrTextPreview.slice(0, 1500)}\n"""`
      : 'PDF.js Extracted Text: (none — rely on visual inspection and OCR of the rendered file/image).',
    '',
    'Classification rules:',
    '1. If the image/PDF shows a browser screenshot, chat screenshot, app UI screenshot, dashboard screenshot, desktop capture, social media post, photo of scenery/objects, or random unrelated image -> classify as "Screenshot / Unrelated Content" and set isScreenshotOrUnrelated=true.',
    '2. If the document is blank, solid color, illegible, heavily blurred, or contains no meaningful document text/fields -> classify as "Blank or Unreadable Document" and set isReadable=false.',
    '3. Clearly labeled synthetic/hackathon demo documents (e.g. "AADHAAR DEMO", "DEMO-AAD-...", "PAN DEMO", "DEMOP...", "SYNTHETIC ADDRESS PROOF", "SYNTHETIC SALARY SLIP", "SYNTHETIC BANK STATEMENT", "SYNTHETIC STUDENT ID") ARE legitimate valid demo documents for their respective category—classify them into their exact matching category!',
    '4. Distinguish carefully between Aadhaar Demo Document (12-digit / DEMO-AAD reference, UIDAI/Aadhaar identity card wording) and PAN Demo Document (10-char PAN / DEMOP reference, Income Tax / Permanent Account Number wording).',
    '5. Compare against the expected slot "' + params.requiredCategory + '" only after identifying the true document type.',
  ].join('\n');

  const buildInteractionParams = (model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite') => ({
    model,
    store: false as const,
    system_instruction:
      'You are FinTrust AI Document Inspector. Perform strict multimodal OCR and layout classification on KYC and loan verification documents. Return valid JSON only.',
    input: [mediaBlock, { type: 'text' as const, text: promptText }],
    generation_config: {
      thinking_level: model === 'gemini-3.5-flash-lite' ? ('minimal' as const) : ('low' as const),
    },
    response_format: {
      type: 'text' as const,
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          detectedCategory: {
            type: 'string',
            enum: [...DOCUMENT_CATEGORIES],
            description: 'Best matching document type detected from actual visual and text content.',
          },
          confidence: {
            type: 'number',
            description: 'Confidence score from 0.0 to 1.0.',
          },
          isReadable: {
            type: 'boolean',
            description: 'False if blank, corrupt, too blurry, or lacks readable fields.',
          },
          isScreenshotOrUnrelated: {
            type: 'boolean',
            description: 'True if the content is an unrelated screenshot, UI capture, or non-document photo.',
          },
          extractedSummary: {
            type: 'string',
            description: 'Short OCR summary of visible headings, document numbers, or content.',
          },
          reason: {
            type: 'string',
            description: 'Concise reason explaining what was detected and whether it matches the required category.',
          },
        },
        required: [
          'detectedCategory',
          'confidence',
          'isReadable',
          'isScreenshotOrUnrelated',
          'extractedSummary',
          'reason',
        ],
      },
    },
  });

  const isTransientGeminiError = (err: any): boolean => {
    const status = Number(err?.status ?? err?.statusCode ?? err?.code ?? 0);
    if ([429, 500, 502, 503, 504].includes(status)) return true;
    const msg = String(err?.message || err || '').toLowerCase();
    return (
      msg.includes('503') ||
      msg.includes('429') ||
      msg.includes('high demand') ||
      msg.includes('unavailable') ||
      msg.includes('resource_exhausted') ||
      msg.includes('rate limit') ||
      msg.includes('timeout') ||
      msg.includes('timed out') ||
      msg.includes('econnreset') ||
      msg.includes('etimedout') ||
      msg.includes('fetch failed')
    );
  };

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
    Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
      ),
    ]);

  try {
    const attempts: Array<{ model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'; delayMs: number; timeoutMs: number }> = [
      { model: 'gemini-3.5-flash-lite', delayMs: 0, timeoutMs: 12000 },
      { model: 'gemini-3.5-flash-lite', delayMs: 600, timeoutMs: 12000 },
      { model: 'gemini-4-hydrogen', delayMs: 500, timeoutMs: 20000 },
    ];

    let interaction: Awaited<ReturnType<typeof ai.interactions.create>> | null = null;
    let lastError: unknown = null;

    for (const attempt of attempts) {
      if (attempt.delayMs > 0) {
        const jitter = Math.floor(Math.random() * 250);
        await sleep(attempt.delayMs + jitter);
      }
      try {
        interaction = await withTimeout(
          ai.interactions.create(buildInteractionParams(attempt.model)),
          attempt.timeoutMs,
          attempt.model
        );
        break;
      } catch (err) {
        lastError = err;
        if (!isTransientGeminiError(err)) {
          throw err;
        }
      }
    }

    if (!interaction) {
      throw lastError ?? new Error('Gemini classification failed after retries.');
    }

    const rawJson = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawJson) as {
      detectedCategory?: DocumentCategory;
      confidence?: number;
      isReadable?: boolean;
      isScreenshotOrUnrelated?: boolean;
      extractedSummary?: string;
      reason?: string;
    };

    const detectedCategory: DocumentCategory = DOCUMENT_CATEGORIES.includes(
      parsed.detectedCategory as DocumentCategory
    )
      ? (parsed.detectedCategory as DocumentCategory)
      : 'Other / Uncertain Document';

    const aiConfidence = Math.min(1, Math.max(0, Number(parsed.confidence ?? 0)));
    const isReadable = parsed.isReadable !== false;
    const isScreenshotOrUnrelated = Boolean(parsed.isScreenshotOrUnrelated);
    const extractedSummary = String(parsed.extractedSummary || ocrTextPreview || '').slice(0, 300);
    const reason = String(parsed.reason || '').trim();
    const threshold = getClassificationThreshold();
    const finalOcrPreview = (ocrTextPreview || extractedSummary).slice(0, 400);
    const finalOcrStatus =
      normalizedMime === 'application/pdf'
        ? ocrTextPreview.length >= 20
          ? 'OCR + PDF Text Verified'
          : 'AI Vision OCR Complete'
        : 'AI Vision OCR Complete';

    if (!isReadable || detectedCategory === 'Blank or Unreadable Document') {
      return {
        classificationResult: 'UNREADABLE',
        status: 'Rejected',
        requiredCategory: params.requiredCategory,
        detectedCategory: 'Blank or Unreadable Document',
        aiConfidence,
        ocrStatus: finalOcrStatus,
        ocrTextPreview: finalOcrPreview,
        rejectionReason: reason || 'Document appears blank, corrupted, or unreadable.',
        analysisSummary: extractedSummary,
      };
    }

    if (isScreenshotOrUnrelated || detectedCategory === 'Screenshot / Unrelated Content') {
      return {
        classificationResult: 'SCREENSHOT_UNRELATED',
        status: 'Rejected',
        requiredCategory: params.requiredCategory,
        detectedCategory: 'Screenshot / Unrelated Content',
        aiConfidence,
        ocrStatus: finalOcrStatus,
        ocrTextPreview: finalOcrPreview,
        rejectionReason:
          reason || 'Uploaded file was detected as an unrelated screenshot or non-document image rather than a valid verification document.',
        analysisSummary: extractedSummary,
      };
    }

    if (detectedCategory === 'Other / Uncertain Document' || aiConfidence < threshold) {
      return {
        classificationResult: 'MANUAL_REVIEW_REQUIRED',
        status: 'Under Review',
        requiredCategory: params.requiredCategory,
        detectedCategory,
        aiConfidence,
        ocrStatus: finalOcrStatus,
        ocrTextPreview: finalOcrPreview,
        rejectionReason:
          reason ||
          `AI classification confidence (${Math.round(aiConfidence * 100)}%) is below the ${Math.round(threshold * 100)}% automated threshold. Queued for lender manual review.`,
        analysisSummary: extractedSummary,
      };
    }

    if (!doesCategoryMatch(params.requiredCategory, detectedCategory)) {
      return {
        classificationResult: 'WRONG_DOCUMENT',
        status: 'Rejected',
        requiredCategory: params.requiredCategory,
        detectedCategory,
        aiConfidence,
        ocrStatus: finalOcrStatus,
        ocrTextPreview: finalOcrPreview,
        rejectionReason: `Wrong document type: required "${params.requiredCategory}", but uploaded file was classified as "${detectedCategory}" (${Math.round(aiConfidence * 100)}% confidence). ${reason}`,
        analysisSummary: extractedSummary,
      };
    }

    return {
      classificationResult: 'VERIFIED',
      status: 'Verified',
      requiredCategory: params.requiredCategory,
      detectedCategory,
      aiConfidence,
      ocrStatus: finalOcrStatus,
      ocrTextPreview: finalOcrPreview,
      rejectionReason: '',
      analysisSummary: extractedSummary || reason,
    };
  } catch (err: any) {
    return {
      classificationResult: 'MANUAL_REVIEW_REQUIRED',
      status: 'Under Review',
      requiredCategory: params.requiredCategory,
      detectedCategory: 'Other / Uncertain Document',
      aiConfidence: 0,
      ocrStatus: `${ocrStatus} (Manual Fallback)`,
      ocrTextPreview,
      rejectionReason: `Automated AI verification could not complete (${err?.message || 'service error'}). Document saved for lender manual review.`,
      analysisSummary: 'AI inspection error; routed to manual review.',
    };
  }
}
