'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';

const API_BASE = process.env['NEXT_PUBLIC_API_BASE_URL'] ?? 'http://localhost:3001';

interface WorkflowStep {
  id: string;
  step_name: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  attempts: number;
  error_message: string | null;
  output_json: Record<string, unknown> | null;
}

interface WorkflowRun {
  id: string;
  type: string;
  status: string;
  current_step: string | null;
  started_at: string | null;
  finished_at: string | null;
  error_message: string | null;
  created_at: string;
  steps: WorkflowStep[];
}

interface CollectedItem {
  id: string;
  title: string;
  url: string;
  published_at: string | null;
  source: { id: string; name: string } | null;
}

interface NewsItemSourceLink {
  raw_source_item: {
    id: string;
    title: string;
    url: string;
    source: { id: string; name: string; trust_level: string } | null;
  };
}

interface ScoredNewsItem {
  id: string;
  canonical_title: string;
  canonical_url: string;
  summary: string | null;
  category: string | null;
  final_score: number | null;
  developer_relevance_score: number | null;
  importance_score: number | null;
  confidence_score: number | null;
  content_potential_score: number | null;
  public_interest_score: number | null;
  novelty_score: number | null;
  verification_status: string;
  scoring_reasoning: string | null;
  source_links: NewsItemSourceLink[];
}

interface ContentAsset {
  id: string;
  type: string;
  platform: string | null;
  local_path: string | null;
  public_url: string | null;
  metadata_json: unknown;
  status: string;
}

interface BriefStory {
  id: string;
  position: number;
  story_angle: string | null;
  why_it_matters: string | null;
  practical_takeaway: string | null;
  news_item: {
    id: string;
    canonical_title: string;
    canonical_url: string;
    verification_status: string;
  };
}

interface GeneratedBrief {
  id: string;
  title: string | null;
  slug: string | null;
  status: string;
  summary: string | null;
  instagram_caption: string | null;
  astro_markdown_path: string | null;
  brief_stories: BriefStory[];
  content_assets: ContentAsset[];
}

interface InstagramSlidePreview {
  position: number;
  title: string;
  body: string;
  source_label?: string;
  news_item_id?: string;
}

interface QualityReviewPreview {
  passed?: boolean;
  issues?: Array<{ severity?: string; field?: string; message?: string; news_item_id?: string }>;
  fact_check_notes?: string;
  style_notes?: string;
}

interface CollectingTotals {
  sources: number;
  ok: number;
  failed: number;
  fetched: number;
  inserted: number;
  skipped: number;
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

const TERMINAL_STATES = new Set([
  'READY_FOR_REVIEW',
  'WAITING_FOR_APPROVAL',
  'PUBLISHED',
  'FAILED',
  'CANCELLED',
]);

function statusBadgeClass(status: string): string {
  if (status === 'SUCCEEDED' || status === 'READY_FOR_REVIEW') return 'success';
  if (status === 'FACT_CHECKED' || status === 'ASSETS_RENDERED') return 'success';
  if (status === 'FAILED' || status === 'CANCELLED') return 'danger';
  if (status === 'RUNNING' || status === 'COLLECTING') return 'primary';
  if (status === 'PENDING') return 'secondary';
  if (status === 'DRAFT_GENERATED') return 'warning';
  return 'info';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSlides(metadata: unknown): InstagramSlidePreview[] {
  if (!isRecord(metadata) || !Array.isArray(metadata['slides'])) return [];
  return metadata['slides'].filter(isSlidePreview);
}

function isSlidePreview(value: unknown): value is InstagramSlidePreview {
  if (!isRecord(value)) return false;
  return (
    typeof value['position'] === 'number' &&
    typeof value['title'] === 'string' &&
    typeof value['body'] === 'string'
  );
}

function readAltText(metadata: unknown): string | null {
  if (!isRecord(metadata)) return null;
  return typeof metadata['altText'] === 'string' ? metadata['altText'] : null;
}

function readQualityReview(metadata: unknown): QualityReviewPreview | null {
  if (!isRecord(metadata)) return null;
  return {
    passed: typeof metadata['passed'] === 'boolean' ? metadata['passed'] : undefined,
    issues: Array.isArray(metadata['issues'])
      ? metadata['issues'].filter(isRecord).map((issue) => ({
        severity: typeof issue['severity'] === 'string' ? issue['severity'] : undefined,
        field: typeof issue['field'] === 'string' ? issue['field'] : undefined,
        message: typeof issue['message'] === 'string' ? issue['message'] : undefined,
        news_item_id: typeof issue['news_item_id'] === 'string' ? issue['news_item_id'] : undefined,
      }))
      : [],
    fact_check_notes: typeof metadata['fact_check_notes'] === 'string' ? metadata['fact_check_notes'] : undefined,
    style_notes: typeof metadata['style_notes'] === 'string' ? metadata['style_notes'] : undefined,
  };
}

function readAssetSlidePosition(metadata: unknown): number {
  if (!isRecord(metadata)) return 0;
  return typeof metadata['position'] === 'number' ? metadata['position'] : 0;
}

export default function RunDetailPage() {
  const params = useParams();
  const id = params['id'] as string;

  const [run, setRun] = useState<WorkflowRun | null>(null);
  const [items, setItems] = useState<CollectedItem[]>([]);
  const [newsItems, setNewsItems] = useState<ScoredNewsItem[]>([]);
  const [brief, setBrief] = useState<GeneratedBrief | null>(null);
  const [itemPagination, setItemPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [newsItemsLoading, setNewsItemsLoading] = useState(true);
  const [briefLoading, setBriefLoading] = useState(true);
  const [runRefreshing, setRunRefreshing] = useState(false);
  const [itemsRefreshing, setItemsRefreshing] = useState(false);
  const [newsItemsRefreshing, setNewsItemsRefreshing] = useState(false);
  const [briefRefreshing, setBriefRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTerminal = run ? TERMINAL_STATES.has(run.status) : false;

  const fetchRun = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/runs/${id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as WorkflowRun;
      setRun(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch run');
    } finally {
      setLoading(false);
      setRunRefreshing(false);
    }
  }, [id]);

  const fetchItems = useCallback(async (page = itemPagination.page) => {
    try {
      const query = new URLSearchParams({
        page: String(page),
        pageSize: String(itemPagination.pageSize),
      });
      const res = await fetch(`${API_BASE}/api/runs/${id}/items?${query.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as PaginatedResponse<CollectedItem>;
      setItems(data.data);
      setItemPagination(data.pagination);
    } catch {
      // ignore item fetch errors
    } finally {
      setItemsLoading(false);
      setItemsRefreshing(false);
    }
  }, [id, itemPagination.page, itemPagination.pageSize]);

  const fetchNewsItems = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/runs/${id}/news-items`);
      if (!res.ok) return;
      const data = (await res.json()) as ScoredNewsItem[];
      setNewsItems(data);
    } catch {
      // ignore scored item fetch errors
    } finally {
      setNewsItemsLoading(false);
      setNewsItemsRefreshing(false);
    }
  }, [id]);

  const fetchBrief = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/runs/${id}/brief`);
      if (res.status === 404) {
        setBrief(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as GeneratedBrief;
      setBrief(data);
    } catch {
      // ignore brief fetch errors
    } finally {
      setBriefLoading(false);
      setBriefRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchRun();
  }, [fetchRun]);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    void fetchNewsItems();
  }, [fetchNewsItems]);

  useEffect(() => {
    void fetchBrief();
  }, [fetchBrief]);

  function refreshRun() {
    setRunRefreshing(true);
    void fetchRun();
  }

  function refreshItems() {
    setItemsRefreshing(true);
    void fetchItems();
  }

  function refreshNewsItems() {
    setNewsItemsRefreshing(true);
    void fetchNewsItems();
  }

  function refreshBrief() {
    setBriefRefreshing(true);
    void fetchBrief();
  }

  function goToItemsPage(page: number) {
    setItemsLoading(true);
    setItemPagination((current) => ({ ...current, page }));
  }

  const collectingStep = run?.steps.find((s) => s.step_name === 'COLLECTING');
  const collectingTotals = collectingStep?.output_json?.['totals'] as CollectingTotals | undefined;
  const slideAsset = brief?.content_assets.find((asset) => asset.type === 'instagram_slides');
  const altAsset = brief?.content_assets.find((asset) => asset.type === 'instagram_alt_text');
  const reviewAsset = brief?.content_assets.find((asset) => asset.type === 'quality_review');
  const slides = readSlides(slideAsset?.metadata_json);
  const altText = readAltText(altAsset?.metadata_json);
  const qualityReview = readQualityReview(reviewAsset?.metadata_json);
  const renderedSlideAssets = (brief?.content_assets ?? [])
    .filter((asset) => asset.type === 'instagram_slide_png')
    .sort((left, right) => readAssetSlidePosition(left.metadata_json) - readAssetSlidePosition(right.metadata_json));

  if (loading) {
    return (
      <div className="text-center py-5">
        <div className="spinner-border" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  if (error || !run) {
    return (
      <div className="alert alert-danger">
        {error ?? 'Run not found'}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4">
        <a href="/runs" className="text-decoration-none text-muted">
          ← Back to runs
        </a>
      </div>

      <div className="card mb-4">
        <div className="card-header d-flex justify-content-between align-items-center">
          <h2 className="h5 mb-0">Run Detail</h2>
          <div className="d-flex align-items-center gap-2">
            <button
              className="btn btn-sm btn-outline-secondary"
              onClick={refreshRun}
              disabled={runRefreshing || loading}
            >
              {runRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
            <span className={`badge bg-${statusBadgeClass(run.status)} fs-6`}>
              {run.status}
              {!isTerminal && (
                <span
                  className="spinner-border spinner-border-sm ms-2"
                  role="status"
                  aria-hidden="true"
                />
              )}
            </span>
          </div>
        </div>
        <div className="card-body">
          <dl className="row mb-0">
            <dt className="col-sm-3">ID</dt>
            <dd className="col-sm-9">
              <code>{run.id}</code>
            </dd>
            <dt className="col-sm-3">Type</dt>
            <dd className="col-sm-9">{run.type}</dd>
            <dt className="col-sm-3">Current Step</dt>
            <dd className="col-sm-9">{run.current_step ?? '—'}</dd>
            <dt className="col-sm-3">Started</dt>
            <dd className="col-sm-9">
              {run.started_at ? new Date(run.started_at).toLocaleString() : '—'}
            </dd>
            <dt className="col-sm-3">Finished</dt>
            <dd className="col-sm-9">
              {run.finished_at ? new Date(run.finished_at).toLocaleString() : '—'}
            </dd>
            {run.error_message && (
              <>
                <dt className="col-sm-3 text-danger">Error</dt>
                <dd className="col-sm-9 text-danger">{run.error_message}</dd>
              </>
            )}
          </dl>
        </div>
      </div>

      <h3 className="h5 mb-3">Steps ({run.steps.length})</h3>

      {run.steps.length === 0 ? (
        <div className="alert alert-secondary">No steps yet — worker may be starting...</div>
      ) : (
        <div className="table-responsive mb-4">
          <table className="table">
            <thead className="table-dark">
              <tr>
                <th>#</th>
                <th>Step</th>
                <th>Status</th>
                <th>Started</th>
                <th>Finished</th>
                <th>Attempts</th>
              </tr>
            </thead>
            <tbody>
              {run.steps.map((step, i) => (
                <tr key={step.id}>
                  <td>{i + 1}</td>
                  <td>{step.step_name}</td>
                  <td>
                    <span className={`badge bg-${statusBadgeClass(step.status)}`}>
                      {step.status}
                    </span>
                  </td>
                  <td className="small text-muted">
                    {step.started_at ? new Date(step.started_at).toLocaleString() : '—'}
                  </td>
                  <td className="small text-muted">
                    {step.finished_at ? new Date(step.finished_at).toLocaleString() : '—'}
                  </td>
                  <td>{step.attempts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Generated brief preview */}
      <div className="card mb-4">
        <div className="card-header d-flex justify-content-between align-items-center">
          <h3 className="h5 mb-0">Draft Brief</h3>
          <div className="d-flex align-items-center gap-2">
            {brief && (
              <span className={`badge bg-${statusBadgeClass(brief.status)}`}>
                {brief.status}
              </span>
            )}
            <button
              className="btn btn-sm btn-outline-secondary"
              onClick={refreshBrief}
              disabled={briefRefreshing || briefLoading}
            >
              {briefRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
        <div className="card-body">
          {!brief ? (
            <div className="text-muted">
              {briefLoading
                ? 'Loading draft brief...'
                : isTerminal
                ? 'No draft brief generated for this run.'
                : 'Generating draft brief...'}
            </div>
          ) : (
            <div>
              <div className="mb-3">
                <h4 className="h5 mb-1">{brief.title ?? 'Untitled brief'}</h4>
                <div className="text-muted small">
                  {brief.slug ?? brief.id}
                  {brief.astro_markdown_path ? ` · ${brief.astro_markdown_path}` : ''}
                </div>
                {brief.summary && <p className="mb-0 mt-2">{brief.summary}</p>}
              </div>

              {renderedSlideAssets.length > 0 && (
                <div className="mb-3">
                  <h5 className="h6">Rendered Carousel</h5>
                  <div className="row g-3">
                    {renderedSlideAssets.map((asset, index) => {
                      const position = readAssetSlidePosition(asset.metadata_json);
                      return (
                        <div className="col-md-6 col-xl-4" key={asset.id}>
                          <div className="border rounded p-2 h-100 bg-light">
                            <img
                              src={`${API_BASE}/api/content-assets/${asset.id}/file`}
                              alt={`Rendered Instagram slide ${position || index + 1}`}
                              className="img-fluid rounded border bg-white"
                              style={{ aspectRatio: '1 / 1', objectFit: 'contain', width: '100%' }}
                            />
                            <div className="small text-muted mt-2 d-flex justify-content-between gap-2">
                              <span>Slide {position || index + 1}</span>
                              <span>{asset.status}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {slides.length > 0 && (
                <div className="mb-3">
                  <h5 className="h6">Instagram Slides</h5>
                  <div className="row g-2">
                    {slides.map((slide) => (
                      <div className="col-md-6 col-xl-4" key={`${slide.position}-${slide.title}`}>
                        <div className="border rounded p-3 h-100">
                          <div className="text-muted small mb-1">Slide {slide.position}</div>
                          <div className="fw-semibold">{slide.title}</div>
                          <div className="small mt-1">{slide.body}</div>
                          {slide.source_label && (
                            <div className="small text-muted mt-2">{slide.source_label}</div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {brief.instagram_caption && (
                <div className="mb-3">
                  <h5 className="h6">Caption</h5>
                  <pre className="small bg-light border rounded p-3 mb-0 text-wrap">
                    {brief.instagram_caption}
                  </pre>
                </div>
              )}

              {altText && (
                <div className="mb-3">
                  <h5 className="h6">Alt Text</h5>
                  <p className="small mb-0">{altText}</p>
                </div>
              )}

              {brief.brief_stories.length > 0 && (
                <div className="mb-3">
                  <h5 className="h6">Story Angles</h5>
                  <div className="list-group">
                    {brief.brief_stories.map((story) => (
                      <div className="list-group-item" key={story.id}>
                        <div className="d-flex justify-content-between gap-3">
                          <a
                            href={story.news_item.canonical_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="fw-semibold text-decoration-none"
                          >
                            {story.position}. {story.story_angle ?? story.news_item.canonical_title}
                          </a>
                          <span className={`badge bg-${statusBadgeClass(story.news_item.verification_status)}`}>
                            {story.news_item.verification_status}
                          </span>
                        </div>
                        {story.why_it_matters && (
                          <div className="small mt-2">{story.why_it_matters}</div>
                        )}
                        {story.practical_takeaway && (
                          <div className="small text-muted mt-1">{story.practical_takeaway}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {qualityReview && (
                <div>
                  <h5 className="h6">Quality Review</h5>
                  <div className="small">
                    <span className={`badge bg-${qualityReview.passed ? 'success' : 'warning'} me-2`}>
                      {qualityReview.passed ? 'Passed' : 'Needs review'}
                    </span>
                    {qualityReview.fact_check_notes}
                  </div>
                  {qualityReview.style_notes && (
                    <div className="small text-muted mt-1">{qualityReview.style_notes}</div>
                  )}
                  {qualityReview.issues && qualityReview.issues.length > 0 && (
                    <ul className="small mt-2 mb-0">
                      {qualityReview.issues.map((issue, index) => (
                        <li key={`${issue.field ?? 'issue'}-${index}`}>
                          {issue.severity ?? 'note'}: {issue.message ?? 'Review issue'}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Scored stories panel */}
      <div className="card mb-4">
        <div className="card-header d-flex justify-content-between align-items-center">
          <h3 className="h5 mb-0">Scored Stories</h3>
          <div className="d-flex align-items-center gap-2">
            <span className="text-muted small">
              {newsItems.length > 0 ? `${Math.min(newsItems.length, 5)} selected` : 'Phase 3 output'}
            </span>
            <button
              className="btn btn-sm btn-outline-secondary"
              onClick={refreshNewsItems}
              disabled={newsItemsRefreshing || newsItemsLoading}
            >
              {newsItemsRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
        <div className="card-body p-0">
          {newsItems.length === 0 ? (
            <div className="p-3 text-muted">
              {newsItemsLoading
                ? 'Loading scored stories...'
                : isTerminal
                ? 'No scored stories for this run.'
                : 'Scoring stories...'}
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm mb-0 align-middle">
                <thead className="table-light">
                  <tr>
                    <th style={{ width: '70px' }}>Score</th>
                    <th>Story</th>
                    <th style={{ width: '170px' }}>Verification</th>
                    <th style={{ width: '120px' }}>Sources</th>
                  </tr>
                </thead>
                <tbody>
                  {newsItems.slice(0, 5).map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className="badge bg-dark">
                          {item.final_score?.toFixed(1) ?? '—'}
                        </span>
                      </td>
                      <td>
                        <a
                          href={item.canonical_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="fw-semibold text-decoration-none"
                        >
                          {item.canonical_title}
                        </a>
                        <div className="small text-muted">
                          {item.category ?? 'uncategorized'}
                          {item.summary ? ` · ${item.summary}` : ''}
                        </div>
                        {item.scoring_reasoning && (
                          <div className="small mt-1">{item.scoring_reasoning}</div>
                        )}
                      </td>
                      <td>
                        <span className={`badge bg-${statusBadgeClass(item.verification_status)}`}>
                          {item.verification_status}
                        </span>
                      </td>
                      <td className="small text-muted">
                        {Array.from(
                          new Set(
                            item.source_links
                              .map((link) => link.raw_source_item.source?.name)
                              .filter(Boolean),
                          ),
                        ).join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Collected items panel */}
      <div className="card">
        <div className="card-header d-flex justify-content-between align-items-center">
          <h3 className="h5 mb-0">Collected Items</h3>
          <div className="d-flex align-items-center gap-2">
            {collectingTotals && (
              <span className="text-muted small">
                {collectingTotals.inserted} items inserted from {collectingTotals.ok}/{collectingTotals.sources} sources
                {collectingTotals.failed > 0 && (
                  <span className="text-warning ms-2">({collectingTotals.failed} failed)</span>
                )}
              </span>
            )}
            <button
              className="btn btn-sm btn-outline-secondary"
              onClick={refreshItems}
              disabled={itemsRefreshing || itemsLoading}
            >
              {itemsRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
        <div className="card-body p-0">
          {items.length === 0 ? (
            <div className="p-3 text-muted">
              {itemsLoading
                ? 'Loading items...'
                : isTerminal
                ? 'No items collected for this run.'
                : 'Collecting items...'}
            </div>
          ) : (
            <div>
              <div className="table-responsive">
                <table className="table table-sm mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>Title</th>
                      <th>Source</th>
                      <th>Published</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-truncate d-inline-block"
                            style={{ maxWidth: '500px' }}
                          >
                            {item.title}
                          </a>
                        </td>
                        <td className="small text-muted">{item.source?.name ?? '—'}</td>
                        <td className="small text-muted">
                          {item.published_at
                            ? new Date(item.published_at).toLocaleDateString()
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="d-flex justify-content-between align-items-center p-3 border-top">
                <span className="text-muted small">
                  Page {itemPagination.page} of {itemPagination.totalPages} ({itemPagination.total} items)
                </span>
                <div className="btn-group" role="group" aria-label="Collected items pagination">
                  <button
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => goToItemsPage(itemPagination.page - 1)}
                    disabled={itemPagination.page <= 1 || itemsLoading}
                  >
                    Previous
                  </button>
                  <button
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => goToItemsPage(itemPagination.page + 1)}
                    disabled={itemPagination.page >= itemPagination.totalPages || itemsLoading}
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
