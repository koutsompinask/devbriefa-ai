import type { CarouselSlideInput, SlideTemplateOptions } from './types.js';

const SLIDE_SIZE = 1080;

export function renderCarouselSlideHtml(
  slide: CarouselSlideInput,
  options: SlideTemplateOptions,
): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=${SLIDE_SIZE}, initial-scale=1">
  <style>${renderSlideCss()}</style>
  <title>${escapeHtml(slide.title)}</title>
</head>
<body>
  <main class="slide">
    <div class="topbar">
      <div class="brand">DevBrief AI</div>
      <div class="counter">${slide.position}/${options.slideCount}</div>
    </div>
    <section class="content">
      <p class="kicker">Weekly engineer brief</p>
      <h1>${escapeHtml(slide.title)}</h1>
      <p class="body">${escapeHtml(slide.body)}</p>
    </section>
    <footer>
      ${slide.source_label ? `<div class="source">Source: ${escapeHtml(slide.source_label)}</div>` : '<div class="source">Curated software and AI news</div>'}
      ${options.generatedAtLabel ? `<div class="date">${escapeHtml(options.generatedAtLabel)}</div>` : ''}
    </footer>
  </main>
</body>
</html>`;
}

function renderSlideCss(): string {
  return `
    :root {
      color-scheme: light;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #f8f9f7;
      color: #161616;
    }

    * {
      box-sizing: border-box;
    }

    html,
    body {
      width: ${SLIDE_SIZE}px;
      height: ${SLIDE_SIZE}px;
      margin: 0;
      overflow: hidden;
    }

    body {
      background: #f8f9f7;
    }

    .slide {
      position: relative;
      display: grid;
      grid-template-rows: 106px 1fr 136px;
      width: ${SLIDE_SIZE}px;
      height: ${SLIDE_SIZE}px;
      padding: 58px 68px 54px;
      overflow: hidden;
      background:
        linear-gradient(90deg, rgba(31, 93, 73, 0.08) 1px, transparent 1px),
        linear-gradient(180deg, rgba(22, 22, 22, 0.06) 1px, transparent 1px),
        #f8f9f7;
      background-size: 54px 54px;
    }

    .slide::before {
      content: "";
      position: absolute;
      inset: 34px;
      border: 3px solid #1f5d49;
      pointer-events: none;
    }

    .topbar,
    footer {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 28px;
      min-width: 0;
    }

    .brand,
    .counter,
    .source,
    .date,
    .kicker {
      font-weight: 800;
      line-height: 1;
      letter-spacing: 0;
      text-transform: uppercase;
    }

    .brand {
      color: #1f5d49;
      font-size: 33px;
    }

    .counter {
      display: grid;
      place-items: center;
      width: 84px;
      height: 84px;
      border: 3px solid #161616;
      border-radius: 50%;
      background: #ffd166;
      color: #161616;
      font-size: 28px;
      flex: 0 0 auto;
    }

    .content {
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-height: 0;
      padding: 26px 0 34px;
    }

    .kicker {
      width: fit-content;
      margin: 0 0 30px;
      padding: 14px 18px 13px;
      background: #d9472f;
      color: #fffaf0;
      font-size: 24px;
    }

    h1 {
      max-width: 900px;
      margin: 0;
      color: #161616;
      font-size: clamp(58px, 74px, 82px);
      font-weight: 900;
      line-height: 0.96;
      letter-spacing: 0;
      overflow-wrap: anywhere;
    }

    .body {
      max-width: 860px;
      margin: 38px 0 0;
      color: #2c2c2c;
      font-size: 38px;
      font-weight: 650;
      line-height: 1.18;
      letter-spacing: 0;
      overflow-wrap: anywhere;
    }

    footer {
      align-items: flex-end;
      color: #1f5d49;
      font-size: 25px;
      line-height: 1.16;
    }

    .source {
      max-width: 700px;
      overflow-wrap: anywhere;
    }

    .date {
      color: #161616;
      white-space: nowrap;
    }
  `;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
