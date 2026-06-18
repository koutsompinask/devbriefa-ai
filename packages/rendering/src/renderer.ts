import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { chromium } from 'playwright';

import { renderCarouselSlideHtml } from './template.js';
import type {
  CarouselRenderOptions,
  CarouselRenderResult,
  CarouselSlideInput,
  CarouselSlideRenderResult,
} from './types.js';
import { coerceCarouselSlides } from './validation.js';

const SLIDE_VIEWPORT = { width: 1080, height: 1080 } as const;

export async function renderCarouselSlidesToPng(
  input: unknown,
  options: CarouselRenderOptions,
): Promise<CarouselRenderResult> {
  const slides = coerceCarouselSlides(input);
  const outputDir = path.resolve(options.outputDir);
  const fileNamePrefix = sanitizeFileName(options.fileNamePrefix ?? 'instagram-slide');

  await mkdir(outputDir, { recursive: true });

  const browser = await chromium.launch();

  try {
    const page = await browser.newPage({
      deviceScaleFactor: 1,
      viewport: SLIDE_VIEWPORT,
    });

    const renderedSlides: CarouselSlideRenderResult[] = [];

    for (const [index, slide] of slides.entries()) {
      const fileName = buildSlideFileName(fileNamePrefix, slide, index);
      const localPath = path.join(outputDir, fileName);

      await page.setContent(
        renderCarouselSlideHtml(slide, {
          slideCount: slides.length,
        }),
        { waitUntil: 'networkidle' },
      );
      await page.screenshot({
        animations: 'disabled',
        fullPage: false,
        omitBackground: false,
        path: localPath,
        type: 'png',
      });

      const fileStat = await stat(localPath);
      renderedSlides.push({
        index,
        position: slide.position,
        localPath,
        fileName,
        byteSize: fileStat.size,
      });
    }

    return {
      outputDir,
      slides: renderedSlides,
    };
  } finally {
    await browser.close();
  }
}

function buildSlideFileName(prefix: string, slide: CarouselSlideInput, index: number): string {
  const paddedPosition = String(slide.position).padStart(2, '0');
  const stableIndex = String(index + 1).padStart(2, '0');
  return `${prefix}-${paddedPosition}-${stableIndex}.png`;
}

function sanitizeFileName(value: string): string {
  const sanitized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return sanitized.length > 0 ? sanitized : 'instagram-slide';
}
