export interface CarouselSlideInput {
  position: number;
  title: string;
  body: string;
  source_label?: string;
  news_item_id?: string;
}

export interface CarouselRenderOptions {
  outputDir: string;
  fileNamePrefix?: string;
}

export interface CarouselSlideRenderResult {
  index: number;
  position: number;
  localPath: string;
  fileName: string;
  byteSize: number;
}

export interface CarouselRenderResult {
  outputDir: string;
  slides: CarouselSlideRenderResult[];
}

export interface SlideTemplateOptions {
  slideCount: number;
  generatedAtLabel?: string;
}
